import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePage, draw, onStand, parseFlights } from '../adapters/air/board.ts';

// /api/flights of Eindhoven Airport as served on 10-12-2026 at 10:02 local time: offsets -30, 0 and 30 (yesterday 16:55 to tonight)
const page = (o: number) => decodePage(readFileSync(new URL(`./fixtures/flights${o}.b64`, import.meta.url), 'utf8'));
const rows = [-30, 0, 30].flatMap((o) => parseFlights(page(o)));
const at = (iso: string) => onStand(rows, Date.parse(iso)).map((p) => `${p.arr?.flight ?? '-'} > ${p.dep?.flight ?? '-'}`).sort();

describe('Eindhoven Airport flights', () => {
  it('reads flights, times and status from the API', () => {
    expect(rows.length).toBe(90);
    const bud = rows.find((r) => r.key === 'W62271_BUD-EIN-2026-12-10')!;
    expect(bud).toMatchObject({ dir: 'arr', airline: 'W6', num: 2271, flight: 'W6 2271', other: 'BUD', city: 'Budapest', callsign: 'WZZ5SN', landed: true });
    expect(bud.sched).toBe(Date.parse('2026-12-10T07:55:00Z')); expect(bud.est).toBe(Date.parse('2026-12-10T08:55:00Z'));
    expect(rows.find((r) => r.key === 'W61642_EIN-GDN-2026-12-10')).toMatchObject({ dir: 'dep', departed: true, est: Date.parse('2026-12-10T08:13:00Z') });
  });

  it('puts an aircraft on the apron from landing to its next departure', () => {
    // 10:02: the Budapest and Belgrade turns have landed and wait for their return; Transavia's Tenerife aircraft has been here since last night
    expect(at('2026-12-10T09:02:00Z')).toEqual(['HV 6216 > HV 6215', 'W6 2271 > W6 2272', 'W6 4071 > W6 4072']);
    // 14:00: the midday Ryanair and Wizz Air turns
    expect(at('2026-12-10T13:00:00Z')).toEqual(expect.arrayContaining(['FR 42 > FR 43', 'W6 1071 > W6 1072']));
  });

  it('shows the aircraft that stayed the night, before the first departures', () => {
    // 05:00: Wizz Air and Ryanair do not stay overnight at Eindhoven; Transavia and TUI do
    const early = at('2026-12-10T04:00:00Z');
    expect(early).toContain('HV 6216 > HV 6215'); expect(early).toContain('OR 3426 > OR 3751');
    expect(early.some((p) => /^(W6|FR)/.test(p))).toBe(false);
  });

  it('draws each on its own stand, and keeps it there', () => {
    const now = Date.parse('2026-12-10T04:00:00Z'), a = draw(onStand(rows, now), now), b = draw(onStand(rows, now + 60e3), now + 60e3);
    expect(a.length).toBeGreaterThan(2);
    expect(new Set(a.map((e) => e.props.stand)).size).toBe(a.length);
    expect(b.map((e) => [e.id, e.props.stand])).toEqual(a.map((e) => [e.id, e.props.stand]));
    expect(a[0]).toMatchObject({ kind: 'aircraft', basis: 'estimated', props: { onGround: true, parked: true } });
  });
});
