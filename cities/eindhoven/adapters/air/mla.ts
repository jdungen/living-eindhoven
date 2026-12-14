import { defineAdapter, localTime, plain } from '../../../../server/src/core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';

/**
 * Military exercises announced in the Staatscourant. When Defence trains outside its usual pattern (a temporary restricted
 * area for drones, a temporary low-flying area for helicopters, extra evening flights at Eindhoven air base), the Military
 * Aviation Authority (MLA) publishes a decision with the area's coordinates and the days and hours it applies. Those decisions
 * are read from the official publications search (SRU) of overheid.nl. Government publications carry no copyright.
 *
 * Only what was announced is shown: where and when. No military aircraft is shown; the aircraft feeds keep hiding them.
 * Routine helicopter training is not announced, so the standing low-flying area over the Oirschotse Heide (GLV 5) is shown
 * as a permanent area that says so.
 */
const ID = 'mla-exercises', SRU = 'https://repository.overheid.nl/sru', DOC = (id: string, year: string) => `https://repository.overheid.nl/frbr/officielepublicaties/stcrt/${year}/${id}/1/xml/${id}.xml`;
const PAGE = (id: string) => `https://zoek.officielebekendmakingen.nl/${id}.html`;
type P = [number, number];
export interface Area { name: string; ring: P[] }
export interface Decision { id: string; title: string; text: string; available?: string }

const MONTHS: Record<string, number> = { januari: 1, februari: 2, maart: 3, april: 4, mei: 5, juni: 6, juli: 7, augustus: 8, september: 9, oktober: 10, november: 11, december: 12 };
const MONTH = Object.keys(MONTHS).join('|'), DAY = '(?:[a-z]+dag\\s+)?';
const pad = (n: number) => String(n).padStart(2, '0');
const at = (y: number, m: number, d: number, h: number, mi: number) => localTime(`${y}-${pad(m)}-${pad(d)} ${pad(h)}:${pad(mi)}`)!;

