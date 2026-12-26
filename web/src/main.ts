import { Tours } from './live/tours.ts';
import { Future } from './live/future.ts';
import { PastMaps } from './live/pastmaps.ts';
import { Growth } from './live/growth.ts';
import { Overlays } from './live/overlays.ts';
import './style.css';
import { langButton, speak } from './ui/lang.ts';
import * as THREE from 'three';
import { Engine, SoftwareOnly } from './engine/engine.ts';
import { isPhone } from './engine/device.ts';
import { U } from './engine/env.ts';
import { initStats } from './ui/stats.ts';
import { applySky, phenology } from './engine/sky.ts';
import { Weather } from './engine/weather.ts';
import { Live } from './live/store.ts';
import { Fleet } from './live/fleet.ts';
import { World } from './live/world.ts';
import { addLayer, LAYERS, layer, layerOfEntity, layerOfEvent, saveLayers, sharedLayers, showLayers } from './live/layers.ts';
import { decodeLink, encodeLink, shareable, type Shared } from './ui/share.ts';
import { MOVING } from '../../shared/model.ts';
import { App, VIEWS, type Poi } from './ui/app.ts';
import { Clock } from './ui/clock.ts';
import { Film, SCRIPT } from './ui/film.ts';
import { Labels, type Place } from './ui/labels.ts';
import { toX, toZ, toLon, toLat } from '../../shared/geo.ts';
import { RainGrid } from './engine/raingrid.ts';
import { h, hourIn } from './ui/dom.ts';
import { glance } from './ui/glance.ts';
import { WhatsOnPanel, ICON_SVG } from './ui/whatson.ts';
import { SunPanel } from './ui/sun.ts';
import { encodeFilter } from '../../shared/whatson.ts';
import { CITY } from '../../shared/city.ts';
void speak();
const SQUARES = CITY.labels?.squares ? new RegExp(CITY.labels.squares) : null;

