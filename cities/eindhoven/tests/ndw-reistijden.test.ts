import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { distM } from '../../../server/src/core/adapter.ts';
import { dedupe, elements, isMotorway, ratioOf, readingOf, roads, sectionOf, street, toRight, type Section } from '../adapters/roads/ndw-reistijden.ts';

// one real section with its reading (25-12-2026), shortened to the elements around the ones that are read
const POS = '51.423882 5.485486 51.423788 5.485445 51.423691 5.48545 51.423613 5.485441 51.423321 5.485374 51.42292 5.485252 51.422831 5.485215 51.422461 5.48511';
const site = (id = 'GEH01_EIN_Aalsterweg_Z9', name = 'Aalsterweg_RING_Doorgaand_Aalsterweg', pos = POS, m = 160.678) =>
  `<roa:measurementSite id="${id}" version="65"><roa:measurementEquipmentTypeUsed><com:values><com:value lang="nl">fcd</com:value></com:values></roa:measurementEquipmentTypeUsed><roa:measurementSiteName><com:values><com:value lang="nl">${name}</com:value></com:values></roa:measurementSiteName><roa:measurementSiteLocation xsi:type="loc:ItineraryByIndexedLocations"><loc:lengthAffected>${m}</loc:lengthAffected><loc:gmlLineString><loc:posList>${pos}</loc:posList></loc:gmlLineString></roa:measurementSiteLocation></roa:measurementSite>`;
const times = (id: string, s: string, ref: string, err = '') =>
  `<roa:siteMeasurements><roa:measurementSiteReference targetClass="roa:MeasurementSite" id="${id}" version="65"/><roa:physicalQuantity index="1"><roa:basicData xsi:type="roa:TravelTimeData"><roa:travelTimeType>reconstituted</roa:travelTimeType><roa:travelTime accuracy="100.0" numberOfInputValuesUsed="96">${err}<roa:duration>${s}</roa:duration></roa:travelTime><roa:normallyExpectedTravelTime accuracy="100.0"><roa:duration>${ref}</roa:duration></roa:normallyExpectedTravelTime></roa:basicData></roa:physicalQuantity><roa:measurementTimeDefault><roa:timeValue>2026-12-25T22:01:00Z</roa:timeValue></roa:measurementTimeDefault></roa:siteMeasurements>`;
const T = Date.parse('2026-12-25T22:01:00Z');
const sec = (id: string, road: string, path: [number, number][]): Section => ({ id, name: road, road, path, m: path.slice(1).reduce((a, q, i) => a + distM(...path[i], ...q), 0) });
const N = (from: number, to: number, lon = 5.48): [number, number][] => [[from, lon], [(from + to) / 2, lon], [to, lon]];

