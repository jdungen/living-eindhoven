import { defineAdapter, plain, ts, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import { BOUNDS, inBounds, type Entity } from '../../../../shared/model.ts';
import { DOT_NL, RDW_PARKING, freshMobilityStatus } from '../../../../shared/mobility.ts';

const MIN = 60e3, DAY = 24 * 60 * MIN;
const DOT_FEED = 'https://dotnl.ndw.nu/api/rest/geojson/dynamic-road-status/charge-point-data/v1/features';
const RDW_INDEX = 'https://npropendata.rdw.nl/parkingdata/v2';
const RDW_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const CONNECTOR: Record<string, string> = { IEC_62196_T2: 'Type 2', IEC_62196_T2_COMBO: 'CCS', IEC_62196_T1: 'Type 1', IEC_62196_T1_COMBO: 'CCS (Type 1)', CHADEMO: 'CHAdeMO', DOMESTIC_F: 'Schuko', TESLA_S: 'Tesla' };

type Window = [west: number, south: number, east: number, north: number];
type Point = { lon: number; lat: number };
type Connector = { label: string; powerKw?: number; available?: number; total?: number };
const coordinate = (lat: unknown, lon: unknown): Point | undefined =>
  typeof lat === 'number' && typeof lon === 'number' && inBounds(lat, lon) ? { lat, lon } : undefined;
const int = (v: unknown, cap: number): v is number => typeof v === 'number' && Number.isInteger(v) && 0 <= v && v <= cap;
const updated = (v: unknown, now: number): number => {
  const t = (typeof v === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(v)) || (typeof v === 'number' && Number.isFinite(v)) ? ts(v) : undefined;
  return t && t > 0 && t <= now + MIN ? t : 0;
};

export function connectorOf(c: any, fresh: boolean): Connector | undefined {
  const label = typeof c?.connector_type === 'string' && Object.hasOwn(CONNECTOR, c.connector_type) ? CONNECTOR[c.connector_type] : undefined;
  if (!label) return;
  const powerKw = typeof c.power_max === 'number' && c.power_max > 0 && c.power_max <= 1e6 ? Math.round(c.power_max / 100) / 10 : undefined;
  const total = int(c.total, 1000) && c.total > 0 ? c.total : undefined;
  const available = fresh && total != null && int(c.available, total) ? c.available : undefined;
  const form = c.connector_format === 'SOCKET' ? ' · aansluiting' : c.connector_format === 'CABLE' ? ' · kabel' : '';
  return { label: label + form, powerKw, total, available };
}

export function charger(f: any, now: number): Entity | undefined {
  if (f?.type !== 'Feature' || f.geometry?.type !== 'Point' || !Array.isArray(f.geometry.coordinates) || typeof f.id !== 'string' || !/^[\w*-]{3,100}$/.test(f.id)) return;
  const [lon, lat] = f.geometry.coordinates, point = coordinate(lat, lon), p = f.properties;
  if (!point || p?.country !== 'NLD') return;
  const t = updated(p.last_updated, now), fresh = freshMobilityStatus(t, now);
  const operator = typeof p.operator_name === 'string' ? plain(p.operator_name, 80) : '';
  const address = typeof p.address === 'string' ? plain(p.address, 90) : '';
  const connectors = Array.isArray(p.availabilities) ? p.availabilities.slice(0, 12).map((c: any) => connectorOf(c, fresh)).filter(Boolean) : [];
  return { id: DOT_NL + ':' + f.id, kind: 'ev', source: DOT_NL, basis: 'observed', label: address ? 'Laadpunt · ' + address : 'Openbaar laadpunt', ...point, t,
    props: { operator, connectors, url: 'https://www.ndw.nu/dataportalen/dot-nl' } };
}

// Use small bounded boxes: API limits each result to 1,000 features. Split once if the box is full.
// Never replace a complete result with an unnoticed clipped map.
function cells(w: Window, cols: number, rows: number): Window[] {
  const [x0, y0, x1, y1] = w, xx = (i: number) => +(x0 + (x1 - x0) * (i / cols)).toFixed(6), yy = (j: number) => +(y0 + (y1 - y0) * (j / rows)).toFixed(6);
  return Array.from({ length: cols * rows }, (_, k) => {
    const i = k % cols, j = Math.floor(k / cols);
    return [xx(i), yy(j), xx(i + 1), yy(j + 1)];
  });
}
async function batches<T, R>(items: T[], next: (x: T) => Promise<R>, cap: number, pauseMs = 0): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += cap) {
    if (pauseMs) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    out.push(...await Promise.all(items.slice(i, i + cap).map(next)));
  }
  return out;
}
/** One representative site per ~250 m cell, with fast sites kept individually. Keep ranking independent of live state
 * so pins do not jump around whenever a socket's availability changes. Regional coverage is explicitly a selection. */