const boot = document.querySelector('.boot') as HTMLElement, ink = boot.querySelector('.ink') as SVGPathElement;
const prog = (s: string, k: number) => { boot.querySelector('p')!.textContent = s; ink.style.strokeDashoffset = String(1 - Math.min(1, k)); };
prog('Laying out the streets', 0.06);
/** Shown when the city cannot run here: the film, what is going on in the city now (glance.ts), and a way to try anyway. */
function fallback(why: string, retry: boolean): never {
  const f = h('div', { class: 'fall' }, h('video', { src: '/media/preview.mp4', poster: '/media/poster.jpg', autoplay: true, muted: true, loop: true, playsInline: true }), h('div', {}, langButton('chip'), h('h1', {}, CITY.title), h('p', {}, why), retry ? h('button', { onclick: () => { try { sessionStorage.setItem('lb.force', '1'); sessionStorage.removeItem('lb.lost'); } catch { /* ignore */ } location.reload(); } }, 'Try it anyway') : null, glance()));
  // the agenda as a list: it needs no graphics card (ui/whatson.ts); a link can carry its filter and an event
  const wo = new WhatsOnPanel(undefined, true), lk = decodeLink(location.hash); f.lastElementChild!.append(wo.box);
  wo.onChange = () => { const q = new URLSearchParams({ ...encodeFilter(wo.f), ...(wo.sel ? { wi: wo.sel } : {}) }); history.replaceState(null, '', '#&' + q.toString()); };
  void wo.load().then((ok) => { if (!ok) { wo.box.remove(); return; } wo.apply(lk.extra.w, lk.extra.wp, lk.sel?.t === 'whatson' ? lk.sel.id : undefined); wo.render(); });
  f.querySelector('video')!.muted = true; document.body.append(f); boot.remove(); (window as any).lb = { fallback: why }; throw new Error(why);
}
const sess = (k: string) => { try { return sessionStorage.getItem('lb.' + k); } catch { return null; } };
if (+(sess('lost') ?? 0) >= 2 && !sess('force')) fallback('This device ran out of graphics memory. Here is a short film of the city instead.', true);
const pref = (k: string, d: any) => { try { return JSON.parse(localStorage.getItem('lb.' + k) ?? 'null') ?? d; } catch { return d; } };
const canvas = document.getElementById('city') as HTMLCanvasElement;
let en!: Engine;
try { en = new Engine(canvas, !!sess('force')); } catch (e) { fallback(e instanceof SoftwareOnly ? 'This browser is drawing without a graphics card, so the live city would crawl. Here is a short film of it.' : 'The live city needs WebGL 2, which this browser does not offer. Here is a short film of it.', e instanceof SoftwareOnly); }
en.setQuality(sess('lost') ? 'mini' : pref('quality', 'auto')); en.post.dof = pref('dof', true) ? 1 : 0; U.uPlain.value = pref('plain', false) ? 1 : 0;
// first view: the city's own choice, with a wider one for a phone if it gives one
const OPENING = isPhone() ? CITY.view.openPhone ?? CITY.view.open : CITY.view.open, OPEN_FROM = { dist: OPENING.dist * 1.22, az: OPENING.az - 16, tilt: OPENING.tilt + 5 };
// shareable link in the URL hash: the camera, and what was pointed at (see ui/share.ts)
let link = decodeLink(location.hash); const hash = link.pose; en.rig.snap(hash ?? { ...OPENING, ...OPEN_FROM }); if (link.layers.length) showLayers(link.layers);
try { await en.city.init((s) => prog(s === 'terrain' ? 'Raising the land' : s, 0.3)); } catch (e) { prog('The city files could not be loaded. Retrying shortly.', 0.06); setTimeout(() => location.reload(), 12000); throw e; }
prog('Finding everyone', 0.5);
const live = new Live(), fleet = new Fleet(en), world = new World(en, live, fleet), weather = new Weather(en), labels = new Labels(en), clock = new Clock(live, fleet, world); world.time = () => clock.now();
document.body.insertBefore(labels.el, document.getElementById('ui')); labels.on = pref('labels', true);
// the two layers that are weather, not things: the clouds overhead and the radar drape
weather.cloudsOn = layer('clouds').on;
const rainGrid = new RainGrid();
const radar = () => { weather.cloudsOn = layer('clouds').on; const on = layer('radar').on, r: any = live.get('radar'), m = weather.radar, u = r?.url, b = r?.bounds; m.visible = false; if (on && !u && rainGrid.drape) { const d = rainGrid.drape; (m.material as THREE.ShaderMaterial).uniforms.t.value = d.tex; m.position.set((d.x0 + d.x1) / 2, 900, (d.z0 + d.z1) / 2); m.scale.set(d.x1 - d.x0, 1, d.z1 - d.z0); m.visible = true; return; } if (!on || !u || !b || u.includes('{')) return; const [w, s, e, n] = Array.isArray(b) ? b : [b.west, b.south, b.east, b.north]; new THREE.TextureLoader().load('/api/img?u=' + encodeURIComponent(u), (t) => { (m.material as THREE.ShaderMaterial).uniforms.t.value?.dispose?.(); (m.material as THREE.ShaderMaterial).uniforms.t.value = t; const x0 = toX(w), x1 = toX(e), z0 = toZ(n), z1 = toZ(s); m.position.set((x0 + x1) / 2, 900, (z0 + z1) / 2); m.scale.set(x1 - x0, 1, z1 - z0); m.visible = layer('radar').on; }); };
// neighbourhood outline
const hoodLine = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xe9c98c, transparent: true, opacity: 0.9, depthTest: false })); hoodLine.renderOrder = 46; hoodLine.frustumCulled = false; hoodLine.visible = false; en.scene.add(hoodLine);
const drawHood = (r: [number, number][] | null) => { hoodLine.visible = !!r; if (!r) return; const P: number[] = []; for (let i = 0; i + 1 < r.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]) / 40)); for (let k = 0; k < n; k++) for (const f of [k / n, (k + 1) / n]) { const x = r[i][0] + (r[i + 1][0] - r[i][0]) * f, z = -(r[i][1] + (r[i + 1][1] - r[i][1]) * f); P.push(x, en.city.height(x, z) + 3, z); } } hoodLine.geometry.dispose(); hoodLine.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); };
const future = new Future(en.scene); void future.load().then((any) => { if (any && app.wantsFuture()) void future.show(true); });
const tours = new Tours(en.scene, (x, z) => en.city.height(x, z)); void tours.load();
const past = new PastMaps(en.scene, (x, z) => en.city.height(x, z), () => ({ x: en.rig.pose.x, z: en.rig.pose.z, mpp: en.mpp })); void past.load(); setInterval(() => { if (past.current) past.update(); }, 400);
const growth = new Growth(en.scene, (x, z) => en.city.height(x, z)); void growth.load();
const overlays = new Overlays(en.scene, (x, z) => en.city.height(x, z)); void overlays.load().then((any) => { if (any) overlays.sync(); });
const app = new App(en, live, fleet, world, clock, { radar, drawHood, plain: (v) => (U.uPlain.value = v ? 1 : 0), overlays: () => overlays.sync(), past, growth, future, tours, film: SCRIPT ? () => film?.toggle() : undefined, sun: (x, z, name) => sunPanel.pick(x, z, name) }); app.learnYears(); app.hoods = en.city.meta.hoods; app.labelsOn = () => labels.on; app.setLabels = (v) => { labels.on = v; try { localStorage.setItem('lb.labels', JSON.stringify(v)); } catch { /* ignore */ } };
// What's on (ui/whatson.ts): an agenda for the coming thirty days, as a list and as counts that open up into pins
const woV = new THREE.Vector3();
const whatson = new WhatsOnPanel({
  mpp: () => en.mpp, dist: () => en.rig.pose.dist,
  project: (lat, lon) => { const x = toX(lon), z = toZ(lat); woV.set(x, Math.max(0, en.city.height(x, z)) + 4, z).project(en.rig.cam); return woV.z > 1 || Math.abs(woV.x) > 1.08 || Math.abs(woV.y) > 1.08 ? null : [((woV.x + 1) / 2) * canvas.clientWidth, ((1 - woV.y) / 2) * canvas.clientHeight]; },
  fly: (lat, lon, dist) => en.rig.flyTo({ x: toX(lon), z: toZ(lat), dist: Math.max(250, dist) }, 1.6),
});
whatson.mapOn = () => !!LAYERS.find((l) => l.id === 'whatson')?.on;
whatson.onChange = () => { const n = '#' + linkNow(); if (n !== location.hash && boot.classList.contains('out') && !wanted) history.replaceState(null, '', n); };
void whatson.load().then((ok) => {
  if (!ok) return;
  addLayer({ id: 'whatson', name: 'Agenda', group: 'City life', on: false, icon: 'flag', color: '#e9c98c', far: 99, note: 'next 30 days' }); app.layersShown();
  const rail = document.querySelector('.rail'), btn = h('button', { class: 'ib', id: 'b-whatson', title: CITY.text?.ui?.["What's on"] ?? "What's on", 'aria-label': CITY.text?.ui?.["What's on"] ?? "What's on", onclick: () => { const on = !whatson.shown; whatson.toggle(on); const l = LAYERS.find((x) => x.id === 'whatson'); if (on && l && !l.on) { l.on = true; saveLayers(); app.layersShown(); } btn.classList.toggle('on', on); } }, ICON_SVG());
  document.getElementById('b-settings')?.before(btn); rail?.parentElement?.append(whatson.box); document.body.insertBefore(whatson.marks, document.getElementById('ui'));
  const sync = whatson.toggle.bind(whatson); whatson.toggle = (on?: boolean) => { sync(on); if (whatson.shown) sunPanel.toggle(false); btn.classList.toggle('on', whatson.shown); };
  whatson.apply(link.extra.w, link.extra.wp); whatson.every();
});
en.onFrame.push(() => whatson.frame());
// The sun on a terrace (ui/sun.ts): while its panel is open, a click on the city asks about that spot
const sunPanel = new SunPanel(clock, {
  version: en.city.version, tiles: en.city.meta.tiles, height: (x, z) => en.city.height(x, z), mpp: () => en.mpp, view: () => en.rig.pose,
  project: (x, y, z) => { woV.set(x, y, z).project(en.rig.cam); return woV.z > 1 || Math.abs(woV.x) > 1.08 || Math.abs(woV.y) > 1.08 ? null : [((woV.x + 1) / 2) * canvas.clientWidth, ((1 - woV.y) / 2) * canvas.clientHeight]; },
  fly: (x, z) => en.rig.flyTo({ x, z, dist: Math.min(420, en.rig.goal.dist), tilt: 52 }, 1.6),
  opened: () => { app.close(); app.select(null); if (whatson.shown) whatson.toggle(false); },
});
document.getElementById('b-settings')?.before(sunPanel.button); document.querySelector('.rail')?.parentElement?.append(sunPanel.box); document.body.insertBefore(sunPanel.marks, document.getElementById('ui'));
en.onFrame.push(() => sunPanel.frame());
fetch('/api/sources', { priority: 'low' }).then((r) => r.json()).then((l) => app.setNames(l)).catch(() => {});
fetch('/city/places.json?v=' + en.city.version, { priority: 'low' }).then((r) => r.json()).then((d) => {
  const L: Place[] = [], K: Record<string, string> = { museum: 'Museum', attraction: 'Attraction', theatre: 'Theater', library: 'Library', university: 'University', college: 'College', hospital: 'Hospital', stadium: 'Stadium', park: 'Park', station: 'Station', lighthouse: 'Lighthouse', peak: 'Hill', bay: 'Water', monument: 'Monument', memorial: 'Memorial', fort: 'Fort', aerodrome: 'Airport', terminal: 'Airport terminal', place_of_worship: 'Place of worship', hotel: 'Hotel', artwork: 'Public art', townhall: 'City or town hall', courthouse: 'Courthouse' };
  app.poi = d.poi.map((p: any): Poi => ({ n: p.n, k: K[p.k.split('=')[1]] ?? p.k.split('=')[1].replace(/_/g, ' ').replace(/^./, (c: string) => c.toUpperCase()), x: p.x, z: -p.y, w: p.w })); for (const p of d.places) app.poi.push({ n: p.n, k: p.k[0].toUpperCase() + p.k.slice(1), x: p.x, z: -p.y, w: p.k === 'city' || p.k === 'town' ? 2 : 1 }); app.streets = d.streets.map((s: any) => [s[0], s[1], -s[2]]);
  for (const q of en.city.meta.hoods) L.push({ n: q.n, x: q.x, z: -q.y, rank: 20 - Math.min(9, q.a / 1.2e6), cls: 'hood', lo: 0.9, hi: 13, pad: 20 });
  const names = new Set(en.city.meta.hoods.map((q) => q.n)); for (const p of d.places) { if (p.n === CITY.name) L.push({ n: CITY.name, x: p.x, z: -p.y, rank: 0, cls: 'city', lo: 13, hi: 400 }); else if (p.k === 'city' || p.k === 'town') L.push({ n: p.n, x: p.x, z: -p.y, rank: p.k === 'city' ? 4 : 8, cls: p.k === 'city' ? 'city' : 'town', lo: 3, hi: p.k === 'city' ? 90 : 46 }); else if (p.k === 'island' || p.k === 'islet') L.push({ n: p.n, x: p.x, z: -p.y, rank: 26, cls: 'isl', lo: 0.6, hi: 11 }); else if (!names.has(p.n) && (p.k !== 'square' || SQUARES?.test(p.n)) && ['suburb', 'neighbourhood', 'village', 'quarter', 'square'].includes(p.k)) L.push({ n: p.n, x: p.x, z: -p.y, rank: p.k === 'suburb' ? 24 : 34, cls: 'sub', lo: 0.6, hi: p.k === 'suburb' ? 9 : 4.2 }); }
  for (const [n, x, z, hi] of CITY.labels?.water ?? []) L.push({ n, x, z, rank: 12, cls: 'water', lo: 0.8, hi });
  const top = d.poi.filter((p: any) => p.w && /museum|attraction|stadium|university|library|monument|lighthouse|theatre|park|fort|ship|castle|terminal|zoo|aquarium|college/.test(p.k)).sort((a: any, b: any) => b.a - a.a); const seen = new Set<string>(); let i = 0; for (const p of top) { if (seen.has(p.n) || p.n.length > 34) continue; seen.add(p.n); L.push({ n: p.n, x: p.x, z: -p.y, rank: 40 + i++ * 0.01, cls: 'mark', lo: 0, hi: p.a > 60000 ? 4 : p.a > 6000 ? 2.2 : 1.1, pad: 14 }); if (i > 1400) break; }
  for (const s of d.streets) if (s[0].length < 26) L.push({ n: s[0], x: s[1], z: -s[2], rank: 70, cls: 'st', lo: 0, hi: 0.75 }); labels.set(L);
}).catch(() => {});
live.onEntity.push((e) => { if (clock.isLive) fleet.set(e); }); live.onDrop.push((id) => { if (clock.isLive) fleet.drop(id); }); live.onEnv.push((k) => { if (k === 'radar' || k === 'rain-grid') radar(); });
fleet.show = (t) => { const l = layerOfEntity(t.e); return !l || l.on || t.e.id === fleet.selected; };
live.start(); void fleet.load().catch(() => {});

