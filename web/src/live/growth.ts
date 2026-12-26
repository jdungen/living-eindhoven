import * as THREE from 'three';

/**
 * The ground that was built up in a year, tinted under the buildings that stood then: what a city shows for the years before
 * it has a map or a photograph to lay down. A city ships /past/growth.json: areas with the first year they were built up on a
 * map, the last (0 when they still are) and their rings, in whole scene metres, each point given from the one before it.
 */
type Area = [from: number, to: number, ...rings: number[][]];
interface File { credit: string; box: [number, number, number, number]; areas: Area[] }
const SIZE = 3072, SEG = 128;

export class Growth {
  credit = ''; /** the maps' own years, oldest first */ steps: number[] = []; /** the step on the ground now */ step: number | null = null;
  private data: File | null = null; private mesh: THREE.Mesh | null = null; private tex: THREE.CanvasTexture | null = null;
  constructor(private scene: THREE.Scene, private height: (x: number, z: number) => number) {}

  async load(url = '/past/growth.json') {
    try { const r = await fetch(url, { priority: 'low' }); if (r.ok) this.set((await r.json()) as File); } catch { /* a city without it */ }
    return !!this.data;
  }
  set(d: File) { this.data = d; this.credit = d.credit; this.steps = [...new Set(d.areas.map((a) => a[0]))].sort((a, b) => a - b); }
  /** The latest map from this year or before. */
  stepOf(year: number) { return this.steps.filter((s) => s <= year).pop() ?? null; }
  /** The years a step stands for: from its map up to the next one. */
  span(step: number): [number, number | null] { const i = this.steps.indexOf(step); return [step, this.steps[i + 1] ? this.steps[i + 1] - 1 : null]; }
  /** What is built up at a step, each area with whether it is new on that map. */
  areas(step: number) { return (this.data?.areas ?? []).filter((a) => a[0] <= step && (!a[1] || a[1] >= step)).map((a) => ({ fresh: a[0] === step, rings: a.slice(2) as number[][] })); }

  /** Show a year, or nothing with null. Drawing is only done when the year falls on another map. */
  show(year: number | null) {
    const s = year == null || !this.data ? null : this.stepOf(year); if (s === this.step) return; this.step = s;
    if (s == null) { if (this.mesh) this.mesh.visible = false; return; }
    const [x0, z0, x1, z1] = this.data!.box, w = x1 - x0, d = z1 - z0, k = SIZE / Math.max(w, d);
    if (!this.mesh) this.build(x0, z0, w, d, Math.round(w * k), Math.round(d * k));
    const c = this.tex!.image as HTMLCanvasElement, g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height);
    for (const a of this.areas(s)) {
      g.beginPath();
      for (const r of a.rings) { let x = 0, z = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; z += r[i + 1]; if (i) g.lineTo((x - x0) * k, (z - z0) * k); else g.moveTo((x - x0) * k, (z - z0) * k); } g.closePath(); }
      g.fillStyle = a.fresh ? 'rgba(226,150,74,.78)' : 'rgba(150,92,66,.62)'; g.fill('evenodd');
    }
    this.tex!.needsUpdate = true; this.mesh!.visible = true;
  }
  private build(x0: number, z0: number, w: number, d: number, cw: number, ch: number) {
    const P: number[] = [], U: number[] = [], I: number[] = [], n = SEG + 1;
    for (let j = 0; j <= SEG; j++) for (let i = 0; i <= SEG; i++) { const x = x0 + (w * i) / SEG, z = z0 + (d * j) / SEG; P.push(x, this.height(x, z) + 0.6, z); U.push(i / SEG, 1 - j / SEG); }
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n + i; I.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    const c = document.createElement('canvas'); c.width = cw; c.height = ch; this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // over the ground and under everything standing on it, as the maps of the past are (pastmaps.ts)
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 })); this.mesh.renderOrder = 1; this.scene.add(this.mesh);
  }
}
