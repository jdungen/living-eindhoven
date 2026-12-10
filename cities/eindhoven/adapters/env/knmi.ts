import { defineAdapter, plain, ts } from '../../../../server/src/core/adapter.ts';
import { BOUNDS, CENTER, inBounds, type CityEvent } from '../../../../shared/model.ts';

/**
 * Weather warnings from the KNMI for Eindhoven and its surroundings: code yellow, orange and red, and "potentially dangerous
 * weather" a few days ahead, from the dataset KNMI-public-weather-warnings on the KNMI Data Platform (CC BY 4.0). This is
 * the same set the KNMI shows on its website and in its app.
 *
 * Each JSON file is a complete snapshot of every warning known at that moment; a new one is published whenever a warning
 * changes, and at least once a day (the 05:30 UTC heartbeat). The adapter asks for the newest file name, and downloads it
 * only when the name has changed. A warning part counts for Eindhoven when its area covers a point of the city's bounds.
 * Only operational warnings are shown: test publications and test warning sets are skipped, as KNMI asks.
 *
 * Needs KNMI_API_KEY: a free key of the Data Platform (developer.dataplatform.knmi.nl). The anonymous key KNMI publishes
 * works too, but all its users share one limit and it was exhausted when this was built, so a key of your own is better.
 * Documentation: dataplatform.knmi.nl/dataset/docs/knmi-public-weather-warnings-1-0
 */
const ID = 'knmi-warnings', API = 'https://api.dataplatform.knmi.nl/open-data/v1/datasets/KNMI-public-weather-warnings/versions/1.0/files';
const PAGE = 'https://www.knmi.nl/nederland-nu/weer/waarschuwingen/noord-brabant';
let last: { file: string; ev: CityEvent[] } | undefined;

type Ring = [number, number][];
const PHEN: Record<string, string> = { fog: 'fog', 'road-ice': 'slippery roads', 'roadice': 'slippery roads', 'high-temperature': 'heat', 'low-temperature': 'cold', rain: 'heavy rain', snow: 'snow', thunderstorm: 'thunderstorms', waterspouts: 'waterspouts', wind: 'wind gusts' };
const phen = (p: string) => PHEN[String(p).toLowerCase().replace(/[_ ]/g, '-')] ?? String(p).toLowerCase().replace(/[-_]/g, ' ');
const SEV: Record<string, 1 | 2 | 3> = { yellow: 1, orange: 2, red: 3 };

/** Point in polygon (ray casting), with rings of [lon, lat] as GeoJSON has them. */
function inside(lon: number, lat: number, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
function rings(g: any): Ring[] {
  if (g?.type === 'Polygon') return g.coordinates?.slice(0, 1) ?? [];
  if (g?.type === 'MultiPolygon') return (g.coordinates ?? []).map((p: Ring[]) => p[0]).filter(Boolean);
  return [];
}
/** Does the area cover Eindhoven: its centre, a corner of the bounds, or does a vertex of the area lie inside the bounds? */
export function covers(area: any, b = BOUNDS, c = CENTER): boolean {
  const pts: [number, number][] = [[c.lon, c.lat], [b.west, b.south], [b.west, b.north], [b.east, b.south], [b.east, b.north]];
  return rings(area).some((r) => pts.some(([x, y]) => inside(x, y, r)) || r.some(([x, y]) => inBounds(y, x)));
}

const clock = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);

/** Turn one snapshot into events for the parts that cover Eindhoven. */
export function warnings(doc: any, now = Date.now()): CityEvent[] {
  if (doc?.metadata?.publication_type === 'test') return [];
  const out: CityEvent[] = [];
  for (const w of doc?.warnings ?? []) {
    if (w.operational_status !== 'Actual' || w.status !== 'active') continue;
    const pdw = w.warning_type === 'potentially-dangerous-weather', en = w.texts?.en ?? {}, what = phen(w.phenomenon);
    for (const p of w.parts ?? []) {
      if (p.status !== 'active' || !covers(p.area)) continue;
      const start = ts(p.onset), end = ts(p.expires); if (end && end < now) continue;
      const color = String(p.color ?? '').toLowerCase(), code = color ? `Code ${color}` : 'Warning';
      const when = (start && start > now + 3600e3 ? ` from ${clock(start)}` : '') + (end ? ` until ${clock(end)}` : '');
      const title = (pdw ? `Possibly dangerous weather: ${what}` : `${code}: ${what}`) + when;
      const g = p.guidance?.en ?? {}, desc = [en.headline, en.description, g.impact, g.instruction && String(g.instruction).split('|').join('. ')].filter(Boolean).join('. ');
      out.push({
        id: `${ID}:${p.part_uuid}`, kind: 'weather-alert', source: ID, title, detail: plain(desc.replace(/\.\./g, '.'), 700) || undefined,
        place: p['area description']?.en ?? p.area_description?.en, t: ts(p.version_dt) ?? ts(w.version_dt) ?? now, start, end,
        severity: pdw ? 0 : SEV[color] ?? 1, basis: 'estimated', url: PAGE, expires: end,
        props: { event: w.phenomenon, color: color || undefined, probability: p.probability_percentage_range ? `${p.probability_percentage_range}%` : undefined, certainty: p.certainty, type: pdw ? 'potentially dangerous weather' : 'warning', issuer: 'KNMI' },
      });
    }
  }
  return out;
}

export default defineAdapter({
  id: ID,
  intervalMs: 5 * 60e3,
  staleAfterMs: 36 * 3600e3,   // a file comes at least once a day; between them the last one still holds
  requires: ['KNMI_API_KEY'],
  async poll(ctx) {
    const headers = { Authorization: ctx.secret('KNMI_API_KEY')! };
    const list = await ctx.json(`${API}?orderBy=filename&sorting=desc&maxKeys=20`, { headers });
    const file = (list.files ?? []).map((f: any) => String(f.filename)).find((n: string) => /^public_warnings_.*\.json$/.test(n));
    if (!file) throw new Error('no JSON snapshot in the KNMI warnings dataset');
    if (last?.file !== file) {
      const u = await ctx.json(`${API}/${encodeURIComponent(file)}/url`, { headers });
      const doc = await ctx.json(u.temporaryDownloadUrl, { timeoutMs: 30e3, maxBytes: 20e6 });
      if (Array.isArray(doc.warnings) && doc.num_warning_sets != null && doc.num_warning_sets !== doc.warnings.length) throw new Error(`snapshot ${file} is incomplete`);
      last = { file, ev: warnings(doc) };
    }
    ctx.setEvents(last!.ev.filter((e) => !e.end || e.end > Date.now()));
  },
});
