import { defineAdapter, localTime, plain } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent, type EventKind } from '../../../../shared/model.ts';

/**
 * Event permits from the Gemeenteblad. Municipalities publish every event permit they grant (evenementenvergunning) in
 * their Gemeenteblad, with the event's name and dates in the title or text and its place as a point or outline. They are
 * read from the official publications search (SRU) of overheid.nl, as the military exercises are. Government publications
 * carry no copyright.
 *
 * The permits are shown as events of their own, and they give a name to the road closures NDW reports for an event: NDW
 * has no field for that. A permit is linked to a closure when it is close by (within 400 m) and its dates overlap.
 * Only the event's name, municipality and dates are shown: the address in a title can be someone's home, and the text
 * names civil servants and organisers.
 */
const ID = 'gemeenteblad-events', SRU = 'https://repository.overheid.nl/sru';
const PAGE = (id: string) => `https://zoek.officielebekendmakingen.nl/${id}.html`;
const DOC = (id: string) => { const [, y] = id.split('-'); return `https://repository.overheid.nl/frbr/officielepublicaties/gmb/${y}/${id}/1/xml/${id}.xml`; };
/** Municipalities inside or touching the bounds. Meierijstad files most permits as omgevingsvergunning and is not read. */
export const TOWNS = ['Eindhoven', 'Helmond', 'Oirschot', 'Veldhoven', 'Son en Breugel', 'Nuenen, Gerwen en Nederwetten', 'Nuenen', 'Geldrop-Mierlo', 'Best', 'Waalre', 'Valkenswaard', 'Someren', 'Eersel', 'Laarbeek', 'Heeze-Leende', 'Cranendonck', 'Asten', 'Deurne', 'Gemert-Bakel', 'Bergeijk', 'Oisterwijk', 'Boxtel', 'Sint-Michielsgestel'];

type P = [number, number];
export interface Permit { id: string; title: string; abstract: string; town: string; date?: string; pts: P[]; text?: string; xml?: string }
export interface Found { id: string; name: string; applied: boolean; days?: [number, number][]; town: string; start: number; end: number; lat: number; lon: number; pts: P[]; url: string }

const MONTHS: Record<string, number> = { januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6, juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12 };
const MONTH = Object.keys(MONTHS).join('|');
const pad = (n: number) => String(n).padStart(2, '0');
const day = (y: number, m: number, d: number) => localTime(`${y}-${pad(m)}-${pad(d)} 00:00`)!;

/** The records of an SRU response, found with indexOf: a regular expression with a lazy [\s\S]*? over a response of
 *  many megabytes keeps a backtracking entry per character and ran the server out of heap (14-12-2026). */
function sruRecords(xml: string): string[] {
  const out: string[] = []; let i = 0;
  for (;;) { const a = xml.indexOf('<sru:record>', i); if (a < 0) break; const b = xml.indexOf('</sru:record>', a); if (b < 0) break; out.push(xml.slice(a + 12, b)); i = b + 13; }
  return out;
}

