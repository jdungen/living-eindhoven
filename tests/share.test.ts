import { describe, expect, it } from 'vitest';
import { decodeLink, encodeLink, shareable } from '../web/src/ui/share.ts';

const pose = { x: 1200.4, z: -340.6, dist: 2600, az: -30, tilt: 45 };

describe('shared link', () => {
  it('keeps old camera-only links working', () => {
    expect(decodeLink('#1200,-341,2600,330,45')).toEqual({ pose: { x: 1200, z: -341, dist: 2600, az: 330, tilt: 45 }, sel: null, layers: [], extra: {} });
    expect(encodeLink(pose, null)).toBe('1200,-341,2600,330,45');
  });
  it('carries an event and its layer', () => {
    const h = encodeLink(pose, { t: 'event', id: 'ndw:situation/NLRWS_123#a&b' }, ['roads']);
    expect(h).toBe('1200,-341,2600,330,45&v=ndw%3Asituation%2FNLRWS_123%23a%26b&l=roads');
    expect(decodeLink('#' + h)).toEqual({ pose: { x: 1200, z: -341, dist: 2600, az: 330, tilt: 45 }, sel: { t: 'event', id: 'ndw:situation/NLRWS_123#a&b' }, layers: ['roads'], extra: {} });
  });
  it('round-trips entities, places and buildings', () => {
    for (const sel of [{ t: 'entity', id: 'bus:hermes/400' }, { t: 'obs', id: 'o1' }, { t: 'place', name: 'Stratumseind', kind: 'Street', x: 10, z: -20 }, { t: 'building', id: 'w123', name: 'Evoluon', x: 5, z: 6, base: 20, top: 48 }, { t: 'building', name: '', x: 5, z: 6, base: 0, top: 9 }] as const)
      expect(decodeLink(encodeLink(pose, sel)).sel).toEqual(sel);
  });
  it('drops duplicate and odd layer ids', () => {
    expect(decodeLink(encodeLink(pose, null, ['roads', 'roads', 'radar', 'x y'])).layers).toEqual(['roads', 'radar']);
    expect(decodeLink('#1,2,3,4,5&l=roads,<script>').layers).toEqual(['roads']);
  });
  it('leaves out what cannot travel', () => {
    expect(shareable({ t: 'place', name: 'Stop', kind: 'Tour', x: 0, z: 0, text: 'long telling' })).toBeNull();
    expect(shareable({ t: 'building', name: 'Plan', x: 0, z: 0, top: 1, base: 0, kick: 'Approved, not yet built' })).toBeNull();
    expect(shareable({ t: 'event', id: 'e' })).toEqual({ t: 'event', id: 'e' });
  });
});
