/**
 * What's on: things to do in the coming thirty days, from local agendas that allow it and from entries a person checked
 * by hand. Shared by the server (which gathers, places and merges them) and the page (which filters and groups them).
 *
 * Rules that hold everywhere:
 *  - an event is pinned on the map only where its place is known well: coordinates its source gives for the venue, or a
 *    full address found in the BAG. An event with only a street or a town is listed, never pinned on a guess.
 *  - a price that is not known is not free.
 *  - an application for a permit is not an event anyone can go to: those never come in here. A permit the municipality
 *    granted is, but without hours or a price, and the page says it is a permit.
 *  - nothing here claims to be complete: each source says which areas it actually fills.
 * Times are epoch ms.
 */

import { CITY } from './city.ts';

/** Days, weekends and "today" are counted in the city's own time zone (city.json `tz`). */
export const TZ = CITY.tz;
export const HORIZON = 30 * 864e5;

/** How well the place of an event is known. Only 'source' and 'address' give a pin. */
export type Precision = 'source' | 'address' | 'street' | 'place';
export const PINNED: ReadonlySet<Precision> = new Set<Precision>(['source', 'address']);
export type Cat = 'kids' | 'free' | 'music' | 'culture' | 'sport';
export const CATS: Cat[] = ['kids', 'free', 'music', 'culture', 'sport'];
export type Price = 'free' | 'paid' | 'unknown';
export type Status = 'scheduled' | 'cancelled' | 'postponed';

export interface WhatsOn {
  /** `${source}:${sourceId}` */
  id: string;
  source: string;
  sourceId: string;
  title: string;
  start: number;
  /** omitted when the source gives none */
  end?: number;
  /** a day (or days) without a time */
  allDay?: boolean;
  venue?: string;
  /** street and number, as the source gives them */
  address?: string;
  /** the town or village (woonplaats) */
  town?: string;
  /** municipality, CBS district (wijk) and neighbourhood (buurt), where known */
  gemeente?: string;
  wijk?: string;
  buurt?: string;
  buurtCode?: string;
  lat?: number;
  lon?: number;
  precision: Precision;
  /** music, culture, sport, kids; never 'free' (that is the price) */
  cats: Cat[];
  price: Price;
  status: Status;
  /** the page of the original source, and whose page it is */
  url: string;
  sourceName?: string;
  /** the same event in other sources, after merging */
  also?: { source: string; url: string }[];
}

export interface SourceState {
  id: string;
  name: string;
  /** where a visitor can see the whole agenda */
  url: string;
  kind: 'api' | 'manual' | 'link';
  /** fetched automatically and shown here; a 'link' source is only pointed to */
  active: boolean;
  ok: boolean;
  lastAttempt?: number;
  lastSuccess?: number;
  error?: string;
  /** events from this source in the coming thirty days */
  count: number;
  /** of those, how many in each municipality */
  areas: Record<string, number>;
  note?: string;
}

/** areas: the municipalities covered; centres: where a municipality's or district's count stands on the map
 *  (keys "Helmond" and "Helmond/Wijk 10 Binnenstad", values [lat, lon]). */
export interface Feed { updated: number; items: WhatsOn[]; sources: SourceState[]; areas: string[]; centres?: Record<string, [number, number]> }

// ------------------------------------------------------------------------------------------------- time in the city