/** "51°29'33’N" / "52°03’37,84”N" / "53°26’ 16,74”E" to decimal degrees, in document order. */
const DMS = /(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["”″]|['’′]{1,2})?\s*([NS])[\s,]*(\d{1,3})\s*°\s*(\d{1,2})\s*['’′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["”″]|['’′]{1,2})?\s*([EW])/g;
const deg = (d: string, m: string, s: string, h: string) => (+d + +m / 60 + +s.replace(',', '.') / 3600) * (h === 'S' || h === 'W' ? -1 : 1);
const WORDS: Record<string, number> = { een: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10 };

function circle(c: P, metres: number, n = 36): P[] {
  const out: P[] = [], k = metres / 6371e3;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    out.push([+(c[0] + (k * Math.cos(a) * 180) / Math.PI).toFixed(5), +(c[1] + (k * Math.sin(a) * 180) / Math.PI / Math.cos((c[0] * Math.PI) / 180)).toFixed(5)]);
  }
  return out;
}

/** The areas a decision draws: rings closed back on their first point, and circles ("een cirkelvormig gebied met een straal van ..."). */
export function areas(text: string): Area[] {
  const out: Area[] = [];
  let ring: P[] = [], name = '';
  const heading = (i: number) => {
    const end = text.lastIndexOf('\n', i - 1) + 1, before = text.slice(Math.max(0, end - 4000), end).split('\n').reverse().find((l) => /^\s*(TGB|Oefengebied|Laagvlieggebied|Gebied)\b/i.test(l) || /^[A-Z][\w’' -]{2,40}$/.test(l.trim()));
    return (before ?? '').trim().replace(/^TGB('s)?\s+/i, '');
  };
  for (const m of text.matchAll(DMS)) {
    const p: P = [+deg(m[1], m[2], m[3], m[4]).toFixed(6), +deg(m[5], m[6], m[7], m[8]).toFixed(6)];
    const lead = text.slice(Math.max(0, m.index! - 160), m.index!);
    if (/middelpunt[^°]*$/i.test(lead)) {
      // the centre of a circle (an area of its own) or of an arc in a boundary (not a vertex)
      const r = /straal van\s+(?:([a-z]+)\s*)?(?:\((\d+(?:[.,]\d+)?)\)|(\d+(?:[.,]\d+)?))?\s*(nautische mijl(?:en)?|NM|kilometer|km|meter|m)\b[^°]*$/i.exec(lead);
      if (r && /cirkelvormig/i.test(lead) && !/cirkelboog/i.test(lead)) {
        const n = +(r[2] ?? r[3] ?? '').replace(',', '.') || WORDS[(r[1] ?? '').toLowerCase()] || 0, u = r[4].toLowerCase();
        if (n) out.push({ name: heading(m.index!), ring: circle(p, n * (u.startsWith('n') ? 1852 : u.startsWith('k') ? 1000 : 1)) });
      }
      continue;
    }
    if (!ring.length) name = heading(m.index!);
    if (ring.length >= 3 && Math.abs(p[0] - ring[0][0]) < 1e-5 && Math.abs(p[1] - ring[0][1]) < 1e-5) { out.push({ name, ring: [...ring, ring[0]] }); ring = []; continue; }
    ring.push(p);
  }
  return out;
}

/** The days and hours a decision applies: "dinsdag 28 april 2026 van 23:00 uur tot woensdag 29 april 2026 07:00 uur",
 *  "Maandag 23 maart tot en met donderdag 26 maart 2026 van 22.00 uur tot 23.00 uur" (every day of the range). */
export function windows(text: string): [number, number][] {
  const out: [number, number][] = [];
  const re = new RegExp(`(\\d{1,2})\\s+(${MONTH})(?:\\s+(\\d{4}))?(?:\\s+tot\\s+en\\s+met\\s+${DAY}(\\d{1,2})\\s+(${MONTH})\\s+(\\d{4}))?\\s+van\\s+(\\d{1,2})[.:](\\d{2})\\s*uur\\s+tot\\s+(?:${DAY}(\\d{1,2})\\s+(${MONTH})\\s+(\\d{4})\\s+)?(\\d{1,2})[.:](\\d{2})\\s*uur`, 'gi');
  for (const m of text.matchAll(re)) {
    const y1 = +(m[3] ?? m[6]), d1 = +m[1], mo1 = MONTHS[m[2].toLowerCase()];
    if (!y1) continue;
    let days = 1;
    if (m[4]) days = Math.round((Date.UTC(+m[6], MONTHS[m[5].toLowerCase()] - 1, +m[4]) - Date.UTC(y1, mo1 - 1, d1)) / 864e5) + 1;
    for (let i = 0; i < Math.min(days, 62); i++) {
      const day = new Date(Date.UTC(y1, mo1 - 1, d1 + i)), y = day.getUTCFullYear(), mo = day.getUTCMonth() + 1, d = day.getUTCDate();
      const s = at(y, mo, d, +m[7], +m[8]);
      let e = m[9] ? at(+m[11], MONTHS[m[10].toLowerCase()], +m[9], +m[12], +m[13]) : at(y, mo, d, +m[12], +m[13]);
      if (e <= s) e += 864e5;   // past midnight
      out.push([s, e]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** "treedt in werking met ingang van dinsdag 28 april 2026 en vervalt met ingang van zaterdag 2 mei 2026" */
export function validity(text: string): [number, number] | undefined {
  const m = new RegExp(`in werking met ingang van\\s+${DAY}(\\d{1,2})\\s+(${MONTH})\\s+(\\d{4})[\\s\\S]{0,40}?vervalt met ingang van\\s+${DAY}(\\d{1,2})\\s+(${MONTH})\\s+(\\d{4})`, 'i').exec(text);
  return m ? [at(+m[3], MONTHS[m[2].toLowerCase()], +m[1], 0, 0), at(+m[6], MONTHS[m[5].toLowerCase()], +m[4], 0, 0)] : undefined;
}

const exercise = (t: string) => (/(?:[Oo]efening|genaamd)\s+([A-Z][\w-]*(?:\s+[A-Z0-9][\w-]*){0,3})/.exec(t)?.[1] ?? '').trim();
const kmAcross = (r: P[]) => {
  const la = r.map((p) => p[0]), lo = r.map((p) => p[1]);
  return Math.hypot((Math.max(...la) - Math.min(...la)) * 111, (Math.max(...lo) - Math.min(...lo)) * 111 * Math.cos((la[0] * Math.PI) / 180));
};
const inside = (p: P, r: P[]) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][0] > p[0]) !== (r[j][0] > p[0]) && p[1] < ((r[j][1] - r[i][1]) * (p[0] - r[i][0])) / (r[j][0] - r[i][0]) + r[i][1]) c = !c; return c; };
const B = CITY.bounds;
const touches = (r: P[]) => r.some((p) => inBounds(p[0], p[1])) || inside([CITY.center.lat, CITY.center.lon], r)
  || [[B.south, B.west], [B.south, B.east], [B.north, B.west], [B.north, B.east]].some((c) => inside(c as P, r));

/** One event per area of a decision that reaches the city; a decision about Eindhoven air base without an area gets a marker there. */
export function decisionEvents(d: Decision, now = Date.now()): CityEvent[] {
  const text = d.text, title = d.title.replace(/,\s*Ministerie van Defensie\s*$/i, '').trim();
  const win = windows(text), valid = validity(text);
  const start = win[0]?.[0] ?? valid?.[0], end = win.length ? win[win.length - 1][1] : valid?.[1];
  if (end == null || end < now) return [];
  const live = win.length ? win.some(([s, e]) => s <= now && now < e) : start != null && start <= now;
  const next = win.find(([, e]) => e > now);
  const ex = exercise(title) || exercise(text);
  const drones = /\b(RPAS|UAS|drone)/i.test(title), low = /laagvlieg|VFR-vlieghoogte/i.test(title), noise = /geluidhinder/i.test(title);
  const what = noise ? 'Extra military training flights' : drones ? 'Military drone flights' : low ? 'Military low flying' : 'Military exercise airspace';
  const fmt = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: CITY.tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = win.length ? `${win.length === 1 ? '' : `${win.length} periods, `}${next ? `${win.length > 1 && next !== win[0] ? 'next ' : ''}${fmt(next[0])} to ${fmt(next[1])}` : ''}` : '';
  const base = {
    kind: 'military-exercise' as const, source: ID, t: Date.parse(d.available ?? '') || now, start, end, url: PAGE(d.id), basis: 'scheduled' as const,
    severity: (live ? 1 : 0) as 0 | 1, expires: end,
  };
  const detail = (area?: string) => [
    `Announced by the Military Aviation Authority in the Staatscourant: ${plain(title, 200)}.`,
    area ? `Area: ${area}.` : '', when ? `When: ${when}.` : '', 'Times as published; the actual flights may be shorter.',
  ].filter(Boolean).join(' ');
  const out: CityEvent[] = [];
  for (const [i, a] of areas(text).entries()) {
    if (!touches(a.ring)) continue;
    const wide = kmAcross(a.ring) > 60;
    const c = a.ring.slice(0, -1).reduce((s, p) => [s[0] + p[0] / (a.ring.length - 1), s[1] + p[1] / (a.ring.length - 1)], [0, 0]);
    const name = a.name && !/^(van|een)\b/i.test(a.name) ? a.name : '';
    out.push({
      ...base, id: `${ID}:${d.id}:${i}`, title: `${what}${name ? `: ${name}` : ''}${ex && !name.includes(ex) ? ` (${ex})` : ''}`, detail: detail(name || undefined),
      // an area that covers half the country is no shape to draw over a city: shown as region-wide instead
      ...(wide ? {} : { lat: +c[0].toFixed(5), lon: +c[1].toFixed(5) }), place: name || undefined,
      props: { ...(wide ? {} : { polygon: a.ring }), windows: win.slice(0, 40), decision: d.id, ...(ex ? { exercise: ex } : {}) },
    });
  }
  if (!out.length && /\bEindhoven\b/.test(title) && !areas(text).length) {
    out.push({
      ...base, id: `${ID}:${d.id}`, title: `${what} at Eindhoven air base${ex ? ` (${ex})` : ''}`, detail: detail(), lat: CITY.air?.lat, lon: CITY.air?.lon,
      place: 'Eindhoven air base', props: { windows: win.slice(0, 40), decision: d.id, ...(ex ? { exercise: ex } : {}) },
    });
  }
  return out;
}

/** The standing helicopter low-flying area over the Oirschotse Heide. Its outline is the one MLA gave for GLV 5 in
 *  decision stcrt-2026-10987 ("overeenkomstig de laterale begrenzingen van het laagvlieggebied GLV5"). */
export const GLV5: CityEvent = {
  id: `${ID}:glv5`, kind: 'military-exercise', source: ID, title: 'Helicopter low-flying area (GLV 5, Oirschotse Heide)',
  detail: 'Military helicopters may train low over the Oirschotse Heide on any working day. This routine training is not announced; only exercises outside the usual pattern are published, and appear here with their times.',
  lat: 51.4786, lon: 5.3517, place: 'Oirschotse Heide', t: Date.parse('2026-03-23'), severity: 0, basis: 'scheduled', url: PAGE('stcrt-2026-10987'),
  props: { polygon: areas('TGB GLV5\nVan 51°29\'33’N 005°18\'43’E, naar 51°29\'31’N 005°21\'15’E, naar 51°29\'30’N 005°21\'32’E, naar 51°29\'09’N 005°23\'08’E, naar 51°28\'58’N 005°23\'17’E, naar 51°28\'18’N 005°23\'25’E, naar 51°27\'49’N 005°22\'45’E, naar 51°28\'09’N 005°20\'42’E, naar 51°27\'56’N 005°18\'44’E, naar 51°29\'33’N 005°18\'43’E')[0].ring, standing: true },
};

/** The records of an SRU response, found with indexOf: a regular expression with a lazy [\s\S]*? over a response of
 *  many megabytes keeps a backtracking entry per character and ran the server out of heap (14-12-2026). */
function sruRecords(xml: string): string[] {
  const out: string[] = []; let i = 0;
  for (;;) { const a = xml.indexOf('<sru:record>', i); if (a < 0) break; const b = xml.indexOf('</sru:record>', a); if (b < 0) break; out.push(xml.slice(a + 12, b)); i = b + 13; }
  return out;
}

/** Decisions from an SRU response: id, title, date and the address of the XML. */
export function records(xml: string): (Decision & { xml: string })[] {
  return sruRecords(xml).map((r) => ({
    id: /<dcterms:identifier>([^<]+)</.exec(r)?.[1] ?? '', title: plain(/<dcterms:title>([^<]+)</.exec(r)?.[1] ?? '', 300),
    available: /<dcterms:available>([^<]+)</.exec(r)?.[1], xml: /<gzd:itemUrl manifestation="xml">([^<]+)</.exec(r)?.[1] ?? '', text: '',
  })).filter((r) => /^stcrt-\d{4}-\d+$/.test(r.id));
}

/** The decision itself as text, without the explanation and the notice on objections that follow it. */
export function decisionText(xml: string): string {
  const t = xml.replace(/<\/(al|li|p|regel|titel|kop|tussenkop|lid|artikel)>/g, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n');
  const i = t.search(/\bTOELICHTING\b/);
  const u = (i > 0 ? t.slice(0, i) : t).trimStart(), end = /Tegen (dit besluit|deze beschikking)/.exec(u)?.index;
  return end == null ? u : u.slice(0, end);
}

export default defineAdapter({
  id: ID,
  intervalMs: 3600e3,
  staleAfterMs: 12 * 3600e3,
  async poll(ctx) {
    const since = new Date(Date.now() - 150 * 864e5).toISOString().slice(0, 10);
    const q = `dt.creator=="Ministerie van Defensie" and dt.title any "beperkingen laagvlieggebied geluidhinder" and dt.available>=${since}`;
    const xml = await ctx.text(`${SRU}?query=${encodeURIComponent(q)}&maximumRecords=100&x-connection=officielepublicaties`, { timeoutMs: 45e3 });
    const ev: CityEvent[] = [GLV5];
    for (const r of records(xml)) {
      let text = ctx.cacheGet<string>(r.id);
      if (text == null) {
        try { text = decisionText(await ctx.text(r.xml || DOC(r.id, r.id.split('-')[1]), { timeoutMs: 30e3, maxBytes: 2e6 })); ctx.cacheSet(r.id, text, 200 * 864e5); }
        catch (e) { ctx.log(`${r.id}: ${(e as Error).message}`); continue; }
      }
      ev.push(...decisionEvents({ ...r, text }));
    }
    ctx.setEvents(ev);
  },
});
