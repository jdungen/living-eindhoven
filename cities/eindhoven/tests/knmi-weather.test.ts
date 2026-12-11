import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pixelOf, rainAt, readRadar, resample, stere } from '../adapters/env/_radar.ts';
import { readStations, wawa } from '../adapters/env/_stations.ts';
import { observed, pick } from '../adapters/env/weather.ts';

// real KNMI files of 11 December 2026, 13:10-13:25 UTC (CC BY 4.0)
const F = (n: string) => readFileSync(join(import.meta.dirname, 'fixtures/knmi', n));

describe('KNMI radar', () => {
  it('places the four corners of the grid on its outer pixel edges', async () => {
    const r = await readRadar(F('RAD_NL25_RAC_RT_202612111325.h5'));
    expect(r.grid.cols).toBe(700); expect(r.grid.rows).toBe(765);
    const px = r.corners.map(([lon, lat]) => pixelOf(...stere(lon, lat, r.grid.proj), r.grid));
    for (const [c, rr] of px) { expect(Math.abs(Math.abs(c - 349.5) - 350)).toBeLessThan(0.05); expect(Math.abs(Math.abs(rr - 382) - 382.5)).toBeLessThan(0.05); }
    expect(new Date(r.t).toISOString()).toBe('2026-12-11T13:25:00.000Z');
  });
  it('turns the 5-minute accumulation into a rain grid over the city', async () => {
    const r = await readRadar(F('RAD_NL25_RAC_RT_202612111325.h5'));
    const g = resample(r.mmh, r.grid, { west: 5.2, south: 51.32, east: 5.765, north: 51.58 });
    expect(g.w).toBeGreaterThan(70); expect(g.h).toBeGreaterThan(50);
    expect(Buffer.from(g.data, 'base64').length).toBe(g.w * g.h);
    expect(g.maxMmH).toBeGreaterThan(0); expect(g.maxMmH).toBeLessThan(5); // light showers that afternoon
    expect(rainAt(g, 5.4697, 51.4416)).toBe(0); // dry in the centre, as the station saw
    expect(rainAt(g, 4.0, 51.4)).toBeUndefined();
  });
  it('reads the reflectivity composite too', async () => {
    const r = await readRadar(F('RAD_NL25_PCP_NA_202612111325.h5'));
    expect(r.product).toMatch(/PCP/);
    expect(Number.isFinite(r.t)).toBe(true);
  });
});

describe('KNMI stations', () => {
  it('reads Eindhoven Airport and its neighbours', async () => {
    const o = await readStations(F('KMDS__OPER_P___10M_OBS_L2_202612111310.nc'));
    expect(o.stations.length).toBe(69);
    expect(new Date(o.t).toISOString()).toBe('2026-12-11T13:10:00.000Z');
    const s = pick(o)!; expect(s.id).toBe('06370');
    const w = observed(s);
    expect(w.tempC).toBe(6.3); expect(w.windDir).toBe(270); expect(w.cloud).toBe(0.88); expect(w.visibilityM).toBeGreaterThan(90000);
    const volkel = o.stations.find((x) => x.id === '06375')!;
    expect(observed(volkel).wx).toBe('rain'); // a shower in Volkel while Eindhoven was dry
  });
  it('maps present weather codes', () => {
    expect(wawa(81, 6)).toBe('rain'); expect(wawa(23, 7)).toBe('cloudy'); expect(wawa(23, 2)).toBe('clear');
    expect(wawa(32, 8)).toBe('fog'); expect(wawa(95, 8)).toBe('thunder'); expect(wawa(71, 8)).toBe('snow'); expect(wawa(NaN, 8)).toBeUndefined();
  });
});
