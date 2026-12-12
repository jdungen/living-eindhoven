import type { AdapterContext } from '../../../../server/src/core/adapter.ts';
import { csv, plain } from '../../../../server/src/core/adapter.ts';
import { CATS, HORIZON, dayStart, endOf, parseLocal, PINNED, type Cat, type Price, type Precision, type Status, type WhatsOn, type Feed } from '../../../../shared/whatson.ts';
import type { Buurten } from './_buurten.ts';

/**
 * What's on for Eindhoven, Helmond and Oirschot: the parts that can be tested without a network. The adapter that runs
 * them is whatson.ts; the sources, their rights and what they cover are in cities/eindhoven/registry/whatson.json.
 */

/** The municipalities this agenda covers, and the towns and villages in each (BAG woonplaatsen, and the old villages
 *  inside Eindhoven and Helmond that people still write as a place). */
export const AREAS = ['Eindhoven', 'Helmond', 'Oirschot'];
const TOWNS: Record<string, [string, string]> = {};
for (const [g, towns] of Object.entries({
  Eindhoven: ['Eindhoven', 'Woensel', 'Strijp', 'Stratum', 'Gestel', 'Tongelre', 'Acht', 'Meerhoven'],
  Helmond: ['Helmond', 'Stiphout', 'Brouwhuis', 'Brandevoort', 'Dierdonk', 'Mierlo-Hout', 'Rijpelberg'],
  Oirschot: ['Oirschot', 'Spoordonk', 'Oostelbeers', 'Middelbeers', 'Westelbeers', 'Oost-, West- en Middelbeers'],
})) for (const t of towns) TOWNS[key(t)] = [g, g === 'Oirschot' || t === g ? t : g];
function key(s: string) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ''); }
/** The municipality and the town to show for a place name, when it lies in one of the three. */
export function townOf(s?: string): { gemeente: string; town: string } | undefined {
  const t = s ? TOWNS[key(s)] : undefined; return t ? { gemeente: t[0], town: t[1] } : undefined;
}

const HOUSE = /\b(\d{1,5})\s*([a-z])?\b/i;
const PC = /^\s*(\d{4})\s?([a-z]{2})\s*$/i;

// ------------------------------------------------------------------------------------------------- entries by hand

/** One row of a hand-made list (JSON or CSV). Column names are the keys below. */
export interface Row { [k: string]: unknown }
export interface Checked { items: WhatsOn[]; errors: string[] }
const CATSET = new Set<string>(CATS.filter((c) => c !== 'free'));

/**
 * Entries checked by a person: each must say where it was seen (url, source_name), when someone checked it (checked),
 * what it is (title), when (start) and in which town. A row that misses any of those, or names a town outside the three
 * municipalities, is refused with a reason and left out; the rest still come in.
 */
