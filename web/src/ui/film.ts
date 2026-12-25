import * as THREE from 'three';
import { CITY } from '../../../shared/city.ts';
import type { Film as Script } from '../../../shared/city.ts';
import { U } from '../engine/env.ts';
import { Globe } from '../engine/globe.ts';
import type { Engine } from '../engine/engine.ts';
import type { Pose } from '../engine/camera.ts';
import { Batch, MODELS } from '../live/models.ts';
import type { Fleet } from '../live/fleet.ts';
import type { World } from '../live/world.ts';
import type { Clock } from './clock.ts';
import { h, svg } from './dom.ts';

const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const T = (s: string) => CITY.text?.ui?.[s] ?? s;

/** A smooth way through keys of [time, ...values]: it passes every key, starts and ends at rest, and never overshoots a value that holds still. */
export function along(keys: number[][], t: number): number[] {
  const n = keys.length, last = keys[n - 1]; if (t <= keys[0][0]) return keys[0].slice(1); if (t >= last[0]) return last.slice(1);
  let i = 0; while (t >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], T = b[0] - a[0], s = (t - a[0]) / T, s2 = s * s, s3 = s2 * s;
  const slope = (j: number, c: number) => { if (j === 0 || j === n - 1) return 0; const l = (keys[j][c] - keys[j - 1][c]) / (keys[j][0] - keys[j - 1][0]), r = (keys[j + 1][c] - keys[j][c]) / (keys[j + 1][0] - keys[j][0]); return l * r <= 0 ? 0 : (2 * l * r) / (l + r); };
  return a.slice(1).map((v, k) => { const c = k + 1; return v * (2 * s3 - 3 * s2 + 1) + slope(i, c) * T * (s3 - 2 * s2 + s) + b[c] * (3 * s2 - 2 * s3) + slope(i + 1, c) * T * (s3 - s2); });
}

/**
 * The Christmas film: one unbroken shot over the live city that ends with the city in a snow globe, and may begin by diving into another. What moves in the streets, on
 * the river and in the air is what the map always shows. The snow, the tree lights, the hour and the sleigh, if it has one, belong to the film.
 *
 * From Living Paris by John Kouto (https://github.com/CousinCombey/living-paris, MIT).
 */
