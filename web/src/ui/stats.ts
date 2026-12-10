import * as THREE from 'three';
import { U } from '../engine/env.ts';
import { h, svg } from './dom.ts';

/** The data layer: neighbourhood figures (cities/<city>/static/stats, made by the city's bake) painted over the ground
 * and the buildings. One figure at a time, for one year or as the change since an earlier year, with a range filter.
 * A city without the files gets no button. */
interface Data { source: string; box: number[]; w: number; h: number; cell: number; years: number[]; zones: [string, string, string, number, number][]; ind: { id: string; label: string; unit: string; group: string; digits: number }[]; v: Record<string, (number | null)[][]> }
type Host = { canvas: HTMLCanvasElement; pick: (x: number, y: number) => { x: number; z: number } | null; plain: (on: boolean) => void };

const SEQ = ['#2b2f6b', '#3d5a9e', '#3f8fb0', '#55b9a3', '#a5d67f', '#f1e36c', '#fbb04a'];           // low to high
const DIV = ['#3b6fb6', '#7da7d9', '#c9d8e6', '#e9e4da', '#f0c3a6', '#e0825f', '#c24a3a'];           // fall, none, rise
const ICON = 'M4 20V10M10 20V4M16 20v-8M22 20H2';
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function ramp(stops: string[], t: number) { const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(x), a = rgb(stops[i]), b = rgb(stops[i + 1]), f = x - i; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }

