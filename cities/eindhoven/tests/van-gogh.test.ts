import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Tours } from '../../../web/src/live/tours.ts';
import { inBounds } from '../../../shared/model.ts';
import selection from '../static/tours/tours.json' with { type: 'json' };

const tour = selection.tours.find((t) => t.id === 'van-gogh-nuenen')!;
const load = async (tours: unknown[]) => {
  const T = new Tours(new THREE.Scene(), () => 0), mocked = vi.spyOn(globalThis, 'fetch');
  try { mocked.mockResolvedValueOnce(Response.json({ tours })).mockResolvedValueOnce(new Response('', { status: 404 })); await T.load(); return T; } finally { mocked.mockRestore(); }
};

describe('Van Gogh in Nuenen', () => {
  it('shows a painting at every stop, passed on by the server, and stays inside the map', async () => {
    const T = await load([tour]), t = T.tours[0];
    expect(t.stops).toHaveLength(8);
    for (const [i, s] of tour.stops.entries()) {
      expect(inBounds(s.lat, s.lon), s.n).toBe(true);
      expect(T.image(t, i)).toBe(`/city/tours/img/${tour.id}/${i}.jpg`);
      expect(t.stops[i].i![0]).toMatch(/^https:\/\/thumb\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/960px-[^/]+\.jpe?g$/);
      expect(t.stops[i].i![2]).toMatch(/Wikimedia Commons, publiek domein$/); expect(t.stops[i].i![3]).toMatch(/188[45]/);
      expect(t.stops[i].v?.dist).toBeGreaterThanOrEqual(220); expect(T.audio(t, i)).toBeNull();
    }
  });
  it('leaves out a picture that is not complete and a view the camera cannot take', async () => {
    const at = (i: unknown, v?: unknown) => ({ n: 'a', t: 'b', lat: 51.47, lon: 5.55, i, v });
    const T = await load([{ id: 'x', title: 'x', about: '', credit: 'x', stops: [at(['http://example.org/a.jpg', '', '']), at(['https://example.org/a.jpg']), at(['https://example.org/a.jpg', '', ''], { dist: 5, az: 90, tilt: 'x' })] }]);
    expect(T.tours[0].stops.map((_, i) => T.image(T.tours[0], i))).toEqual([null, null, '/city/tours/img/x/2.jpg']);
    expect(T.tours[0].stops[2].v).toEqual({ dist: undefined, az: 90, tilt: undefined });
  });
});
