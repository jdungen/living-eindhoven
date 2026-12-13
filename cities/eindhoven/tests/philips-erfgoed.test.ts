import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Tours } from '../../../web/src/live/tours.ts';
import { layerOfEntity } from '../../../web/src/live/layers.ts';
import { toLat, toLon } from '../../../shared/geo.ts';
import { inBounds, type Entity } from '../../../shared/model.ts';
import type { AdapterContext } from '../../../server/src/core/adapter.ts';
import selection from '../static/tours/tours.json' with { type: 'json' };
import heritage from '../adapters/heritage/philips-erfgoed.ts';

describe('Philips-erfgoed', () => {
  it('serves the curated pins in their dedicated opt-in layer without upstream requests', async () => {
    const setEntities = vi.fn<(pins: Entity[]) => void>();
    const json = vi.fn();
    await heritage.poll({ json, setEntities } as unknown as AdapterContext);
    expect(json).not.toHaveBeenCalled();
    const [pins] = setEntities.mock.calls[0];
    expect(pins.map((e) => e.label)).toEqual(['Lichttoren', 'De Witte Dame', 'Klokgebouw']);
    expect(pins.map((e) => e.id)).toEqual([518717, 518718, 518769].map((id) => `${heritage.id}:${id}`));
    for (const e of pins) {
      expect(layerOfEntity(e)).toMatchObject({ id: 'heritage', name: 'Philips-erfgoed', on: false });
      expect(inBounds(e.lat, e.lon)).toBe(true);
      expect(e.props.url).toMatch(/^https:\/\/monumentenregister\.cultureelerfgoed\.nl\/monumenten\/518\d{3}$/);
      expect(e.props.image).toBeUndefined();
      expect(e.expires).toBeUndefined();
    }
  });

  it('uses the same pin locations, builds the route without a bake, and removes it when stopped', async () => {
    const scene = new THREE.Scene(), tours = new Tours(scene, () => 0);
    const mocked = vi.spyOn(globalThis, 'fetch');
    try {
      mocked.mockResolvedValueOnce(Response.json(selection)).mockResolvedValueOnce(new Response('', { status: 404 }));
      expect(await tours.load()).toBe(true);
      const t = tours.tours[0];
      tours.start(t.id);
      expect(scene.children).toHaveLength(1);
      expect(tours.current?.stops).toHaveLength(3);
      for (const [i, s] of t.stops.entries()) {
        const original = selection.tours[0].stops[i];
        expect(s.n).toBe(original.n);
        expect(toLon(s.x)).toBeCloseTo(original.lon, 6);
        expect(toLat(s.z)).toBeCloseTo(original.lat, 6);
        expect(s.u).toBe(original.u);
        expect(tours.audio(t, i)).toBeNull();
        expect(tours.image(t, i)).toBeNull();
      }
      tours.start(null);
      expect(scene.children).toHaveLength(0);
    } finally { mocked.mockRestore(); }
  });

  it('ignores off-map static tours and preserves baked tours without duplicate ids', async () => {
    const tours = new Tours(new THREE.Scene(), () => 0), local = selection.tours[0];
    const baked = { ...local, stops: [{ n: 'Baked stop', x: 1, z: 2, t: 'Stop' }] };
    const bad = { ...local, id: 'bad', stops: [{ ...local.stops[0], lat: 0 }] };
    const mocked = vi.spyOn(globalThis, 'fetch');
    try {
      mocked.mockResolvedValueOnce(Response.json({ tours: [local, bad] })).mockResolvedValueOnce(Response.json({ tours: [baked, { ...baked, id: 'other' }] }));
      await tours.load();
      expect(tours.tours.map((t) => [t.id, t.stops[0].n])).toEqual([[local.id, 'Lichttoren'], ['other', 'Baked stop']]);
    } finally { mocked.mockRestore(); }
  });
});