const film = SCRIPT ? new Film(en, clock, fleet, world, SCRIPT, document.getElementById('ui')!) : null;

// -------------------------------------------------------------- the world follows the data
const S = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }; const cur = { snow: 0, wet: 0, cloud: 0.3, precip: 0, snowf: 0, vis: 16000 };
const PREV: Record<string, any> = { clear: { wx: 'clear', cloud: 0.05, visibilityM: 20000, precipMmH: 0, snowMmH: 0, snowDepthM: 0 }, snow: { wx: 'snow', snowMmH: 3, precipMmH: 2, cloud: 0.72, visibilityM: 11000, snowDepthM: 0.15, tempC: -3, windMps: 5 }, rain: { wx: 'rain', precipMmH: 5, rainMmH: 5, cloud: 1, visibilityM: 8000, tempC: 11, windMps: 7 }, fog: { wx: 'fog', visibilityM: 700, cloud: 1, tempC: 8, windMps: 1 }, spring: { cloud: 0.25 }, summer: { cloud: 0.2 }, autumn: { cloud: 0.2 } };
let typical = 0.5; const TRAFFIC = [0.10, 0.06, 0.05, 0.05, 0.08, 0.2, 0.46, 0.78, 0.84, 0.66, 0.58, 0.6, 0.64, 0.64, 0.7, 0.8, 0.9, 0.92, 0.76, 0.58, 0.46, 0.38, 0.28, 0.18];
let skyT = 0; function sky(dt: number) {
  const w: any = { ...(clock.weather() ?? {}), ...(clock.preview ? PREV[clock.preview] : {}), ...film?.wx }, f: any = clock.env('forecast'), t = clock.lightTime(), k = 1 - Math.exp(-dt * 1.2); const ph = phenology(t), recent = (f?.historyDays ?? []).slice(-5).reduce((s: number, d: any) => s + (d.snowMm ?? d.snow ?? 0), 0); const depth = w.snowDepthM ?? 0, snowing = (w.snowMmH ?? 0) > 0 || w.wx === 'snow'; let snow = clock.preview && clock.preview !== 'snow' ? 0 : Math.max(S(0.0, 0.07, depth), snowing && (w.tempC ?? 5) < 1 ? 0.35 : 0, depth > 0 ? Math.min(0.5, recent / 80) : 0); const grid = clock.preview || film?.on ? undefined : rainGrid.use(clock.env('rain-grid'), clock.now()); weather.radarWet = !!grid?.wet; const here = grid ? rainGrid.at(toLon(en.rig.focus.x), toLat(en.rig.focus.z)) : undefined; const wxr = grid ? '' : w.wx, pr = here ?? w.precipMmH ?? 0, wet = snowing ? 0.25 : Math.min(1, pr > 0 ? 0.55 + pr * 0.15 : wxr === 'rain' || wxr === 'thunder' ? 0.5 : 0);
  cur.snow += (snow - cur.snow) * k; cur.wet += (wet - cur.wet) * (wet > cur.wet ? k : k * 0.15); cur.cloud += ((w.cloud ?? 0.3) - cur.cloud) * k; cur.vis += ((w.visibilityM ?? 16000) - cur.vis) * k; const season = clock.preview === 'spring' ? { leaf: 0.7, autumn: 0, spring: 1, grass: 0.9 } : clock.preview === 'summer' ? { leaf: 1, autumn: 0, spring: 0, grass: 1 } : clock.preview === 'autumn' ? { leaf: 0.95, autumn: 1, spring: 0, grass: 0.8 } : clock.preview === 'snow' ? { leaf: 0, autumn: 1, spring: 0, grass: 0.2 } : ph;
  const s = applySky(t, { ...w, cloud: cur.cloud, visibilityM: cur.vis }, { ...season, snow: cur.snow, wet: cur.wet }); en.night = s.night; en.soft = 1 - S(-1, 9, s.alt); en.exposure = 1.16 + 0.55 * (1 - S(2, 30, s.alt)) + 0.2 * S(0, -10, s.alt) + 0.3 * S(-6, 1, s.alt) * (1 - S(6, 18, s.alt)); U.uHour.value = hourIn(t); weather.rain = snowing ? 0 : Math.min(1, pr > 0 ? 0.25 + pr * 0.11 : wxr === 'rain' || wxr === 'thunder' ? 0.22 : 0); weather.snow = snowing ? Math.min(1, 0.25 + (w.snowMmH ?? 0.5) * 0.2) : 0; const lt: any = clock.env('lightning'); weather.lightning = clock.preview || film?.on ? 0 : w.wx === 'thunder' || lt?.active ? 1 : 0; const tide: any = clock.env('tide'); U.uTide.value += ((tide?.levelMsl ?? 0) - U.uTide.value) * k; const sea: any = clock.env('sea'); if (sea?.waveM != null && !clock.preview) U.uWave.value = Math.min(1, U.uWave.value * 0.5 + sea.waveM * 0.2);
  // representative traffic volume: typical curve by hour, pulled toward observed road speeds when a feed provides them
  const hr = hourIn(clock.now()), i = Math.floor(hr), base = TRAFFIC[i % 24] + (TRAFFIC[(i + 1) % 24] - TRAFFIC[i % 24]) * (hr - i), dow = new Date(clock.now()).getDay(); typical += (base * (dow === 0 || dow === 6 ? 0.78 : 1) - typical) * k; let obs = 0, n = 0; for (const e of live.entities.values()) if (e.kind === 'roadsegment' && typeof e.props.ratio === 'number') { obs += e.props.ratio as number; n++; } U.uTraffic.value = n > 5 ? typical * 0.5 + (1.15 - obs / n) * 0.6 : typical; U.uTrafficOn.value = layer('traffic').on ? 1 : 0; U.uXray.value += (fleet.xray - U.uXray.value) * (1 - Math.exp(-dt * 4)); weather.update(dt, w);
}
en.onFrame.push((dt, now) => { clock.tick(dt); film?.before(dt); sky(dt); film?.after(dt); fleet.update(now, dt, live.skew); world.update(dt); labels.update(); app.tick(now); if ((en.city.loadedOnce || (now > 6500 && en.city.stats().tiles >= 45)) && !boot.classList.contains('out')) openUp(7); else if (!boot.classList.contains('out')) prog(live.connected ? 'Building the city' : 'Finding everyone', 0.5 + 0.5 * Math.min(1, en.city.stats().tiles / 70)); if (now - skyT > 1500) { skyT = now; const n = '#' + linkNow(); if (n !== location.hash && !app.ambient && !film?.on && boot.classList.contains('out') && !wanted) history.replaceState(null, '', n); } });
// Dismissing the loading screen and landing the opening view are one step. When tiles are slow, the 15 s
// fallback used to drop the screen alone, leaving the camera at its pulled-back start and the welcome unshown.
function openUp(flySeconds: number) {
  boot.classList.add('out'); setTimeout(() => boot.remove(), 1400);
  if (!hash) en.rig.flyTo(OPENING, flySeconds);
  setTimeout(() => { if (!link.sel) app.welcome(); }, hash ? 2500 : 5200);
  restore();
  // livingeindhoven.nl/?film opens on the Christmas film, for a link in a post
  if (film && new URLSearchParams(location.search).has('film')) app.film();
}
setTimeout(() => { if (!boot.classList.contains('out')) openUp(2.5); }, 15000);