describe('NDW travel times', () => {
  it('reads a section and its time', () => {
    const s = sectionOf(site())!;
    expect(s).toMatchObject({ id: 'GEH01_EIN_Aalsterweg_Z9', road: 'Aalsterweg', m: 160.678 });
    expect(s.path).toHaveLength(8);
    expect(readingOf(times('GEH01_EIN_Aalsterweg_Z9', '14.789379', '12.854405'))).toEqual(['GEH01_EIN_Aalsterweg_Z9', { s: 14.789379, ref: 12.854405, t: T }]);
    expect(sectionOf(site('RWS08_67_HRL_013.5_1', 'A67_HRL_van_13500_tot_13000'))!.road).toBe('A67');
  });

  it('makes street names out of section names', () => {
    expect(['N069AALS_KoninginJulianalaan_Z07', 'NO69XWES_x', 'N279RW67_y', 'PrinsBernhardlaan_a', 'RING_O55', 'John F Kennedylaan_b', 'ItaliAlaan_c', 'N2_HRR'].map(street))
      .toEqual(['N69', 'N69', 'N279', 'Prins Bernhardlaan', 'Ring', 'John F Kennedylaan', 'Italiëlaan', 'N2']);
    expect(['FranklinDRooseveltlaan_a', 'Sintoedenrodeseweg_b', 'constructor'].map(street)).toEqual(['Franklin D Rooseveltlaan', 'Sint-Oedenrodeseweg', 'constructor']);
  });

  it('leaves out loops, long routes, lines that do not fit their length and places off the map', () => {
    expect(sectionOf(site('RWS01_MONIBAS_x'))).toBeUndefined();
    expect(sectionOf(site('HBR04_A2L_Batadorp_Empel'))).toBeUndefined();
    expect(sectionOf(site(undefined, undefined, POS, 900))).toBeUndefined();
    expect(sectionOf(site(undefined, undefined, '52.1 5.1 52.1014 5.1'))).toBeUndefined();
  });

  it('takes no time from an error or an empty reading', () => {
    expect(readingOf(times('a', '-1', '12'))).toBeUndefined();
    expect(readingOf(times('a', '14', '12', '<com:dataError>true</com:dataError>'))).toBeUndefined();
    expect(readingOf(times('a', '14', '-1'))).toBeUndefined();
  });

  it('streams elements out of a gzipped file, whatever the chunk edges cut', async () => {
    const xml = '<roa:measurementSiteTable id="t">' + Array.from({ length: 3000 }, (_, i) => site(`GEH01_EIN_X_Z${i}`, 'Café')).join('') + '</roa:measurementSiteTable>';
    let n = 0; for await (const x of elements(gzipSync(xml), 'roa:measurementSite')) { expect(sectionOf(x)!.id).toBe(`GEH01_EIN_X_Z${n++}`); expect(x).toContain('Café'); }
    expect(n).toBe(3000);
  });

  it('does not call a traffic light a queue', () => {
    expect(ratioOf({ s: 33, ref: 14, t: 0 }, false)).toBe(1);
    expect(ratioOf({ s: 60, ref: 20, t: 0 }, false)).toBeCloseTo(1 / 3);
    expect(ratioOf({ s: 30, ref: 16, t: 0 }, true)).toBeCloseTo(16 / 30);
    expect(ratioOf({ s: 10, ref: 16, t: 0 }, true)).toBe(1);
    expect(['RWS08_67_HRL_013.5_1', 'RWS08_2_HRR_158.0', 'RWS08_2_a_138.3', 'RWS08_2_b_138.3', 'RWS08_50_d_099.3', 'GEH01_EIN_RING_W44'].map(isMotorway)).toEqual([true, true, false, false, false, false]);
  });

  it('keeps one of two sources for the same street, and both directions', () => {
    const city = sec('GEH01_EIN_A_N1', 'A', N(51.44, 51.442)), prov = sec('PNB05_EIN_A_N1', 'A', N(51.4401, 51.4419, 5.48005)), back = sec('PNB05_EIN_A_Z1', 'A', N(51.442, 51.44)), other = sec('PNB05_EIN_B_N1', 'B', N(51.44, 51.442, 5.482));
    expect(dedupe([prov, back, other, city]).map((s) => s.id).sort()).toEqual(['GEH01_EIN_A_N1', 'PNB05_EIN_A_Z1', 'PNB05_EIN_B_N1']);
  });

  it('joins equally busy sections of a road and starts a new line where it changes', () => {
    const l = [sec('GEH01_EIN_A_N2', 'A', N(51.442, 51.444)), sec('GEH01_EIN_A_N1', 'A', N(51.44, 51.442)), sec('GEH01_EIN_A_N3', 'A', N(51.444, 51.446))];
    const q = (ratio: number, s: number, t = T) => ({ ratio, r: { s, ref: 20, t } });
    const r = roads(l, new Map([[l[0].id, q(1, 20)], [l[1].id, q(1, 20)], [l[2].id, q(0.25, 80)]]), T + 60e3);
    expect(r.map((e) => [e.id, e.props.traffic, e.props.delay])).toEqual([['ndw-reistijden:GEH01_EIN_A_N1', 'As fast as normal', undefined], ['ndw-reistijden:GEH01_EIN_A_N3', 'Very slow', '1 min']]);
    expect(r[0].props.path).toHaveLength(5);
    expect(r[0].props.averageSpeed).toBe('40 km/h');
    expect(roads(l, new Map([[l[0].id, q(1, 20, T - 3600e3)]]), T)).toEqual([]);
  });

  it('puts the two directions of a street side by side', () => {
    expect(toRight(N(51.44, 51.442), 3)[1][1]).toBeGreaterThan(5.48);
    expect(toRight(N(51.442, 51.44), 3)[1][1]).toBeLessThan(5.48);
  });
});
