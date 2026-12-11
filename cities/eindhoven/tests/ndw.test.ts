import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { situations } from '../adapters/roads/ndw.ts';

const xml = readFileSync(new URL('./fixtures/ndw/oirschot-event.xml', import.meta.url), 'utf8');
const now = Date.parse('2026-12-11T15:00:00Z');

describe('NDW event closures', () => {
  const ev = situations(xml, now);

  it('says what kind of event closes the road and what is closed', () => {
    const o = ev.find((e) => e.id === 'ndw-roads:NDW03_651577_46cf8')!;
    expect(o.title).toBe('Event on the road: fair');
    expect(o.props.event).toBe('Braderie');
    expect(o.detail).toBe('Afsluiting parkeerterrein Markt. Reported by Gemeente Oirschot.');
    expect(o.basis).toBe('observed');
    expect(o.end).toBe(Date.parse('2027-01-04T20:00:00Z'));
  });

  it('drops stock phrases, contact persons and phone numbers, keeps the diversion', () => {
    const e = ev.find((x) => x.id === 'ndw-roads:NDW03_999999_test')!;
    expect(e.title).toBe('Event on the road');
    expect(e.props.event).toBeUndefined();
    expect(e.detail).toContain('Wal afgesloten tussen Groten Berg en Bilderdijkstraat');
    expect(e.detail).toContain('Verkeer omgeleid via Vestdijk & Mathildelaan');
    expect(e.detail).not.toMatch(/Beperking|Omleiding 1|dhr\.|14 040|Voorbeeld/);
    expect(e.basis).toBe('scheduled');
  });
});