// -------------------------------------------------------------- the shared link
/** The hash for now: the camera, the selection, the layers that differ from the start and the one it belongs to. */
function linkNow() {
  const s = app.sel, own = s?.t === 'entity' ? (() => { const e = live.entities.get(s.id) ?? fleet.tracks.get(s.id)?.e; return e ? layerOfEntity(e) : null; })() : s?.t === 'event' ? (() => { const e = live.events.get(s.id); return e ? layerOfEvent(e) : null; })() : null;
  const sel = shareable(s) ?? (whatson.sel ? { t: 'whatson' as const, id: whatson.sel } : null), wl = !shareable(s) && whatson.sel ? LAYERS.find((l) => l.id === 'whatson') : null;
  return encodeLink(en.rig.goal, sel, sharedLayers(own ?? wl), whatson.extra());
}
// What a link points at may still be on its way: live things come in over the stream after the city is up.
// Until it is found (or given up on) the hash is left as it came, so the link is not lost.
let wanted: Shared | null = null, wantT = 0, wantTimer: ReturnType<typeof setInterval> | null = null;
function restore() {
  wanted = link.sel; if (!wanted) return; wantT = performance.now(); if (wantTimer) clearInterval(wantTimer);
  const found = () => {
    const w = wanted; if (!w) return true;
    if (w.t === 'place' || w.t === 'building') { app.select(w); return true; }
    if (w.t === 'entity') { const e = live.entities.get(w.id) ?? fleet.tracks.get(w.id)?.e; if (!e) return false; app.select(w, MOVING.has(e.kind)); return true; }
    if (w.t === 'event') { if (!live.events.has(w.id)) return false; app.select(w, !hash); return true; }
    if (w.t === 'whatson') { if (!whatson.feed) return false; if (!whatson.feed.items.some((e) => e.id === w.id)) { wanted = null; app.say('That event is no longer in the agenda.'); return true; } whatson.select(w.id, !hash); return true; }
    if (!(live.obs.has(w.id) || clock.pastObs.some((o) => o.id === w.id))) return false; app.select(w, !hash); return true;
  };
  const step = () => { if (found()) { wanted = null; } else if (performance.now() - wantT > (live.connected ? 12000 : 30000)) { wanted = null; app.say('What this link pointed at is no longer reported. Here is the place it was shared from.'); } if (!wanted && wantTimer) { clearInterval(wantTimer); wantTimer = null; } };
  step(); if (wanted) wantTimer = setInterval(step, 400);
}
// a link opened in a tab that already shows the city: the browser only changes the hash
addEventListener('hashchange', () => { if (location.hash === '#' + linkNow()) return; link = decodeLink(location.hash); if (link.pose) en.rig.flyTo(link.pose, 1.6); if (link.layers.length) { showLayers(link.layers); app.layersShown(); } whatson.apply(link.extra.w, link.extra.wp); if (link.sel) restore(); else app.select(null); });

