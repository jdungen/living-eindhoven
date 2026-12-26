import type { Clock } from './clock.ts';
import type { Ask, Seen, Spot } from '../live/sun.worker.ts';
import { lightAt, SEAT, type Light, type View } from '../live/skyline.ts';
import { course, nextDay, spanAt, sunny, type Course } from '../live/sun.ts';
import { sunMoon } from '../engine/sky.ts';
import { CITY } from '../../../shared/city.ts';
import { LANG, LANGS } from '../../../shared/lang.ts';
import { dayKey, fDay, fTime, h, hourIn, safeUrl, svg } from './dom.ts';

/**
 * The sun on a terrace: pick a day and a spot, and see until when it has the sun. The panel sets the light of the scene to that
 * day under a clear sky, so the shadows on the map are the ones it tells about. A city may ship /terraces/terraces.json, its
 * terraces by name; those near the view then show as dots, lit or in the shade at the hour chosen. Without the file any spot
 * can still be pointed at.
 */
// ui/lang.ts leaves this panel alone, so it goes by the language chosen itself
const UI = LANGS.length > 1 && LANG === LANGS[0] ? {} : CITY.text?.ui ?? {};
/** a text of this panel in the city's own language (city.json text.ui), with {0}, {1} filled in */
const T = (s: string, ...v: (string | number)[]) => (UI[s] ?? s).replace(/\{(\d)\}/g, (_m, i) => String(v[+i] ?? ''));
export const SUN_ICON = 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400l1.400-1.400M17 7l1.400-1.400';

/** name, whether the terrace itself is mapped (1) or only the place it belongs to (0), where, and the nearest point of a street */
export type Terrace = [name: string, exact: number, x: number, z: number, sx?: number, sz?: number];
export interface TerraceFile { osm: string; credit: string; url: string; terraces: Terrace[] }
/** not every mapped terrace says whose it is */
const nameOf = (t: Terrace) => t[0] || T('A terrace');
interface Here { name: string; x: number; y: number; z: number; roof: boolean; /** the place was worked out from the building's front */ guess: boolean; view: View }
export interface SunHost {
  version: string; tiles: Record<'b' | 'm' | 't', [number, number][]>; height: (x: number, z: number) => number; mpp: () => number; view: () => { x: number; z: number };
  project: (x: number, y: number, z: number) => [number, number] | null; fly: (x: number, z: number) => void; opened: () => void;
}
interface V3 { x: number; y: number; z: number }

/** The answer in one line: until when there is sun, seen from a moment on that day (null for a day that is not today). */
export function headline(c: Course, now: number | null): string {
  const l = sunny(c); if (!l.length) return T(c.spans.some((s) => s.s === 'tree') ? 'Only sun through the trees' : 'No sun this day'); const last = l[l.length - 1];
  if (now == null || now < c.rise) return T('Sun until {0}', fTime(last.to));
  const at = l.find((s) => now >= s.from && now < s.to); if (at) return T('In the sun now, until {0}', fTime(at.to));
  const next = l.find((s) => s.from > now); return next ? T('Sun again from {0} to {1}', fTime(next.from), fTime(next.to)) : T('No more sun today');
}
export const hours = (ms: number) => { const m = Math.round(ms / 60e3); return m < 60 ? T('{0} min', m) : T('{0} h {1} min', Math.floor(m / 60), m % 60); };

export class SunPanel {
  shown = false; day = dayKey(Date.now()); here: Here | null = null; file: TerraceFile | null = null;
  box = h('section', { class: 'wobox sunbox', 'aria-label': T('Sun on your terrace'), hidden: true }); marks = h('div', { class: 'wo-map', hidden: true });
  button = h('button', { class: 'ib', id: 'b-sun', title: T('Sun on your terrace'), 'aria-label': T('Sun on your terrace'), onclick: () => this.toggle() }, svg(SUN_ICON));
  private hour = 13; private c: Course | null = null; private busy = false; private failed = false; private find = ''; private playing: ReturnType<typeof setInterval> | null = null; private turn = 0;
  private spot = h('i', { class: 'sun-spot', hidden: true }); private pins = new Map<Terrace, { el: HTMLElement; s: string }>(); private seen = new Map<Terrace, Here | null>(); private filling = false; private frameT = 0;
  private live: { answer: HTMLElement; time: HTMLElement; state: HTMLElement; range: HTMLInputElement; play: HTMLElement } | null = null;
  private worker: Worker | null = null; private jobs = new Map<number, { ok: (v: any) => void; no: (e: unknown) => void }>(); private id = 0;
  constructor(private clock: Clock, private host: SunHost) {
    this.box.translate = this.marks.translate = this.button.translate = false; this.marks.append(this.spot);
    // "Back to now" in the time bar ends it too
    clock.onChange.push(() => { if (this.shown && clock.lightOffset == null && this.c) this.toggle(false); });
  }

