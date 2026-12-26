import { describe, expect, it } from 'vitest';
import file from '../static/terraces/terraces.json' with { type: 'json' };
import { CITY } from '../../../shared/city.ts';
import { toX, toZ } from '../../../shared/geo.ts';

describe('the list of terraces', () => {
  it('lies inside the city, with a street close to each place known only as a point', () => {
    const b = CITY.bounds; expect(file.terraces.length).toBeGreaterThan(250); expect(file.credit).toContain('OpenStreetMap');
    for (const [name, exact, x, z, sx, sz] of file.terraces as [string, number, number, number, number?, number?][]) {
      expect(x > toX(b.west) && x < toX(b.east) && z > toZ(b.north) && z < toZ(b.south), name).toBe(true); if (!exact) expect(name).not.toBe('');
      if (sx != null) expect(Math.hypot(sx - x, sz! - z), name).toBeLessThan(46);
    }
  });
});