const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
function zoned(t: number) {
  const p: Record<string, string> = {}; for (const { type, value } of parts.formatToParts(new Date(t))) p[type] = value;
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
const offset = (t: number) => { const z = zoned(t); return Date.UTC(z.y, z.m - 1, z.d, z.h, z.mi, z.s) - Math.floor(t / 1000) * 1000; };
/** Epoch ms of a wall-clock time in the city. */
export function wall(y: number, m: number, d: number, h = 0, mi = 0): number {
  const utc = Date.UTC(y, m - 1, d, h, mi); let g = utc;
  for (let i = 0; i < 3; i++) g = utc - offset(g);
  return g;
}
/** "2027-01-09" or "2027-01-09T20:30" (or with a space) as the city's time; an ISO time with a zone as given. */
export function parseLocal(s: string): { t: number; dateOnly: boolean } | undefined {
  const v = s.trim();
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(v) && /T\d/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? { t, dateOnly: false } : undefined; }
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?$/.exec(v);
  if (!m) return undefined;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return undefined;
  const t = wall(y, mo, d, m[4] ? +m[4] : 0, m[5] ? +m[5] : 0);
  if (zoned(t).d !== d) return undefined;   // 31 February
  return { t, dateOnly: !m[4] };
}
/** Start of the day in the city that holds t, and of the days that follow. */
export function dayStart(t: number, plus = 0): number { const z = zoned(t); return wall(z.y, z.m, z.d + plus); }
export const weekday = (t: number) => zoned(t).dow;
/** YYYY-MM-DD in the city. */
export const dayOf = (t: number) => { const z = zoned(t); return `${z.y}-${String(z.m).padStart(2, '0')}-${String(z.d).padStart(2, '0')}`; };

/** When an event is over: its end, else the end of its day for a day without a time, else three hours after it starts. */
export const endOf = (e: Pick<WhatsOn, 'start' | 'end' | 'allDay'>) => (e.end && e.end > e.start ? e.end : e.allDay ? dayStart(e.start, 1) : e.start + 3 * 3600e3);

export type When = 'today' | 'weekend' | '30d';
export const WHENS: When[] = ['today', 'weekend', '30d'];
/** The period a "when" stands for. The weekend is Saturday and Sunday: the coming one on a weekday, this one on
 *  Saturday and Sunday. Thirty days run from now. */
export function period(w: When, now: number): [number, number] {
  if (w === 'today') return [now, dayStart(now, 1)];
  if (w === 'weekend') {
    const dow = weekday(now), toSat = dow === 6 ? 0 : dow === 0 ? -1 : 6 - dow;
    return [Math.max(now, dayStart(now, toSat)), dayStart(now, toSat + 2)];
  }
  return [now, now + HORIZON];
}
/** On at some time in [from, to): started before it ends and not over before it begins. Events that run on are in. */
export const within = (e: Pick<WhatsOn, 'start' | 'end' | 'allDay'>, from: number, to: number) => e.start < to && endOf(e) > from;

// ------------------------------------------------------------------------------------------------- filters

export interface Filter { when: When; /** a municipality, or "municipality/wijk" */ place?: string; cats: Cat[] }
export const ALL: Filter = { when: '30d', cats: [] };

/** Topics (kids, music, culture, sport) widen each other; "free" narrows. A price nobody gave is not free. */
export function matches(e: WhatsOn, f: Filter, now: number): boolean {
  const [a, b] = period(f.when, now); if (!within(e, a, b)) return false;
  if (f.place) { const [g, w] = f.place.split('/'); if (e.gemeente !== g) return false; if (w && e.wijk !== w) return false; }
  if (f.cats.includes('free') && e.price !== 'free') return false;
  const topics = f.cats.filter((c) => c !== 'free');
  return !topics.length || topics.some((c) => e.cats.includes(c));
}
export function filtered(items: WhatsOn[], f: Filter, now: number): WhatsOn[] {
  return items.filter((e) => matches(e, f, now)).sort((a, b) => Math.max(a.start, now) - Math.max(b.start, now) || a.start - b.start || a.title.localeCompare(b.title));
}

