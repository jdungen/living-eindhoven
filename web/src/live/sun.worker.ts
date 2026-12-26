/** Reads the city's tiles around a spot and says what stands between it and the sun. One spot at a time, off the main thread. */
import { decodeTile } from '../engine/codec.ts';
import { crowns, hit, nearby, roof, skyline, SEAT, type Crown, type Mesh } from './skyline.ts';

/** full models this close, simplified ones up to where a tower's shadow still counts; trees only close by */
const NEAR = 350, FAR = 1500, TREES = 130, KEEP = 40;
export type Ask =
  | { q: 'setup'; version: string; have: Record<'b' | 'm' | 't', string[]> }
  /** where a line of sight ends: on the ground at `ground`, on a roof, or in front of a wall */
  | { q: 'aim'; o: [number, number, number]; d: [number, number, number]; ground: [number, number, number] }
  /** a place known only as a point, often inside its building: step towards the street until out of doors */
  | { q: 'out'; x: number; y: number; z: number; to: [number, number] | null }
  | { q: 'look'; x: number; y: number; z: number };
export type Spot = { x: number; z: number; /** height of a roof, null on the ground */ roof: number | null };
export type Seen = { solid: Float32Array; crowns: Crown[] };

let version = '', have: Record<string, Set<string>> = {}; const cache = new Map<string, Promise<any>>();
function tile(kind: 'b' | 'm' | 't', tx: number, ty: number): Promise<any> | null {
  const k = `${tx}_${ty}`, key = kind + k; if (!have[kind]?.has(k)) return null; let c = cache.get(key);
  if (c) cache.delete(key); else { c = fetch(new URL(`/city/${kind}/${k}.bin?v=${version}`, self.location.origin)).then(async (r) => { if (!r.ok) throw new Error('tile ' + r.status); const { s } = decodeTile(await r.arrayBuffer()), at = { cx: tx * 1000 + 500, cz: -(ty * 1000 + 500) }; return kind === 't' ? { ...at, t: s.t ?? new Int16Array(0) } : { ...at, p: s.p, i: s.i }; }); c.catch(() => cache.delete(key)); }
  cache.set(key, c); if (cache.size > KEEP) cache.delete(cache.keys().next().value!); return c;
}
/** Tiles of 1 km that come within `r` metres of a point, nearest kind first. */
async function around(x: number, z: number, r: number, kind: (d: number) => 'b' | 'm' | 't'): Promise<any[]> {
  const l: Promise<any>[] = [], n = -z; for (let ty = Math.floor((n - r) / 1000); ty <= Math.floor((n + r) / 1000); ty++) for (let tx = Math.floor((x - r) / 1000); tx <= Math.floor((x + r) / 1000); tx++) {
    const dx = Math.max(tx * 1000 - x, 0, x - tx * 1000 - 1000), dn = Math.max(ty * 1000 - n, 0, n - ty * 1000 - 1000), d = Math.hypot(dx, dn); if (d > r) continue;
    const k = kind(d), p = tile(k, tx, ty) ?? (k === 'b' ? tile('m', tx, ty) : null); if (p) l.push(p);
  }
  return Promise.all(l);
}
const answer: { [K in Ask['q']]: (a: Extract<Ask, { q: K }>) => Promise<unknown> } = {
  async setup(a) { version = a.version; have = Object.fromEntries(Object.entries(a.have).map(([k, l]) => [k, new Set(l)])); return true; },
  async aim({ o, d, ground: g }): Promise<Spot> {
    // the sight line comes down through the last few hundred metres before the ground it is aimed at
    const far = Math.hypot(g[0] - o[0], g[1] - o[1], g[2] - o[2]), back = Math.min(far, 260 / Math.max(0.05, -d[1])), s = far - back, from: [number, number, number] = [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s];
    const tiles = [...new Set([...(await around(g[0], g[2], 30, () => 'b')), ...(await around(from[0], from[2], 30, () => 'b')), ...(await around((g[0] + from[0]) / 2, (g[2] + from[2]) / 2, 30, () => 'b'))])] as Mesh[], h = hit(from, d, back, tiles);
    if (!h) return { x: g[0], z: g[2], roof: null }; const x = from[0] + d[0] * h.t, y = from[1] + d[1] * h.t, z = from[2] + d[2] * h.t;
    if (h.n[1] > 0.5) return { x, z, roof: y }; const l = Math.hypot(h.n[0], h.n[2]) || 1; return { x: x + (h.n[0] / l) * 1.5, z: z + (h.n[2] / l) * 1.5, roof: null };
  },
  async out({ x, y, z, to }): Promise<Spot> {
    const tiles = nearby(x, z, 45, await around(x, z, 60, () => 'b')), inside = (px: number, pz: number) => roof(px, pz, y + 1.5, tiles) != null; if (!inside(x, z)) return { x, z, roof: null };
    const ways = to ? [Math.atan2(to[1] - z, to[0] - x)] : []; for (let k = 0; k < 16; k++) ways.push((k * Math.PI) / 8);
    // the way to the street first; else the shortest way out
    let best: [number, number, number] | null = null;
    for (const [n, w] of ways.entries()) { const c = Math.cos(w), s = Math.sin(w); for (let r = 1; r <= 40 && (!best || r < best[2]); r++) if (!inside(x + c * r, z + s * r)) { best = [x + c * (r + 2), z + s * (r + 2), r]; break; } if (best && n === 0 && to) break; }
    return best ? { x: best[0], z: best[1], roof: null } : { x, z, roof: roof(x, z, y + 1.5, tiles) };
  },
  async look({ x, y, z }): Promise<Seen> {
    const [b, t] = await Promise.all([around(x, z, FAR, (d) => (d < NEAR ? 'b' : 'm')), around(x, z, TREES, () => 't')]);
    return { solid: skyline(x, y + SEAT, z, b), crowns: crowns(x, z, TREES, t).filter((c) => c[1] + c[4] > y + SEAT) };
  },
};
let line = Promise.resolve();
onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => { const { id, ask } = e.data; line = line.then(async () => { try { postMessage({ id, ok: await (answer[ask.q] as (a: Ask) => Promise<unknown>)(ask) }); } catch (err) { postMessage({ id, error: String(err) }); } }); };
