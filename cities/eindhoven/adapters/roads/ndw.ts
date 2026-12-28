import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent, type EventKind } from '../../../../shared/model.ts';
import { ENV, permitFor, permits, type Found } from '../events/gemeenteblad.ts';
import { elements } from './ndw-reistijden.ts';

/**
 * Road closures, roadworks and incidents in and around Eindhoven and Oirschot from the NDW (Nationale Databank
 * Wegverkeersgegevens) open data: the current picture (actueel_beeld, incidents and works on the main roads) and the
 * temporary traffic measures municipalities and road authorities file (tijdelijke_verkeersmaatregelen_afsluitingen).
 * Both are DATEX II XML, gzipped. Only situations with a point or line inside the bounds are kept.
 * Planned works and events come from the planning feed (planningsfeed_wegwerkzaamheden_en_evenementen), the data behind
 * Rijkswaterstaat's own announcements of road works: about 170 MB unzipped, so it is read once an hour. A situation that
 * has not started yet is basis "scheduled", with its dates. The text of Rijkswaterstaat's announcement is shown; a
 * municipality's notes are not, as they can name contractors or people. Events are the exception: their kind (fair,
 * market, football match), the municipality's own label (causeDescription, e.g. "Braderie") and the public comments
 * ("Afsluiting parkeerterrein Markt") say which event closes the road, so those are shown, without stock phrases and
 * without any line that looks like a contact person, phone number or e-mail address. NDW carries no event name field.
 */
