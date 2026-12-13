import { CITY } from '../../../../shared/city.ts';
import type { Entity } from '../../../../shared/model.ts';
import { defineAdapter, plain, type AdapterContext } from '../../../../server/src/core/adapter.ts';

const STATIONS = 'https://services8.arcgis.com/dmR647kStmcYa6EN/arcgis/rest/services/';
const CHART = 'https://services.hydrologic.com/impact-classifier/chart/timeseries';
const HOUR = 3600e3, DAY = 24 * HOUR;
type Kind = 'surface' | 'ground';
const FEEDS = {
  surface: { service: 'wsdd_dommelportaal_waterhoogte_alle_locaties', guid: 'b5b2a9bd-165c-4b9d-b791-6b0ea036b28a', ylabel: 'Waterhoogte (m NAP)', prefix: 'Gemeten waterhoogte - ' },
  ground: { service: 'wsdd_dommelportaal_grondwater_waterschap', guid: 'f998dd19-1efa-4870-a555-fe47cef759c6', ylabel: 'Grondwaterstand (m NAP)', prefix: 'Grondwaterstand - ' },
} as const;
export const DOMMEL_SOURCE = 'groundwater-dommel';
type Station = { attributes?: { Naam?: unknown; Grafiek?: unknown }; geometry?: { x?: number; y?: number } };
type Catalog = { features?: Station[]; error?: unknown; exceededTransferLimit?: boolean };
type Sample = { sourceTime: string; value: number };
export type DommelReading =
  | { status: 'unavailable' }
  | { status: 'current' | 'stale'; latest: Sample; comparison?: Sample };

const codeOK = (s: string) => /^[\p{L}\p{N}_. -]{1,100}$/u.test(s);
function codeOf(raw: unknown, kind: Kind) {
  if (typeof raw !== 'string') return;
  try {
    const u = new URL(raw), code = u.searchParams.get('location_code') ?? '';
    if (u.origin + u.pathname === CHART && !u.username && !u.password && u.searchParams.get('layer_guid') === FEEDS[kind].guid && codeOK(code)) return code;
  } catch { /* a bad catalog row is not a meetpunt */ }
}

function chartUrl(kind: Kind, code: string, render = false) {
  const u = new URL(CHART + (render ? '/render' : ''));
  u.search = new URLSearchParams({ layer_guid: FEEDS[kind].guid, location_code: code }).toString();
  return u.href;
}

export function dommelStations(d: Catalog, kind: Kind, now: number): Entity[] {
  if (d.error || d.exceededTransferLimit || !Array.isArray(d.features)) throw new Error('incomplete Dommel station catalog');
  const b = CITY.bounds, out = new Map<string, Entity>();
  for (const f of d.features) {
    const g = f.geometry, a = f.attributes;
    if (!g || typeof g.x !== 'number' || typeof g.y !== 'number' || !Number.isFinite(g.x) || !Number.isFinite(g.y)
      || g.x < b.west || g.x > b.east || g.y < b.south || g.y > b.north) continue;
    const code = codeOf(a?.Grafiek, kind), name = typeof a?.Naam === 'string' ? plain(a.Naam, 140) : '';
    if (!code || !name) continue;
    const id = DOMMEL_SOURCE + ':' + kind + ':' + code;
    out.set(id, { id, kind: 'gauge', source: DOMMEL_SOURCE, basis: 'observed', t: now, lat: g.y, lon: g.x,
      label: kind === 'ground' ? 'Peilbuis ' + name : name,
      props: { url: chartUrl(kind, code) } });
  }
  if (!out.size) throw new Error('no Dommel stations inside the city bounds');
  return [...out.values()];
}

/** Read one complete JSON object/array from Plotly's invocation, without executing any provider code. */
function takeJson(s: string, from: number): { v: unknown; end: number } {
  let i = from;
  while (/\s/.test(s[i] ?? '')) i++;
  if (s[i] !== '[' && s[i] !== '{') throw new Error('Dommel chart arguments changed');
  const start = i;
  let depth = 0, quoted = false, escape = false;
  for (; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (escape) escape = false;
      else if (c === '\\') escape = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return { v: JSON.parse(s.slice(start, i + 1)), end: i + 1 };
  }
  throw new Error('truncated Dommel chart JSON');
}

function values(y: unknown, n: number): unknown[] {
  if (Array.isArray(y) && y.length === n) return y;
  if (!y || typeof y !== 'object') throw new Error('missing Dommel values');
  const { dtype, bdata } = y as { dtype?: unknown; bdata?: unknown };
  if ((dtype !== 'f4' && dtype !== 'f8') || typeof bdata !== 'string'
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(bdata)) throw new Error('unknown Dommel value format');
  const width = dtype === 'f4' ? 4 : 8, b = Buffer.from(bdata, 'base64');
  if (b.length !== n * width) throw new Error('mismatched Dommel value count');
  return Array.from({ length: n }, (_, i) => width === 4 ? b.readFloatLE(i * width) : b.readDoubleLE(i * width));
}