export class Film {
  on = false; private full = false; t = 0; /** weather the film asks for, laid over the real one */ wx: Record<string, unknown> | null = null; globe: Globe | null = null; private at: { x: number; z: number; r: number; az: number } | null = null; private wait = 0; private path: number[][] = []; private group = new THREE.Group(); private team: Batch | null = null; private sled: Batch | null = null; private saved: { pose: Pose; light: number | null; preview: Clock['preview']; world: boolean; lines: boolean; quality: number; trails: boolean } | null = null;
  private line = h('p', { class: 'say' }); private title = h('div', { class: 'fin' }); private veil = h('i', { class: 'veil' }); private hint = h('p', { class: 'hint' }, T(matchMedia('(pointer: coarse)').matches ? 'Tap the globe to shake it.' : 'Click or press space to shake the globe. Escape leaves.'));
  private el = h('div', { class: 'film', hidden: true }, this.veil, this.line, this.title, this.hint, h('button', { class: 'ib leave', 'aria-label': T('Leave the film'), title: T('Leave the film') + '  Esc', onclick: () => this.stop() }, svg('M6 6l12 12M18 6L6 18', 18)));
  constructor(private en: Engine, private clock: Clock, private fleet: Fleet, private world: World, private s: Script, root: HTMLElement) {
    this.title.textContent = s.end; root.append(this.el); this.group.visible = false; en.scene.add(this.group); const show = fleet.show; fleet.show = (t) => (this.on && t.u === 1 ? false : show(t)); /* tunnels would shine through the snow */
    en.canvas.addEventListener('pointerdown', () => this.shake()); addEventListener('keydown', (e) => { if (!this.on) return; if (e.key === ' ') { e.preventDefault(); this.shake(); } });
    // leaving full screen leaves the film, but only a full screen the film was in: ambient mode may still be giving up its own
    document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) this.full = this.on; else if (this.full) { this.full = false; this.stop(); } });
  }
  private get arrived() { return this.t > this.s.globe.at[1]; }
  shake() { if (this.on && this.arrived && this.globe) this.globe.shake = 1; }
  toggle() { if (this.on) this.stop(); else this.start(); }
  start() {
    const { en, s } = this, G = (this.globe ??= new Globe()), r = en.rig; this.saved = { pose: { ...r.goal }, light: this.clock.lightOffset, preview: this.clock.preview, world: this.world.group.visible, lines: this.fleet.lines.visible, quality: en.city.quality, trails: this.fleet.trails };
    if (!this.team) { this.team = new Batch(MODELS.reindeer.geo, false, this.group, () => {}); this.sled = new Batch(MODELS.sleigh.geo, false, this.group, () => {}); }
    this.at = null; en.post.globe = G; if (s.open) G.shake = 1; const ends = (q: { x: number; z: number; r: number; az: number; tilt: number }, t: number) => [t, q.x, q.z, 0, q.az, q.tilt, q.r * 0.55]; this.path = [...(s.open ? [ends(s.open, 0)] : []), ...s.path.map((k) => [k[0], k[1], k[2], Math.log(k[3]), k[4], k[5], k[6]]), ends(s.globe, s.globe.at[1])]; r.follow = null; r.drift = 0; this.clock.preview = null; this.world.group.visible = this.fleet.lines.visible = false;
    this.t = 0; this.wait = 0; this.on = true; this.el.hidden = false; this.said = null; document.body.classList.add('filming'); document.documentElement.requestFullscreen?.().catch(() => {});
  }
  stop() {
    if (!this.on || !this.saved) return; const { en, saved: v } = this; this.on = false; this.wx = null; this.el.hidden = true; this.group.visible = false; document.body.classList.remove('filming', 'idle'); U.uXmas.value.z = 0; this.globe!.rest(en.scene); en.post.globe = null;
    en.rig.lift = 0; en.rig.clip = null; en.rig.snap(v.pose); en.city.quality = v.quality; this.world.group.visible = v.world; this.fleet.lines.visible = v.lines; this.clock.preview = v.preview; this.clock.setLight(v.light); if (document.fullscreenElement) void document.exitFullscreen();
  }
  /** Before the sky is worked out: the time, the camera and the weather of this moment. */
  before(dt: number) {
    if (!this.on) return; const { en, s } = this, G = this.globe!, g = s.globe, r = en.rig;
    // the first view has to be there before the film leaves it
    if (this.wait >= 0) { this.wait += dt; if (this.wait > 1.2 && (en.city.pending === 0 || this.wait > 9)) this.wait = -1; } else this.t += dt;
    const t = this.t, now = s.open && t < s.open.at[1] ? s.open : g; if (this.at !== now) { this.at = now; G.place(now.x, en.city.height(now.x, now.z), now.z, now.r, now.az); }
    // the whole globe fits the window, whatever its shape
    this.path[this.path.length - 1][3] = Math.log(G.fit(r.cam, g.r)); if (s.open) this.path[0][3] = Math.log(G.fit(r.cam, s.open.r)); const [x, z, ld, az, tilt, lift] = along(this.path, t), dist = Math.exp(ld), over = Math.max(0, t - g.at[1]);
    r.lift = lift; r.snap({ x, z, dist, az: az + 7 * Math.sin(over * 0.09) * step(0, 6, over), tilt }); this.clock.lightOffset = along(s.hour, t)[0];
    const fall = step(s.snow[0] - 1, s.snow[0] + 5, t) * (1 - G.k), white = step(s.snow[0], s.snow[1], t); this.wx = { wx: fall > 0.02 ? 'snow' : 'cloudy', text: '', snowMmH: 3.2 * fall, precipMmH: fall, rainMmH: 0, snowDepthM: 0.07 * white, tempC: 2, cloud: 0.25 + 0.2 * fall, visibilityM: 16000 - 5000 * fall, windMps: 3 };
  }
  /** After it: what the film changes in the city, the sleigh, the glass and the words. */
  after(dt: number) {
    if (!this.on) return; const { en, s, t } = this, G = this.globe!, g = s.globe, r = en.rig, R = this.at!.r, dist = r.pose.dist, o = this.at === s.open ? s.open : null;
    en.exposure *= 1.12; const [l0, l1, lx, lz] = s.lights; U.uXmas.value.set(lx, lz, t > l0 ? 60 + 9000 * ((t - l0) / (l1 - l0)) ** 2.2 : 0);
    G.k = (o ? 1 - step(o.at[0], o.at[1], t) : step(g.at[0], g.at[0] + 4, t)) * step(R * 1.1, R * 3.4, dist); if (G.k > 0) { U.uFogDen.value *= 1 - G.k; U.uHaze.value *= 1 - G.k; } r.clip = G.k > 0 ? { near: dist * 0.12 + (dist * 0.88 - R * 1.1) * G.k ** 2, far: G.k > 0.995 ? dist + R * 1.5 : Math.max(16000, dist * 9 + 12000) } : null;
    en.city.quality = this.saved!.quality * (G.k > 0 ? Math.max(1, dist / 5000) : 1); if (t > g.at[1] - 5 && t - dt <= g.at[1] - 5) G.shake = 1; G.tick(dt); this.fly(t);
    this.veil.style.opacity = String(this.wait >= 0 ? 1 : 1 - step(0, 1.6, t)); const say = this.wait >= 0 ? undefined : s.say.find(([a, b]) => t >= a && t < b); if ((say?.[2] ?? '') !== this.said) { this.said = say?.[2] ?? ''; if (say) this.line.textContent = say[2]; this.line.classList.toggle('on', !!say); }
    this.title.classList.toggle('on', t > g.at[1] - 1.5 && t < g.at[1] + 9); this.hint.classList.toggle('on', this.arrived);
  }
  private said: string | null = null; private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private E = new THREE.Euler(0, 0, 0, 'YXZ'); private V = new THREE.Vector3(); private W = new THREE.Vector3(); private S = new THREE.Vector3(); private white = new THREE.Color(1, 1, 1);
  /** Where the sleigh is at time t: once across the sky, then round and round inside the glass. */
  private where(t: number, round: boolean, out: THREE.Vector3) {
    if (round) { const g = this.s.globe, a = t * 0.42, r = g.r * 0.56; return out.set(g.x + Math.cos(a) * r, this.globe!.centre.y + g.r * (0.10 + 0.13 * Math.sin(a * 1.7)), g.z + Math.sin(a) * r); }
    const { from: a, to: b, at } = this.s.sleigh!, k = (t - at[0]) / (at[1] - at[0]); return out.set(a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k + 60 * Math.sin(k * 5), a[1] + (b[1] - a[1]) * k);
  }
  private fly(t: number) {
    if (!this.s.sleigh) return; const G = this.globe!, g = this.s.globe, { at, size } = this.s.sleigh, round = t > g.at[0] + 3, live = round ? step(0.75, 1, G.k) : t > at[0] && t < at[1] ? 1 : 0; this.group.visible = G.trail.visible = live > 0; if (!live) return;
    const { V, W, E, Q, S, M } = this, k = (round ? g.r * 0.0115 : size) * live, speed = this.where(t + 0.05, round, V).distanceTo(this.where(t - 0.05, round, W)) / 0.1;
    const put = (b: Batch, back: number, side: number, bob: number) => { const u = t - (back * k) / speed; this.where(u + 0.05, round, W); this.where(u, round, V); W.sub(V); const hd = Math.atan2(-W.x, -W.z), up = Math.atan2(W.y, Math.hypot(W.x, W.z)); E.set(up + bob * 0.10, hd, 0); Q.setFromEuler(E); V.x += Math.cos(hd) * side * k; V.z -= Math.sin(hd) * side * k; V.y += bob * 0.35 * k; M.compose(V, Q, S.setScalar(k)); b.add(M, this.white, 0, 0.55); };
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) put(this.team!, -8 - i * 5.4, s * 1.15, Math.sin(t * 9 + i * 1.3 + s * 0.6)); put(this.sled!, 0, 0, 0.3 * Math.sin(t * 2.2)); this.team!.flush(); this.sled!.flush();
    // sparks: each is placed from the clock alone, so a paused or replayed moment looks the same
    const P = G.trail.geometry.getAttribute('position') as THREE.BufferAttribute, I = G.trail.geometry.getAttribute('info') as THREE.BufferAttribute, n = P.count, life = round ? 4.2 : 3.2, rate = n / life, first = Math.floor(t * rate), rnd = (a: number) => { const x = Math.sin(a * 12.9898) * 43758.5453; return x - Math.floor(x); };
    for (let i = 0; i < n; i++) { const id = first - i, age = t - id / rate, q = age / life; this.where(t - age - (3 * k) / speed, round, V); const w = k * (0.8 + age * 2.6); P.setXYZ(i, V.x + (rnd(id) - 0.5) * w, V.y + k * 1.2 + (rnd(id + 0.3) - 0.5) * w - age * age * k * 0.35, V.z + (rnd(id + 0.6) - 0.5) * w); I.setXY(i, k * (0.35 + 0.75 * rnd(id + 0.8)), live * (1 - q) ** 1.6 * (0.55 + 0.45 * Math.sin(t * 14 + id))); }
    P.needsUpdate = I.needsUpdate = true;
  }
}
export const SCRIPT = CITY.film;
