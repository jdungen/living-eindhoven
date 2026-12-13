import { describe, expect, it } from 'vitest';
import { charger, connectorOf, overviewChargers, parkingCandidates, parkingSite, parkingStatus, type Site } from '../adapters/roads/laden-parkeren.ts';
import { freshMobilityStatus, MOBILITY_MAX_AGE } from '../../../shared/mobility.ts';

const now = Date.parse('2026-12-13T21:00:00Z');
const id = 'fed5c736-f2d8-4f91-8fd0-9d9188ba76bf';
const rdw = 'https://npropendata.rdw.nl/parkingdata/v2';
const a = { identifier: id, name: 'P+R Smalstraat (Helmond)', limitedAccess: false, staticDataLastUpdated: 1700000000, dynamicDataUrl: rdw + '/dynamic/' + id };
const info = { ...a, validityStartOfPeriod: 1623765860, specifications: [{ usage: 'P+R', capacity: 170 }], accessPoints: [{ accessPointLocation: [{ coordinatesType: 'WGS84', latitude: 51.47612, longitude: 5.6637 }] }] };
const site: Site = { lat: 51.47612, lon: 5.6637, id, name: a.name, capacity: 170, t: 1700000000000, dynamic: true };
const delta = (s: object, identifier = id) => ({ parkingFacilityDynamicInformation: { identifier, facilityActualStatus: { lastUpdated: now / 1000 - 20, open: true, parkingCapacity: 100, vacantSpaces: 10, full: false, ...s } } });
const T2 = { connector_format: 'SOCKET', connector_type: 'IEC_62196_T2', power_max: 11040, total: 2, available: 2 };
const ccs = { ...T2, connector_type: 'IEC_62196_T2_COMBO', connector_format: 'CABLE', power_max: 150000, available: 0 };
const feature = (s: object = {}) => ({ type: 'Feature', id: 'NL-EFL-site_1', geometry: { type: 'Point', coordinates: [5.447505, 51.463963] }, properties: {
  country: 'NLD', address: 'Dr. Poletlaan 25', operator_name: 'E-Flux by Road', owner_name: 'private-test-owner', last_updated: '2026-12-13T20:59:41Z', availabilities: [T2, ccs], ...s,
} });
describe('DOT-NL public loading points', () => {
  it('uses the GeoJSON coordinate order and never aggregates different connector groups', () => {
    const e = charger(feature(), now);
    expect(e).toMatchObject({ id: 'ndw-dot-nl:NL-EFL-site_1', lat: 51.463963, lon: 5.447505, kind: 'ev', label: 'Laadpunt · Dr. Poletlaan 25', props: { connectors: [
      { label: 'Type 2 · aansluiting', powerKw: 11, available: 2, total: 2 }, { label: 'CCS · kabel', powerKw: 150, available: 0, total: 2 }] } });
    expect(JSON.stringify(e)).not.toContain('private-test-owner');
  });
  it('does not turn a missing, old, zone-less, or future provider time into current availability', () => {
    for (const t of [undefined, '2026-12-09T01:00:00Z', '2026-12-13T20:59:00', '2026-12-13T21:05:00Z']) {
      const e = charger(feature({ last_updated: t }), now)!;
      expect((e.props.connectors as any[]).every((x) => x.available == null)).toBe(true);
    }
    expect(freshMobilityStatus(now - MOBILITY_MAX_AGE - 1, now)).toBe(false);
  });
  it('keeps genuine zero availability and rejects unverified counts and invalid geometry', () => {
    expect(connectorOf(ccs, true)?.available).toBe(0);
    for (const v of [3, -1, null, '1', 1.5]) expect(connectorOf({ ...T2, available: v }, true)?.available).toBeUndefined();
    expect(charger({ ...feature(), geometry: { type: 'Point', coordinates: [5.8, 52] } }, now)).toBeUndefined();
    expect(charger(feature({ country: 'BEL' }), now)).toBeUndefined();
  });
});
describe('RDW public parking facilities', () => {
  it('accepts regional garage and P+R candidates, never jurisdiction-wide or permit streets', () => {
    expect(parkingCandidates([a, { ...a, name: 'Parkeergarage (Amsterdam)' }, { ...a, name: 'Vergunninghouderszone (Eindhoven)' }])).toEqual([a]);
    expect(parkingSite(a, info, now)).toEqual(site);
    expect(parkingSite(a, { ...info, validityEndOfPeriod: 1622209302 }, now)).toBeUndefined();
    expect(parkingSite(a, { ...info, accessPoints: [] }, now)).toBeUndefined();
  });
  it('never sends limited status requests or follows provider URLs to other hosts', () => {
    expect(parkingSite({ ...a, limitedAccess: true }, info, now)?.dynamic).toBe(false);
    expect(parkingSite(a, { ...info, limitedAccess: true }, now)?.dynamic).toBe(false);
    expect(parkingSite({ ...a, dynamicDataUrl: 'https://example.org/dynamic/' + id }, info, now)?.dynamic).toBe(false);
  });
  it('limits crowded charger pins without making location selection depend on availability', () => {
    const slow = charger(feature({ availabilities: [T2] }), now)!;
    const fast = charger({ ...feature({ availabilities: [ccs] }), id: 'NL-fast-1' }, now)!;
    const fast2 = charger({ ...feature({ availabilities: [{ ...ccs, available: 2 }] }), id: 'NL-fast-2' }, now)!;
    const distant = { ...slow, id: 'different-cell', lon: slow.lon + 0.02 };
    expect(new Set(overviewChargers([slow, fast, fast2, distant]).map(e => e.id))).toEqual(new Set([fast.id, fast2.id, distant.id]));
  });
  it('only accepts fresh matching and coherent capacity counts, keeps zero and explicit closed', () => {
    expect(parkingStatus(site, delta({}), now)).toMatchObject({ free: 10, capacity: 100 });
    expect(parkingStatus(site, delta({ vacantSpaces: 0, full: true }), now)?.free).toBe(0);
    expect(parkingStatus(site, delta({ open: false }), now)?.closed).toBe(true);
    for (const bad of [{ vacantSpaces: -354 }, { vacantSpaces: 108 }, { open: null }, { vacantSpaces: null }, { full: true }, { lastUpdated: now / 1000 - 601 }]) {
      expect(parkingStatus(site, delta(bad), now)).toBeUndefined();
    }
    expect(parkingStatus(site, delta({}, 'unrelated'), now)).toBeUndefined();
  });
});