export function parseDommelChart(html: string, kind: Kind, now: number): DommelReading {
  const match = /Plotly\.newPlot\(\s*"chart"\s*,/.exec(html);
  if (!match) {
    if (/geen (?:gegevens|data|meetgegevens)|no data available/i.test(html)) return { status: 'unavailable' };
    throw new Error('Dommel chart not recognized');
  }
  const traces = takeJson(html, match.index + match[0].length);
  const sep = /^\s*,/.exec(html.slice(traces.end, traces.end + 30));
  if (!sep) throw new Error('Dommel chart layout missing');
  const layout = takeJson(html, traces.end + sep[0].length).v as { yaxis?: { title?: { text?: string } } };
  const expected = FEEDS[kind];
  if (layout.yaxis?.title?.text !== expected.ylabel || !Array.isArray(traces.v)) throw new Error('unexpected Dommel chart unit');
  const measured = traces.v.filter((v) => typeof v?.name === 'string' && v.name.startsWith(expected.prefix));
  if (measured.length !== 1) return { status: 'unavailable' }; // no mixing different sensors/references
  const x = measured[0].x;
  if (!Array.isArray(x) || !x.length || x.length > 20000) return { status: 'unavailable' };
  const y = values(measured[0].y, x.length), byTime = new Map<number, Sample | null>();
  for (let i = 0; i < x.length; i++) {
    const t = x[i], v = y[i];
    // The portal's axes have no time zone. Preserve its exact wall time; do not silently relabel as UTC.
    if (typeof t !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/.test(t)
      || typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 200) continue;
    const clock = t.slice(0, 19), ms = Date.parse(clock + 'Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== clock || ms > now + 2 * HOUR) continue;
    if (!byTime.has(ms)) byTime.set(ms, { sourceTime: clock, value: v });
    else if (byTime.get(ms)?.value !== v) byTime.set(ms, null); // ambiguous duplicate, e.g. clock change
  }
  const samples = [...byTime].filter((r): r is [number, Sample] => r[1] !== null).sort((a, b) => b[0] - a[0]);
  const top = samples[0];
  if (!top) return { status: 'unavailable' };
  // Two hours' conservative allowance for zone-less Dutch timestamps, never a flood or drought threshold.
  if (now - top[0] > (kind === 'surface' ? 2 * DAY : 7 * DAY) + 2 * HOUR) return { status: 'stale', latest: top[1] };
  const target = top[0] - (kind === 'surface' ? DAY : 7 * DAY), tolerance = kind === 'surface' ? HOUR : DAY;
  let comparison: [number, Sample] | undefined;
  for (const s of samples.slice(1)) {
    if (Math.abs(s[0] - target) <= tolerance && (!comparison || Math.abs(s[0] - target) < Math.abs(comparison[0] - target))) comparison = s;
  }
  return { status: 'current', latest: top[1], ...(comparison ? { comparison: comparison[1] } : {}) };
}

export async function dommelReading(ctx: AdapterContext, station: Entity): Promise<DommelReading> {
  const kind: Kind = station.id.startsWith(DOMMEL_SOURCE + ':ground:') ? 'ground' : 'surface';
  const code = station.id.slice((DOMMEL_SOURCE + ':' + kind + ':').length);
  if (!codeOK(code) || station.props.url !== chartUrl(kind, code)) return { status: 'unavailable' };
  const html = await ctx.text(chartUrl(kind, code, true), { timeoutMs: 12000, maxBytes: 2e6 });
  return parseDommelChart(html, kind, Date.now());
}

export default defineAdapter({
  id: DOMMEL_SOURCE,
  intervalMs: 6 * HOUR,
  async poll(ctx) {
    const { west, south, east, north } = CITY.bounds;
    const q = new URLSearchParams({ where: '1=1', geometry: [west, south, east, north].join(','), geometryType: 'esriGeometryEnvelope',
      inSR: '4326', outSR: '4326', outFields: 'Naam,Grafiek', resultRecordCount: '2000', f: 'json' });
    // Keep the last good catalog on either source failure. Catalog timestamps are not water readings.
    const all = await Promise.all((['surface', 'ground'] as const).map(async (kind) =>
      dommelStations(await ctx.json<Catalog>(STATIONS + FEEDS[kind].service + '/FeatureServer/0/query?' + q, { timeoutMs: 15000, maxBytes: 2e6 }), kind, Date.now())));
    ctx.setEntities(all.flat());
  },
});

