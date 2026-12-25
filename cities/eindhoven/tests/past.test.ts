import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import maps from '../static/past/maps.json' with { type: 'json' };
import growth from '../static/past/growth.json' with { type: 'json' };
import { Growth } from '../../../web/src/live/growth.ts';
import { PastMaps } from '../../../web/src/live/pastmaps.ts';
import { CITY } from '../../../shared/city.ts';

describe('Eindhoven in earlier years', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('lists a set of air photographs per year, in the form the server relays', () => {
    expect(maps.maps.map((m) => m.year)).toEqual([2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
    for (const m of maps.maps) { expect(m.id).toMatch(/^[a-z0-9-]{3,40}$/); expect(m.url).toMatch(/^https:\/\/service\.pdok\.nl\/.+\/\{z\}\/\{x\}\/\{y\}\.jpeg$/); expect(m.credit).toContain('CC BY 4.0'); expect(m.b).toEqual([CITY.bounds.west, CITY.bounds.south, CITY.bounds.east, CITY.bounds.north]); }
  });
  it('reads the list the city ships when none is baked, and picks the latest photograph from a year or before', async () => {
    vi.stubGlobal('fetch', async (u: string) => (u === '/past/maps.json' ? Response.json(maps) : new Response('', { status: u.startsWith('/city/past/lucht-2019') || u === '/city/past/maps.json' ? 404 : 200 })));
    const p = new PastMaps(new THREE.Scene(), () => 0, () => ({ x: 0, z: 0, mpp: 1 }));
    expect(await p.load()).toBe(true);
    expect((await p.best(0, 0, 2020))?.year).toBe(2020);
    expect((await p.best(0, 0, 2019))?.year).toBe(2018);
    expect(await p.best(0, 0, 1950)).toBeNull();
  });
  it('knows what was built up on the map of a year', () => {
    const g = new Growth(new THREE.Scene(), () => 0); g.set(growth as any);
    expect(g.steps).toEqual([1560, 1832, 1900, 1921, 1941, 1961, 1980, 2012]);
    expect(g.stepOf(1899)).toBe(1832); expect(g.stepOf(1500)).toBeNull(); expect(g.span(1921)).toEqual([1921, 1940]); expect(g.span(2012)).toEqual([2012, null]);
    // the city only grows: the built-up ground of each map is larger than that of the one before
    const area = (s: number) => g.areas(s).reduce((t, a) => t + a.rings.reduce((u, r) => { let x = 0, z = 0, k = 0; const P: [number, number][] = []; for (let i = 0; i < r.length; i += 2) P.push([(x += r[i]), (z += r[i + 1])]); P.forEach(([px, pz], i) => { const [qx, qz] = P[(i + 1) % P.length]; k += px * qz - qx * pz; }); return u + k / 2; }, 0), 0);
    const sizes = g.steps.map((s) => Math.abs(area(s)) / 1e6); console.log(sizes);
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
  });
});