  private ask<R>(ask: Ask): Promise<R> {
    if (!this.worker) {
      const w = new Worker(new URL('../live/sun.worker.ts', import.meta.url), { type: 'module' }); this.worker = w; const t = this.host.tiles, keys = (l: [number, number][] = []) => l.map(([x, y]) => `${x}_${y}`);
      w.onmessage = (e) => { const j = this.jobs.get(e.data.id); this.jobs.delete(e.data.id); if (e.data.error) j?.no(e.data.error); else j?.ok(e.data.ok); };
      void this.ask({ q: 'setup', version: this.host.version, have: { b: keys(t.b), m: keys(t.m), t: keys(t.t) } });
    }
    return new Promise((ok, no) => { const id = ++this.id; this.jobs.set(id, { ok, no }); this.worker!.postMessage({ id, ask }); });
  }

  toggle(on = !this.shown) {
    if (on === this.shown) return; this.shown = on; this.box.hidden = this.marks.hidden = !on; this.button.classList.toggle('on', on); this.stop();
    if (!on) { this.turn++; this.busy = false; if (this.clock.preview === 'clear') this.clock.preview = null; if (this.clock.lightOffset != null) this.clock.setLight(null); else this.clock.fire(); return; }
    this.host.opened(); if (this.file === null) void this.load(); if (this.here) this.tell(true); this.render();
  }
  private async load() { try { const r = await fetch('/terraces/terraces.json'); if (r.ok) { this.file = (await r.json()) as TerraceFile; if (this.shown) this.render(); } } catch { /* a city without the list */ } }

  // ------------------------------------------------------------------------------------------- choosing a spot
  /** A click on the city: the ground, a roof, or the pavement before a wall. */
  aim(o: V3, d: V3, g: V3) { return this.go(T('This spot'), false, () => this.ask<Spot>({ q: 'aim', o: [o.x, o.y, o.z], d: [d.x, d.y, d.z], ground: [g.x, g.y, g.z] })); }
  /** A place by name, from its card. */
  pick(x: number, z: number, name: string) { this.toggle(true); this.host.fly(x, z); void this.go(name, false, () => this.out(x, z, null)); }
  terrace(t: Terrace) { this.find = ''; this.host.fly(t[2], t[3]); const s = this.seen.get(t); if (s) { this.turn++; this.busy = this.failed = false; this.here = s; this.tell(true); this.render(); return; } void this.go(nameOf(t), !t[1], () => this.spotOf(t)); }
  private out(x: number, z: number, to: [number, number] | null) { return this.ask<Spot>({ q: 'out', x, y: this.host.height(x, z), z, to }); }
  private spotOf(t: Terrace): Promise<Spot> { return this.out(t[2], t[3], t[4] != null ? [t[4], t[5]!] : null); }
  private async look(name: string, guess: boolean, p: Spot): Promise<Here> { const y = p.roof ?? this.host.height(p.x, p.z); return { name, x: p.x, y, z: p.z, roof: p.roof != null, guess, view: await this.ask<Seen>({ q: 'look', x: p.x, y, z: p.z }) }; }
  private async go(name: string, guess: boolean, where: () => Promise<Spot>) {
    const n = ++this.turn; this.busy = true; this.failed = false; this.render();
    try { const s = await this.look(name, guess, await where()); if (n !== this.turn) return; this.here = s; this.busy = false; this.tell(true); }
    catch { if (n !== this.turn) return; this.busy = false; this.failed = true; } this.render();
  }

