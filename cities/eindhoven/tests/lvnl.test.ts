import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAYERS, query, rings, zoneEvents } from '../adapters/air/lvnl.ts';

// control zones that reach the city bounds, from the LVNL Airspaces_data service on 10-12-2026 (AIRAC 26 Nov 2026)
const ctr = JSON.parse(readFileSync(new URL('./fixtures/lvnl/ctr.geojson', import.meta.url), 'utf8'));
const now = Date.parse('2026-12-10T12:00:00Z');

describe('LVNL airspace as drone zones', () => {
  const ev = zoneEvents(LAYERS[0], ctr.features, now);

  it('turns the control zones around Eindhoven, Volkel and De Peel into outlined drone zones', () => {
    expect(ev.map((e) => e.place).sort()).toEqual(['De Peel CTR', 'Eindhoven CTR', 'Volkel CTR']);
    const eh = ev.find((e) => e.props.designator === 'EHEH')!;
    expect(eh).toMatchObject({ kind: 'drone-zone', source: 'lvnl-airspace', title: 'Drone zone: Eindhoven CTR', basis: 'observed', severity: 0 });
    expect(eh.detail).toContain('Control zone EHEH, class D, from the ground to 3000 ft MSL.');
    expect(eh.detail).toContain('needs permission from air traffic control');
    // the marker sits near the airport, inside the city bounds
    expect(Math.abs(eh.lat! - 51.45)).toBeLessThan(0.05);
    expect(Math.abs(eh.lon! - 5.38)).toBeLessThan(0.05);
  });

  it('draws closed rings in lat/lon, thinned out', () => {
    const r = ev.find((e) => e.props.designator === 'EHEH')!.props.polygon as [number, number][];
    expect(r[0]).toEqual(r[r.length - 1]);
    expect(r.length).toBeGreaterThan(40);
    expect(r.length).toBeLessThan(581);
    for (const [lat, lon] of r) { expect(lat).toBeGreaterThan(51); expect(lat).toBeLessThan(52); expect(lon).toBeGreaterThan(4.5); expect(lon).toBeLessThan(6.5); }
  });

  it('leaves out a zone whose end date has passed, and puts no marker outside the city', () => {
    const gone = { ...ctr.features[0], properties: { ...ctr.features[0].properties, EndDate: Date.parse('2026-01-01') } };
    expect(zoneEvents(LAYERS[0], [gone], now)).toEqual([]);
    for (const e of ev.filter((e) => e.lat != null)) { expect(e.lat!).toBeGreaterThan(51.34); expect(e.lat!).toBeLessThan(51.56); }
    expect(rings(null)).toEqual([]);
  });

  it('asks the service only for the city bounds, as GeoJSON in WGS84', () => {
    const u = new URL(query(15));
    expect(u.pathname).toMatch(/Airspaces_data\/FeatureServer\/15\/query$/);
    expect(u.searchParams.get('f')).toBe('geojson');
    expect(u.searchParams.get('outSR')).toBe('4326');
    expect(u.searchParams.get('geometry')!.split(',').map(Number)).toHaveLength(4);
  });
});
