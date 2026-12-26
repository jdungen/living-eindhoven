import * as THREE from 'three';
import { toX, toZ } from '../../../shared/geo.ts';
import { inBounds } from '../../../shared/model.ts';

/**
 * Guided tours: baked /city/tours/tours.json in scene coordinates, or city-static /tours/tours.json using WGS84
 * lat/lon so a short textual tour ships without rebaking tiles. Optional baked recordings and pictures stay with
 * their maker and reach the page via /city/tours/audio and /city/tours/img. A city-static tour may name pictures
 * the same way, and say how the camera looks at a stop.
 */
export interface TourStop { /** name */ n: string; x: number; z: number; /** what to know */ t: string; /** the way to the next stop */ d?: string | null; /** has narration */ a?: string | null; /** more to read */ u?: string | null; /** picture: address, description, credit, and words to put under it */ i?: [string, string, string, string?] | null; /** how the camera looks at it, where the usual view does not suit */ v?: StopView | null }
export interface StopView { dist?: number; az?: number; tilt?: number }
export interface Tour { id: string; title: string; about: string; minutes?: number[] | null; credit: string; stops: TourStop[] }
type LocalStop = Pick<TourStop, 'n' | 't' | 'd' | 'u' | 'i' | 'v'> & { lat: number; lon: number };
type LocalTour = Omit<Tour, 'stops'> & { stops: LocalStop[] };

async function readTours<T>(path: string): Promise<T[]> {
  try {
    const r = await fetch(path, { priority: 'low' });
    if (r.ok) {
      const d = await r.json() as { tours?: T[] } | null;
      if (Array.isArray(d?.tours)) return d.tours;
    }
  } catch { /* a city can have neither kind of tour */ }
  return [];
}

/** A picture is asked for through the server, which has the same list; here it only has to be complete. */
const picture = (i: LocalStop['i']): TourStop['i'] => (Array.isArray(i) && i.length >= 3 && i.every((q) => typeof q === 'string') && /^https:\/\//.test(i[0]) ? i : null);
const within = (n: unknown, a: number, b: number) => (typeof n === 'number' && n >= a && n <= b ? n : undefined);
const stopView = (v: LocalStop['v']): StopView | null => (v ? { dist: within(v.dist, 220, 5000), az: within(v.az, 0, 360), tilt: within(v.tilt, 12, 89) } : null);

function locateTour(t: LocalTour): Tour | null {
  if (!t || !/^[a-z0-9-]{1,60}$/.test(t.id) || typeof t.title !== 'string' || typeof t.credit !== 'string' || !Array.isArray(t.stops) || !t.stops.length) return null;
  const stops: TourStop[] = [];
  for (const s of t.stops) {
    if (!s || typeof s.n !== 'string' || typeof s.t !== 'string' || !inBounds(s.lat, s.lon)) return null;
    stops.push({ n: s.n, x: toX(s.lon), z: toZ(s.lat), t: s.t, d: typeof s.d === 'string' ? s.d : null, u: typeof s.u === 'string' ? s.u : null, i: picture(s.i), v: stopView(s.v) });
  }
  return { id: t.id, title: t.title, about: t.about, credit: t.credit, stops };
}

export class Tours {
  tours: Tour[] = []; current: Tour | null = null; at = 0; private line: THREE.Object3D | null = null;
  constructor(private scene: THREE.Scene, private height: (x: number, z: number) => number) {}

  async load() {
    const [bundled, baked] = await Promise.all([readTours<LocalTour>('/tours/tours.json'), readTours<Tour>('/city/tours/tours.json')]);
    const combined = new Map<string, Tour>();
    for (const t of bundled.map(locateTour)) if (t) combined.set(t.id, t);
    for (const t of baked) if (t?.stops?.length && !combined.has(t.id)) combined.set(t.id, t);
    this.tours = [...combined.values()];
    return this.tours.length > 0;
  }
  audio(t: Tour, i: number) { return t.stops[i]?.a ? `/city/tours/audio/${t.id}/${i}.mp3` : null; }
  image(t: Tour, i: number) { return t.stops[i]?.i ? `/city/tours/img/${t.id}/${i}.jpg` : null; }

  /** Begin a tour, or end the one running with null. */
  start(id: string | null) {
    if (this.line) { this.scene.remove(this.line); this.line.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose?.(); }); this.line = null; }
    this.current = this.tours.find((t) => t.id === id) ?? null; this.at = 0; const t = this.current; if (!t) return;
    // the route, stop to stop as the crow flies, cut every 30 m to follow the ground, and a dot at each stop
    const P: number[] = [], Q: number[] = [], s = t.stops;
    for (let i = 0; i + 1 < s.length; i++) { const k = Math.max(1, Math.ceil(Math.hypot(s[i + 1].x - s[i].x, s[i + 1].z - s[i].z) / 30)); for (let j = 0; j < k; j++) for (const f of [j / k, (j + 1) / k]) { const x = s[i].x + (s[i + 1].x - s[i].x) * f, z = s[i].z + (s[i + 1].z - s[i].z) * f; P.push(x, this.height(x, z) + 3, z); } }
    for (const q of s) Q.push(q.x, this.height(q.x, q.z) + 4, q.z);
    const g = new THREE.Group(), col = new THREE.Color('#f0c36a');
    const l = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthTest: false })); l.renderOrder = 46; l.frustumCulled = false;
    const d = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Q, 3)), new THREE.PointsMaterial({ color: col, size: 9, sizeAttenuation: false, transparent: true, opacity: 1, depthTest: false })); d.renderOrder = 47; d.frustumCulled = false;
    g.add(l, d); this.line = g; this.scene.add(g);
  }
}