/** Counts by municipality, or by district within one. Events whose district is unknown count as '' there. */
export function counts(items: WhatsOn[], gemeente?: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of items) { if (!e.gemeente || (gemeente && e.gemeente !== gemeente)) continue; const k = gemeente ? e.wijk ?? '' : e.gemeente; m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

/** The filter in a link: w=weekend.music.free, wp=Helmond/Brandevoort. Anything unknown is dropped. */
export function encodeFilter(f: Filter): Record<string, string> {
  const o: Record<string, string> = { w: [f.when, ...CATS.filter((c) => f.cats.includes(c))].join('.') };
  if (f.place) o.wp = f.place;
  return o;
}
export function decodeFilter(w: string | null, wp: string | null): Filter | null {
  if (w == null) return null;
  const [when, ...rest] = w.split('.');
  return { when: (WHENS as string[]).includes(when) ? (when as When) : '30d', cats: CATS.filter((c) => rest.includes(c)), ...(wp && wp.length < 120 ? { place: wp } : {}) };
}

// ------------------------------------------------------------------------------------------------- the same event twice

const STOP = /\b(de|het|een|the|a|an|in|op|at|bij|live|presents?|presenteert|20\d\d)\b/g;
/** A title reduced to what tells events apart: no accents, case, punctuation, years or small words. */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' en ').replace(/[^a-z0-9 ]+/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();
}
const metres = (a: WhatsOn, b: WhatsOn) => { const k = Math.PI / 180, x = (b.lon! - a.lon!) * k * Math.cos(((a.lat! + b.lat!) / 2) * k), y = (b.lat! - a.lat!) * k; return Math.hypot(x, y) * 6371e3; };
/** Same title (or one inside the other), same place and the same performance: one day, and starts within half an hour
 *  unless one of them has no time. Two shows of one play on one day stay two. */
export function same(a: WhatsOn, b: WhatsOn): boolean {
  const ta = norm(a.title), tb = norm(b.title);
  if (!ta || !tb) return false;
  if (ta !== tb && !(Math.min(ta.length, tb.length) >= 8 && (ta.includes(tb) || tb.includes(ta)))) return false;
  if (dayOf(a.start) !== dayOf(b.start)) return false;
  if (!a.allDay && !b.allDay && Math.abs(a.start - b.start) > 30 * 60e3) return false;
  if (a.lat != null && b.lat != null && a.lon != null && b.lon != null) return metres(a, b) <= 400;
  if (a.venue && b.venue) { const va = norm(a.venue), vb = norm(b.venue); if (va && vb) return va === vb || (Math.min(va.length, vb.length) >= 6 && (va.includes(vb) || vb.includes(va))); }
  // without two pins or two venues: the same town
  return !!a.town && !!b.town && norm(a.town) === norm(b.town);
}
const rank = (e: WhatsOn) => (PINNED.has(e.precision) ? 0 : 2) + (e.precision === 'source' ? 0 : 1) + (e.source === 'manual' ? 0 : 0.5);

/**
 * One entry per event. Within a source the newest record for an id wins (a source can list an id twice). Between sources
 * the record with the best place is kept and the other is named under `also`; a cancellation in either holds.
 */
export function merge(lists: WhatsOn[][]): WhatsOn[] {
  const byId = new Map<string, WhatsOn>();
  for (const l of lists) for (const e of l) byId.set(e.id, e);
  const out: WhatsOn[] = [];
  for (const e of [...byId.values()].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))) {
    const twin = out.find((o) => o.source !== e.source && !o.also?.some((x) => x.source === e.source) && same(o, e));
    if (!twin) { out.push({ ...e }); continue; }
    (twin.also ??= []).push({ source: e.source, url: e.url });
    if (e.status === 'cancelled' || (e.status === 'postponed' && twin.status === 'scheduled')) twin.status = e.status;
    for (const c of e.cats) if (!twin.cats.includes(c)) twin.cats.push(c);
    if (twin.price === 'unknown') twin.price = e.price;
  }
  return out;
}

/** Per municipality, how many events a source gives in the coming thirty days. */
export function areasOf(items: WhatsOn[], source: string, areas: string[]): Record<string, number> {
  const o: Record<string, number> = Object.fromEntries(areas.map((a) => [a, 0]));
  for (const e of items) if ((e.source === source || e.also?.some((x) => x.source === source)) && e.gemeente && e.gemeente in o) o[e.gemeente]++;
  return o;
}
