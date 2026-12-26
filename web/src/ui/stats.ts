import * as THREE from 'three';
import { U } from '../engine/env.ts';
import { h, svg } from './dom.ts';
import { LOCALE } from '../../../shared/units.ts';
import { loadFields, type Extra } from './fields.ts';
import { loadVotes } from './votes.ts';
import { CITY } from '../../../shared/city.ts';
import { toLat, toLon, toX, toZ } from '../../../shared/geo.ts';

/** The data layer: neighbourhood figures (cities/<city>/static/stats, made by the city's bake) painted over the ground
 * and the buildings. One figure at a time, for one year or as the change since an earlier year, with a range filter.
 * A city without the files gets no button. */
/* A figure may name its own source and a note (the RIVM's health estimates do); the others are the file's source. */
interface Data { source: string; box: number[]; w: number; h: number; cell: number; years: number[]; zones: [string, string, string, number, number, string][]; ind: { id: string; label: string; unit: string; group: string; digits: number; src?: string; note?: string }[]; v: Record<string, (number | null)[][]> }
/* Zoning (cities/<city>/static/stats/bestemming.*, made by bake/bestemming.py) on the same grid: one entry per bestemming of a plan */
interface Best { source: string; note: string; w: number; h: number; cell: number; groups: [string, string, string][]; plans: [string, string, string, string][]; zones: [number, string, number][] }
const BEST = '__bestemming';
type Host = { canvas: HTMLCanvasElement; pick: (x: number, y: number) => { x: number; z: number } | null; ray: (x: number, y: number) => THREE.Ray; plain: (on: boolean) => void; fly: (x: number, z: number) => void; scene: THREE.Scene; height: (x: number, z: number) => number; focus: () => { x: number; z: number; dist: number } };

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

  const st = { on: false, ind: d.ind.find((i) => i.id === 'inkomen')?.id ?? d.ind[0].id, year: d.years[d.years.length - 1], mode: 'value' as 'value' | 'change', from: d.years[0], lo: 0, hi: 1, sel: new Set<number>(), level: 'buurt' as 'buurt' | 'wijk', multi: false };
  const wijk = (z: number) => d.zones[z][2] + '|' + d.zones[z][5], WIJK = new Map<string, number[]>(); d.zones.forEach((_, z) => { const k = wijk(z); if (!WIJK.has(k)) WIJK.set(k, []); WIJK.get(k)!.push(z); });
  const SUM = new Set(['inwoners', 'bedrijven']), POP = d.v.inwoners;
  let oneWay = false; let val: (number | null)[] = [], lo = 0, hi = 1, dom: [number, number] = [0, 1];
  const def = () => d.ind.find((i) => i.id === st.ind)!;
  const fmt = (v: number | null, signed = false) => v == null ? 'geen cijfer' : (signed && v > 0 ? '+' : '') + v.toLocaleString(LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: st.mode === 'change' ? 1 : def().digits });
  /* a selection's figure: a total for counts, else a mean weighted by inhabitants */
  function agg(zs: number[], k: number, id = st.ind): number | null {
    if (zs.length === 1) return d.v[id][k][zs[0]];
    let s = 0, w = 0, n = 0; for (const z of zs) { const v = d.v[id][k][z]; if (v == null) continue; const p = SUM.has(id) ? 1 : (POP?.[k][z] ?? POP?.[POP.length - 1][z] ?? 1) || 0; s += v * p; w += p; n++; }
    return !n || (!SUM.has(id) && !w) ? null : SUM.has(id) ? s : s / w;
  }
  const series = (zs: number[]) => d.years.map((_, k) => agg(zs, k));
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
    const any = st.sel.size > 0, W = d.w; if (any) for (let z = 0; z < N; z++) if (!st.sel.has(z)) { const o = (z + 1) * 4; col[o] = col[o] * 0.45 + 40; col[o + 1] = col[o + 1] * 0.45 + 41; col[o + 2] = col[o + 2] * 0.45 + 44; }
    const inSel = (i: number) => ids[i] > 0 && st.sel.has(ids[i] - 1);
    for (let i = 0; i < ids.length; i++) { const o = ids[i] * 4, p = i * 4, e = edge[i] ? 0.55 : 1, s = any && edge[i] && (inSel(i) !== inSel(i + 1) || inSel(i) !== inSel(i + W) || (i > 0 && inSel(i) !== inSel(i - 1)) || (i >= W && inSel(i) !== inSel(i - W))); out[p] = s ? 255 : col[o] * e; out[p + 1] = s ? 255 : col[o + 1] * e; out[p + 2] = s ? 255 : col[o + 2] * e; out[p + 3] = s ? 255 : col[o + 3]; }
    tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- parcels: fetched a cell at a time around what is looked at, from close by
  type Parcel = [string, number, number[][]];
  const PC = { on: false, cells: new Map<string, { obj: THREE.LineSegments; parcels: Parcel[] }>(), busy: new Set<string>(), sel: null as Parcel | null, hl: null as THREE.Line | null, group: new THREE.Group(), DX: 0.004, DY: 0.0025, far: 1700 };
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }), hlMat = new THREE.LineBasicMaterial({ color: 0xffd76a, depthTest: false, transparent: true });
  PC.group.visible = false; PC.group.renderOrder = 5; host.scene.add(PC.group);
  const lift = (lon: number, lat: number, up: number) => { const x = toX(lon), z = toZ(lat); return [x, host.height(x, z) + up, z]; };
  async function loadCell(ix: number, iy: number) {
    const k = ix + ':' + iy; if (PC.cells.has(k) || PC.busy.has(k)) return; PC.busy.add(k);
    try {
      const r = await fetch(`/api/parcels?x=${ix}&y=${iy}`); if (!r.ok) return; const d = await r.json() as { parcels: Parcel[] }, v: number[] = [];
      for (const [, , rings] of d.parcels) for (const ring of rings) for (let i = 0; i + 3 < ring.length; i += 2) v.push(...lift(ring[i], ring[i + 1], 0.7), ...lift(ring[i + 2], ring[i + 3], 0.7));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); const obj = new THREE.LineSegments(g, lineMat); obj.frustumCulled = false; PC.group.add(obj); PC.cells.set(k, { obj, parcels: d.parcels });
      if (PC.cells.size > 80) { const f = host.focus(), cx = toLon(f.x) / PC.DX, cy = toLat(f.z) / PC.DY; const far = [...PC.cells.keys()].sort((a, b) => { const [ax, ay] = a.split(':').map(Number), [bx, by] = b.split(':').map(Number); return Math.hypot(bx - cx, by - cy) - Math.hypot(ax - cx, ay - cy); }).slice(0, 20); for (const q of far) { const c = PC.cells.get(q)!; PC.group.remove(c.obj); c.obj.geometry.dispose(); PC.cells.delete(q); } }
    } catch { /* the register did not answer; the next look tries again */ } finally { PC.busy.delete(k); }
  }
  setInterval(() => {
    if (!PC.on || !st.on) { PC.group.visible = false; return; }
    const f = host.focus(), near = f.dist < PC.far; PC.group.visible = near; if (!near) return;
    const cx = Math.floor(toLon(f.x) / PC.DX), cy = Math.floor(toLat(f.z) / PC.DY), n = f.dist > 900 ? 2 : 1;
    for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) void loadCell(cx + dx, cy + dy);
  }, 600);
  const inside = (ring: number[], lon: number, lat: number) => { let c = false; for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c; } return c; };
  function pickParcel(x: number, z: number) {
    const lon = toLon(x), lat = toLat(z); let hit: Parcel | null = null;
    for (const c of PC.cells.values()) { for (const p of c.parcels) if (p[2].length && inside(p[2][0], lon, lat) && !p[2].slice(1).some((r) => inside(r, lon, lat))) { hit = p; break; } if (hit) break; }
    if (PC.hl) { PC.group.remove(PC.hl); PC.hl.geometry.dispose(); PC.hl = null; }
    PC.sel = hit; if (!hit) return;
    const v: number[] = []; const ring = hit[2][0]; for (let i = 0; i + 1 < ring.length; i += 2) v.push(...lift(ring[i], ring[i + 1], 1.2));
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); PC.hl = new THREE.Line(g, hlMat); PC.hl.frustumCulled = false; PC.hl.renderOrder = 6; PC.group.add(PC.hl);
  }

  // ---------------------------------------------------------------- the panel
  const want = new URLSearchParams(location.search).get('cijfer');
  const box = h('section', { class: 'statsbox', 'aria-label': 'Buurtcijfers', hidden: true });
  const btn = h('button', { class: 'ib', id: 'b-stats', title: 'Buurtcijfers', 'aria-label': 'Buurtcijfers', onclick: () => toggle(!st.on) }, svg(ICON));
  document.getElementById('b-settings')!.before(btn); document.querySelector('.rail')!.parentElement!.append(box);
  // ---------------------------------------------------------------- zoning: loaded beside the figures, offered once it is there
  const BS = { d: null as Best | null, ids: null as Uint16Array | null, sel: -1 };
  function paintBest() {
    const b = BS.d!, q = BS.ids!, n = b.zones.length, col = new Uint8Array((n + 1) * 4), any = BS.sel >= 0;
    for (let z = 0; z < n; z++) { const c = rgb(b.groups[b.zones[z][0]][2]), o = (z + 1) * 4, dim = any && z !== BS.sel; col.set(dim ? [c[0] * 0.45 + 40, c[1] * 0.45 + 41, c[2] * 0.45 + 44, 215] : [c[0], c[1], c[2], 235], o); }
    const out = tex.image.data as Uint8Array, W = b.w;
    for (let i = 0; i < q.length; i++) {
      const o = q[i] * 4, p = i * 4, e = i + W < q.length && (q[i] !== q[i + 1] || q[i] !== q[i + W]), s = any && e && ((q[i] - 1 === BS.sel) !== (q[i + 1] - 1 === BS.sel) || (q[i] - 1 === BS.sel) !== (q[i + W] - 1 === BS.sel));
      out[p] = s ? 255 : col[o] * (e ? 0.7 : 1); out[p + 1] = s ? 255 : col[o + 1] * (e ? 0.7 : 1); out[p + 2] = s ? 255 : col[o + 2] * (e ? 0.7 : 1); out[p + 3] = s ? 255 : col[o + 3];
    }
    tex.needsUpdate = true;
  }
  function renderBest(rest: Node[]) {
    const b = BS.d!; paintBest();
    const seen = [...new Set(b.zones.map((z) => z[0]))].sort((p, q) => p - q);
    const legend = h('div', { class: 'legend' }, seen.map((g) => h('span', {}, h('i', { style: `background:${b.groups[g][2]};display:inline-block;width:.8em;height:.8em;margin-right:.3em;border-radius:2px` }), b.groups[g][1] + ' ')));
    const z = BS.sel >= 0 ? b.zones[BS.sel] : null, pl = z ? b.plans[z[2]] : null;
    const info = z && pl ? h('div', { class: 'zone' }, h('b', {}, z[1]), h('span', {}, b.groups[z[0]][1]), h('p', {}, `Plan: ${pl[1]}`), h('small', {}, [pl[2], pl[3] ? 'vastgesteld ' + pl[3].split('-').reverse().join('-') : ''].filter(Boolean).join(' · ')),
      h('a', { href: `https://www.ruimtelijkeplannen.nl/viewer/view?planidn=${encodeURIComponent(pl[0])}`, target: '_blank', rel: 'noopener' }, 'Plan bekijken op ruimtelijkeplannen.nl'), h('button', { class: 'clr', onclick: () => { BS.sel = -1; render(); } }, 'Selectie wissen'))
      : h('p', { class: 'hint' }, 'Klik op de kaart om een bestemming te zien.');
    body.replaceChildren(...([legend, info, ...rest, h('p', { class: 'hint' }, b.note), h('small', { class: 'src' }, (CITY.parcels ? 'Kavels: Kadaster, kadastrale kaart (CC BY 4.0). ' : '') + b.source + '.')].filter(Boolean) as Node[]));
  }

  // ---------------------------------------------------------------- figures that are not one number per neighbourhood: noise, heat, votes
  const extras = new Map<string, Extra>();
  function renderExtra(x: Extra) { x.paint(tex.image.data as Uint8Array); tex.needsUpdate = true; body.replaceChildren(...x.render(render).filter((n): n is Node => !!n)); }
  void Promise.all([loadFields({ w: d.w, h: d.h, ids, name: (id) => (id ? `${d.zones[id - 1][1]}, ${d.zones[id - 1][2]}` : '') }), loadVotes(host)]).then(([f, v]) => {
    for (const x of [...f, ...(v ? [v] : [])]) { extras.set(x.id, x); let og = [...sel.querySelectorAll('optgroup')].find((g) => g.label === x.group); if (!og) { og = h('optgroup', {}); og.label = x.group; sel.append(og); } og.append(h('option', { value: x.id }, x.label)); }
    if (want && extras.has(want)) { st.ind = want; sel.value = want; toggle(true); }
  });

  const groups = [...new Set(d.ind.map((i) => i.group))];
  const sel = h('select', { 'aria-label': 'Kenmerk', onchange: (e: Event) => { st.ind = (e.target as HTMLSelectElement).value; st.lo = 0; st.hi = 1; render(); } }, groups.map((g) => { const og = h('optgroup', {}); og.label = g; og.append(...d.ind.filter((i) => i.group === g).map((i) => h('option', { value: i.id }, i.label))); return og; }));
  sel.value = st.ind;
  void (async () => {
    try {
      const r = await fetch('/stats/bestemming.json'); if (!r.ok) return; const b = await r.json() as Best; if (b.w !== d.w || b.h !== d.h || b.cell !== d.cell) return;
      const img = new Image(); img.src = '/stats/bestemming.png'; await img.decode();
      const cv = document.createElement('canvas'); cv.width = b.w; cv.height = b.h; const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0);
      const px = cx.getImageData(0, 0, b.w, b.h).data, q = new Uint16Array(b.w * b.h); for (let i = 0; i < q.length; i++) q[i] = px[i * 4] | (px[i * 4 + 1] << 8);
      BS.d = b; BS.ids = q; const og = h('optgroup', {}); og.label = 'Bestemming'; og.append(h('option', { value: BEST }, 'Hoofdbestemming (bestemmingsplannen)')); sel.append(og);
    } catch { /* no zoning for this city */ }
  })();
  const body = h('div', {}); box.append(h('h2', {}, 'Buurtcijfers', h('button', { class: 'x', 'aria-label': 'Sluiten', onclick: () => toggle(false) }, '×')), sel, body);
  function spark(zs: number[]) {
    const s = series(zs), ok = s.filter((v) => v != null) as number[]; if (ok.length < 2) return null;
    const mn = Math.min(...ok), mx = Math.max(...ok), W = 250, H = 46, x = (k: number) => 4 + k * (W - 8) / (s.length - 1), y = (v: number) => H - 5 - (mx > mn ? (v - mn) / (mx - mn) : 0.5) * (H - 10);
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('class', 'spark');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); let dd = '', pen = false; s.forEach((v, k) => { if (v == null) return; /* a figure measured only some years is drawn across the years between */ dd += `${pen ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); p.setAttribute('d', dd); el.append(p);
    const yi = d.years.indexOf(st.year); if (s[yi] != null) { const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('cx', String(x(yi))); c.setAttribute('cy', String(y(s[yi]!))); c.setAttribute('r', '3'); el.append(c); }
    return el;
  }
  function parcelRows(): (Node | null)[] {
    return [CITY.parcels ? h('label', {}, 'Kavels') : null, CITY.parcels ? h('div', { class: 'seg' }, h('button', { class: PC.on ? 'on' : '', onclick: () => { PC.on = !PC.on; if (!PC.on) { PC.sel = null; } render(); } }, PC.on ? 'Kavelgrenzen aan' : 'Kavelgrenzen tonen')) : null,
      PC.on ? (PC.sel ? h('div', { class: 'zone' }, h('b', {}, 'Kavel ' + PC.sel[0]), h('p', {}, `${PC.sel[1].toLocaleString(LOCALE)} m² volgens het Kadaster`)) : h('p', { class: 'hint' }, 'Zoom in tot onder 1,7 km en klik op een kavel.')) : null];
  }
  function render() {
    for (const x of extras.values()) x.show?.(st.on && x.id === st.ind);
    const ex = extras.get(st.ind); if (ex) { renderExtra(ex); return; }
    if (st.ind === BEST && BS.d) { renderBest(parcelRows().filter(Boolean) as Node[]); return; }
    const i = def(), unit = st.mode === 'change' ? '%' : i.unit;
    const cover = d.years.map((_, k) => d.v[st.ind][k].filter((v) => v != null).length), best = Math.max(...cover); /* a year the CBS has only begun to fill is left out */ const have = d.years.filter((_, k) => cover[k] > 0 && cover[k] >= best * 0.6);
    if (!have.includes(st.year)) st.year = have[have.length - 1];
    if (!have.includes(st.from) || st.from >= st.year) st.from = have[0];
    compute(); paint(); const stops = st.mode === 'change' && !oneWay ? DIV : SEQ;
    const range = (key: 'lo' | 'hi') => h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: String(st[key]), 'aria-label': key === 'lo' ? 'Vanaf' : 'Tot en met', oninput: (e: Event) => { st[key] = +(e.target as HTMLInputElement).value; if (st.lo > st.hi) { if (key === 'lo') st.hi = st.lo; else st.lo = st.hi; } paint(); body.querySelector('.flt')!.textContent = filt(); } });
    const filt = () => { const a = dom[0] + (dom[1] - dom[0]) * st.lo, b = dom[0] + (dom[1] - dom[0]) * st.hi, n = val.filter((v) => v != null && v >= a - 1e-9 && v <= b + 1e-9).length; return `${fmt(a, st.mode === 'change')} tot ${fmt(b, st.mode === 'change')} ${unit} · ${n} van ${N} buurten`; };
    const zs = [...st.sel], yi = d.years.indexOf(st.year), fi = d.years.indexOf(st.from);
    const now = zs.length ? agg(zs, yi) : null, was = zs.length ? agg(zs, fi) : null, shown = st.mode === 'change' ? (now == null || was == null || !was ? null : Math.round(1000 * (now - was) / Math.abs(was)) / 10) : now;
    const wk = zs.length ? new Set(zs.map(wijk)) : null, whole = !!wk && wk.size === 1 && WIJK.get([...wk][0])!.length === zs.length && zs.length > 1;
    const title = !zs.length ? '' : zs.length === 1 ? d.zones[zs[0]][1] : whole ? 'Wijk ' + d.zones[zs[0]][5] : `${zs.length} buurten`;
    const where = !zs.length ? '' : zs.length === 1 ? `${d.zones[zs[0]][5]}, ${d.zones[zs[0]][2]}` : whole ? `${d.zones[zs[0]][2]} · ${zs.length} buurten` : [...new Set(zs.map((z) => d.zones[z][5]))].slice(0, 3).join(', ');
    const pop = zs.length && POP ? agg(zs, yi, 'inwoners') : null;
    const zr = zs.length ? h('div', { class: 'zone' }, h('b', {}, title), h('span', {}, where), h('p', {}, `${i.label}: ${fmt(shown, st.mode === 'change')} ${shown == null ? '' : unit}`), zs.length > 1 && !SUM.has(st.ind) ? h('small', {}, 'Gemiddelde, gewogen naar inwoners') : null, spark(zs), h('small', {}, `${have[0]} – ${have[have.length - 1]}${pop != null ? ' · ' + Math.round(pop).toLocaleString(LOCALE) + ' inwoners' : ''}`), h('button', { class: 'clr', onclick: () => { st.sel.clear(); render(); } }, 'Selectie wissen')) : h('p', { class: 'hint' }, st.level === 'wijk' ? 'Klik op de kaart om een wijk te kiezen.' : 'Klik op de kaart om een buurt te kiezen.');
    const munis = [...new Set(d.zones.map((z) => z[2]))].sort(), pick = h('select', { 'aria-label': 'Wijk kiezen', onchange: (e: Event) => { const k = (e.target as HTMLSelectElement).value; if (!k) return; const zz = WIJK.get(k)!; if (!st.multi) st.sel.clear(); zz.forEach((z) => st.sel.add(z)); const cx = zz.reduce((a, z) => a + d.zones[z][3], 0) / zz.length, cn = zz.reduce((a, z) => a + d.zones[z][4], 0) / zz.length; host.fly(cx, -cn); render(); } }, h('option', { value: '' }, 'Ga naar wijk…'), munis.map((m) => { const og = h('optgroup', {}); og.label = m; og.append(...[...WIJK.keys()].filter((k) => k.startsWith(m + '|')).sort().map((k) => h('option', { value: k }, k.split('|')[1] || m))); return og; }));
    const levels = h('div', { class: 'seg' }, h('button', { class: st.level === 'buurt' ? 'on' : '', onclick: () => { st.level = 'buurt'; render(); } }, 'Buurt'), h('button', { class: st.level === 'wijk' ? 'on' : '', onclick: () => { st.level = 'wijk'; render(); } }, 'Wijk'), h('button', { class: st.multi ? 'on' : '', title: 'Meerdere kiezen (of shift-klik)', onclick: () => { st.multi = !st.multi; render(); } }, 'Meerdere'));
    body.replaceChildren(...([
      h('div', { class: 'seg' }, h('button', { class: st.mode === 'value' ? 'on' : '', onclick: () => { st.mode = 'value'; st.lo = 0; st.hi = 1; render(); } }, 'Stand'), h('button', { class: st.mode === 'change' ? 'on' : '', disabled: have.length < 2, onclick: () => { st.mode = 'change'; st.lo = 0; st.hi = 1; render(); } }, 'Trend')),
      h('label', {}, st.mode === 'change' ? `Verandering ${st.from} → ${st.year}` : `Jaar ${st.year}`, h('input', { type: 'range', min: 0, max: have.length - 1, step: 1, value: String(have.indexOf(st.year)), 'aria-label': 'Jaar', oninput: (e: Event) => { st.year = have[+(e.target as HTMLInputElement).value]; render(); } })),
      st.mode === 'change' ? h('label', {}, `Sinds ${st.from}`, h('input', { type: 'range', min: 0, max: have.length - 1, step: 1, value: String(have.indexOf(st.from)), 'aria-label': 'Vergelijken met', oninput: (e: Event) => { const y = have[+(e.target as HTMLInputElement).value]; if (y < st.year) { st.from = y; render(); } } })) : null,
      h('div', { class: 'ramp', style: `background:linear-gradient(90deg,${stops.join(',')})` }),
      h('div', { class: 'ends' }, h('span', {}, `${fmt(lo, st.mode === 'change')} ${unit}`), h('span', {}, `${fmt(hi, st.mode === 'change')} ${unit}`)),
      h('label', {}, 'Filter', range('lo'), range('hi')), h('p', { class: 'flt' }, filt()), h('label', {}, 'Selectie'), levels, pick, zr,
      ...parcelRows(),
      i.note ? h('p', { class: 'hint' }, i.note) : null,
      h('small', { class: 'src' }, (CITY.parcels ? 'Kavels: Kadaster, kadastrale kaart (CC BY 4.0). ' : '') + (i.src ?? d.source) + '. Buurtindeling ' + d.years[d.years.length - 1] + '; een buurt die is gesplitst of samengevoegd heeft geen cijfers van daarvoor.')].filter(Boolean) as Node[]));
  }
  function toggle(on: boolean) {
    // on a phone the figures and an open drawer would sit on top of each other: close the drawer first
    if (on && matchMedia('(max-width: 640px)').matches) { const id = document.querySelector('.drawer:not([hidden])')?.className.match(/\bd-(\w+)/)?.[1]; if (id) document.getElementById('b-' + id)?.click(); }
    st.on = on; box.hidden = !on; btn.classList.toggle('on', on); U.uZoneOn.value = on ? 1 : 0; host.plain(on); if (on) render(); else for (const x of extras.values()) x.show?.(false); }
  host.canvas.addEventListener('click', (e) => {
    if (!st.on) return; const p = host.pick(e.clientX, e.clientY); if (!p) return;
    const x = Math.floor((p.x - d.box[0]) / d.cell), y = Math.floor((p.z + north) / d.cell), ex = extras.get(st.ind); if (ex) { ex.click(e.clientX, e.clientY, x < 0 || y < 0 || x >= d.w || y >= d.h ? -1 : y * d.w + x); render(); return; } if (x < 0 || y < 0 || x >= d.w || y >= d.h) return;
    if (PC.on && PC.group.visible) { pickParcel(p.x, p.z); render(); return; }
    if (st.ind === BEST && BS.ids) { const q = BS.ids[y * d.w + x] - 1; BS.sel = q === BS.sel ? -1 : q; render(); return; }
    const z = ids[y * d.w + x] - 1; if (z < 0) return; const zz = st.level === 'wijk' ? WIJK.get(wijk(z))! : [z], add = st.multi || e.shiftKey || e.metaKey || e.ctrlKey;
    if (!add) { const same = st.sel.size === zz.length && zz.every((q) => st.sel.has(q)); st.sel.clear(); if (!same) zz.forEach((q) => st.sel.add(q)); }
    else if (zz.every((q) => st.sel.has(q))) zz.forEach((q) => st.sel.delete(q)); else zz.forEach((q) => st.sel.add(q));
    render();
  });
  // ?cijfer=woz (any figure's id) opens the panel on that figure, for a link to one map
  if (want && d.ind.some((i) => i.id === want)) { st.ind = want; sel.value = want; toggle(true); }
  return { toggle, state: st };
}
