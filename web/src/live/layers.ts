import { CITY } from '../../../shared/city.ts';
import type { CityEvent, Entity, EntityKind, EventKind } from '../../../shared/model.ts';

/** What can be switched on and off. Anything not listed here still exists in search and the feed. */
export interface Layer { id: string; name: string; /** the heading it is under in the Layers panel; a city may regroup layers in city.json "layers.groups" */ group: string; on: boolean; /** a baked overlay this layer shows, see overlays.ts */ overlay?: string; kinds?: EntityKind[]; events?: EventKind[]; icon: string; color: string; /** hide glyphs beyond this metres/pixel */ far: number; note?: string; sources?: RegExp; notSources?: RegExp }
export const LAYERS: Layer[] = [
  { id: 'rail', name: 'Subway & trolleys', group: 'Moving', on: true, kinds: ['subway', 'lightrail'], icon: 'train', color: '#c9574d', far: 99 },
  { id: 'commuter', name: 'Commuter rail & Amtrak', group: 'Moving', on: true, kinds: ['commuter', 'amtrak'], icon: 'train', color: '#80276C', far: 99 },
  { id: 'bus', name: 'Buses & shuttles', group: 'Moving', on: true, kinds: ['bus', 'silverline', 'shuttle'], icon: 'bus', color: '#e0a526', far: 99 },
  { id: 'air', name: 'Aircraft', group: 'Moving', on: true, kinds: ['aircraft', 'helicopter'], icon: 'plane', color: '#7d9db5', far: 99 },
  { id: 'sea', name: 'Ferries & vessels', group: 'Moving', on: true, kinds: ['ferry', 'vessel'], icon: 'boat', color: '#2f86a6', far: 99 },
  { id: 'traffic', name: 'Ambient traffic', group: 'Moving', on: true, icon: 'car', color: '#8d8a86', far: 99, note: 'simulated' },
  { id: 'stations', name: 'Stations', group: 'Moving', on: true, kinds: ['station'], icon: 'T', color: '#3a3f45', far: 5.5 },
  { id: 'transitalerts', name: 'Transit alerts', group: 'Moving', on: true, events: ['transit-alert', 'elevator-outage'], icon: 'alert', color: '#d98a2b', far: 4 },
  { id: 'groundwater', name: 'Groundwater wells', group: 'Under the city', on: false, kinds: ['gauge'], icon: 'drop', color: '#4d86a8', far: 3, sources: /^groundwater/ },
  { id: 'buoys', name: 'Buoys, tides & currents', group: 'Harbor & sky', on: true, kinds: ['buoy', 'gauge'], icon: 'wave', color: '#3f8fa8', far: 14 },
  { id: 'marine', name: 'Notices to mariners', group: 'Harbor & sky', on: true, events: ['marine', 'port-call', 'bridge'], icon: 'anchor', color: '#4d6f8f', far: 7 },
  { id: 'sky', name: 'Sky & satellites', group: 'Harbor & sky', on: true, events: ['astronomy', 'satellite-pass', 'launch'], icon: 'star', color: '#8f86c9', far: 99 },
  { id: 'weatheralerts', name: 'Weather alerts', group: 'Harbor & sky', on: true, events: ['weather-alert', 'flood', 'lightning', 'emergency-alert'], icon: 'alert', color: '#c9574d', far: 99 },
  { id: 'exercises', name: 'Military exercises', group: 'Harbor & sky', on: true, events: ['military-exercise'], icon: 'alert', color: '#7a8a4d', far: 24, note: 'announced' },
  { id: 'drones', name: 'Drone zones', group: 'Harbor & sky', on: true, events: ['drone-zone'], icon: 'alert', color: '#b0703a', far: 24, note: 'LVNL' },
  { id: 'clouds', name: 'Clouds', group: 'Harbor & sky', on: true, icon: 'cloud', color: '#9aa7b3', far: 99 },
  { id: 'radar', name: 'Precipitation radar', group: 'Harbor & sky', on: false, icon: 'cloud', color: '#5b93c9', far: 99 },
  { id: 'cameras', name: 'Public webcams', group: 'Harbor & sky', on: true, kinds: ['camera'], icon: 'camera', color: '#4f5a63', far: 5 },
  { id: 'roads', name: 'Closures & incidents', group: 'Streets', on: true, events: ['traffic', 'road-closure', 'snow-emergency', 'flight-delay'], icon: 'cone', color: '#d9772b', far: 6 },
  { id: 'speed', name: 'Observed road speeds', group: 'Streets', on: true, kinds: ['roadsegment', 'sign'], icon: 'car', color: '#9a9a4d', far: 99 },
  { id: 'construction', name: 'Street work & construction', group: 'Streets', on: false, events: ['construction', 'public-works'], icon: 'cone', color: '#c9a23f', far: 3.2 },
  { id: 'bikes', name: 'Bike share docks', group: 'Streets', on: true, kinds: ['bikeshare'], icon: 'bike', color: '#2f7fc1', far: 1.4 },
  { id: 'ev', name: 'EV charging & parking', group: 'Streets', on: false, kinds: ['ev', 'parking'], events: ['parking', 'street-cleaning'], icon: 'bolt', color: '#4a9a6a', far: 3.5 },
  { id: 'crashes', name: 'Past crashes', group: 'Streets', on: false, events: ['crash'], icon: 'dot', color: '#a35b4d', far: 5, note: 'historical' },
  { id: 'counters', name: 'Bike & traffic counters', group: 'Streets', on: false, kinds: ['sensor'], icon: 'dot', color: '#7f8a5d', far: 5, sources: /count/ },
  { id: 'sports', name: 'Games & matches', group: 'City life', on: true, events: ['sports'], icon: 'ball', color: '#c9574d', far: 16 },
  { id: 'stage', name: 'Concerts, theater & film', group: 'City life', on: true, events: ['concert', 'theater', 'film', 'fireworks', 'parade', 'festival'], icon: 'note', color: '#b0568f', far: 6 },
  { id: 'culture', name: 'Museums, talks & campus', group: 'City life', on: false, events: ['museum', 'lecture', 'university'], icon: 'book', color: '#6f7fb8', far: 4 },
  { id: 'community', name: 'Neighborhood events & markets', group: 'City life', on: false, events: ['community', 'market', 'demonstration', 'news', 'other'], icon: 'flag', color: '#5f9a7a', far: 4, notSources: /osm/ },
  { id: 'venues', name: 'Venues', group: 'City life', on: true, kinds: ['venue'], icon: 'venue', color: '#8a6f5a', far: 1.5 },
  { id: 'art', name: 'Public art', group: 'City life', on: false, kinds: ['art'], icon: 'art', color: '#b88a4d', far: 3 },
  { id: '311', name: '311 requests', group: 'City life', on: false, events: ['311'], icon: 'dot', color: '#4f8fb8', far: 5 },
  { id: 'dev', name: 'Development & permits', group: 'City life', on: false, events: ['development', 'permit', 'business'], icon: 'crane', color: '#b8864d', far: 5 },
  { id: 'meetings', name: 'Public meetings', group: 'City life', on: false, events: ['public-meeting'], icon: 'gavel', color: '#6d6f7a', far: 8 },
  { id: 'outages', name: 'Outages & water mains', group: 'City life', on: true, events: ['power-outage', 'water-main', 'internet-outage'], icon: 'bolt', color: '#d98a2b', far: 14 },
  { id: 'safety', name: 'Published safety reports', group: 'City life', on: false, events: ['crime-report', 'fire-report'], icon: 'dot', color: '#7a7f88', far: 30, note: 'historical' },
  { id: 'wildlife', name: 'Wildlife sightings', group: 'Nature', on: false, kinds: ['wildlife'], events: ['wildlife'], icon: 'bird', color: '#5f8f4d', far: 12 },
  { id: 'air-sensors', name: 'Weather & environment sensors', group: 'Nature', on: false, kinds: ['sensor'], events: ['water-quality', 'air-quality', 'earthquake'], icon: 'sensor', color: '#5f9a9a', far: 24, notSources: /count/ },
  ...(Object.values(CITY.layers?.groups ?? {}).some((ids) => ids.includes('heritage')) ? [{ id: 'heritage', name: 'Heritage', group: 'City life', on: false, kinds: ['place'], sources: /^heritage-/, icon: 'art', color: '#b88a4d', far: 6 } satisfies Layer] : []),
  ...(Object.values(CITY.layers?.groups ?? {}).some((ids) => ids.includes('stones')) ? [{ id: 'stones', name: 'Stolpersteine', group: 'City life', on: false, kinds: ['place'], sources: /^stones-/, icon: 'dot', color: '#d8b25a', far: 6 } satisfies Layer] : []),
  { id: 'infra', name: 'Internet & radio', group: 'World', on: false, kinds: ['radio', 'satellite', 'place', 'other'], events: ['other'], icon: 'sensor', color: '#7a6fb0', far: 24, sources: /./ },
];
// a city may call a layer by its own name: city.json text.layers, by layer id
for (const l of LAYERS) { const n = CITY.text?.layers?.[l.id]; if (n) l.name = n; }
/** A city may sort the panel into its own groups (city.json "layers.groups": heading -> layer ids, in order). Layers it
 *  does not name keep their own heading after the city's, and are listed only while they have something to show, so a
 *  layer the city has no feed for stays out of the way. A baked overlay whose group matches a heading joins it. */
