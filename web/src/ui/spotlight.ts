import * as THREE from 'three';
import type { Engine } from '../engine/engine.ts';

/** Where a layer's things are, for a few seconds: a pulsing ring over each, drawn over the city in the page and
 *  following the camera. When none of them is in view, the camera first moves out to take them in. */
export class Spotlight {
  readonly el = Object.assign(document.createElement('div'), { className: 'spot' });
  private pts: { x: number; z: number; y: number; i: HTMLElement }[] = []; private until = 0; private v = new THREE.Vector3();
  static readonly MAX = 400; static readonly MS = 6000;
  constructor(private en: Engine) { this.el.setAttribute('aria-hidden', 'true'); en.onFrame.push(() => this.frame()); }

  /** Rings over these places (metres x and z, and height above ground) in this colour; how many are in view now. */
  show(at: { x: number; z: number; y?: number }[], color: string): number {
    this.clear(); const list = at.slice(0, Spotlight.MAX); this.el.style.setProperty('--c', color);
    for (const p of list) { const i = document.createElement('i'); i.style.animationDelay = `${(Math.random() * 0.6).toFixed(2)}s`; this.el.append(i); this.pts.push({ x: p.x, z: p.z, y: p.y ?? 0, i }); }
    this.until = performance.now() + Spotlight.MS; this.el.classList.remove('out'); const seen = this.frame();
    if (!seen && list.length) this.frameAll(list);
    return seen;
  }
  clear() { this.pts = []; this.el.replaceChildren(); this.until = 0; }

  /** Moves the camera over all of them, from far enough to see them all. */
  private frameAll(list: { x: number; z: number }[]) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of list) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    const span = Math.max(x1 - x0, z1 - z0); this.en.rig.flyTo({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, dist: Math.min(30000, Math.max(900, span * 1.4)) }, 1.6);
  }

  /** Places each ring; returns how many are on the screen. */
  private frame(): number {
    if (!this.pts.length) return 0; const now = performance.now(); if (now > this.until) { this.clear(); return 0; } if (now > this.until - 700) this.el.classList.add('out');
    const cam = this.en.rig.cam, W = this.en.canvas.clientWidth, H = this.en.canvas.clientHeight, v = this.v; let n = 0;
    for (const p of this.pts) {
      v.set(p.x, Math.max(0, this.en.city.height(p.x, p.z)) + p.y + 3, p.z).project(cam); const off = v.z > 1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02; p.i.hidden = off; if (off) continue; n++;
      p.i.style.transform = `translate(${(((v.x + 1) / 2) * W).toFixed(1)}px,${(((1 - v.y) / 2) * H).toFixed(1)}px)`;
    }
    return n;
  }
}
