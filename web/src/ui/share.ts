/** The shareable link: where the camera is, and what the visitor has pointed at.
 *
 *  #x,z,dist,az,tilt                          the camera, as it always was
 *  #x,z,dist,az,tilt&v=<event id>&l=roads     plus an event (a road closure, a concert) and the layers it needs
 *
 *  After the camera: e= an entity (a bus, a station), v= an event, o= an observation, p= a place with k= its kind
 *  and at= its x,z, b= a building with n= its name, at= and h= base,top. l= lists the layers to switch on.
 *  Old links, with only the camera, still open as before. Pure, so the tests can reach it. */

export interface Pose { x: number; z: number; dist: number; az: number; tilt: number }
export type Shared =
  | { t: 'entity'; id: string }
  | { t: 'event'; id: string }
  | { t: 'obs'; id: string }
  | { t: 'place'; name: string; kind: string; x: number; z: number }
  | { t: 'building'; id?: string; name: string; x: number; z: number; top: number; base: number };
export interface Link { pose: Pose | null; sel: Shared | null; layers: string[] }

const r0 = (n: number) => n.toFixed(0);
export function poseHash(p: Pose) { return `${r0(p.x)},${r0(p.z)},${r0(p.dist)},${r0(((p.az % 360) + 360) % 360)},${r0(p.tilt)}`; }

/** The hash for a camera, a selection and the layers it needs; without the leading #. */
export function encodeLink(pose: Pose, sel: Shared | null | undefined, layers: string[] = []): string {
  const q = new URLSearchParams();
  if (sel) {
    if (sel.t === 'entity') q.set('e', sel.id);
    else if (sel.t === 'event') q.set('v', sel.id);
    else if (sel.t === 'obs') q.set('o', sel.id);
    else if (sel.t === 'place') { q.set('p', sel.name); if (sel.kind) q.set('k', sel.kind); q.set('at', `${r0(sel.x)},${r0(sel.z)}`); }
    else { q.set('b', sel.id ?? ''); q.set('n', sel.name); q.set('at', `${r0(sel.x)},${r0(sel.z)}`); q.set('h', `${r0(sel.base)},${r0(sel.top)}`); }
  }
  const l = [...new Set(layers.filter((x) => /^[\w-]+$/.test(x)))];
  if (l.length) q.set('l', l.join(','));
  const s = q.toString().replace(/%2C/g, ',');
  return poseHash(pose) + (s ? '&' + s : '');
}

const nums = (s: string | null, n: number) => { if (!s) return null; const a = s.split(',').map(Number); return a.length === n && a.every(Number.isFinite) ? a : null; };

/** Reads a location.hash (with or without its #). Anything it does not understand is left out. */
export function decodeLink(hash: string): Link {
  const s = hash.replace(/^#/, ''), m = /^([-\d.]+),([-\d.]+),([\d.]+),([-\d.]+),([\d.]+)/.exec(s);
  const pose = m ? { x: +m[1], z: +m[2], dist: +m[3], az: +m[4], tilt: +m[5] } : null;
  const amp = s.indexOf('&'), q = new URLSearchParams(amp < 0 ? '' : s.slice(amp + 1));
  let sel: Shared | null = null; const at = nums(q.get('at'), 2);
  if (q.get('e')) sel = { t: 'entity', id: q.get('e')! };
  else if (q.get('v')) sel = { t: 'event', id: q.get('v')! };
  else if (q.get('o')) sel = { t: 'obs', id: q.get('o')! };
  else if (q.get('p') && at) sel = { t: 'place', name: q.get('p')!, kind: q.get('k') ?? '', x: at[0], z: at[1] };
  else if (q.has('b') && at) { const hb = nums(q.get('h'), 2) ?? [0, 0]; sel = { t: 'building', ...(q.get('b') ? { id: q.get('b')! } : {}), name: q.get('n') ?? '', x: at[0], z: at[1], base: hb[0], top: hb[1] }; }
  const layers = (q.get('l') ?? '').split(',').filter((x) => /^[\w-]+$/.test(x));
  return { pose, sel, layers };
}

/** What of a selection can travel in a link: a tour stop's telling and a planned building's record stay home. */
export function shareable(s: any): Shared | null {
  if (!s) return null;
  if (s.t === 'entity' || s.t === 'event' || s.t === 'obs') return { t: s.t, id: s.id };
  if (s.t === 'place') return s.text ? null : { t: 'place', name: s.name, kind: s.kind, x: s.x, z: s.z };
  if (s.t === 'building') return s.kick || s.prov ? null : { t: 'building', id: s.id, name: s.name, x: s.x, z: s.z, top: s.top, base: s.base };
  return null;
}
