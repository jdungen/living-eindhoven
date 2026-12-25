import * as THREE from 'three';
import { h } from './dom.ts';
import type { Extra } from './fields.ts';

/** An election by polling station (stats/stemmen.json, made by the city's bake): a column at every place where people voted,
 * as high as its votes, in the colour of the largest party or by the share of one party. */
export interface Votes { source: string; date: string; parties: string[]; towns: { name: string; total: number; unplaced: [number, number]; votes: [number, number][] }[]; places: { t: number; n: string; x: number; y: number; s: number[]; v: [number, number][] }[] }

const KNOWN: [RegExp, string][] = [[/\bPRO\b|progressief nederland|groenlinks|pvda|partij van de arbeid/i, '#d8344f'], [/^d66|democraten 66/i, '#36b34a'], [/^cda\b/i, '#1f9e8a'], [/^vvd\b/i, '#f08a35'], [/forum voor democratie|^fvd/i, '#8c3a36'], [/50 ?plus/i, '#a04aa0'],
  [/^sp\b|socialistische partij/i, '#ff5a4d'], [/partij voor de dieren/i, '#7f9a3c'], [/^volt/i, '#7a4fc0'], [/christenunie/i, '#4db4e6'], [/^pvv|partij voor de vrijheid/i, '#5c7fbd'], [/^denk/i, '#38c4c4'], [/^ja21/i, '#4a5a9c'], [/^bbb|boerburger/i, '#a8c83c']];
const LOCAL = ['#e6c84f', '#c98f5a', '#8fb0d8', '#d88fb4', '#9fcf9a', '#b9a3e0', '#d9b48a', '#79c2b0', '#e39a86', '#a9b36b'];
/** A national party's own colour; a local one takes the next of a list by its place among the parties. */
export const partyColor = (name: string, i: number) => KNOWN.find(([re]) => re.test(name))?.[1] ?? LOCAL[i % LOCAL.length];
export const sum = (v: [number, number][]) => v.reduce((a, [, n]) => a + n, 0);
export const share = (v: [number, number][], p: number) => { const t = sum(v); return t ? (v.find(([q]) => q === p)?.[1] ?? 0) / t : 0; };
/** The parties to choose from, by their votes in the city the map is about (the town with most votes), then the others. */
export function order(d: Votes): number[] {
  const all = new Map<number, number>(), main = [...d.towns].sort((a, b) => b.total - a.total)[0]; for (const t of d.towns) for (const [p, n] of t.votes) all.set(p, (all.get(p) ?? 0) + n);
  const home = main?.votes.map(([p]) => p) ?? []; return [...home, ...[...all].sort((a, b) => b[1] - a[1]).map(([p]) => p).filter((p) => !home.includes(p))];
}
const SHARE = ['#2b2f6b', '#3d5a9e', '#3f8fb0', '#55b9a3', '#a5d67f', '#f1e36c', '#fbb04a'];
function ramp(t: number) { const x = Math.min(0.9999, Math.max(0, t)) * (SHARE.length - 1), i = Math.floor(x); return new THREE.Color(SHARE[i]).lerp(new THREE.Color(SHARE[i + 1]), x - i); }

