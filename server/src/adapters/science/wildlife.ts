import { defineAdapter, ts, plain, localDate, localTime } from '../../core/adapter.ts';
import { BOUNDS, CENTER, inBounds, type CityEvent, type Entity } from '../../../../shared/model.ts';

const ICON: Record<string, string> = { Aves: 'Bird', Mammalia: 'Mammal', Reptilia: 'Reptile', Amphibia: 'Amphibian', Actinopterygii: 'Fish', Insecta: 'Insect', Arachnida: 'Spider', Mollusca: 'Mollusk', Plantae: 'Plant', Fungi: 'Fungus', Animalia: 'Animal', Chromista: 'Seaweed', Protozoa: 'Slime mold' };
const r3 = (v: number) => Math.round(v * 1000) / 1000;
// eBird personal locations snap to a grid of about 100 m (0.0009° latitude; 0.0014° longitude at 51.4° N), like iNaturalist below.
const P_LAT = 0.0009, P_LON = 0.0014;
const snap = (v: number, step: number) => Math.round(Math.round(v / step) * step * 1e6) / 1e6;

/**
 * iNaturalist, last 48 hours. People are excluded, positions are rounded to about 100 m, and whatever iNaturalist
 * obscured (threatened species, observer's choice) stays obscured. No observer names; photos only when CC0.
 */
const inat = defineAdapter({
  id: 'inaturalist',
  intervalMs: 15 * 60e3,
  async poll(ctx) {
    const now = Date.now(), fields = '(id:!t,quality_grade:!t,time_observed_at:!t,location:!t,obscured:!t,uri:!t,taxon:(name:!t,preferred_common_name:!t,iconic_taxon_name:!t,threatened:!t),photos:(url:!t,license_code:!t))';
    const base = `https://api.inaturalist.org/v2/observations?nelat=${BOUNDS.north}&nelng=${BOUNDS.east}&swlat=${BOUNDS.south}&swlng=${BOUNDS.west}&d1=${localDate(now - 2 * 864e5)}&order_by=created_at&order=desc&captive=false&geo=true&without_taxon_id=43584&quality_grade=research,needs_id&per_page=200&fields=${fields}`;
    // animals first: they are what moves through the city
    const [a, b] = [await ctx.json(base + '&iconic_taxa=Aves,Mammalia,Reptilia,Amphibia,Actinopterygii,Mollusca,Animalia,Insecta,Arachnida', { timeoutMs: 40000 }), await ctx.json(base.replace('per_page=200', 'per_page=80') + '&iconic_taxa=Plantae,Fungi,Chromista,Protozoa', { timeoutMs: 40000 })];
    const out: Entity[] = [];
    for (const o of [...a.results, ...b.results]) {
      const t = ts(o.time_observed_at), [lat, lon] = String(o.location ?? '').split(',').map(Number); if (!t || !o.taxon || !Number.isFinite(lat) || !inBounds(lat, lon) || now - t > 50 * 36e5 || t > now + 36e5) continue;
      const common = o.taxon.preferred_common_name as string | undefined, photo = (o.photos ?? []).find((p: any) => p.license_code === 'cc0'), group = ICON[o.taxon.iconic_taxon_name] ?? 'Living thing';
      out.push({
        id: 'inaturalist:' + o.id, kind: 'wildlife', source: 'inaturalist', basis: 'observed', label: common ?? o.taxon.name, lat: o.obscured ? Math.round(lat * 10) / 10 : r3(lat), lon: o.obscured ? Math.round(lon * 10) / 10 : r3(lon), t, expires: t + 50 * 36e5,
        props: { group, species: o.taxon.name, status: o.quality_grade === 'research' ? 'Identification confirmed' : 'Awaiting identification', threatened: o.taxon.threatened || undefined, obscured: o.obscured || undefined, precision: o.obscured ? 'hidden within about 20 km' : 'about 100 m', image: photo ? String(photo.url).replace('/square.', '/medium.') : undefined, url: `https://www.inaturalist.org/observations/${o.id}` },
      });
    }
    ctx.setEntities(out);
    const groups: Record<string, number> = {}; for (const e of out) groups[e.props.group as string] = (groups[e.props.group as string] ?? 0) + 1;
    ctx.env('wildlife', { observations48h: (a.total_results ?? 0) + (b.total_results ?? 0), shown: out.length, groups }, out.length ? Math.max(...out.map((e) => e.t)) : now);
  },
});