  // ------------------------------------------------------------------------------------------- the day
  private setDay(d: string) { if (!/^\d{4}-\d\d-\d\d$/.test(d)) return; this.day = d; this.stop(); if (this.here) this.tell(true); this.render(); }
  private get now() { const n = Date.now(); return this.day === dayKey(n) ? n : null; }
  /** Work the day out for the spot, and light the scene for it. */
  private tell(fresh: boolean) {
    const s = this.here!; this.c = course(this.day, s.view, s.x, s.y + SEAT, s.z); const { rise, set } = this.c, n = this.now;
    if (fresh) this.hour = hourIn(n != null && n > rise && n < set ? n : Math.min(set - 40 * 60e3, Math.max(rise, rise + (set - rise) * 0.7)));
    this.shine();
  }
  private shine() { this.clock.preview = 'clear'; this.clock.setLight(this.hour, this.day); this.moved(); }
  private stop() { if (this.playing) clearInterval(this.playing); this.playing = null; this.live?.play.replaceChildren(T('Play the day')); }
  private play() {
    if (this.playing) { this.stop(); return; } const c = this.c!, end = hourIn(c.set); if (this.hour > end - 0.3) this.hour = hourIn(c.rise);
    this.playing = setInterval(() => { this.hour = Math.min(end, this.hour + 0.05); this.shine(); if (this.hour >= end) this.stop(); }, 60); this.live?.play.replaceChildren(T('Stop'));
  }
  private word(s: Light) { return T(s === 'sun' ? 'in the sun' : s === 'tree' ? 'under the trees' : 'in the shade'); }
  /** The hour changed: only what depends on it is written again. */
  private moved() { const l = this.live, c = this.c; if (!l || !c) return; const t = this.clock.lightTime(), s = spanAt(c, t); l.time.textContent = fTime(t); l.state.textContent = s ? this.word(s.s) : T('the sun is down'); l.state.className = 's-' + (s?.s ?? 'shade'); if (+l.range.value !== this.hour) l.range.value = String(this.hour); }