// -------------------------------------------------------------- pointing at things
const at = (e: PointerEvent | MouseEvent) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; }; let hov = 0;
canvas.addEventListener('pointermove', (e) => { if (e.buttons || performance.now() - hov < 40) return; hov = performance.now(); const [x, y] = at(e), m = world.pick(x, y), t = m ? null : fleet.pick(x, y, en.rig.cam, canvas.clientWidth, canvas.clientHeight); world.hover = m?.id ?? null; fleet.hover = t?.e.id ?? null; canvas.classList.toggle('hit', !!(m || t)); canvas.title = m ? (m.ev?.title ?? m.e?.label ?? '') : t ? t.e.label : ''; });
canvas.addEventListener('click', (e) => { if (en.rig.wasDrag) return; if (sunPanel.shown) { const ray = en.rig.ray(e.clientX, e.clientY), g = en.city.ground(ray); if (g) void sunPanel.aim(ray.origin, ray.direction, g); return; } const [x, y] = at(e), m = world.pick(x, y); if (m) { app.select({ t: m.ev ? 'event' : 'entity', id: m.id }); return; } const t = fleet.pick(x, y, en.rig.cam, canvas.clientWidth, canvas.clientHeight); if (t) { app.select({ t: 'entity', id: t.e.id }); return; } const ray = en.mpp < 5 ? en.rig.ray(e.clientX, e.clientY) : null, b = ray ? en.city.pick(ray) : null, f = ray ? future.pick(ray) : null; if (f && (!b || f.dist <= ray!.origin.distanceTo(b.point))) app.select({ t: 'building', name: f.m.n, x: (f.m.b[0] + f.m.b[2]) / 2, z: (f.m.b[1] + f.m.b[3]) / 2, top: f.m.b[5], base: f.m.b[4], kick: f.m.s ? 'Under construction' : 'Approved, not yet built', prov: future.credit ? `Form: ${future.credit}` : undefined, rec: { d: f.m.p } }); else if (b) app.select({ t: 'building', id: b.id, name: b.name, x: b.x, z: b.z, top: b.top, base: b.base }); else { const g = en.city.ground(en.rig.ray(e.clientX, e.clientY)), road = g && en.mpp < 25 ? world.pickRoad(g.x, g.z, Math.max(5, en.mpp * 7)) : null; app.select(road ? { t: 'entity', id: road.id } : null); } });
canvas.addEventListener('dblclick', (e) => { const p = en.city.ground(en.rig.ray(e.clientX, e.clientY)); const [x, y] = at(e), t = fleet.pick(x, y, en.rig.cam, canvas.clientWidth, canvas.clientHeight); if (t) { app.select({ t: 'entity', id: t.e.id }); app.follow(); } else if (p) en.rig.flyTo({ x: p.x, z: p.z, dist: Math.max(400, en.rig.goal.dist * 0.5) }); });
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); try { sessionStorage.setItem('lb.lost', String(+(sess('lost') ?? 0) + 1)); sessionStorage.removeItem('lb.force'); } catch { /* ignore */ } setTimeout(() => location.reload(), 1200); });
if (CITY.roads?.cars) U.uTrafficK.value.set(...CITY.roads.cars); if (CITY.roads?.centre === 'white') U.uCentre.value.set(0.93, 0.91, 0.86);
const startStats = () => initStats({ canvas, pick: (x, y) => { if (en.rig.wasDrag) return null; const p = en.city.ground(en.rig.ray(x, y)); return p ? { x: p.x, z: p.z } : null; }, ray: (x, y) => en.rig.ray(x, y), plain: (v) => (U.uPlain.value = v ? 1 : 0), scene: en.scene, height: (x, z) => en.city.height(x, z), focus: () => ({ x: en.rig.pose.x, z: en.rig.pose.z, dist: en.rig.pose.dist }), fly: (x, z) => en.rig.flyTo({ x, z, dist: Math.max(1800, Math.min(en.rig.pose.dist, 4500)) }, 1.6) }).then((s) => ((window as any).lb.stats = s));
en.start(); (window as any).lb = { film, e: en, U, live, fleet, world, app, clock, labels, weather, whatson };
startStats();
