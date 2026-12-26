/**
 * How long a spot has the sun on a day. From the spot, the measured buildings around it are drawn once as a skyline: for every
 * half degree of the compass, how high the highest edge stands. Any minute of any day is then one comparison with where the
 * sun is (sun.ts), so another date costs nothing. Trees are kept apart: the sun also shines under a crown, and a bare tree hardly
 * shades. Pure arithmetic, no drawing: the worker beside it (sun.worker.ts) reads the city's tiles, the tests make their own.
 * Scene metres: x east, z south, y up. Angles in degrees, the compass from north through east.
 */
export const BINS = 720;
const R = Math.PI / 180, BIN = (2 * Math.PI) / BINS;
/** the eye of someone sitting down */
export const SEAT = 1.1;
/** below this the sun is in the haze and behind whatever stands beyond the buildings looked at */
export const LOW = 1.5;
/** a tile's own numbers: sixteenths of a metre around its middle (positions four to a vertex, y up) */
export interface Mesh { cx: number; cz: number; p: Int16Array; i: Uint16Array | Uint32Array }
/** a crown as an ellipsoid: middle, half its width, half its height, and whether it keeps its leaves */
export type Crown = [x: number, y: number, z: number, r: number, h: number, evergreen: number];
export interface View { solid: Float32Array; crowns: Crown[] }