const PLACED = new Set<string>();
for (const [g, ids] of Object.entries(CITY.layers?.groups ?? {})) for (const id of [...ids].reverse()) { const i = LAYERS.findIndex((l) => l.id === id); if (i < 0) continue; const [l] = LAYERS.splice(i, 1); l.group = g; LAYERS.unshift(l); PLACED.add(id); }
if (PLACED.size) { const order = Object.keys(CITY.layers!.groups!); LAYERS.sort((a, b) => (PLACED.has(a.id) ? order.indexOf(a.group) : 99) - (PLACED.has(b.id) ? order.indexOf(b.group) : 99)); }
/** The panel's headings in order: the city's own first, then any other that a layer still has. */
export const groups = () => [...new Set([...Object.keys(CITY.layers?.groups ?? {}), ...LAYERS.map((l) => l.group)])];
/** Whether the panel lists a layer that has `count` things now: always, unless the city chose its layers and left this one out. */
export const listed = (l: Layer, count: number) => !PLACED.size || PLACED.has(l.id) || !!l.overlay || count > 0 || Object.hasOwn(CITY.layers?.groups ?? {}, l.group);
/** Layers that draw something without a feed (simulated cars, clouds, radar, baked lines), so a count of 0 means nothing. */
export const unfed = (l: Layer) => !!l.overlay || ['traffic', 'clouds', 'radar'].includes(l.id);
const QKEY = 'lb.quick', QMAX = 6;
/** The layers pinned as quick switches on the map: the visitor's own pick, else the city's (city.json "layers.quick"). */
export function quickIds(): string[] { let ids: unknown; try { ids = JSON.parse(localStorage.getItem(QKEY) ?? 'null'); } catch { /* private mode */ } return (Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : CITY.layers?.quick ?? ['bus', 'air', 'roads', 'radar']).slice(0, QMAX); }
/** Pins a layer as a quick switch or takes it off; false when there is no room for another. */
export function pinQuick(id: string): boolean { const q = quickIds(), i = q.indexOf(id); if (i >= 0) q.splice(i, 1); else if (q.length >= QMAX) return false; else q.push(id); try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch { /* ignore */ } return true; }
const eMap = new Map<string, Layer[]>(), vMap = new Map<string, Layer[]>();
for (const l of LAYERS) { for (const k of l.kinds ?? []) eMap.set(k, [...(eMap.get(k) ?? []), l]); for (const k of l.events ?? []) vMap.set(k, [...(vMap.get(k) ?? []), l]); }
const choose = (ls: Layer[] | undefined, src: string) => ls?.find((l) => (!l.sources || l.sources.test(src)) && (!l.notSources || !l.notSources.test(src)));
export const layerOfEntity = (e: Entity) => choose(eMap.get(e.kind), e.source);
export const layerOfEvent = (e: CityEvent) => choose(vMap.get(e.kind), e.source);
const KEY = 'lb.layers';
/** How each layer starts before the visitor's own choice, so a shared link can carry only what differs. */
export const DEFAULT_ON = new Set(LAYERS.filter((l) => l.on).map((l) => l.id));
const asked = new Set<string>();
try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); for (const l of LAYERS) if (l.id in s) l.on = !!s[l.id]; } catch { /* private mode */ }
export const layer = (id: string) => LAYERS.find((l) => l.id === id)!;
/** A layer that arrives after start (a baked overlay): placed before the last group, with the choice the visitor saved for it. */
export function addLayer(l: Layer) { if (LAYERS.some((x) => x.id === l.id)) return; if (l.on) DEFAULT_ON.add(l.id); try { const s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (l.id in s) l.on = !!s[l.id]; } catch { /* private mode */ } if (asked.has(l.id)) l.on = true;
  // a layer added later (a city's own, such as What's on) joins the heading the city put it under, in the city's order
  const cg = Object.entries(CITY.layers?.groups ?? {}).find(([, ids]) => ids.includes(l.id));
  if (cg) {
    const [g, ids] = cg, me = ids.indexOf(l.id); l.group = g; PLACED.add(l.id);
    const after = LAYERS.findIndex((x) => x.group === g && ids.indexOf(x.id) > me);
    if (after >= 0) { LAYERS.splice(after, 0, l); return; }
  }
  let i = LAYERS.map((x) => x.group).lastIndexOf(l.group) + 1; if (!i) { i = LAYERS.findIndex((x) => x.group === 'World'); if (i < 0) i = LAYERS.length; } LAYERS.splice(i, 0, l); }
export const saveLayers = () => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(LAYERS.map((l) => [l.id, l.on])))); } catch { /* ignore */ } };
/** Switches layers on for this visit because a shared link asks for them, without changing what the visitor saved;
 *  a layer that arrives later (a baked overlay) is switched on when it comes. */
export function showLayers(ids: string[]) { for (const id of ids) { asked.add(id); const l = LAYERS.find((x) => x.id === id); if (l) l.on = true; } }
/** The layers a link should carry: those on that start off, and the one the selected thing belongs to. */
export const sharedLayers = (also?: Layer | null) => [...LAYERS.filter((l) => l.on && !DEFAULT_ON.has(l.id)).map((l) => l.id), ...(also ? [also.id] : [])];
