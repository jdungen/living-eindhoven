import { describe, expect, it, vi } from 'vitest';
import adapter, { dommelReading, dommelStations, parseDommelChart } from '../adapters/env/dommel.ts';
import { CITY } from '../../../shared/city.ts';

const now = Date.parse('2026-12-13T23:00:00Z');
const surface = 'b5b2a9bd-165c-4b9d-b791-6b0ea036b28a', ground = 'f998dd19-1efa-4870-a555-fe47cef759c6';
const url = (guid: string, code: string) => 'https://services.hydrologic.com/impact-classifier/chart/timeseries?' + new URLSearchParams({ layer_guid: guid, location_code: code });
const point = (Grafiek: string, Naam = 'Regelwerk Kleine Dommel', x = CITY.center.lon, y = CITY.center.lat) =>
  ({ attributes: { Naam, Grafiek }, geometry: { x, y } });
const name = 'Gemeten waterhoogte - Regelwerk Kleine Dommel';
const level = 'Waterhoogte (m NAP)';
const chart = (traces: unknown[], ylabel = level) =>
  '<script>Plotly.newPlot("chart", ' + JSON.stringify(traces) + ', ' + JSON.stringify({ yaxis: { title: { text: ylabel } } }) + ', {});</script>';
const t = (day: number, hour = 21) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000000`;

describe('Dommel public water measurements', () => {
  it('accepts only matching source charts within the map; stable identity, not ArcGIS object ids', () => {
    const d = { features: [point(url(surface, '0017_ADM')), point(url(ground, 'B57E0624')), point('https://example.com/chart'), point(url(surface, 'somewhere'), 'Ongeldig', 1, 2)] };
    const [e] = dommelStations(d, 'surface', now);
    expect(e).toMatchObject({ label: 'Regelwerk Kleine Dommel', id: 'groundwater-dommel:surface:0017_ADM', kind: 'gauge', t: now });
    expect(dommelStations(d, 'surface', now)).toHaveLength(1);
    expect(() => dommelStations({ ...d, exceededTransferLimit: true }, 'surface', now)).toThrow();
  });
  it('only fetches pinned chart data and parses Plotly little-endian measured values', async () => {
    const station = dommelStations({ features: [point(url(surface, '0017_ADM'))] }, 'surface', now)[0];
    const b = Buffer.alloc(24); [15, 15.25, 16].forEach((v, i) => b.writeDoubleLE(v, 8 * i));
    const text = vi.fn(async () => chart([{ name: 'Verwachting', x: [t(14)], y: [100] },
      { name, x: [t(12), t(13), t(14)], y: { dtype: 'f8', bdata: b.toString('base64') } }]));
    vi.useFakeTimers().setSystemTime(now);
    try {
      expect(await dommelReading({ text } as any, station)).toEqual({ status: 'current', latest: { value: 15.25, sourceTime: t(13).slice(0, 19) },
        comparison: { value: 15, sourceTime: t(12).slice(0, 19) } });
      expect(text).toHaveBeenCalledWith(url(surface, '0017_ADM').replace('/timeseries?', '/timeseries/render?'), expect.objectContaining({ maxBytes: 2e6 }));
      expect(await dommelReading({ text } as any, { ...station, props: { url: 'https://example.com/' } })).toEqual({ status: 'unavailable' });
      expect(text).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('ignores nulls, conflicting duplicates, reference series and unsupported units', () => {
    expect(parseDommelChart(chart([{ name, x: [t(10), t(12), t(12), t(13), t(13, 22)], y: [1, 2, 3, 4, null] }]), 'surface', now))
      .toEqual({ status: 'current', latest: { value: 4, sourceTime: t(13).slice(0, 19) } });
    expect(parseDommelChart(chart([{ name: 'Verwachting', x: [t(13)], y: [4] }]), 'surface', now)).toEqual({ status: 'unavailable' });
    expect(() => parseDommelChart(chart([{ name, x: [t(13)], y: [4] }], 'ft'), 'surface', now)).toThrow(/unit/);
    expect(() => parseDommelChart('<script>window.evil()</script>', 'surface', now)).toThrow();
    expect(parseDommelChart('Geen gegevens gevonden', 'surface', now)).toEqual({ status: 'unavailable' });
  });
  it('labels old data and only compares the same groundwater sensor around a week apart', () => {
    expect(parseDommelChart(chart([{ name, x: [t(7), t(9)], y: [4, 5] }]), 'surface', now))
      .toEqual({ status: 'stale', latest: { value: 5, sourceTime: t(9).slice(0, 19) } });
    expect(parseDommelChart(chart([{ name: 'Grondwaterstand boven maaiveld', x: [null], y: [null] },
      { name: 'Grondwaterstand - B57E0624', x: [t(6), t(13)], y: [20, 20.25] }], 'Grondwaterstand (m NAP)'), 'ground', now))
      .toEqual({ status: 'current', latest: { value: 20.25, sourceTime: t(13).slice(0, 19) }, comparison: { value: 20, sourceTime: t(6).slice(0, 19) } });
  });
  it('uses two catalog calls, without polling every station chart', async () => {
    const json = vi.fn(async (u: string) => ({ features: [point(url(u.includes('grondwater') ? ground : surface, '123'))] }));
    const setEntities = vi.fn(), text = vi.fn();
    await adapter.poll({ json, text, setEntities } as any);
    expect(json).toHaveBeenCalledTimes(2);
    expect(setEntities).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: 'groundwater-dommel:surface:123' }),
      expect.objectContaining({ id: 'groundwater-dommel:ground:123' })]));
    expect(text).not.toHaveBeenCalled();
  });
});