export function checkRows(rows: Row[], file: string, now = Date.now()): Checked {
  const items: WhatsOn[] = [], errors: string[] = [], seen = new Set<string>();
  rows.forEach((r, i) => {
    const s = (k: string) => (r[k] == null ? '' : String(r[k]).trim()), at = `${file} row ${i + 1}`;
    const bad = (why: string) => errors.push(`${at}: ${why}`);
    const id = s('id'), title = plain(s('title'), 160), url = s('url'), src = plain(s('source_name'), 80);
    if (!/^[\w-]{1,64}$/.test(id)) return bad('id: letters, digits, - or _ (at most 64)');
    if (seen.has(id)) return bad(`id ${id} is used twice`); seen.add(id);
    if (!title) return bad('title is empty');
    if (!/^https:\/\/[^\s]+$/.test(url)) return bad('url: the https address of the page where this event is announced');
    if (!src) return bad('source_name: whose page the url is (organiser or agenda)');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s('checked')) || !parseLocal(s('checked'))) return bad('checked: the date (YYYY-MM-DD) a person checked this entry');
    const st = parseLocal(s('start')); if (!st) return bad('start: YYYY-MM-DD or YYYY-MM-DDTHH:MM (Amsterdam time)');
    let end: number | undefined;
    if (s('end')) { const e = parseLocal(s('end')); if (!e) return bad('end: YYYY-MM-DD or YYYY-MM-DDTHH:MM'); end = e.dateOnly ? dayStart(e.t, 1) : e.t; if (end <= st.t) return bad('end is not after start'); }
    if (end != null && end - st.t > 190 * 864e5) return bad('runs longer than half a year: enter the days it is open');
    const where = townOf(s('town')) ?? townOf(s('gemeente'));
    if (!where) return bad(`town "${s('town')}" is not in ${AREAS.join(', ')}`);
    if (s('gemeente') && townOf(s('gemeente'))?.gemeente !== where.gemeente) return bad(`town ${s('town')} is not in gemeente ${s('gemeente')}`);
    const cats = s('categories').toLowerCase().split(/[;,|\s]+/).filter(Boolean);
    const odd = cats.filter((c) => !CATSET.has(c)); if (odd.length) return bad(`categories: ${odd.join(', ')} unknown (use ${[...CATSET].join(', ')})`);
    const pr = s('price').toLowerCase().replace(',', '.').replace(/^€\s*/, ''), price: Price = !pr || pr === 'unknown' ? 'unknown' : pr === 'free' || pr === 'gratis' || +pr === 0 ? 'free' : pr === 'paid' || +pr > 0 ? 'paid' : ('x' as Price);
    if (price === ('x' as Price)) return bad('price: free, paid, unknown or an amount');
    const status = (s('status').toLowerCase() || 'scheduled') as Status;
    if (!['scheduled', 'cancelled', 'postponed'].includes(status)) return bad('status: scheduled, cancelled or postponed');
    const lat = s('lat') ? Number(s('lat')) : undefined, lon = s('lon') ? Number(s('lon')) : undefined;
    if ((lat == null) !== (lon == null) || (lat != null && !(lat > 50.7 && lat < 53.6 && lon! > 3.3 && lon! < 7.3))) return bad('lat and lon: both, in degrees, in the Netherlands');
    if (lat != null && !s('coords_from')) return bad('coords_from: who gives these coordinates (only a source that knows the venue)');
    const pc = s('postcode'), address = plain(s('address'), 120);
    if (pc && !PC.test(pc)) return bad('postcode: 1234 AB');
    const precision: Precision = lat != null ? 'source' : address && HOUSE.test(address) ? 'address' : address ? 'street' : 'place';
    const e: WhatsOn = {
      id: `manual:${id}`, source: 'manual', sourceId: id, title, start: st.t, ...(end != null ? { end } : {}), ...(st.dateOnly ? { allDay: true } : {}),
      ...(s('venue') ? { venue: plain(s('venue'), 120) } : {}), ...(address ? { address: pc ? `${address}, ${pc.toUpperCase().replace(PC, '$1 $2')}` : address } : {}),
      town: where.town, gemeente: where.gemeente, ...(lat != null ? { lat, lon } : {}), precision,
      cats: cats as Cat[], price, status, url, sourceName: src,
    };
    if (endOf(e) < now - 864e5) return;   // over: kept in the file, left out here
    items.push(e);
  });
  return { items, errors };
}

/** A file's rows: a JSON list (or { events: [...] }) or CSV with a header row. */
export function readRows(name: string, text: string): Row[] {
  if (/\.json$/i.test(name)) { const j = JSON.parse(text); const l = Array.isArray(j) ? j : j?.events; if (!Array.isArray(l)) throw new Error('a list of events, or { "events": [...] }'); return l; }
  return csv(text.replace(/^﻿/, ''));
}

// ------------------------------------------------------------------------------------------------- Ticketmaster

/** Ticketmaster's Discovery API, around the three municipalities: what is sold through Ticketmaster only, so mostly
 *  larger concerts, shows and matches. It adds to the local agendas and never stands in for them. */
export const TM = 'https://app.ticketmaster.com/discovery/v2/events.json';
export const tmQuery = (key: string, now: number, page: number) => `${TM}?${new URLSearchParams({
  apikey: key, countryCode: 'NL', latlong: '51.455,5.47', radius: '25', unit: 'km', size: '200', page: String(page), sort: 'date,asc', locale: '*',
  startDateTime: new Date(now - 864e5).toISOString().replace(/\.\d+Z$/, 'Z'), endDateTime: new Date(now + HORIZON + 864e5).toISOString().replace(/\.\d+Z$/, 'Z'),
})}`;