export function overviewChargers(sites: Iterable<Entity>): Entity[] {
  const best = new Map<string, { e: Entity; kw: number }>(), fast = new Map<string, Entity>();
  for (const e of sites) {
    const key = `${Math.floor((e.lat - BOUNDS.south) * 111200 / 250)}:${Math.floor((e.lon - BOUNDS.west) * 69400 / 250)}`;
    const kw = Math.max(0, ...((e.props.connectors ?? []) as Connector[]).map((c) => c.powerKw ?? 0));
    if (kw >= 50) fast.set(e.id, e);
    const previous = best.get(key);
    if (!previous || kw > previous.kw || kw === previous.kw && e.id < previous.e.id) best.set(key, { e, kw });
  }
  const unique = new Map([...fast, ...[...best.values()].map(({ e }) => [e.id, e] as const)]);
  return [...unique.values()].slice(0, 2600);
}

async function chargers(ctx: AdapterContext) {
  const root: Window = [BOUNDS.west, BOUNDS.south, BOUNDS.east, BOUNDS.north];
  let budget = 32; // box inputs are fixed by the city, never browser inputs
  async function box(w: Window) {
    if (budget-- <= 0) throw new Error('DOT-NL regional request budget exceeded');
    const r = await ctx.json(`${DOT_FEED}?bbox=${w.join(',')}`, { timeoutMs: 12e3, maxBytes: 2e6 });
    if (r?.type !== 'FeatureCollection' || !Array.isArray(r.features)) throw new Error('DOT-NL response has no features array');
    return r.features as any[];
  }
  const boxes = cells(root, 4, 3), first = await batches(boxes, box, 2, 250), fetched = first.filter((list) => list.length < 1000);
  const split = boxes.flatMap((w, i) => first[i].length >= 1000 ? cells(w, 2, 2) : []);
  if (boxes.length + split.length > 32) throw new Error('DOT-NL regional request budget exceeded');
  for (const list of await batches(split, box, 2, 250)) {
    if (list.length >= 1000) throw new Error('DOT-NL result still capped after splitting');
    fetched.push(list);
  }
  const now = Date.now(), all = new Map<string, Entity>();
  for (const list of fetched) for (const f of list) {
    const e = charger(f, now);
    if (e && (all.get(e.id)?.t ?? -1) < e.t) all.set(e.id, e);
  }
  if (!all.size) throw new Error('DOT-NL returned no regional public charging locations');
  ctx.setEntities(overviewChargers(all.values()));
}

export interface Site extends Point { id: string; name: string; capacity?: number; t: number; dynamic: boolean }
const CITY_NAME = '(?:Eindhoven|Helmond|Oirschot|Veldhoven|Best|Geldrop|Nuenen|Waalre|Son(?: en Breugel)?|Mierlo|Aarle-Rixtel|Beek en Donk)';
const SUFFIX = new RegExp('\\(' + CITY_NAME + '\\)$', 'i');
const GARAGE = /\b(?:parkeergarage|garage|parkeerterrein|carpool)\b|\bp\+r\b/i;
const STREET = /straatparkeren|vergunninghouderszone|^rest\b|taxi|abonnement/i;
const displayPoint = (p: any) => p?.coordinatesType === 'WGS84' ? coordinate(p.latitude, p.longitude) : undefined;

export function parkingCandidates(facilities: any[]): any[] {
  const by = new Map<string, any>();
  for (const p of facilities) {
    if (typeof p?.identifier !== 'string' || !RDW_ID.test(p.identifier) || typeof p.name !== 'string' || !p.name.trim() || STREET.test(p.name)) continue;
    if (!displayPoint(p.locationForDisplay) && !(SUFFIX.test(p.name) && GARAGE.test(p.name))) continue;
    by.set(p.identifier, p);
  }
  return [...by.values()].sort((a, b) => Number(!!b.dynamicDataUrl && b.limitedAccess === false) - Number(!!a.dynamicDataUrl && a.limitedAccess === false) || a.name.localeCompare(b.name)).slice(0, 44);
}

