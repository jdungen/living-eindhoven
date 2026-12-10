import { describe, expect, it } from 'vitest';
import { covers, warnings } from '../adapters/env/knmi.ts';
import { ilmSensors, lkiBand } from '../adapters/env/air.ts';
import { cells } from '../adapters/transit/deelmobiliteit.ts';

const now = Date.parse('2026-12-10T14:00:00Z');
const box = (w: number, s: number, e: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });

// A snapshot in the shape the KNMI documents (dataplatform.knmi.nl/dataset/docs/knmi-public-weather-warnings-1-0).
// Written by hand for this test: the values are examples, not a real warning.
const part = (uuid: string, area: any, extra: object = {}) => ({
  part_uuid: uuid, version_id: 1, version_dt: '2026-12-10T10:00:00Z', severity: 'Moderate', color: 'yellow', area,
  'area description': { en: 'parts of Noord-Brabant', nl: 'delen van Noord-Brabant' }, onset: '2026-12-10T12:00:00Z', expires: '2026-12-10T20:00:00Z',
  probability_percentage_range: '60-90', certainty: 'Likely', status: 'active', guidance: { en: { impact: 'Loose objects may blow away', instruction: 'Secure loose objects|Take care on the road' } }, ...extra,
});
const set = (extra: object, parts: any[]) => ({
  domain: 'public', phenomenon: 'wind', onset: '2026-12-10T12:00:00Z', expires: '2026-12-10T20:00:00Z', warning_type: 'warning', status: 'active',
  operational_status: 'Actual', texts: { en: { headline: 'Severe gusts in the south', description: 'Gusts of 75 to 90 km/h are expected in the south of the country.' } },
  warning_set_uuid: 'set-1', version_id: 1, version_dt: '2026-12-10T10:00:00Z', parts, ...extra,
});

describe('KNMI warnings', () => {
  it('knows which areas cover Eindhoven', () => {
    expect(covers(box(4.5, 51.2, 6.1, 51.9))).toBe(true);          // Noord-Brabant, roughly
    expect(covers(box(5.4, 51.4, 5.5, 51.5))).toBe(true);          // smaller than the bounds, inside them
    expect(covers(box(4.6, 52.6, 5.2, 53.2))).toBe(false);         // Noord-Holland
    expect(covers({ type: 'MultiPolygon', coordinates: [[[[3.3, 51.3], [3.9, 51.3], [3.9, 51.7], [3.3, 51.3]]], [box(5.0, 51.0, 6.0, 52.0).coordinates[0]]] })).toBe(true);
  });

  it('makes events for active, operational parts over Eindhoven', () => {
    const doc = { metadata: { publication_type: 'manual' }, num_warning_sets: 3, num_warnings: 4, warnings: [
      set({}, [part('p-here', box(4.5, 51.2, 6.1, 51.9)), part('p-north', box(4.6, 52.6, 5.2, 53.2)), part('p-gone', box(4.5, 51.2, 6.1, 51.9), { status: 'cancelled' })]),
      set({ operational_status: 'Test', warning_set_uuid: 'set-test' }, [part('p-test', box(4.5, 51.2, 6.1, 51.9))]),
      set({ warning_type: 'potentially-dangerous-weather', phenomenon: 'snow', warning_set_uuid: 'set-pdw' }, [part('p-pdw', box(4.5, 51.2, 6.1, 51.9), { color: 'orange', onset: '2026-12-12T06:00:00Z', expires: '2026-12-12T18:00:00Z' })]),
    ] };
    const ev = warnings(doc, now);
    expect(ev.map((e) => e.id)).toEqual(['knmi-warnings:p-here', 'knmi-warnings:p-pdw']);
    expect(ev[0]).toMatchObject({ kind: 'weather-alert', severity: 1, place: 'parts of Noord-Brabant', start: Date.parse('2026-12-10T12:00:00Z'), end: Date.parse('2026-12-10T20:00:00Z') });
    expect(ev[0].title).toBe('Code yellow: wind gusts until Thu 21:00');
    expect(ev[0].detail).toContain('Secure loose objects. Take care on the road');
    expect(ev[1]).toMatchObject({ severity: 0 });
    expect(ev[1].title).toMatch(/^Possibly dangerous weather: snow from Sat 07:00 until Sat 19:00$/);
    expect(warnings({ ...doc, metadata: { publication_type: 'test' } }, now)).toEqual([]);
  });
});

describe('air quality', () => {
  it('names the LKI bands as Luchtmeetnet does', () => {
    expect([1, 3, 4, 6, 7, 8, 9, 10, 11].map(lkiBand)).toEqual(['Good', 'Good', 'Moderate', 'Moderate', 'Insufficient', 'Insufficient', 'Poor', 'Poor', 'Very poor']);
  });

  it('keeps the newest ILM2 reading per sensor', () => {
    // two rows of sensor 521 as data.eindhoven.nl served them on 10-12-2026, and a row with no recent time
    const rows = [
      { location: 521, lossetimestamps_timestamp: '2026-12-10T12:40:01+00:00', latitude: '51.4379', longitude: '5.3582', ufp: 4306.0, pm1: 0.91, pm25: 2.05, pm10: 5.96, no2: 8.0 },
      { location: 521, lossetimestamps_timestamp: '2026-12-10T13:20:00+00:00', latitude: '51.4379', longitude: '5.3582', ufp: 2975.0, pm1: 1.55, pm25: 3.04, pm10: 5.9, no2: 5.0 },
      { location: 999, lossetimestamps_timestamp: '2026-12-01T13:20:00+00:00', latitude: '51.44', longitude: '5.47', pm25: 3 },
    ];
    const s = ilmSensors(rows, now);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ id: 'ilm2:521', t: Date.parse('2026-12-10T13:20:00Z'), lat: 51.4379 });
    expect((s[0].props as any).readings).toContainEqual({ name: 'PM2.5', value: 3.04, unit: 'µg/m³' });
    expect((s[0].props as any).readings).toContainEqual({ name: 'Ultrafine particles', value: 2975, unit: '/cm³' });
  });
});

describe('shared bikes and scooters', () => {
  it('counts available bikes and scooters per cell and leaves cars out', () => {
    const v = (system_id: string, lat: number, lon: number, form_factor: string, extra: object = {}) => ({ system_id, vehicle_id: 'x', lat, lon, form_factor, propulsion_type: 'electric_assist', is_reserved: false, is_disabled: false, ...extra });
    const c = cells([
      v('dott', 51.44310, 5.47790, 'bicycle'), v('dott', 51.44320, 5.47800, 'bicycle', { propulsion_type: 'human' }), v('felyx', 51.44330, 5.47810, 'moped', { propulsion_type: 'electric' }),
      v('dott', 51.44315, 5.47795, 'bicycle', { is_disabled: true }), v('felyx', 51.44315, 5.47795, 'moped', { is_reserved: true }),
      v('snappcar', 51.44315, 5.47795, 'car'), v('check', 51.44315, 5.47795, 'car'),
      v('dott', 52.37, 4.89, 'bicycle'),                      // Amsterdam
      v('dott', 51.47, 5.40, 'bicycle'),
    ], now);
    expect(c).toHaveLength(2);
    const centre = c.find((x) => x.props.operators === 'Dott, Felyx')!;
    expect(centre).toMatchObject({ kind: 'bikeshare', label: 'Shared 2 bikes, 1 scooter', props: { bikes: 2, ebikes: 1, scooters: 1, capacity: 3 } });
    expect(centre.lat).toBeCloseTo(51.4432, 4);
  });
});