/** Records of an SRU response (gzd): id, title, summary, municipality and the place, as [lat, lon] points. */
export function permitRecords(xml: string): Permit[] {
  return sruRecords(xml).map((r) => {
    const g = (t: string) => new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`).exec(r)?.[1];
    const geo = [...r.matchAll(/<overheidwetgeving:(?:locatiepunt|locatiegebied)>([^<]*)</g)].map((a) => a[1]).join(' ');
    const nums = (geo.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number), pts: P[] = [];
    // WGS84 pairs come as "lat lon" for points and "lon lat" in WKT outlines: the latitude is the one near 51
    for (let i = 0; i + 1 < nums.length; i += 2) { const [a, b] = [nums[i], nums[i + 1]]; pts.push(a > 45 && a < 56 ? [a, b] : [b, a]); }
    return {
      id: g('dcterms:identifier') ?? '', title: plain(g('dcterms:title') ?? '', 400), abstract: plain(g('dcterms:abstract') ?? '', 400),
      town: plain(g('overheidwetgeving:ligtInGemeente') ?? g('dcterms:creator') ?? '', 80), date: g('dcterms:available') ?? g('dcterms:date') ?? undefined,
      pts, xml: /<gzd:itemUrl manifestation="xml">([^<]+)</.exec(r)?.[1],
    };
  }).filter((p) => /^gmb-\d{4}-\d+$/.test(p.id));
}

/** The publication's text, without the notice on objections and the contact details that follow it. */
export function permitText(xml: string): string {
  const t = xml.replace(/<\/(al|li|p|titel|kop)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n');
  const end = /\n(Bezwaar|Tegen (dit|deze)|Wilt u|Meer informatie|Heeft u vragen|Contact)/i.exec(t)?.index;
  return t.slice(0, Math.min(end ?? t.length, 4000));
}

/** The event's name: "Vergunning voor het organiseren van Groenbeurs Brabant op 13 en 14 januari 2027 aan ..." gives
 *  "Groenbeurs Brabant"; "Evenementenvergunning ‘Winterparadijs Boxtel’, Markt, Boxtel" gives "Winterparadijs Boxtel";
 *  "Toestemming voor het evenement Winter Event van 11 december ..." gives "Winter Event". */
/** Words that are not an event's name. */
const GENERIC = /^(meerjarenvergunning.*|verleend|aangevraagd|ingetrokken|geweigerd|organiseren|evenement(en)?|evenementen?vergunning( aanvragen| aanvraag)?|vergunning|aanvraag|plaatsen|melding|ontheffing)$/i;
/** Parts of a parade or other things that need a permit but are no event of their own: a trailer, a bar on wheels, a tent. */
export const NOT_AN_EVENT = /privaat laden|laadpaal|oplegger|tapwagen|partytent|\btent\b|kraampje|bierkar|livestream|tribunewagen|\btaxi\b|tijdens (de )?(carnavals)?optocht|langs (de )?(carnavals)?optocht|terras|standplaats|bouwkeet|container|steiger|overkapping|buitenbar|toiletten/i;
const STOP = `\\s+(?:op|van|vanaf|aan|in de periode|op de dagen|d\\.d\\.|te|ter hoogte van|in (?:het|de)|bij|met ingang van|gedurende|tijdens de periode)\\s+`;
const DATE = `(?:[a-z]+dag\\s+)?\\d{1,2}(?:\\s|-|,|$)`;
export function permitName(title: string, abstract = ''): string | undefined {
  const tidy = (n?: string) => {
    if (!n) return undefined;
    n = n.trim().replace(/[.,;:]$/, '').replace(/^(?:het|de|een)\s+/i, '').replace(/^(?:organis(?:eren|atie)|houden)\s+(?:van\s+)?(?:het\s+|de\s+|een\s+)?/i, '')
      .replace(/^(?:(?:ontvangen\s+|ingekomen\s+)?aanvraag\s+)?(?:evenementen?vergunning|vergunning)\s+(?:voor\s+)?/i, '')
      .replace(/^(?:evenement|activiteit)\s+/i, '').replace(/^(?:het|de|een)\s+/i, '');
    if (n.length > 60) n = n.split(/,|\s+[-–]\s+/)[0];
    n = n.replace(/\s+[-–]\s+(evenementen?vergunning|vergunning|aanvraag).*$/i, '').replace(/^evenementen\s+/i, '').trim();
    if (n.length < 3 || n.length > 70 || GENERIC.test(n)) return undefined;
    return n;
  };
  // quotes, but not the apostrophe of 't or 's ("Venijn in 't Klein")
  const quoted = /(?:[‘"“]|(?<![\p{L}\d])'(?![ts]\s))([^’"”]{3,80}?)(?:[’"”]|'(?![\p{L}]))/u.exec(title)?.[1];
  // "Ingekomen evenementenaanvraag: VERSUS Fight Weekend 2027, Adres"
  const colon = /(?:aanvraag|vergunning|melding)\s*:\s*([^,]{3,80})/i.exec(title)?.[1];
  // a bare title is the name itself ("Sinterklaasintocht 2026")
  // "Aanvraag evenementenvergunning Winterdorp Heeze", "Besluit op aanvraag evenementenvergunning Kerstmarkt Woensel West"
  const after = /^[\p{L} ]{0,40}?evenementen?vergunning\s+(?!voor\b|aanvragen\b)(.{3,120})$/iu.exec(title)?.[1]?.replace(new RegExp(`(?:${STOP}|\\s*,).*$`, 'i'), '');
  const core = title.replace(/\s+[-–]\s+(evenementen?vergunning|vergunning|aanvraag).*$/i, '');
  const bare = core.length <= 50 && !/vergunning|aanvraag|besluit|bekendmaking|melding|ontheffing|toestemming|\d{4}\s?[A-Z]{2}\b/i.test(core) ? core : undefined;
  // "... organiseren van X op ...", "... voor (het evenement) X op ...": up to the place or the date
  const lead = new RegExp(`(?:organiseren van|houden van|voor)\\s+(?:het |de |een )?(?:evenement |organiseren van (?:het |de |een )?)?(.{3,120}?)(?:${STOP}.*|\\s*,.*)?$`, 'i');
  const fromTitle = lead.exec(title)?.[1];
  const fromAbs = abstract.replace(new RegExp(`\\s+(?:op|van|vanaf|in de periode(?: van)?)\\s+${DATE}.*$`, 'i'), '').replace(/[\s,]+\d{1,2}-\d{1,2}-\d{4}.*$/, '').replace(/,.*$/, '').replace(/^.*?(?:organiseren|houden) van\s+/i, '');
  let n = tidy(quoted) ?? tidy(colon) ?? tidy(fromTitle) ?? tidy(after) ?? (fromAbs.length > 2 && fromAbs.length < 90 ? tidy(fromAbs) : undefined) ?? tidy(bare);
  if (!n || /\d{4}\s?[A-Z]{2}\b/.test(n) || /@|\b(dhr|mevr)\./i.test(n)) return undefined;   // a postcode or a person: not a name
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** An application (aanvraag) rather than a permit that was granted. */
export const applied = (title: string) => /\baanvraag|\bingediend|\bontvangen\b/i.test(title) && !/\b(verleend|toestemming|besluit|verlening)\b/i.test(title);

/** The days an event runs, from Dutch text: "13 en 14 januari 2027", "16 december 2026 tot en met 3 januari 2027",
 *  "5, 6 en 7 juni". A year left out is taken from what follows or from the publication. Dates on which the permit was
 *  granted or received are skipped. Dates far apart without "tot en met" between them are separate days ("rondgang op
 *  23 januari en optocht op 7 februari"): then the first one that is not over counts. Returns [start of the first day,
 *  end of the last day] in the city's time. */
export function permitDates(text: string, published = Date.now(), now = published): [number, number] | undefined {
  const ok = permitDays(text, published);
  return ok.find(([, e]) => e > now) ?? ok[ok.length - 1];
}

/** All runs of days in the text, in order. */
export function permitDays(text: string, published = Date.now()): [number, number][] {
  const t = text.replace(/\b(verleend|ontvangen|ingediend|besloten|bekendgemaakt|gedagtekend|verzonden)\s+(op|d\.d\.)\s+\d{1,2}\s+\S+\s+\d{4}/gi, ' ')
    .replace(/\b(heeft|hebben)\s+op\s+\d{1,2}\s+\S+\s+\d{4}/gi, ' ').replace(/\b(heeft|hebben|verleend|ontvangen|ingediend)\s+(op\s+)?\d{1,2}-\d{1,2}-\d{4}/gi, ' ')
    .replace(/\b(\d{1,2})-(\d{1,2})-(20\d\d)\b/g, (_, d, m, y) => `${+d} ${Object.keys(MONTHS)[+m - 1] ?? 'x'} ${y}`)
    .replace(/\bop\s+\d{1,2}\s+\S+\s+\d{4}\s+(een|de|het)\s+\S*(vergunning|besluit|aanvraag|melding)/gi, ' ');
  const SEP = `(?:,\\s*en|,|en|t\\/m|tot en m\\w*|tot|-|–)`;
  const re = new RegExp(`((?:\\d{1,2}\\s*${SEP}\\s*(?:[a-z]+dag\\s+)?)*)(\\d{1,2})\\s+(${MONTH})(?:\\s+(\\d{4}))?`, 'gi');
  const hits: { d: number[]; m: number; y?: number; at: number; to: number }[] = [];
  for (const m of t.matchAll(re)) {
    const lead = (m[1].match(/\d{1,2}/g) ?? []).map(Number);
    const ds = /t\/m|tot|-|–/.test(m[1]) && lead.length === 1 ? Array.from({ length: Math.max(0, +m[2] - lead[0] + 1) }, (_, i) => lead[0] + i) : [...lead, +m[2]];
    hits.push({ d: ds, m: MONTHS[m[3].toLowerCase()], y: m[4] ? +m[4] : undefined, at: m.index!, to: m.index! + m[0].length });
  }
  if (!hits.length) return [];
  const pubY = new Date(published).getUTCFullYear();
  for (let i = hits.length - 1; i >= 0; i--) if (!hits[i].y) {
    const next = hits.slice(i + 1).find((h) => h.y);
    hits[i].y = next ? (hits[i].m > next.m ? next.y! - 1 : next.y) : hits[i].m < new Date(published).getUTCMonth() - 1 ? pubY + 1 : pubY;
  }
  // runs of days: joined by "tot en met" between two dates, or no more than three days apart
  const segs: [number, number][] = [];
  for (const [i, h] of hits.entries()) {
    const days = h.d.filter((d) => d >= 1 && d <= 31).map((d) => day(h.y!, h.m, d)).sort((a, b) => a - b);
    const runs: [number, number][] = [];
    for (const d of days) { const r = runs[runs.length - 1]; if (r && d - r[1] <= 2 * 864e5) r[1] = d + 864e5; else runs.push([d, d + 864e5]); }
    const joined = i > 0 && /^\s*(?:t\/m|tot en m\w*|tot|-|–)\s*(?:[a-z]+dag\s+)?$/i.test(t.slice(hits[i - 1].to, h.at));
    for (const [j, [s, e]] of runs.entries()) {
      const last = segs[segs.length - 1];
      if (last && ((joined && j === 0) || (s >= last[0] && s - last[1] <= 2 * 864e5) || (s < last[1] && e > last[0]))) { last[0] = Math.min(last[0], s); last[1] = Math.max(last[1], e); }
      else segs.push([s, e]);
    }
  }
  // the same days can be named twice (title and summary): merge what overlaps
  const out: [number, number][] = [];
  for (const g of segs.filter(([s, e]) => e - s <= 190 * 864e5).sort((a, b) => a[0] - b[0])) {
    const l = out[out.length - 1];
    if (l && g[0] <= l[1]) l[1] = Math.max(l[1], g[1]); else out.push([g[0], g[1]]);
  }
  return out;
}

const KIND: [RegExp, EventKind][] = [
  [/markt|braderie|beurs|fair\b|rommel|vlooien|snuffel/i, 'market'], [/kermis|festival|carnaval|kerst|winter|ijsbaan|paradijs|feest|oud\s*(en|&)\s*nieuw|koningsdag|dance|party/i, 'festival'],
  [/concert|muziek|optreden|live\b|band/i, 'concert'], [/loop|run\b|marathon|wielren|ronde|toer|tocht|wedstrijd|triatlon|voetbal|sport|wandel/i, 'sports'],
  [/optocht|parade|stoet/i, 'parade'], [/vuurwerk/i, 'fireworks'], [/demonstratie|manifestatie/i, 'demonstration'],
];
const kindOf = (n: string): EventKind => KIND.find(([r]) => r.test(n))?.[1] ?? 'community';
const centre = (pts: P[]): P => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

/** A permit as an event of the city: only when it has a name, dates and a place inside the bounds, and is not over. */
export function permitFound(p: Permit, now = Date.now()): Found | undefined {
  if (NOT_AN_EVENT.test(p.title)) return undefined;
  const name = permitName(p.title, p.abstract);
  const pub = Date.parse(p.date ?? '') || now, when = permitDates(`${p.title}\n${p.abstract}`, pub, now) ?? (p.text ? permitDates(p.text, pub, now) : undefined);
  if (!name || !when || !p.pts.length || when[1] < now) return undefined;
  const src = permitDates(`${p.title}\n${p.abstract}`, pub, now) ? `${p.title}\n${p.abstract}` : p.text ?? '';
  const days = permitDays(src, pub).filter(([, e]) => e > now);
  const ring = p.pts.length > 2 && p.pts[0][0] === p.pts[p.pts.length - 1][0] ? p.pts.slice(0, -1) : p.pts, c = centre(ring);
  if (!inBounds(c[0], c[1])) return undefined;
  return { id: p.id, name, applied: applied(p.title), ...(days.length > 1 ? { days } : {}), town: p.town, start: when[0], end: when[1], lat: +c[0].toFixed(6), lon: +c[1].toFixed(6), pts: p.pts.length > 2 ? p.pts : [], url: PAGE(p.id) };
}

export function permitEvent(f: Found, now = Date.now()): CityEvent {
  const kind = kindOf(f.name);
  const fmt = (t: number) => new Date(t).toLocaleDateString('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short' });
  const days = f.days?.map(([s, e]) => (e - s > 864e5 ? `${fmt(s)} to ${fmt(e - 1)}` : fmt(s))).join(', ');
  return {
    id: `${ID}:${f.id}`, kind, source: ID, title: f.name, place: f.town || undefined,
    detail: (f.applied
      ? `A permit for this event was applied for${f.town ? ` in Gemeente ${f.town}` : ''}, as published in the Gemeenteblad; it may not have been granted yet. Dates as in the application.`
      : `Event permit${f.town ? ` granted by Gemeente ${f.town}` : ''}, published in the Gemeenteblad. Dates as in the permit; the event may run shorter hours.`)
      + (days ? ` Days: ${days}.` : ''),
    lat: f.lat, lon: f.lon, t: now, start: f.start, end: f.end, url: f.url, severity: 0, basis: 'scheduled', expires: f.end,
    props: { allDay: true, permit: f.id, ...(f.applied ? { status: 'applied for' } : {}), ...(f.pts.length > 2 && f.pts.length < 400 ? { polygon: f.pts.map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]) } : {}) },
  };
}

const metres = (a: P, b: P) => Math.hypot((a[0] - b[0]) * 111.2e3, (a[1] - b[1]) * 111.2e3 * Math.cos((a[0] * Math.PI) / 180));
const inside = (p: P, r: P[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > p[0]) !== (r[j][0] > p[0]) && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };

/** The permit behind a road closure: inside its outline or within 400 m, with overlapping dates; the nearest wins.
 *  Further than 50 m away, the two periods must also mostly coincide (the overlap at least half of the longer one), so
 *  a market day inside a month-long winter fair, or a three-week closure around a one-day market, is not taken for it. */
export function permitFor(list: Found[], at: P, start?: number, end?: number): Found | undefined {
  if (start == null && end == null) return undefined;
  const s0 = start ?? end! - 864e5, e0 = end ?? start! + 864e5;
  let best: Found | undefined, bd = Infinity;
  for (const f of list) {
    const overlap = Math.min(e0, f.end) - Math.max(s0, f.start);
    if (overlap <= 0) continue;
    const d = f.pts.length > 2 && inside(at, f.pts) ? 0 : Math.min(metres(at, [f.lat, f.lon]), ...f.pts.map((p) => metres(at, p)));
    if (d > 400 || d >= bd) continue;
    // a closure may be one day of a long event, but a closure much longer than the event is something else
    if (e0 - s0 > 2 * 864e5 && e0 - s0 > 3 * (f.end - f.start)) continue;
    if (d > 50 && overlap < 0.5 * Math.max(e0 - s0, f.end - f.start)) continue;
    best = f; bd = d;
  }
  return best;
}

/** An application and the permit that follows it are one event: the permit wins. Years in the name are ignored. */
export function dedupe(found: Found[]): Found[] {
  const best = new Map<string, Found>();
  for (const f of found) {
    const k = `${f.town}|${f.name.toLowerCase().replace(/\s*\b20\d\d\b/g, '')}|${f.start}`, o = best.get(k);
    if (!o || (o.applied && !f.applied) || (o.applied === f.applied && f.id > o.id)) best.set(k, f);
  }
  return [...best.values()];
}

export const ENV = 'event-permits';
const thin = (pts: P[]): P[] => (pts.length > 60 ? pts.filter((_, i) => i % Math.ceil(pts.length / 60) === 0) : pts).map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]);

/** What this adapter found last, for the road closures to borrow a name from. */
let latest: Found[] = [];
export const permits = () => latest;
export const setPermits = (f: Found[]) => { latest = f; };

export default defineAdapter({
  id: ID,
  intervalMs: 3600e3,
  staleAfterMs: 12 * 3600e3,
  async poll(ctx) {
    const since = new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10), now = Date.now();
    const towns = TOWNS.map((t) => `dt.creator="${t}"`).join(' or ');
    const q = `c.product-area==officielepublicaties and dt.type="evenementenvergunning" and dt.date>=${since} and (${towns})`;
    const recs: Permit[] = [];
    for (let start = 1; start < 1500; start += 100) {
      const xml = await ctx.text(`${SRU}?query=${encodeURIComponent(q)}&maximumRecords=100&startRecord=${start}&recordSchema=gzd`, { timeoutMs: 45e3, maxBytes: 20e6 });
      const page = permitRecords(xml); recs.push(...page);
      if (page.length < 100) break;
    }
    const found: Found[] = [];
    for (const r of recs) {
      // the text is read only when title and summary give no dates, and kept as long as the permit can matter
      if (!permitDates(`${r.title}\n${r.abstract}`, Date.parse(r.date ?? '') || now, now) && r.pts.length) {
        let text = ctx.cacheGet<string>(r.id);
        if (text == null) {
          try { text = permitText(await ctx.text(r.xml || DOC(r.id), { timeoutMs: 30e3, maxBytes: 2e6 })); ctx.cacheSet(r.id, text, 200 * 864e5); }
          catch (e) { ctx.log(`${r.id}: ${(e as Error).message}`); continue; }
        }
        r.text = text;
      }
      const f = permitFound(r, now); if (f) found.push(f);
    }
    const list = dedupe(found).map((f) => ({ ...f, pts: thin(f.pts) }));
    setPermits(list);
    // shared with the road closures through the city's state, so they keep their names after a restart, when this source
    // is restored from its last result without polling; the time only moves when the list changes
    const prev = ctx.getEnv(ENV);
    ctx.env(ENV, list, prev && JSON.stringify(prev.value) === JSON.stringify(list) ? prev.t : now, 'scheduled');
    ctx.setEvents(permits().filter((f) => f.start < now + 45 * 864e5).map((f) => permitEvent(f, now)));
  },
});