export async function initStats(host: Host) {
  let d: Data, ids: Uint16Array;
  try {
    const r = await fetch('/stats/buurten.json'); if (!r.ok) return; d = await r.json();
    const img = new Image(); img.src = '/stats/buurten.png'; await img.decode();
    const cv = document.createElement('canvas'); cv.width = d.w; cv.height = d.h; const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, d.w, d.h).data; ids = new Uint16Array(d.w * d.h); for (let i = 0; i < ids.length; i++) ids[i] = px[i * 4] | (px[i * 4 + 1] << 8);
  } catch { return; }
  const rail = document.querySelector('.rail'); if (!rail) return;
  const N = d.zones.length, tex = new THREE.DataTexture(new Uint8Array(d.w * d.h * 4), d.w, d.h, THREE.RGBAFormat); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  const north = d.box[3]; U.uZoneBox.value.set(d.box[0], -north, d.w * d.cell, d.h * d.cell); U.uZoneTex.value = tex;
  // the edge between two neighbourhoods, found once
  const edge = new Uint8Array(d.w * d.h); for (let y = 0; y < d.h - 1; y++) for (let x = 0; x < d.w - 1; x++) { const i = y * d.w + x; if (ids[i] !== ids[i + 1] || ids[i] !== ids[i + d.w]) edge[i] = 1; }

  const st = { on: false, ind: d.ind.find((i) => i.id === 'inkomen')?.id ?? d.ind[0].id, year: d.years[d.years.length - 1], mode: 'value' as 'value' | 'change', from: d.years[0], lo: 0, hi: 1, sel: -1 };
  let oneWay = false; let val: (number | null)[] = [], lo = 0, hi = 1, dom: [number, number] = [0, 1];
  const def = () => d.ind.find((i) => i.id === st.ind)!;
  const fmt = (v: number | null, signed = false) => v == null ? 'geen cijfer' : (signed && v > 0 ? '+' : '') + v.toLocaleString('nl-NL', { minimumFractionDigits: 0, maximumFractionDigits: st.mode === 'change' ? 1 : def().digits });
  const series = (z: number) => d.years.map((_, k) => d.v[st.ind][k][z]);
  function compute() {
    const yi = d.years.indexOf(st.year), a = d.v[st.ind][yi];
    if (st.mode === 'value') val = a.slice();
    else { const b = d.v[st.ind][d.years.indexOf(st.from)]; val = a.map((v, i) => v == null || b[i] == null || !b[i] ? null : Math.round(1000 * (v - b[i]!) / Math.abs(b[i]!)) / 10); }
    const s = (val.filter((v) => v != null) as number[]).sort((p, q) => p - q);
    if (!s.length) { lo = 0; hi = 1; dom = [0, 1]; return; }
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    oneWay = st.mode === 'change' && (q(0.05) >= 0 || q(0.95) <= 0); if (st.mode === 'change' && !oneWay) { const m = Math.max(Math.abs(q(0.05)), Math.abs(q(0.95)), 1); lo = -m; hi = m; } else { lo = q(0.04); hi = q(0.96); if (hi <= lo) hi = lo + 1; }
    dom = [s[0], s[s.length - 1]];
  }
  function paint() {
    const fl = dom[0] + (dom[1] - dom[0]) * st.lo, fh = dom[0] + (dom[1] - dom[0]) * st.hi, col = new Uint8Array((N + 1) * 4);
    for (let z = 0; z < N; z++) {
      const v = val[z], o = (z + 1) * 4;
      if (v == null) { col.set([120, 120, 120, 150], o); continue; }
      if (v < fl - 1e-9 || v > fh + 1e-9) { col.set([70, 72, 78, 205], o); continue; }
      const c = ramp(st.mode === 'change' && !oneWay ? DIV : SEQ, (v - lo) / (hi - lo)); col.set([c[0], c[1], c[2], 235], o);
    }
    const out = tex.image.data as Uint8Array;
    for (let i = 0; i < ids.length; i++) { const o = ids[i] * 4, p = i * 4, e = edge[i] ? 0.55 : 1, s = st.sel >= 0 && ids[i] === st.sel + 1 && edge[i]; out[p] = s ? 255 : col[o] * e; out[p + 1] = s ? 255 : col[o + 1] * e; out[p + 2] = s ? 255 : col[o + 2] * e; out[p + 3] = s ? 255 : col[o + 3]; }
    tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- the panel
  const box = h('section', { class: 'statsbox', 'aria-label': 'Buurtcijfers', hidden: true });
  const btn = h('button', { class: 'ib', id: 'b-stats', title: 'Buurtcijfers', 'aria-label': 'Buurtcijfers', onclick: () => toggle(!st.on) }, svg(ICON));
  rail.insertBefore(btn, document.getElementById('b-settings')); document.querySelector('.rail')!.parentElement!.append(box);
  const groups = [...new Set(d.ind.map((i) => i.group))];
  const sel = h('select', { 'aria-label': 'Kenmerk', onchange: (e: Event) => { st.ind = (e.target as HTMLSelectElement).value; st.lo = 0; st.hi = 1; render(); } }, groups.map((g) => { const og = h('optgroup', {}); og.label = g; og.append(...d.ind.filter((i) => i.group === g).map((i) => h('option', { value: i.id }, i.label))); return og; }));
  sel.value = st.ind;
  const body = h('div', {}); box.append(h('h2', {}, 'Buurtcijfers', h('button', { class: 'x', 'aria-label': 'Sluiten', onclick: () => toggle(false) }, '×')), sel, body);
  function spark(z: number) {
    const s = series(z), ok = s.filter((v) => v != null) as number[]; if (ok.length < 2) return null;
    const mn = Math.min(...ok), mx = Math.max(...ok), W = 250, H = 46, x = (k: number) => 4 + k * (W - 8) / (s.length - 1), y = (v: number) => H - 5 - (mx > mn ? (v - mn) / (mx - mn) : 0.5) * (H - 10);
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('class', 'spark');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); let dd = '', pen = false; s.forEach((v, k) => { if (v == null) { pen = false; return; } dd += `${pen ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); p.setAttribute('d', dd); el.append(p);
    const yi = d.years.indexOf(st.year); if (s[yi] != null) { const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('cx', String(x(yi))); c.setAttribute('cy', String(y(s[yi]!))); c.setAttribute('r', '3'); el.append(c); }
    return el;
  }
  function render() {
    const i = def(), unit = st.mode === 'change' ? '%' : i.unit;
    const cover = d.years.map((_, k) => d.v[st.ind][k].filter((v) => v != null).length), best = Math.max(...cover); /* a year the CBS has only begun to fill is left out */ const have = d.years.filter((_, k) => cover[k] > 0 && cover[k] >= best * 0.6);
    if (!have.includes(st.year)) st.year = have[have.length - 1];
    if (!have.includes(st.from) || st.from >= st.year) st.from = have[0];
    compute(); paint(); const stops = st.mode === 'change' && !oneWay ? DIV : SEQ;
    const range = (key: 'lo' | 'hi') => h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: String(st[key]), 'aria-label': key === 'lo' ? 'Vanaf' : 'Tot en met', oninput: (e: Event) => { st[key] = +(e.target as HTMLInputElement).value; if (st.lo > st.hi) { if (key === 'lo') st.hi = st.lo; else st.lo = st.hi; } paint(); body.querySelector('.flt')!.textContent = filt(); } });
    const filt = () => { const a = dom[0] + (dom[1] - dom[0]) * st.lo, b = dom[0] + (dom[1] - dom[0]) * st.hi, n = val.filter((v) => v != null && v >= a - 1e-9 && v <= b + 1e-9).length; return `${fmt(a, st.mode === 'change')} tot ${fmt(b, st.mode === 'change')} ${unit} · ${n} van ${N} buurten`; };
    const z = st.sel, zr = z >= 0 ? h('div', { class: 'zone' }, h('b', {}, d.zones[z][1]), h('span', {}, d.zones[z][2]), h('p', {}, `${i.label}: ${fmt(st.mode === 'change' ? val[z] : d.v[st.ind][d.years.indexOf(st.year)][z], st.mode === 'change')} ${val[z] == null ? '' : unit}`), spark(z), h('small', {}, `${have[0]} – ${have[have.length - 1]}`)) : h('p', { class: 'hint' }, 'Klik op de kaart voor de cijfers van een buurt.');
    body.replaceChildren(...([
      h('div', { class: 'seg' }, h('button', { class: st.mode === 'value' ? 'on' : '', onclick: () => { st.mode = 'value'; st.lo = 0; st.hi = 1; render(); } }, 'Stand'), h('button', { class: st.mode === 'change' ? 'on' : '', disabled: have.length < 2, onclick: () => { st.mode = 'change'; st.lo = 0; st.hi = 1; render(); } }, 'Trend')),
      h('label', {}, st.mode === 'change' ? `Verandering ${st.from} → ${st.year}` : `Jaar ${st.year}`, h('input', { type: 'range', min: 0, max: have.length - 1, step: 1, value: String(have.indexOf(st.year)), 'aria-label': 'Jaar', oninput: (e: Event) => { st.year = have[+(e.target as HTMLInputElement).value]; render(); } })),
      st.mode === 'change' ? h('label', {}, `Sinds ${st.from}`, h('input', { type: 'range', min: 0, max: have.length - 1, step: 1, value: String(have.indexOf(st.from)), 'aria-label': 'Vergelijken met', oninput: (e: Event) => { const y = have[+(e.target as HTMLInputElement).value]; if (y < st.year) { st.from = y; render(); } } })) : null,
      h('div', { class: 'ramp', style: `background:linear-gradient(90deg,${stops.join(',')})` }),
      h('div', { class: 'ends' }, h('span', {}, `${fmt(lo, st.mode === 'change')} ${unit}`), h('span', {}, `${fmt(hi, st.mode === 'change')} ${unit}`)),
      h('label', {}, 'Filter', range('lo'), range('hi')), h('p', { class: 'flt' }, filt()), zr,
      h('small', { class: 'src' }, d.source + '. Buurtindeling ' + d.years[d.years.length - 1] + '; een buurt die is gesplitst of samengevoegd heeft geen cijfers van daarvoor.')].filter(Boolean) as Node[]));
  }
  function toggle(on: boolean) { st.on = on; box.hidden = !on; btn.classList.toggle('on', on); U.uZoneOn.value = on ? 1 : 0; host.plain(on); if (on) render(); }
  host.canvas.addEventListener('click', (e) => {
    if (!st.on) return; const p = host.pick(e.clientX, e.clientY); if (!p) return;
    const x = Math.floor((p.x - d.box[0]) / d.cell), y = Math.floor((p.z + north) / d.cell); if (x < 0 || y < 0 || x >= d.w || y >= d.h) return;
    st.sel = ids[y * d.w + x] - 1; render();
  });
  return { toggle, state: st };
}