/**
 * eBird, last 7 days within 30 km: hotspots and personal locations alike. Sightings are gathered per place, so one
 * marker carries every species seen there. A personal location (a garden, a walk) is shown to about 100 m and without
 * its name, which may be an address; the observers stay unnamed.
 */
const EBIRD_DAYS = 7;
const ebird = defineAdapter({
  id: 'ebird',
  intervalMs: 30 * 60e3,
  requires: ['EBIRD_API_KEY'],
  async poll(ctx) {
    const headers = { 'x-ebirdapitoken': ctx.secret('EBIRD_API_KEY')! }, q = `lat=${CENTER.lat.toFixed(3)}&lng=${CENTER.lon.toFixed(3)}&dist=30&back=${EBIRD_DAYS}`;
    const [recent, notable] = [await ctx.json<any[]>(`https://api.ebird.org/v2/data/obs/geo/recent?${q}&maxResults=2000`, { headers }), await ctx.json<any[]>(`https://api.ebird.org/v2/data/obs/geo/recent/notable?${q}&detail=simple&maxResults=500`, { headers })];
    const rare = new Set(notable.map((o) => o.speciesCode)), places = new Map<string, { lat: number; lon: number; t: number; name: string; hotspot: boolean; locId: string; birds: Map<string, { name: string; count?: number; rare: boolean }> }>(), ev: CityEvent[] = [];
    for (const o of [...notable, ...recent]) {
      const t = localTime(o.obsDt); if (!t || o.obsValid === false || !inBounds(o.lat, o.lng)) continue;
      const hotspot = !o.locationPrivate, lat = hotspot ? o.lat : snap(o.lat, P_LAT), lon = hotspot ? o.lng : snap(o.lng, P_LON), key = hotspot ? o.locId : `p${lat},${lon}`;
      let pl = places.get(key); if (!pl) places.set(key, pl = { lat, lon, t, name: hotspot ? plain(o.locName, 60) : 'Personal location, shown to about 100 m', hotspot, locId: o.locId, birds: new Map() });
      pl.t = Math.max(pl.t, t);
      const b = pl.birds.get(o.speciesCode); if (!b) pl.birds.set(o.speciesCode, { name: o.comName, count: o.howMany, rare: rare.has(o.speciesCode) }); else if (o.howMany > (b.count ?? 0)) b.count = o.howMany;
      if (rare.has(o.speciesCode) && !ev.some((x) => x.props.code === o.speciesCode)) ev.push({ id: `ebird:rare-${o.speciesCode}-${localDate(t)}`, kind: 'wildlife', source: 'ebird', title: `Rare bird: ${o.comName}${hotspot ? ` at ${plain(o.locName, 50)}` : ''}`, lat, lon, place: hotspot ? plain(o.locName, 60) : undefined, t, severity: 1, basis: 'observed', expires: t + 2 * 864e5, url: hotspot ? `https://ebird.org/hotspot/${o.locId}` : undefined, props: { code: o.speciesCode, species: o.sciName } });
    }
    const out: Entity[] = [];
    for (const [key, pl] of places) {
      const birds = [...pl.birds.values()].sort((x, y) => Number(y.rare) - Number(x.rare) || (y.count ?? 0) - (x.count ?? 0)), n = birds.length;
      const list = birds.slice(0, 12).map((b) => `${b.name}${b.count ? ` (${b.count})` : ''}`).join(', ') + (n > 12 ? ` and ${n - 12} more` : '');
      out.push({ id: `ebird:${key}`, kind: 'wildlife', source: 'ebird', basis: 'observed', label: n === 1 ? birds[0].name : `${n} bird species`, lat: pl.lat, lon: pl.lon, t: pl.t, expires: pl.t + (EBIRD_DAYS + 1) * 864e5,
        props: { group: 'Bird', species: list, place: pl.name, notable: birds.filter((b) => b.rare).length || undefined, period: `last ${EBIRD_DAYS} days`, url: pl.hotspot ? `https://ebird.org/hotspot/${pl.locId}` : undefined } });
    }
    ctx.setEntities(out.slice(0, 400)); ctx.setEvents(ev.slice(0, 30));
  },
});

export default [inat, ebird];
