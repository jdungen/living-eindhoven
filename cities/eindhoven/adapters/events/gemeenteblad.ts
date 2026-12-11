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
export interface Found { id: string; name: string; town: string; start: number; end: number; lat: number; lon: number; pts: P[]; url: string }

const MONTHS: Record<string, number> = { januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6, juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12 };
const MONTH = Object.keys(MONTHS).join('|');
const pad = (n: number) => String(n).padStart(2, '0');
const day = (y: number, m: number, d: number) => localTime(`${y}-${pad(m)}-${pad(d)} 00:00`)!;

/** Records of an SRU response (gzd): id, title, summary, municipality and the place, as [lat, lon] points. */
export function permitRecords(xml: string): Permit[] {
  return [...xml.matchAll(/<sru:record>([\s\S]*?)<\/sru:record>/g)].map(([, r]) => {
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
  return t.replace(/\n(Bezwaar|Tegen (dit|deze)|Wilt u|Meer informatie|Heeft u vragen|Contact)[\s\S]*$/i, '').slice(0, 4000);
}

/** The event's name: "Vergunning voor het organiseren van Groenbeurs Brabant op 13 en 14 januari 2027 aan ..." gives
 *  "Groenbeurs Brabant"; "Evenementenvergunning ‘Winterparadijs Boxtel’, Markt, Boxtel" gives "Winterparadijs Boxtel". */
export function permitName(title: string, abstract = ''): string | undefined {
  const quoted = /[‘'"“]([^’'"”]{3,80})[’'"”]/.exec(title)?.[1];
  const org = /organiseren van (?:het |de |een )?(?:evenement )?(.{3,90}?)(?:\s+(?:op|van|in de periode|op de dagen|d\.d\.|aan|ter hoogte van|op het|op de|in het|in de)\s+.*)?$/i.exec(title)?.[1];
  const fromAbs = abstract.replace(new RegExp(`\\s+(?:op|van|vanaf|in de periode)\\s+.*?\\d{1,2}\\s+(?:${MONTH}).*$`, 'i'), '').trim();
  let n = (quoted ?? org ?? (fromAbs.length > 2 && fromAbs.length < 90 ? fromAbs : undefined))?.trim().replace(/[.,;:]$/, '');
  if (n) n = n.replace(/^(het|de|een)\s+(evenement\s+)?/i, '').replace(/^evenement\s+/i, '');
  if (!n || /\d{4}\s?[A-Z]{2}\b/.test(n) || /@|\b(dhr|mevr)\./i.test(n)) return undefined;   // a postcode or a person: not a name
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/** The days an event runs, from Dutch text: "13 en 14 januari 2027", "16 december 2026 tot en met 3 januari 2027",
 *  "5, 6 en 7 juni". A year left out is taken from what follows or from the publication. Dates on which the permit was
 *  granted or received are skipped. Returns [start of the first day, end of the last day] in the city's time. */
export function permitDates(text: string, published = Date.now()): [number, number] | undefined {
  const t = text.replace(/\b(verleend|ontvangen|ingediend|besloten|bekendgemaakt|gedagtekend|verzonden)\s+(op|d\.d\.)\s+\d{1,2}\s+\S+\s+\d{4}/gi, ' ')
    .replace(/\b(heeft|hebben)\s+op\s+\d{1,2}\s+\S+\s+\d{4}/gi, ' ').replace(/\bop\s+\d{1,2}-\d{1,2}-\d{4}/g, ' ')
    .replace(/\bop\s+\d{1,2}\s+\S+\s+\d{4}\s+(een|de|het)\s+\S*(vergunning|besluit|aanvraag|melding)/gi, ' ');
  const re = new RegExp(`((?:\\d{1,2}\\s*(?:,|en|t\\/m|tot en met|-|–)\\s*)*)(\\d{1,2})\\s+(${MONTH})(?:\\s+(\\d{4}))?`, 'gi');
  const hits: { d: number[]; m: number; y?: number; range: boolean }[] = [];
  for (const m of t.matchAll(re)) {
    const lead = (m[1].match(/\d{1,2}/g) ?? []).map(Number);
    hits.push({ d: [...lead, +m[2]], m: MONTHS[m[3].toLowerCase()], y: m[4] ? +m[4] : undefined, range: /t\/m|tot en met|-|–/.test(m[1]) });
  }
  if (!hits.length) return undefined;
  const pubY = new Date(published).getUTCFullYear();
  for (let i = hits.length - 1; i >= 0; i--) if (!hits[i].y) {
    const next = hits.slice(i + 1).find((h) => h.y);
    hits[i].y = next ? (hits[i].m > next.m ? next.y! - 1 : next.y) : hits[i].m < new Date(published).getUTCMonth() - 1 ? pubY + 1 : pubY;
  }
  const days = hits.flatMap((h) => h.d.filter((d) => d >= 1 && d <= 31).map((d) => day(h.y!, h.m, d))).sort((a, b) => a - b);
  const start = days[0], end = days[days.length - 1] + 864e5;
  if (end - start > 190 * 864e5) return undefined;   // two unrelated dates, not one event
  return [start, end];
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
  const name = permitName(p.title, p.abstract);
  const when = permitDates(`${p.title}\n${p.abstract}`, Date.parse(p.date ?? '') || now) ?? (p.text ? permitDates(p.text, Date.parse(p.date ?? '') || now) : undefined);
  if (!name || !when || !p.pts.length || when[1] < now) return undefined;
  const ring = p.pts.length > 2 && p.pts[0][0] === p.pts[p.pts.length - 1][0] ? p.pts.slice(0, -1) : p.pts, c = centre(ring);
  if (!inBounds(c[0], c[1])) return undefined;
  return { id: p.id, name, town: p.town, start: when[0], end: when[1], lat: +c[0].toFixed(6), lon: +c[1].toFixed(6), pts: p.pts.length > 2 ? p.pts : [], url: PAGE(p.id) };
}

export function permitEvent(f: Found, now = Date.now()): CityEvent {
  const kind = kindOf(f.name);
  return {
    id: `${ID}:${f.id}`, kind, source: ID, title: f.name, place: f.town || undefined,
    detail: `Event permit${f.town ? ` granted by Gemeente ${f.town}` : ''}, published in the Gemeenteblad. Dates as in the permit; the event may run shorter hours.`,
    lat: f.lat, lon: f.lon, t: now, start: f.start, end: f.end, url: f.url, severity: 0, basis: 'scheduled', expires: f.end,
    props: { allDay: true, permit: f.id, ...(f.pts.length > 2 && f.pts.length < 400 ? { polygon: f.pts.map(([a, b]): P => [+a.toFixed(5), +b.toFixed(5)]) } : {}) },
  };
}

const metres = (a: P, b: P) => Math.hypot((a[0] - b[0]) * 111.2e3, (a[1] - b[1]) * 111.2e3 * Math.cos((a[0] * Math.PI) / 180));
const inside = (p: P, r: P[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > p[0]) !== (r[j][0] > p[0]) && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };

/** The permit behind a road closure: inside its outline or within 400 m, with overlapping dates; the nearest wins. */
export function permitFor(list: Found[], at: P, start?: number, end?: number): Found | undefined {
  let best: Found | undefined, bd = Infinity;
  for (const f of list) {
    if (start != null && f.end < start) continue;
    if (end != null && f.start > end) continue;
    if (start == null && end == null) continue;
    const d = f.pts.length > 2 && inside(at, f.pts) ? 0 : Math.min(metres(at, [f.lat, f.lon]), ...f.pts.map((p) => metres(at, p)));
    if (d <= 400 && d < bd) { best = f; bd = d; }
  }
  return best;
}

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
      if (!permitDates(`${r.title}\n${r.abstract}`) && r.pts.length) {
        let text = ctx.cacheGet<string>(r.id);
        if (text == null) {
          try { text = permitText(await ctx.text(r.xml || DOC(r.id), { timeoutMs: 30e3, maxBytes: 2e6 })); ctx.cacheSet(r.id, text, 200 * 864e5); }
          catch (e) { ctx.log(`${r.id}: ${(e as Error).message}`); continue; }
        }
        r.text = text;
      }
      const f = permitFound(r, now); if (f) found.push(f);
    }
    setPermits(found);
    ctx.setEvents(found.filter((f) => f.start < now + 45 * 864e5).map((f) => permitEvent(f, now)));
  },
});
