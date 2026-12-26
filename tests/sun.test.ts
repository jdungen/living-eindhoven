import { describe, expect, it } from 'vitest';
import { BINS, crowns, hit, lightAt, nearby, roof, skyline, type Mesh } from '../web/src/live/skyline.ts';
import { course, moment, nextDay, sunny } from '../web/src/live/sun.ts';
import { sunMoon } from '../web/src/engine/sky.ts';
import { CITY } from '../shared/city.ts';

/** a box of a building, in a tile whose middle is the scene's */
function box(x0: number, z0: number, x1: number, z1: number, top: number): Mesh {
  const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], p: number[] = [], i: number[] = [];
  for (const y of [0, top]) for (const [x, z] of c) p.push(x * 16, y * 16, z * 16, 0);
  for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; i.push(k, n, n + 4, k, n + 4, k + 4); } i.push(4, 5, 6, 4, 6, 7);
  return { cx: 0, cz: 0, p: new Int16Array(p), i: new Uint16Array(i) };
}
const at = (s: Float32Array, az: number) => s[Math.round((az / 360) * BINS) % BINS], open = { solid: new Float32Array(BINS), crowns: [] };

describe('the skyline around a spot', () => {
  it('stands as high as the wall does, and is flat elsewhere', () => {
    const s = skyline(0, 0, 0, [box(-20, -30, 20, -10, 10)]);            // a wall ten metres north, ten metres high
    expect(at(s, 0)).toBeCloseTo(45, 1); expect(at(s, 45)).toBeCloseTo(Math.atan(10 / Math.hypot(10, 10)) * 180 / Math.PI, 0); expect(at(s, 180)).toBe(0); expect(at(s, 90)).toBe(0);
  });
  it('agrees with a line of sight, whichever way one looks', () => {
    const tiles = [box(12, -40, 30, -8, 17), box(-50, 5, -9, 22, 9), box(-6, 60, 14, 80, 42)], s = skyline(0, 1, 0, tiles); let n = 0;
    for (let az = 0.25; az < 360; az += 3.5) for (let alt = 2; alt < 70; alt += 3) {
      const a = az * Math.PI / 180, e = alt * Math.PI / 180, blocked = !!hit([0, 1, 0], [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)], 500, tiles), lit = lightAt({ solid: s, crowns: [] }, 0, 1, 0, alt, az, true) === 'sun';
      const f = az * 2, h = [s[Math.floor(f) % BINS], s[Math.ceil(f) % BINS]]; if (Math.min(...h.map((q) => Math.abs(q - alt))) < 1 || Math.abs(h[0] - h[1]) > 1) continue; expect(lit, `${az} ${alt}`).toBe(!blocked); n++;
    }
    expect(n).toBeGreaterThan(1500);
  });
  it('knows a roof overhead from the open air', () => { const t = [box(0, 0, 10, 10, 8)]; expect(roof(5, 5, 1, t)).toBeCloseTo(8, 1); expect(roof(5, 5, 9, t)).toBeNull(); expect(roof(15, 5, 1, t)).toBeNull(); });
  it('keeps what stands near a place, and only that', () => { const t = [box(0, 0, 10, 10, 8), box(100, 0, 110, 10, 8)], n = nearby(-5, 5, 20, t); expect(roof(5, 5, 1, n)).toBeCloseTo(8, 1); expect(n[1].i).toHaveLength(0); });
  it('finds the wall or roof a click lands on', () => { const t = [box(-5, -5, 5, 5, 10)]; const w = hit([0, 2, 30], [0, 0, -1], 100, t)!; expect(w.t).toBeCloseTo(25, 1); expect(w.n[2]).toBeCloseTo(1); expect(hit([0, 50, 0.5], [0, -1, 0], 100, t)!.n[1]).toBeCloseTo(1); });
  it('lets the sun under a crown and through a bare one', () => {
    const v = { solid: new Float32Array(BINS), crowns: crowns(0, 0, 100, [{ cx: 0, cz: 0, t: new Int16Array([0, 0, 10 * 16, 500 + 120]) }]) };  // twelve metres high, ten metres south
    expect(lightAt(v, 0, 1, 0, 30, 180, true)).toBe('tree'); expect(lightAt(v, 0, 1, 0, 30, 180, false)).toBe('sun'); expect(lightAt(v, 0, 1, 0, 3, 180, true)).toBe('sun'); expect(lightAt(v, 0, 1, 0, 30, 90, true)).toBe('sun');
  });
});
describe('a day at a spot', () => {
  const local = (t: number) => new Date(t).toLocaleString('sv-SE', { timeZone: CITY.tz }).slice(0, 16);
  it('reads the clock of the city, on both sides of the change to summer time', () => { for (const d of ['2027-01-15', '2027-03-28', '2027-07-01', '2027-10-31']) for (const h of [9, 21.5]) expect(local(moment(d, h))).toBe(`${d} ${h === 9 ? '09:00' : '21:30'}`); expect(nextDay('2027-02-28')).toBe('2027-03-01'); });
  it('has the sun from rise to set in the open', () => { const c = course('2027-06-21', open, 0, 1, 0), l = sunny(c); expect(l).toHaveLength(1); expect(c.set - l[0].to).toBeLessThan(30 * 60e3); expect(c.set).toBeGreaterThan(l[0].to); });
  it('loses it when the sun goes behind the wall in the west', () => {
    const v = { solid: skyline(0, 1, 0, [box(-30, -200, -10, 200, 11)]), crowns: [] }, l = sunny(course('2027-06-21', v, 0, 1, 0)); expect(l).toHaveLength(1);
    const { alt, az } = sunMoon(l[0].to).sun; expect(Math.tan(alt * Math.PI / 180)).toBeCloseTo(Math.sin((az - 180) * Math.PI / 180), 1);      // ten metres up, ten metres off, seen aslant
  });
  it('leaves out a flash of sun and a chimney', () => { const s = new Float32Array(BINS); s.fill(80); s[360] = s[361] = 0; expect(sunny(course('2027-06-21', { solid: s, crowns: [] }, 0, 1, 0))).toHaveLength(0); });
});
