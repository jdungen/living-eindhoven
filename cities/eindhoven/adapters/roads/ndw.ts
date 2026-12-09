import { gunzipSync } from 'node:zlib';
import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent, type EventKind } from '../../../../shared/model.ts';

/**
 * Road closures, roadworks and incidents in and around Eindhoven and Oirschot from the NDW (Nationale Databank
 * Wegverkeersgegevens) open data: the current picture (actueel_beeld, incidents and works on the main roads) and the
 * temporary traffic measures municipalities and road authorities file (tijdelijke_verkeersmaatregelen_afsluitingen).
 * Both are DATEX II XML, gzipped. Only situations with a point or line inside the bounds are kept.
 */
const ID = 'ndw-roads', BASE = 'https://opendata.ndw.nu/';
const FILES = ['actueel_beeld.xml.gz', 'tijdelijke_verkeersmaatregelen_afsluitingen.xml.gz'];
type P = [number, number];
const tag = (x: string, t: string) => new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`).exec(x)?.[1];
const CAUSE: Record<string, string> = { roadMaintenance: 'road works', roadworks: 'road works', constructionWork: 'construction', accident: 'accident', vehicleObstruction: 'stranded vehicle', event: 'event', publicEvent: 'event', other: '' };
const MGMT: Record<string, string> = { roadClosed: 'Road closed', carriagewayClosures: 'Road closed', laneClosures: 'Lane closed', narrowLanes: 'Narrow lanes', singleAlternateLineTraffic: 'One lane, alternating', contraflow: 'Contraflow', hardShoulderRunning: 'Hard shoulder in use', rushHourLaneInOperation: 'Rush-hour lane open', other: 'Traffic measure' };

export function situations(xml: string, now = Date.now()): CityEvent[] {
  const out: CityEvent[] = [];
  for (const m of xml.matchAll(/<sit:situation id="([^"]+)">([\s\S]*?)<\/sit:situation>/g)) {
    const [, id, x] = m;
    const pts: P[] = [...x.matchAll(/<loc:latitude>([-\d.]+)<\/loc:latitude>\s*<loc:longitude>([-\d.]+)<\/loc:longitude>/g)].map((a) => [+a[1], +a[2]]);
    for (const pl of x.matchAll(/<loc:posList>([^<]*)<\/loc:posList>/g)) { const v = pl[1].trim().split(/\s+/).map(Number); for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); }
    const inside = pts.filter((p) => inBounds(p[0], p[1])); if (!inside.length) continue;
    const type = /xsi:type="sit:(\w+)"/.exec(x)?.[1] ?? '', mg = tag(x, 'sit:roadOrCarriagewayOrLaneManagementType'), cause = tag(x, 'sit:causeType') ?? '';
    const start = Date.parse(tag(x, 'com:overallStartTime') ?? ''), end = Date.parse(tag(x, 'com:overallEndTime') ?? '');
    if (Number.isFinite(end) && end < now) continue;
    let kind: EventKind = 'traffic', title = 'Traffic';
    if (type === 'RoadOrCarriagewayOrLaneManagement') { title = MGMT[mg ?? 'other'] ?? 'Traffic measure'; kind = /Closed|closed/.test(title) ? 'road-closure' : cause === 'roadMaintenance' || cause === 'roadworks' ? 'construction' : 'traffic'; }
    else if (type === 'MaintenanceWorks' || type === 'ConstructionWorks' || type === 'Roadworks') { kind = 'construction'; title = 'Road works'; }
    else if (type === 'VehicleObstruction') { kind = 'traffic'; title = 'Stranded vehicle'; }
    else if (type === 'Accident') { kind = 'crash'; title = 'Accident'; }
    else if (type === 'SpeedManagement') { kind = 'traffic'; title = 'Lower speed limit'; }
    else if (type === 'AbnormalTraffic') { kind = 'traffic'; title = 'Traffic jam'; }
    else if (type === 'GeneralNetworkManagement') continue;   // bridge openings and other notices: none found here when tested
    const why = CAUSE[cause] ?? cause.replace(/([A-Z])/g, ' $1').toLowerCase(), by = tag(x, 'com:value'), mid = inside[Math.floor(inside.length / 2)];
    const path = pts.length > 1 ? pts.filter((_, i) => i % Math.ceil(pts.length / 60) === 0 || i === pts.length - 1).map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]) : undefined;
    out.push({
      id: `${ID}:${id}`, kind, source: ID, title: why ? `${title} (${why})` : title, detail: by ? `Reported by ${by}.` : undefined, lat: mid[0], lon: mid[1],
      t: Date.parse(tag(x, 'sit:situationVersionTime') ?? '') || now, start: Number.isFinite(start) ? start : undefined, end: Number.isFinite(end) ? end : undefined,
      severity: kind === 'road-closure' || kind === 'crash' ? 1 : 0, basis: 'observed', expires: now + 30 * 60e3,
      props: { ...(path ? { path } : {}), authority: by, situation: type },
    });
  }
  return out;
}

export default defineAdapter({
  id: ID,
  intervalMs: 5 * 60e3,
  staleAfterMs: 30 * 60e3,
  async poll(ctx) {
    const ev = new Map<string, CityEvent>();
    for (const f of FILES) {
      const b = await ctx.buffer(BASE + f, { timeoutMs: 60e3, maxBytes: 8e6 });
      const xml = (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b, { maxOutputLength: 200e6 }) : b).toString('utf8');
      for (const e of situations(xml)) ev.set(e.id, e);
    }
    ctx.setEvents([...ev.values()]);
  },
});