  // ------------------------------------------------------------------------------------------- the panel
  render() {
    if (!this.shown) return; const today = dayKey(Date.now()), y = today.slice(0, 4), summer = `${today > `${y}-06-21` ? +y + 1 : y}-06-21`;
    const chip = (d: string, n: string) => h('button', { class: 'chip' + (this.day === d ? ' on' : ''), 'aria-pressed': String(this.day === d), onclick: () => this.setDay(d) }, n);
    const date = h('input', { type: 'date', class: 'sun-date', value: this.day, 'aria-label': T('Day'), onchange: (e: Event) => this.setDay((e.target as HTMLInputElement).value) });
    this.live = null; const y0 = this.box.scrollTop;
    this.box.replaceChildren(h('h2', {}, T('Sun on your terrace'), h('button', { class: 'x', 'aria-label': T('Close'), onclick: () => this.toggle(false) }, '×')),
      h('div', { class: 'chips' }, chip(today, T('Today')), chip(nextDay(today), T('Tomorrow')), chip(summer, T('Longest day')), date), this.search() ?? '',
      ...(this.busy ? [h('p', { class: 'hint', role: 'status' }, T('Looking at the buildings around it…'))] : this.failed ? [h('p', { class: 'wo-warn', role: 'status' }, T('The buildings here could not be read. Try again.'))] : this.here && this.c ? this.answer(this.here, this.c) : [h('p', { class: 'hint' }, T(this.file ? 'Choose a terrace, or tap any spot on the map.' : 'Tap a spot on the map to see until when it has the sun.'))]));
    this.box.scrollTop = y0; this.moved();
  }
  private search() {
    const f = this.file; if (!f?.terraces.length) return null; const out = h('div', { class: 'sun-found' }), inp = h('input', { type: 'search', class: 'lfind', placeholder: T('Find a terrace'), 'aria-label': T('Find a terrace'), autocomplete: 'off', value: this.find }) as HTMLInputElement;
    const run = () => { this.find = inp.value; const q = inp.value.trim().toLowerCase(), v = this.host.view(), l = q ? f.terraces.filter((t) => t[0].toLowerCase().includes(q)).sort((a, b) => Math.hypot(a[2] - v.x, a[3] - v.z) - Math.hypot(b[2] - v.x, b[3] - v.z)).slice(0, 8) : []; out.replaceChildren(...l.map((t) => h('button', { class: 'near', onclick: () => this.terrace(t) }, h('span', {}, t[0])))); if (q && !l.length) out.append(h('p', { class: 'hint' }, T('No terrace by that name. Tap its spot on the map instead.'))); };
    inp.addEventListener('input', run); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') out.querySelector('button')?.click(); }); run(); return h('div', {}, inp, out);
  }
  private answer(s: Here, c: Course): HTMLElement[] {
    const l = sunny(c), total = l.reduce((a, b) => a + b.to - b.from, 0), W = c.set - c.rise, from = hourIn(c.rise), to = hourIn(c.set - 60e3);
    const bar = h('div', { class: 'sun-bar', 'aria-hidden': 'true' }, ...c.spans.map((q) => h('i', { class: 's-' + q.s, style: `width:${(((q.to - q.from) / W) * 100).toFixed(2)}%` })));
    const range = h('input', { type: 'range', min: String(from), max: String(to), step: 'any', value: String(this.hour), 'aria-label': T('Time of day'), oninput: () => { this.stop(); this.hour = +range.value; this.shine(); } }) as HTMLInputElement;
    const time = h('b', {}), state = h('span', {}), play = h('button', { class: 'clr', onclick: () => this.play() }, T(this.playing ? 'Stop' : 'Play the day')), line = h('p', { class: 'sun-answer', role: 'status' }, headline(c, this.now)); this.live = { answer: line, time, state, range, play };
    const f = this.file, credit = f && s.name !== T('This spot') ? h('p', { class: 'wo-meta' }, T('Terraces') + ': ', safeUrl(f.url) ? h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, f.credit) : f.credit) : null;
    return [h('p', { class: 'kick' }, `${s.name}${s.roof ? ` · ${T('on the roof')}` : ''} · ${fDay((c.rise + c.set) / 2)}`), line,
      h('div', { class: 'sun-day' }, bar, range, h('div', { class: 'sun-ends' }, h('span', {}, fTime(c.rise)), h('span', { class: 'sun-now' }, time, ' ', state), h('span', {}, fTime(c.set)))), h('p', { class: 'sun-play' }, play),
      l.length ? h('p', {}, T('Direct sun: {0}', hours(total)), '. ', l.map((q) => `${fTime(q.from)}–${fTime(q.to)}`).join(', ')) : h('p', {}, T('The buildings around it keep the sun away all day.')),
      c.spans.some((q) => q.s === 'tree') ? h('p', {}, T('Under the trees: {0}', c.spans.filter((q) => q.s === 'tree').map((q) => `${fTime(q.from)}–${fTime(q.to)}`).join(', '))) : null,
      s.guess ? h('p', { class: 'wo-meta' }, T('Only the place itself is mapped, so this is the pavement in front of it. Is the terrace elsewhere? Tap it on the map.')) : null,
      h('p', { class: 'wo-meta' }, T('With a clear sky, for someone sitting down. Buildings are measured, trees are estimates; parasols and awnings are not counted.')), credit].filter(Boolean) as HTMLElement[];
  }

  // ------------------------------------------------------------------------------------------- on the map
  /** Terraces near the view are looked at one by one, nearest first, and never in the way of a spot that was asked for. */
  private async fill(l: Terrace[]) {
    if (this.filling || this.busy) return; const t = l.find((q) => !this.seen.has(q)); if (!t) return; this.filling = true;
    try { this.seen.set(t, await this.look(nameOf(t), !t[1], await this.spotOf(t))); } catch { this.seen.set(t, null); } this.filling = false;
  }
  frame() {
    if (!this.shown) return; const s = this.here, put = (el: HTMLElement, x: number, y: number, z: number) => { const p = this.host.project(x, y, z); el.hidden = !p; if (p) el.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`; };
    if (s) put(this.spot, s.x, s.y + SEAT, s.z); else this.spot.hidden = true; const f = this.file; if (!f) return;
    const now = performance.now(); if (now - this.frameT > 250) {
      this.frameT = now; const v = this.host.view(), l = this.host.mpp() < 2.2 ? f.terraces.map((t) => [Math.hypot(t[2] - v.x, t[3] - v.z), t] as const).filter(([d]) => d < 900).sort((a, b) => a[0] - b[0]).slice(0, 80).map(([, t]) => t) : [], on = new Set(l);
      for (const [t, p] of this.pins) if (!on.has(t)) { p.el.remove(); this.pins.delete(t); }
      const at = this.clock.lightTime(), { alt, az } = sunMoon(at).sun, leaf = this.c?.leaf ?? course(this.day, { solid: new Float32Array(720), crowns: [] }, 0, 0, 0).leaf;
      for (const t of l) { let p = this.pins.get(t); if (!p) { p = { el: h('button', { class: 'sun-pin', title: nameOf(t), 'aria-label': nameOf(t), onclick: () => this.terrace(t) }), s: '' }; this.pins.set(t, p); this.marks.append(p.el); } const e = this.seen.get(t), st = e ? 's-' + lightAt(e.view, e.x, e.y + SEAT, e.z, alt, az, leaf) : 's-wait'; if (st !== p.s) { p.s = st; p.el.className = 'sun-pin ' + st; } }
      void this.fill(l);
    }
    for (const [t, p] of this.pins) { const e = this.seen.get(t); put(p.el, e?.x ?? t[2], (e?.y ?? this.host.height(t[2], t[3])) + 3, e?.z ?? t[3]); }
  }
}
