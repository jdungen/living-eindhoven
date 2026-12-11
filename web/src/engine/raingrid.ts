import * as THREE from 'three';
import { U } from './env.ts';
import { toX, toZ } from '../../../shared/geo.ts';

/** The radar rain grid a city's feed sends (env "rain-grid"): bytes of mm/h ×10, 255 where the radar had no data. */
interface Grid { bounds: { west: number; south: number; east: number; north: number }; w: number; h: number; data: string; maxMmH?: number }

/** Colours of a rain radar, light to heavy (mm/h). */
const STOPS: [number, [number, number, number, number]][] = [[0.1, [150, 200, 255, 120]], [1, [60, 140, 240, 190]], [3, [30, 90, 220, 215]], [8, [250, 210, 40, 230]], [15, [240, 80, 40, 240]], [25, [190, 30, 150, 250]]];

/**
 * Rain per place for the scene. Uploads the grid as a texture the shaders read (drops fall only where it rains, clouds
 * close over the rain), keeps the bytes for questions from the CPU side, and paints a coloured drape for the radar layer.
 */
export class RainGrid {
  private src: unknown; private g?: Grid; private bytes?: Uint8Array; private tex?: THREE.DataTexture;
  drape?: { tex: THREE.CanvasTexture; x0: number; x1: number; z0: number; z1: number };
  wet = false;

  /** Take the current reading (or none); returns this while a grid is in use. */
  use(v: unknown, _now: number): this | undefined {
    if (v !== this.src) { this.src = v; this.load(v as Grid | undefined); }
    U.uRainOn.value = this.g ? 1 : 0;
    return this.g ? this : undefined;
  }
  private load(g: Grid | undefined) {
    this.tex?.dispose(); this.drape?.tex.dispose(); this.tex = undefined; this.drape = undefined; this.g = undefined; this.bytes = undefined; this.wet = false;
    if (!g?.data || !g.w || !g.h || !g.bounds) { U.uRainTex.value = null; return; }
    const raw = Uint8Array.from(atob(g.data), (c) => c.charCodeAt(0)); if (raw.length !== g.w * g.h) return;
    const b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw[i] === 255 ? 0 : raw[i];
    this.g = g; this.bytes = b; this.wet = b.some((v) => v >= 1);
    this.tex = new THREE.DataTexture(b, g.w, g.h, THREE.RedFormat, THREE.UnsignedByteType); this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter; this.tex.needsUpdate = true;
    const x0 = toX(g.bounds.west), x1 = toX(g.bounds.east), z0 = toZ(g.bounds.north), z1 = toZ(g.bounds.south);
    U.uRainTex.value = this.tex; U.uRainBox.value.set(x0, z0, x1, z1);
    // the drape: one pixel per cell, coloured like a rain radar
    const c = document.createElement('canvas'); c.width = g.w; c.height = g.h; const cx = c.getContext('2d'); if (!cx) return;
    const img = cx.createImageData(g.w, g.h);
    for (let i = 0; i < b.length; i++) { const mm = b[i] / 10; if (mm < 0.1) continue; let k = 0; while (k + 1 < STOPS.length && mm >= STOPS[k + 1][0]) k++; img.data.set(STOPS[k][1], i * 4); }
    cx.putImageData(img, 0, 0); const tex = new THREE.CanvasTexture(c); tex.magFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace;
    this.drape = { tex, x0, x1, z0, z1 };
  }
  /** mm/h at a place, or undefined outside the grid. */
  at(lon: number, lat: number): number | undefined {
    const g = this.g, b = this.bytes; if (!g || !b) return undefined; const B = g.bounds;
    if (lon < B.west || lon > B.east || lat < B.south || lat > B.north) return undefined;
    const i = Math.min(g.w - 1, Math.floor(((lon - B.west) / (B.east - B.west)) * g.w)), j = Math.min(g.h - 1, Math.floor(((B.north - lat) / (B.north - B.south)) * g.h));
    return b[j * g.w + i] / 10;
  }
}