const wrap = (a: number) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const FLAT = Math.tan((LOW - 0.3) * R);
/** Raise the skyline by one edge, given from the eye. */
function edge(s: Float32Array, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const da = Math.hypot(ax, az), db = Math.hypot(bx, bz); if (Math.max(ay, by) <= Math.min(da, db) * FLAT * 0.5) return;
  const a = Math.atan2(ax, -az), d = wrap(Math.atan2(bx, -bz) - a), put = (bin: number, t: number) => { const k = ((bin % BINS) + BINS) % BINS; if (t > s[k]) s[k] = t; };
  if (da > 0.01) put(Math.round(a / BIN), ay / da); if (db > 0.01) put(Math.round((a + d) / BIN), by / db);
  const lo = Math.ceil(Math.min(a, a + d) / BIN), hi = Math.floor(Math.max(a, a + d) / BIN), ex = bx - ax, ez = bz - az;
  for (let k = lo; k <= hi; k++) {
    const ux = Math.sin(k * BIN), uz = -Math.cos(k * BIN), q = ex * uz - ez * ux; if (Math.abs(q) < 1e-9) continue;
    const t = Math.min(1, Math.max(0, -(ax * uz - az * ux) / q)), dist = Math.hypot(ax + ex * t, az + ez * t); if (dist > 0.01) put(k, (ay + (by - ay) * t) / dist);
  }
}
/** The skyline of the buildings from a point, as heights in degrees. */
export function skyline(x: number, y: number, z: number, tiles: Mesh[]): Float32Array {
  const s = new Float32Array(BINS);
  for (const { cx, cz, p, i } of tiles) {
    const ox = cx - x, oz = cz - z, v = (k: number, c: number) => p[k * 4 + c] / 16;
    for (let n = 0; n + 2 < i.length; n += 3) {
      const a = i[n], b = i[n + 1], c = i[n + 2], ay = v(a, 1) - y, by = v(b, 1) - y, cy = v(c, 1) - y; if (ay <= 0 && by <= 0 && cy <= 0) continue;
      const ax = v(a, 0) + ox, az = v(a, 2) + oz; if (Math.max(ay, by, cy) < (Math.hypot(ax, az) - 60) * FLAT) continue;
      const bx = v(b, 0) + ox, bz = v(b, 2) + oz, qx = v(c, 0) + ox, qz = v(c, 2) + oz;
      edge(s, ax, ay, az, bx, by, bz); edge(s, bx, by, bz, qx, cy, qz); edge(s, qx, cy, qz, ax, ay, az);
    }
  }
  for (let k = 0; k < BINS; k++) s[k] = Math.atan(s[k]) / R; return s;
}
/** Only the triangles that come within `r` metres of a point: for asking many questions about one place. */
export function nearby(x: number, z: number, r: number, tiles: Mesh[]): Mesh[] {
  return tiles.map(({ cx, cz, p, i }) => {
    const x0 = (x - r - cx) * 16, x1 = (x + r - cx) * 16, z0 = (z - r - cz) * 16, z1 = (z + r - cz) * 16, l: number[] = [];
    for (let n = 0; n + 2 < i.length; n += 3) { const a = i[n] * 4, b = i[n + 1] * 4, c = i[n + 2] * 4; if (Math.max(p[a], p[b], p[c]) >= x0 && Math.min(p[a], p[b], p[c]) <= x1 && Math.max(p[a + 2], p[b + 2], p[c + 2]) >= z0 && Math.min(p[a + 2], p[b + 2], p[c + 2]) <= z1) l.push(i[n], i[n + 1], i[n + 2]); }
    return { cx, cz, p, i: new Uint32Array(l) };
  });
}
/** The height of the roof over a point, or null in the open. */
export function roof(x: number, z: number, above: number, tiles: Mesh[]): number | null {
  let top: number | null = null;
  for (const { cx, cz, p, i } of tiles) {
    const px = (x - cx) * 16, pz = (z - cz) * 16; if (Math.abs(px) > 12000 || Math.abs(pz) > 12000) continue;
    for (let n = 0; n + 2 < i.length; n += 3) {
      const a = i[n] * 4, b = i[n + 1] * 4, c = i[n + 2] * 4, ax = p[a] - px, bx = p[b] - px, qx = p[c] - px; if ((ax > 0 && bx > 0 && qx > 0) || (ax < 0 && bx < 0 && qx < 0)) continue;
      const az = p[a + 2] - pz, bz = p[b + 2] - pz, qz = p[c + 2] - pz; if ((az > 0 && bz > 0 && qz > 0) || (az < 0 && bz < 0 && qz < 0)) continue;
      const u = bx * qz - qx * bz, v = qx * az - ax * qz, w = ax * bz - bx * az, d = u + v + w; if (Math.abs(d) < 1e-6 || Math.min(u / d, v / d, w / d) < 0) continue;
      const h = (u * p[a + 1] + v * p[b + 1] + w * p[c + 1]) / d / 16; if (h > above && (top == null || h > top)) top = h;
    }
  }
  return top;
}
/** Where a line of sight first meets a building: the distance along it, and which way that face looks. */
export function hit(o: [number, number, number], d: [number, number, number], far: number, tiles: Mesh[]): { t: number; n: [number, number, number] } | null {
  let best = far, n: [number, number, number] | null = null;
  for (const { cx, cz, p, i } of tiles) {
    const ox = (o[0] - cx) * 16, oy = o[1] * 16, oz = (o[2] - cz) * 16;
    for (let k = 0; k + 2 < i.length; k += 3) {
      const a = i[k] * 4, b = i[k + 1] * 4, c = i[k + 2] * 4, e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const hx = d[1] * e2[2] - d[2] * e2[1], hy = d[2] * e2[0] - d[0] * e2[2], hz = d[0] * e2[1] - d[1] * e2[0], det = e1[0] * hx + e1[1] * hy + e1[2] * hz; if (Math.abs(det) < 1e-9) continue;
      const sx = ox - p[a], sy = oy - p[a + 1], sz = oz - p[a + 2], u = (sx * hx + sy * hy + sz * hz) / det; if (u < 0 || u > 1) continue;
      const qx = sy * e1[2] - sz * e1[1], qy = sz * e1[0] - sx * e1[2], qz = sx * e1[1] - sy * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
      const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det / 16; if (t <= 0.01 || t >= best) continue; best = t;
      const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0], l = Math.hypot(nx, ny, nz) || 1, f = nx * d[0] + ny * d[1] + nz * d[2] > 0 ? -1 / l : 1 / l; n = [nx * f, ny * f, nz * f];
    }
  }
  return n ? { t: best, n } : null;
}
/** The crowns near a point, from a tile's trees (see engine/trees.ts for what the fourth number says). */
export function crowns(x: number, z: number, reach: number, tiles: { cx: number; cz: number; t: Int16Array }[]): Crown[] {
  const out: Crown[] = [];
  for (const { cx, cz, t } of tiles) for (let k = 0; k + 3 < t.length; k += 4) {
    const tx = cx + t[k] / 16, tz = cz + t[k + 2] / 16; if (Math.hypot(tx - x, tz - z) > reach) continue; let w = t[k + 3]; const con = w >= 1000; w -= con ? 1000 : w >= 500 ? 500 : 0;
    const H = w / 10; out.push([tx, t[k + 1] / 16 + H * 0.58, tz, Math.min(H * 0.37, 6.4) * (con ? 0.6 : 1), H * 0.42, con ? 1 : 0]);
  }
  return out;
}

export type Light = 'sun' | 'tree' | 'shade';
/** What a spot has with the sun at this height and direction. */
export function lightAt(v: View, x: number, y: number, z: number, alt: number, az: number, leaf: boolean): Light {
  if (alt < LOW) return 'shade'; const f = (((az % 360) + 360) % 360) / (360 / BINS), k = Math.floor(f), a = v.solid[k % BINS], b = v.solid[(k + 1) % BINS]; if (a + (b - a) * (f - k) >= alt) return 'shade';
  const dx = Math.cos(alt * R) * Math.sin(az * R), dy = Math.sin(alt * R), dz = -Math.cos(alt * R) * Math.cos(az * R);
  for (const [cx, cy, cz, r, h, green] of v.crowns) {
    if (!leaf && !green) continue; const ox = (x - cx) / r, oy = (y - cy) / h, oz = (z - cz) / r, ex = dx / r, ey = dy / h, ez = dz / r;
    const A = ex * ex + ey * ey + ez * ez, B = ox * ex + oy * ey + oz * ez, C = ox * ox + oy * oy + oz * oz - 1; if (C < 0 || (B < 0 && B * B - A * C > 0)) return 'tree';
  }
  return 'sun';
}