export function fromTicketmaster(d: any, where: (lat: number, lon: number, city?: string) => { gemeente: string; town: string } | undefined): WhatsOn[] {
  const out: WhatsOn[] = [];
  for (const e of d?._embedded?.events ?? []) {
    const v = e._embedded?.venues?.[0], lat = Number(v?.location?.latitude), lon = Number(v?.location?.longitude), ds = e.dates?.start ?? {};
    if (!e.id || !e.name || !v) continue;
    const pin = Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0;
    const at = pin ? where(lat, lon, v.city?.name) : townOf(v.city?.name); if (!at) continue;
    const noTime = !!ds.timeTBA || !!ds.noSpecificTime || !ds.localTime;
    const st = ds.dateTime && !noTime ? Date.parse(ds.dateTime) : parseLocal(ds.localDate ?? '')?.t; if (st == null || !Number.isFinite(st)) continue;
    const en = e.dates?.end?.dateTime ? Date.parse(e.dates.end.dateTime) : undefined;
    const code = String(e.dates?.status?.code ?? '').toLowerCase();
    const cl = (e.classifications ?? []) as any[], names = cl.flatMap((c) => [c.segment?.name, c.genre?.name, c.subGenre?.name]).filter(Boolean).join(' ');
    const cats: Cat[] = [];
    if (/\bmusic\b/i.test(names)) cats.push('music');
    if (/arts|theat|film|comedy|dance|classical|opera|museum/i.test(names)) cats.push('culture');
    if (/\bsports?\b/i.test(names)) cats.push('sport');
    if (cl.some((c) => c.family) || /family|children/i.test(names)) cats.push('kids');
    const pr = (e.priceRanges ?? []) as { min?: number; max?: number }[];
    const price: Price = pr.length && pr.every((p) => p.min === 0 && p.max === 0) ? 'free' : pr.some((p) => (p.min ?? 0) > 0) ? 'paid' : 'unknown';
    const street = plain(v.address?.line1 ?? '', 120);
    out.push({
      id: `ticketmaster:${e.id}`, source: 'ticketmaster', sourceId: String(e.id), title: plain(e.name, 160), start: st, ...(en && en > st ? { end: en } : {}), ...(noTime ? { allDay: true } : {}),
      ...(v.name ? { venue: plain(v.name, 120) } : {}), ...(street ? { address: street } : {}), town: at.town, gemeente: at.gemeente,
      ...(pin ? { lat: +lat.toFixed(6), lon: +lon.toFixed(6) } : {}), precision: pin ? 'source' : street && HOUSE.test(street) ? 'address' : street ? 'street' : 'place',
      cats, price, status: /cancel/.test(code) ? 'cancelled' : /postpone|reschedul/.test(code) ? 'postponed' : 'scheduled',
      url: typeof e.url === 'string' && /^https:\/\//.test(e.url) ? e.url : `https://www.ticketmaster.nl/event/${e.id}`, sourceName: 'Ticketmaster',
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------- event permits from the Gemeenteblad

/** A permit the municipality granted, as the gemeenteblad-events adapter found it (only the fields used here). */
export interface Granted { id: string; name: string; applied: boolean; days?: [number, number][]; town: string; start: number; end: number; lat: number; lon: number; url: string }
const PERMIT_CATS: [RegExp, Cat][] = [
  [/concert|muziek|music|festival|optreden|koor|band\b|dance|jazz|blues|rock/i, 'music'],
  [/theater|toneel|expositie|kunst|cultuur|film|light|glow|museum|dickens|lezing|open monumenten/i, 'culture'],
  [/loop|run\b|marathon|wielren|ronde|toertocht|triatlon|voetbal|sport|wandeltocht|fietstocht|zwem/i, 'sport'],
  [/kinder|kids|sinterklaas|sint\b|intocht|speel|familie|pieten/i, 'kids'],
];
/** Granted event permits as outings: open to the public as far as the permit says, without a price or hours. An
 *  application is never one. Each run of days becomes its own entry, as separate shows do. The point is the one the
 *  publication gives. */
export function fromPermits(list: Granted[], where: (lat: number, lon: number, city?: string) => { gemeente: string; town: string } | undefined): WhatsOn[] {
  const out: WhatsOn[] = [], seen: Granted[] = [];
  const nm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b20\d\d\b/g, '').replace(/[^a-z0-9]+/g, '');
  for (const f of list) {
    if (f.applied || !Number.isFinite(f.lat)) continue;
    // one event can be published twice (a corrected or second notice under a new number): same name and town, dates overlapping
    const near = (o: Granted) => Math.abs(o.lat - f.lat) < 0.004 && Math.abs(o.lon - f.lon) < 0.006;   // about 400 m
    const alike = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 8 && (a.includes(b) || b.includes(a)));
    if (seen.some((o) => alike(nm(o.name), nm(f.name)) && (o.town === f.town || near(o)) && o.start < f.end && f.start < o.end)) continue;
    seen.push(f);
    const at = where(f.lat, f.lon, f.town); if (!at) continue;
    const cats = PERMIT_CATS.filter(([r]) => r.test(f.name)).map(([, c]) => c);
    const runs = f.days?.length ? f.days : [[f.start, f.end] as [number, number]];
    for (const [i, [s, e]] of runs.entries()) out.push({
      id: `permits:${f.id}${runs.length > 1 ? `-${i + 1}` : ''}`, source: 'permits', sourceId: f.id, title: plain(f.name, 160), start: s, end: e, allDay: true,
      town: at.town, gemeente: at.gemeente, lat: f.lat, lon: f.lon, precision: 'source', cats, price: 'unknown', status: 'scheduled', url: f.url, sourceName: 'Gemeenteblad (event permit)',
    });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------- the BAG, through PDOK

export const LOCATIE = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free';
export interface Found { lat: number; lon: number; gemeente: string; town: string; wijk?: string; buurt?: string; buurtCode?: string }
/** The address the BAG gives back, only if it is the one asked for: the same house number (and letter), postcode and
 *  municipality. Anything less is no address, and gives no pin. */
export function bagHit(doc: any, address: string, gemeente: string, postcode?: string): Found | undefined {
  if (!doc || doc.type !== 'adres') return undefined;
  const m = HOUSE.exec(address); if (!m || Number(doc.huisnummer) !== +m[1]) return undefined;
  if (m[2] && String(doc.huisletter ?? '').toLowerCase() !== m[2].toLowerCase()) return undefined;
  if (postcode && String(doc.postcode ?? '').replace(/\s/g, '').toUpperCase() !== postcode.replace(/\s/g, '').toUpperCase()) return undefined;
  if (doc.gemeentenaam !== gemeente) return undefined;
  const street = String(doc.straatnaam ?? ''); if (street && !key(address).startsWith(key(street).slice(0, 5))) return undefined;
  const p = /POINT\(([-\d.]+) ([-\d.]+)\)/.exec(String(doc.centroide_ll ?? '')); if (!p) return undefined;
  return { lon: +p[1], lat: +p[2], gemeente: doc.gemeentenaam, town: doc.woonplaatsnaam ?? gemeente, ...(doc.wijknaam ? { wijk: doc.wijknaam } : {}), ...(doc.buurtnaam ? { buurt: doc.buurtnaam, buurtCode: doc.buurtcode } : {}) };
}

/** Puts a full address on the map through the BAG, keeping the answer for three months (a miss for a day). */
export async function geocode(ctx: AdapterContext, e: WhatsOn): Promise<WhatsOn> {
  if (e.precision !== 'address' || !e.address || !e.gemeente) return e;
  const [addr, pc] = e.address.split(/,\s*(?=\d{4} ?[A-Z]{2}$)/);
  const k = `geo:${key(addr)}|${pc ?? ''}|${e.town}`;
  let hit = ctx.cacheGet<Found | null>(k);
  if (hit === undefined) {
    const q = new URLSearchParams({ q: `${addr} ${pc ?? ''} ${e.town}`.replace(/\s+/g, ' '), fq: 'type:adres', rows: '3', fl: 'type,straatnaam,huisnummer,huisletter,postcode,woonplaatsnaam,gemeentenaam,wijknaam,buurtnaam,buurtcode,centroide_ll' });
    const d = await ctx.json(`${LOCATIE}?${q}`, { timeoutMs: 15e3 });
    hit = (d?.response?.docs ?? []).map((x: any) => bagHit(x, addr, e.gemeente!, pc)).find(Boolean) ?? null;
    ctx.cacheSet(k, hit, hit ? 90 * 864e5 : 864e5);
  }
  if (!hit) return { ...e, precision: 'street' };
  return { ...e, lat: hit.lat, lon: hit.lon, ...(hit.wijk ? { wijk: hit.wijk } : {}), ...(hit.buurt ? { buurt: hit.buurt, buurtCode: hit.buurtCode } : {}) };
}

/** District and neighbourhood of a pinned event from the CBS grid the Buurtcijfers panel uses, so the counts on the map
 *  match its borders. Where the grid has nothing the BAG's own district stays. */
export function placeIn(e: WhatsOn, grid?: Buurten): WhatsOn {
  if (!PINNED.has(e.precision) || e.lat == null || e.lon == null) return e;
  const z = grid?.at(e.lat, e.lon);
  return z && z.gemeente === e.gemeente ? { ...e, wijk: z.wijk, buurt: z.buurt, buurtCode: z.code } : e;
}

// ------------------------------------------------------------------------------------------------- what the page asks for

let latest: Feed | undefined;
export const setFeed = (f: Feed) => { latest = f; };
/** For /api/whatson: the last feed this server put together, also after a restart (it is kept in the adapter's cache). */
export const WHATSON = { adapter: 'whatson', feed: (ctx: AdapterContext): Feed | undefined => latest ?? ctx.cacheGet<Feed>('feed') };
