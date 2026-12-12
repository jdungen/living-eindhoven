import { describe, expect, it } from 'vitest';
import { closures, rainNow, rainText, span, what, where } from '../web/src/ui/glance.ts';
import { fTime } from '../web/src/ui/dom.ts';
import type { CityEvent } from '../shared/model.ts';

const grid = (cells: number[], w: number, h: number) => ({ bounds: { west: 5, south: 51, east: 6, north: 52 }, w, h, data: btoa(String.fromCharCode(...cells)) });

describe('rain at a glance', () => {
  it('reads the radar cell at the centre and the rest of the area', () => {
    // 2x2: north-west 0, north-east 255 (no data), south-west 12 (1.2 mm/h), south-east 40
    const r = rainNow(grid([0, 255, 12, 40], 2, 2), 51.25, 5.25)!;
    expect(r.here).toBe(1.2); expect(r.max).toBe(4); expect(r.share).toBeCloseTo(2 / 3);
    expect(rainText(r, undefined)).toBe('Raining in the centre now, 1.2 mm/h.');
    const dry = rainNow(grid([0, 255, 12, 40], 2, 2), 51.75, 5.25)!;
    expect(rainText(dry, undefined)).toBe('Dry in the centre. Rain on the radar over 67% of the area, up to 4.0 mm/h.');
    expect(rainText(rainNow(grid([0, 0, 0, 0], 2, 2), 51.5, 5.5), undefined)).toBe('Dry across the whole area on the radar.');
  });
  it('falls back to the weather reading without a grid, and refuses a broken one', () => {
    expect(rainNow({ bounds: { west: 5, south: 51, east: 6, north: 52 }, w: 3, h: 3, data: btoa('ab') }, 51.5, 5.5)).toBeUndefined();
    expect(rainText(undefined, { precipMmH: 0.4 })).toBe('Rain, about 0.4 mm/h.');
  });
});

describe('road closures at a glance', () => {
  const now = Date.parse('2026-12-12T10:00:00Z'), H = 3600e3;
  const ev = (id: string, o: Partial<CityEvent>): CityEvent => ({ id, kind: 'traffic', source: 'ndw-roads', title: id, t: now, basis: 'observed', props: {}, ...o } as CityEvent);
  const list = [
    ev('later-today', { kind: 'road-closure', start: now + 3 * H, end: now + 6 * H }),
    ev('next-week', { kind: 'road-closure', start: now + 7 * 24 * H }),
    ev('over', { kind: 'road-closure', start: now - 9 * H, end: now - H }),
    ev('jam', { kind: 'traffic', start: now - H }),
    ev('no-effect', { props: { isEvent: true }, detail: 'Geen gevolgen voor verkeer. Reported by Provincie Noord-Brabant.' }),
    ev('plain-now', { kind: 'road-closure', start: now - H }),
    ev('Kerstmarkt', { props: { isEvent: true, permit: 'gmb-1' }, start: now - H, end: now + 5 * H, detail: 'Wal afgesloten tussen Groten Berg en Bilderdijkstraat · Omleiding route 1. Reported by Gemeente Eindhoven.' }),
  ];
  it('lists what is closed now, named first, then what starts today', () => {
    const c = closures(list, now);
    expect(c.list.map((e) => e.id)).toEqual(['Kerstmarkt', 'plain-now', 'later-today']);
    expect(closures(list, now, 2).more).toBe(1);
  });
  it('says when and what in a few words', () => {
    // times as the city writes them (24-hour in Eindhoven, 12-hour in Boston)
    expect(span(list[6], now)).toBe(`until ${fTime(now + 5 * H)}`);
    expect(span(list[0], now)).toBe(`today ${fTime(now + 3 * H)}–${fTime(now + 6 * H)}`);
    expect(span(list[5], now)).toBe('until further notice');
    expect(where({ ...list[6], lat: 51.47475, lon: 5.403065 }, { lat: 51.4416, lon: 5.4697 })).toBe('6 km north-west of the centre');
    expect(where({ ...list[6], lat: 51.4404, lon: 5.4689 }, { lat: 51.4416, lon: 5.4697 })).toBe('in the centre');
    expect(where(list[6])).toBe('');
    expect(what(list[6])).toBe('Wal afgesloten tussen Groten Berg en Bilderdijkstraat');
  });
});