export function parkingSite(index: any, info: any, now: number): Site | undefined {
  const id = index.identifier;
  if (info?.identifier !== id || !RDW_ID.test(id)) return;
  const periodStart = updated(info.validityStartOfPeriod, now);
  if (!periodStart || (info.validityEndOfPeriod != null && typeof info.validityEndOfPeriod === 'number' && ts(info.validityEndOfPeriod)! <= now)) return;
  const specs = Array.isArray(info.specifications) ? info.specifications : [];
  const usage = specs.find((s: any) => /garage|terrein|p\+r|carpool|off.street/i.test(String(s?.usage ?? '')));
  if (!usage && !GARAGE.test(index.name)) return;
  const entrances = Array.isArray(info.accessPoints) ? info.accessPoints.slice(0, 10).flatMap((a: any) => Array.isArray(a?.accessPointLocation) ? a.accessPointLocation.slice(0, 4) : []) : [];
  const loc = displayPoint(info.locationForDisplay) ?? displayPoint(index.locationForDisplay) ?? entrances.map(displayPoint).find(Boolean);
  if (!loc) return;
  return { ...loc, id, name: plain(info.name || index.name, 100), capacity: int(usage?.capacity, 50000) ? usage.capacity : undefined, t: updated(index.staticDataLastUpdated, now),
    dynamic: index.limitedAccess === false && info.limitedAccess === false && index.dynamicDataUrl === `${RDW_INDEX}/dynamic/${id}` };
}

export function parkingStatus(site: Site, result: any, now: number): { t: number; free?: number; capacity?: number; closed?: boolean } | undefined {
  const d = result?.parkingFacilityDynamicInformation, s = d?.facilityActualStatus;
  if (!site.dynamic || d?.identifier !== site.id) return;
  const t = updated(s?.lastUpdated, now);
  if (!freshMobilityStatus(t, now)) return;
  if (s.open === false) return { t, closed: true };
  if (s.open !== true || !int(s.parkingCapacity, 50000) || s.parkingCapacity < 1 || !int(s.vacantSpaces, s.parkingCapacity) || (typeof s.full === 'boolean' && s.full !== (s.vacantSpaces === 0))) return;
  return { t, free: s.vacantSpaces, capacity: s.parkingCapacity };
}

async function garages(ctx: AdapterContext) {
  const cacheKey = 'public-locations-v1';
  let sites = ctx.cacheGet<Site[]>(cacheKey);
  if (!sites) {
    const index = await ctx.json(RDW_INDEX, { timeoutMs: 15e3, maxBytes: 7e6 });
    if (!Array.isArray(index?.ParkingFacilities)) throw new Error('RDW index has no facilities array');
    const candidates = parkingCandidates(index.ParkingFacilities), now = Date.now(), narrowed = await batches(candidates, async (p) => {
      try {
        const d = await ctx.json(`${RDW_INDEX}/static/${p.identifier}`, { timeoutMs: 5e3, maxBytes: 200e3 });
        return { site: parkingSite(p, d?.parkingFacilityInformation, now), failed: false };
      } catch { return { site: undefined, failed: true }; }
    }, 3);
    const deduped = new Map<string, Site>();
    for (const { site } of narrowed) {
      if (!site) continue;
      const key = site.name.toLocaleLowerCase('nl-NL').replace(/[^\p{L}\d]+/gu, ''), previous = deduped.get(key);
      if (!previous || site.dynamic && !previous.dynamic || site.dynamic === previous.dynamic && site.t > previous.t) deduped.set(key, site);
    }
    sites = [...deduped.values()];
    if (!sites.length) throw new Error('RDW returned no regional public parking locations');
    ctx.cacheSet(cacheKey, sites, narrowed.some((x) => x.failed) ? 60 * MIN : DAY);
  }
  const dynamicSites = sites.filter((s) => s.dynamic).slice(0, 12);
  const responses = await batches(dynamicSites, async (s) => {
    try {
      const o = await ctx.json(`${RDW_INDEX}/dynamic/${s.id}`, { timeoutMs: 5e3, maxBytes: 60e3 });
      return [s.id, parkingStatus(s, o, Date.now())] as const;
    } catch { return [s.id, undefined] as const; }
  }, 2);
  const counts = new Map(responses);
  ctx.setEntities(sites.map((s): Entity => {
    const count = counts.get(s.id);
    return { id: RDW_PARKING + ':' + s.id, kind: 'parking', source: RDW_PARKING, basis: 'observed', label: s.name, lat: s.lat, lon: s.lon,
      t: count?.t ?? s.t, props: { capacity: s.capacity, count, url: 'https://www.nationaalparkeerregister.nl/open-parkeerdata' } };
  }));
}

export default defineAdapter([
  { id: DOT_NL, intervalMs: 5 * MIN, staleAfterMs: 10 * MIN, poll: chargers },
  { id: RDW_PARKING, intervalMs: 5 * MIN, staleAfterMs: 10 * MIN, poll: garages },
]);