const ID = 'ndw-roads', BASE = 'https://opendata.ndw.nu/';
const FILES = ['actueel_beeld.xml.gz', 'tijdelijke_verkeersmaatregelen_afsluitingen.xml.gz'], PLANNED = 'planningsfeed_wegwerkzaamheden_en_evenementen.xml.gz';
let planned: { at: number; ev: CityEvent[] } | undefined;
const ROAD = /\b([AN]\d{1,3})\b/;
type P = [number, number];
const clip = (t: string, n = 300) => (t.length > n ? t.slice(0, n - 3) + '...' : t);
const tag = (x: string, t: string) => new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`).exec(x)?.[1];
const CAUSE: Record<string, string> = { roadMaintenance: 'road works', roadworks: 'road works', constructionWork: 'construction', accident: 'accident', vehicleObstruction: 'stranded vehicle', event: 'event', publicEvent: 'event', other: '' };
const EVENT: Record<string, string> = { fair: 'fair', market: 'market', festival: 'festival', footballMatch: 'football match', sportsMeeting: 'sports event', concert: 'concert', parade: 'parade', procession: 'procession', exhibition: 'exhibition', show: 'show', theatre: 'theatre' };
const unxml = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
// stock phrases a municipality's planning tool fills in by itself; "Beperking 1: ..." keeps what follows the colon
const STOCK = /^(weg dicht in beide richtingen|weg dicht in (één|een) richting|beperking \d+|omleiding \d+|snelheidsbeperking|overig)\.?$/i;
// people, phone numbers and mail addresses stay out, as do contractors
const PRIVATE = /contactpersoon|\b(dhr|mevr|mw|dhr\/mevr)\.|telefoon|\btel\.|@|\b\d{3,4}[- ]?\d{6,7}\b|\b06[- ]?\d{8}\b|\b14 ?0\d{2}\b|aannemer|uitvoerder|^gemeente [^:]+:/i;
/** Public text of an event situation: what the municipality wrote for road users, minus stock phrases and contact details. */
export function eventText(x: string): string[] {
  const out: string[] = [];
  for (const m of x.matchAll(/<sit:(generalPublicComment|reroutingItineraryDescription)>([\s\S]*?)<\/sit:\1>/g))
    for (const v of m[2].matchAll(/<com:value(?: [^>]*)?>([^<]*)<\/com:value>/g)) {
      const t = unxml(v[1]).replace(/^(beperking|omleiding) \d+:\s*/i, '').replace(/\s+/g, ' ').trim().replace(/[;,]$/, '');
      if (t.length < 4 || STOCK.test(t) || PRIVATE.test(t) || out.some((o) => o.toLowerCase() === t.toLowerCase())) continue;
      out.push(t);
    }
  return out;
}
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
    else if (type === 'PublicEvent') { kind = 'traffic'; title = 'Event on the road'; }
    // an event closure: the situation's records together say what kind of event and what is closed
    const isEvent = type === 'PublicEvent' || cause === 'publicEvent';
    const evType = isEvent ? EVENT[tag(x, 'sit:publicEventType') ?? ''] : undefined;
    const label = isEvent ? [...x.matchAll(/<sit:causeDescription>[\s\S]*?<com:value(?: [^>]*)?>([^<]*)<\/com:value>/g)].map((a) => unxml(a[1]).trim()).find((t) => t && !/^overig$/i.test(t)) : undefined;
    const notes = isEvent ? eventText(x) : [];
    if (isEvent && evType) title = type === 'PublicEvent' ? `Event on the road: ${evType}` : `${title} (${evType})`;
    else if (type === 'ReroutingManagement') { kind = 'traffic'; title = 'Diversion'; }
    else if (type === 'GeneralNetworkManagement') continue;   // bridge openings and other notices: none found here when tested
    const why = CAUSE[cause] ?? cause.replace(/([A-Z])/g, ' $1').toLowerCase(), by = tag(x, 'com:value'), mid = inside[Math.floor(inside.length / 2)];
    // Rijkswaterstaat's own public text ("Op de A58 van Tilburg richting Eindhoven is ..."); never a municipality's internal notes
    const texts = [...x.matchAll(/<com:value lang="nl">([^<]*)<\/com:value>/g)].map((a) => a[1].trim()), rws = id.startsWith('RWS');
    const road = texts.map((t) => ROAD.exec(t)?.[1]).find(Boolean), say = rws ? texts.find((t) => /^(Op de|Op het|In verband met|Nachtafsluiting|Afsluiting)/.test(t)) : undefined;
    const future = Number.isFinite(start) && start > now;
    const path = pts.length > 1 ? pts.filter((_, i) => i % Math.ceil(pts.length / 60) === 0 || i === pts.length - 1).map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]) : undefined;
    out.push({
      id: `${ID}:${id}`, kind, source: ID, title: (rws && road ? `${road}: ` : '') + (why && !evType && !title.toLowerCase().includes(why) ? `${title} (${why})` : title), detail: [say && (say.length > 240 ? say.slice(0, 237) + '...' : say), notes.length ? clip(notes.join(' · ')).replace(/([^.!?])$/, '$1.') : '', by ? `Reported by ${by}.` : ''].filter(Boolean).join(' ') || undefined, lat: mid[0], lon: mid[1],
      t: Date.parse(tag(x, 'sit:situationVersionTime') ?? '') || now, start: Number.isFinite(start) ? start : undefined, end: Number.isFinite(end) ? end : undefined,
      severity: kind === 'road-closure' || kind === 'crash' ? 1 : 0, basis: future ? 'scheduled' : 'observed', expires: now + (future ? 3 * 3600e3 : 30 * 60e3),
      props: { ...(path ? { path } : {}), authority: by, situation: type, ...(isEvent ? { isEvent: true } : {}), ...(label ? { event: label } : {}), ...(road ? { road } : {}) },
    });
  }
  return out;
}

/**
 * The situations of a gzipped file, read one at a time: the planning feed is about 170 MB unzipped. What is kept is a
 * copy that owns its strings. A name cut out of the text shares the memory of all of it, so without the copy a handful
 * of events held the whole feed until the next hourly read, which then needed room for two of them.
 */
export async function read(gz: Buffer, now = Date.now()): Promise<CityEvent[]> {
  const out: CityEvent[] = [];
  for await (const x of elements(gz, 'sit:situation')) for (const e of situations(x, now)) out.push(JSON.parse(JSON.stringify(e)));
  return out;
}

/** An event closure named after the permit behind it, when the Gemeenteblad has one close by for the same days. */
export function named(e: CityEvent, list: Found[]): CityEvent {
  if (!e.props.isEvent || e.lat == null || e.lon == null || !list.length) return e;
  const f = permitFor(list, [e.lat, e.lon], e.start, e.end); if (!f) return e;
  const label = typeof e.props.event === 'string' ? e.props.event : undefined;
  return {
    ...e, title: `Event on the road: ${f.name}`, url: e.url ?? f.url,
    props: { ...e.props, event: f.name, ...(label && label.toLowerCase() !== f.name.toLowerCase() ? { type: label } : {}), permit: f.id },
  };
}

export default defineAdapter({
  id: ID,
  intervalMs: 5 * 60e3,
  staleAfterMs: 30 * 60e3,
  async poll(ctx) {
    const ev = new Map<string, CityEvent>();
    for (const f of FILES) {
      const b = await ctx.buffer(BASE + f, { timeoutMs: 60e3, maxBytes: 8e6 });
      for (const e of await read(b)) ev.set(e.id, e);
    }
    if (!planned || Date.now() - planned.at > 3600e3) {
      try {
        const b = await ctx.buffer(BASE + PLANNED, { timeoutMs: 120e3, maxBytes: 40e6 });
        planned = { at: Date.now(), ev: await read(b) };
      } catch (e) { ctx.log(`planned works: ${(e as Error).message}`); }
    }
    // the current files describe what is on the road now; the plan fills in what is still to come
    for (const e of planned?.ev ?? []) if (!ev.has(e.id) && (!e.end || e.end > Date.now())) ev.set(e.id, e);
    const list = (ctx.getEnv(ENV)?.value as Found[] | undefined) ?? permits();
    ctx.setEvents([...ev.values()].map((e) => named(e, list)));
  },
});
