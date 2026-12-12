import { describe, expect, it } from 'vitest';
import { departuresAt, type Doc, type Live } from '../adapters/transit/ns.ts';

// Saturday 12 December 2026, 10:00 in Eindhoven (09:00 UTC); timetable seconds count from local midnight
const now = Date.parse('2026-12-12T09:00:00Z'), at = (h: number, m: number) => h * 3600 + m * 60;
const doc: Doc = {
  feed: 'test',
  stops: { ehv1: [51.443, 5.479, 'Eindhoven Centraal'], ehv2: [51.443, 5.479, 'Eindhoven Centraal'], bet: [51.51, 5.39, 'Best'], gp: [51.44, 5.52, 'Geldrop'] },
  routes: { ic: ['NS', 'Intercity', 'Intercity', '2', 'FFC917'], spr: ['NS', 'Sprinter', 'Sprinter', '2', ''] },
  services: {}, shapes: {},
  trips: [
    ['t1', 'ic', 'sat', '3540', 'Schiphol Airport', '', '', [['ehv1', at(10, 5), at(10, 7), 0], ['bet', at(10, 14), at(10, 15), 9000]]],
    ['t2', 'spr', 'sat', '6440', 'Deurne', '', '', [['bet', at(9, 50), at(9, 51), 0], ['ehv2', at(9, 58), at(9, 59), 9000], ['gp', at(10, 6), at(10, 6), 15000]]],
    ['t3', 'ic', 'sat', '3550', 'Eindhoven Centraal', '', '', [['bet', at(10, 10), at(10, 11), 0], ['ehv1', at(10, 18), at(10, 18), 9000]]],
    ['t4', 'ic', 'sat', '3560', 'Venlo', '', '', [['ehv1', at(10, 37), at(10, 37), 0], ['gp', at(10, 45), at(10, 45), 6000]]],
    ['t5', 'ic', 'sat', '3570', 'Schiphol Airport', '', '', [['ehv1', at(13, 7), at(13, 7), 0], ['bet', at(13, 14), at(13, 14), 9000]]],
    ['t6', 'ic', 'sun', '3580', 'Roermond', '', '', [['ehv1', at(10, 20), at(10, 20), 0], ['gp', at(10, 28), at(10, 28), 6000]]],
  ],
};
const days = new Map([['20261212', new Set(['sat'])]]);

describe('departures from a station', () => {
  it('lists the next trains by the live delay, by name of the station, and leaves out trains that end there', () => {
    const live: Live = new Map<string, any>([['t2', [{ stop: 'bet', dep: 180, skip: false }]], ['t4', 'cancelled']]);
    const d = departuresAt(doc, days, live, 'eindhoven-centraal', now);
    expect(d.map((x) => x.vehicle)).toEqual(['6440', '3540', '3560']);
    expect(d[0]).toMatchObject({ name: 'Sprinter', headsign: 'Deurne', status: '+3 min', basis: 'estimated', minutes: 2, color: '#ffc917' });
    expect(d[0].t).toBe(now + 2 * 60e3);
    expect(d[1]).toMatchObject({ name: 'Intercity', status: '', basis: 'scheduled', minutes: 7, color: '#FFC917' });
    expect(d[2].status).toBe('Cancelled');
  });
  it('lists a train that splits once, and says that one part is cancelled', () => {
    const split: Doc = { ...doc, trips: [...doc.trips, ['t1b', 'ic', 'sat', '3540', 'Schiphol Airport', '', '', [['ehv2', at(10, 5), at(10, 7), 0], ['bet', at(10, 14), at(10, 15), 9000]]]] };
    const d = departuresAt(split, days, new Map<string, any>([['t1b', 'cancelled'], ['t1', [{ stop: 'ehv1', dep: 120, skip: false }]]]), 'eindhoven-centraal', now);
    expect(d.filter((x) => x.vehicle === '3540')).toMatchObject([{ status: 'Part cancelled, +2 min', t: now + 9 * 60e3 }]);
    const both = departuresAt(split, days, new Map<string, any>([['t1b', 'cancelled'], ['t1', 'cancelled']]), 'eindhoven-centraal', now);
    expect(both.filter((x) => x.vehicle === '3540').map((x) => x.status)).toEqual(['Cancelled']);
  });
  it('answers nothing for a station it does not know', () => {
    expect(departuresAt(doc, days, new Map(), 'utrecht-centraal', now)).toEqual([]);
    expect(departuresAt(doc, days, new Map(), 'gp', now).map((x) => x.vehicle)).toEqual([]);
  });
});