export async function loadVotes(host: { scene: THREE.Scene; height: (x: number, z: number) => number; ray: (x: number, y: number) => THREE.Ray; focus: () => { dist: number } }): Promise<Extra | null> {
  let d: Votes; try { const r = await fetch('/stats/stemmen.json'); if (!r.ok) return null; d = await r.json(); if (!d.places?.length) return null; } catch { return null; }
  const color = d.parties.map(partyColor), list = order(d), st = { party: -1, at: -1 }, nl = (n: number) => n.toLocaleString('nl-NL'), pc = (x: number) => (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const year = d.date.slice(0, 4), most = Math.max(...d.places.map((p) => sum(p.v)));
  let mesh: THREE.InstancedMesh | null = null, wide = 0;
  function build() {
    // a column with a lighter top, so that it reads as a solid in the unlit overlay
    const g = new THREE.CylinderGeometry(1, 1, 1, 20).translate(0, 0.5, 0), N = g.attributes.normal, c = new Float32Array(N.count * 3); for (let i = 0; i < N.count; i++) c.fill(N.getY(i) > 0.5 ? 1 : 0.62 + 0.14 * N.getX(i), i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }), d.places.length); mesh.frustumCulled = false; mesh.visible = false; host.scene.add(mesh);
  }
  /** Columns keep a readable width from far away and do not swallow the street from close by. */
  function place() {
    if (!mesh) return; const w = Math.min(260, Math.max(22, host.focus().dist * 0.0085)); if (Math.abs(w - wide) < wide * 0.04) return; wide = w; const m = new THREE.Matrix4();
    d.places.forEach((p, i) => { const k = i === st.at ? 1.35 : 1; mesh!.setMatrixAt(i, m.makeScale(w * k, w * (0.6 + 7 * sum(p.v) / most), w * k).setPosition(p.x, host.height(p.x, -p.y), -p.y)); }); mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere();
  }
  const top = () => Math.max(0.01, ...d.places.map((p) => share(p.v, st.party)));
  function tint() { if (!mesh) return; const t = st.party < 0 ? 1 : top(); d.places.forEach((p, i) => mesh!.setColorAt(i, st.party < 0 ? new THREE.Color(p.v.length ? color[p.v[0][0]] : '#888888') : ramp(share(p.v, st.party) / t))); mesh.instanceColor!.needsUpdate = true; }
  setInterval(() => { if (mesh?.visible) place(); }, 120);
  const bars = (v: [number, number][]) => { const t = sum(v), m = v[0]?.[1] || 1; return h('div', { class: 'votes' }, v.map(([p, n]) => h('div', { class: p === st.party ? 'on' : '' }, h('span', {}, d.parties[p]), h('em', {}, pc(t ? n / t : 0)), h('i', { style: `width:${(100 * n / m).toFixed(1)}%;background:${color[p]}` })))); };
  return {
    id: 'stemmen', label: `Gemeenteraad ${year} per stembureau`, group: 'Verkiezingen',
    show(on) { if (on && !mesh) build(); if (!mesh) return; mesh.visible = on; if (on) { wide = 0; place(); tint(); } },
    paint(out) { out.fill(0); },
    render(again) {
      const pick = h('select', { 'aria-label': 'Partij', onchange: (e: Event) => { st.party = +(e.target as HTMLSelectElement).value; again(); } }, h('option', { value: '-1' }, 'Grootste partij per stembureau'), list.map((p) => h('option', { value: String(p) }, d.parties[p]))); pick.value = String(st.party);
      const won = [...new Set(d.places.filter((p) => p.v.length).map((p) => p.v[0][0]))].sort((a, b) => list.indexOf(a) - list.indexOf(b)), p = st.at >= 0 ? d.places[st.at] : null, town = p ? d.towns[p.t] : null, lost = d.towns.reduce((a, t) => a + t.unplaced[0], 0), lostv = d.towns.reduce((a, t) => a + t.unplaced[1], 0);
      const key = st.party < 0 ? [h('div', { class: 'legend' }, won.map((q) => h('span', {}, h('i', { style: `background:${color[q]};display:inline-block;width:.8em;height:.8em;margin-right:.3em;border-radius:2px` }), d.parties[q] + ' ')))]
        : [h('div', { class: 'ramp', style: `background:linear-gradient(90deg,${SHARE.join(',')})` }), h('div', { class: 'ends' }, h('span', {}, '0%'), h('span', {}, pc(top())))];
      return [pick, ...key,
        p && town ? h('div', { class: 'zone' }, h('b', {}, p.n), h('span', {}, `${town.name} · stembureau ${p.s.join(', ')}`), h('p', {}, `${nl(sum(p.v))} geldige stemmen`), bars(p.v), h('button', { class: 'clr', onclick: () => { st.at = -1; again(); } }, 'Selectie wissen'))
          : h('p', { class: 'hint' }, 'Klik op een zuil voor de uitslag. Hoe hoger de zuil, hoe meer stemmen.'),
        town ? h('div', { class: 'zone' }, h('b', {}, `Heel ${town.name}`), h('span', {}, `${nl(town.total)} geldige stemmen`), bars(town.votes)) : null,
        h('p', { class: 'hint' }, 'Je mag in je gemeente bij elk stembureau stemmen. De uitslag van een stembureau is dus niet precies die van de buurt eromheen.' + (lost ? ` Niet op de kaart: ${lost} stembureaus zonder bekende plek, samen ${nl(lostv)} stemmen.` : '')), h('small', { class: 'src' }, d.source + '.')];
    },
    click(cx, cy) { if (!mesh) return; const rc = new THREE.Raycaster(); rc.ray.copy(host.ray(cx, cy)); const i = rc.intersectObject(mesh)[0]?.instanceId ?? -1; st.at = i === st.at ? -1 : i; wide = 0; place(); },
  };
}
