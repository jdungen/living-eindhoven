import { defineAdapter, localTime, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import type { Entity } from '../../../../shared/model.ts';

/**
 * Aircraft at the stands of Eindhoven Airport, from the airport's own arrivals and departures board.
 *
 * ADS-B receivers hardly see the apron and a parked aircraft has its transponder off, so the live feed cannot say what
 * stands there. The board can: an aircraft is on the ground from the moment its arrival has landed until its next
 * departure has left. Arrivals and departures are paired per airline, first by route (W6 2271 from Budapest and W6 2272
 * back to Budapest), then in order of time. A departure with no arrival before it on the board is an aircraft that was
 * already here (overnight, or landed before the board's window): it is counted from three hours before it leaves, or
 * through the night for the first wave of the morning. An evening arrival with no departure after it stays the night.
 * Rows are kept in the adapter's cache for a day and a half, as the board only shows from about an hour back.
 * Which stand each aircraft is given is not known: they are filled in order, and the entity says so.
 */
const ID = 'eindhoven-airport-board', BASE = 'https://www.eindhovenairport.nl/en/';
const STANDS = CITY.airport?.stands ?? [], GROUND = CITY.airport?.groundM ?? 0;
const KEEP = 36 * 3600e3, BEFORE = 3 * 3600e3, NIGHT = 12 * 3600e3, MORNING = 10;

export interface Row {
  /** flight and date, as in the board's link: W62272_EIN-BUD-2026-12-10 */
  key: string; dir: 'arr' | 'dep'; airline: string; num: number; flight: string; other: string; city: string;
  /** scheduled, and expected or actual if the board gives one (epoch ms) */
  sched: number; est?: number;
  status?: string; landed?: boolean; departed?: boolean; cancelled?: boolean;
}

/** IATA code → name, colour and the type its fleet mostly flies (for the model only; not shown as fact). */
const AIRLINES: Record<string, [string, string, string]> = {
  FR: ['Ryanair', '#073590', 'B738'], RK: ['Ryanair UK', '#073590', 'B738'], W6: ['Wizz Air', '#c6007e', 'A321'], W4: ['Wizz Air Malta', '#c6007e', 'A321'],
  W9: ['Wizz Air UK', '#c6007e', 'A321'], HV: ['Transavia', '#00b74f', 'B738'], PC: ['Pegasus', '#f6b800', 'A20N'], TB: ['TUI fly', '#6fcbf1', 'B738'],
  OR: ['TUI fly', '#6fcbf1', 'B738'], XC: ['Corendon', '#c8102e', 'B738'], CD: ['Corendon', '#c8102e', 'B738'], XR: ['Corendon', '#c8102e', 'B738'],
  XQ: ['SunExpress', '#f7a600', 'B738'], VF: ['AJet', '#16365c', 'A20N'], KL: ['KLM', '#2f9fd0', 'E190'], U2: ['easyJet', '#ff6600', 'A320'],
  VY: ['Vueling', '#ffcc00', 'A320'], A3: ['Aegean', '#1f3d7a', 'A320'], OU: ['Croatia Airlines', '#1d3f8f', 'A20N'],
};

const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

/** The flights on one page of the board. Each is a link to /flight/<code>_<from>-<to>-<date> holding its times, city, number and status. */
export function parseBoard(html: string, dir: 'arr' | 'dep'): Row[] {
  const out: Row[] = [];
  for (const m of html.matchAll(/<a [^>]*href="[^"]*\/flight\/(([A-Z0-9]{2})(\d+)[A-Z]?_([A-Z]{3})-([A-Z]{3})-(\d{4}-\d{2}-\d{2}))"[^>]*>([\s\S]*?)<\/a>/g)) {
    const [, key, airline, num, from, to, date, body] = m;
    const texts = [...body.matchAll(/>([^<]+)</g)].map((t) => unesc(t[1])).filter(Boolean);
    const times = texts.filter((t) => /^\d{1,2}:\d{2}$/.test(t)), rest = texts.filter((t) => !/^\d{1,2}:\d{2}$/.test(t));
    const at = (hm: string) => localTime(`${date} ${hm}`)!;
    if (!times.length) continue;
    const sched = at(times[0]);
    // the second time is the expected or actual one; a time in the status ("Landed 08:35") is the actual one
    const status = rest.find((t) => /landed|departed|cancel|divert|gate|boarding|delayed|closed|expected|on time|geland|vertrokken/i.test(t)) ?? (rest.length > 2 ? rest[rest.length - 1] : undefined);
    const st = status && /(\d{1,2}:\d{2})/.exec(status)?.[1];
    let est = st ? at(st) : times[1] ? at(times[1]) : undefined;
    // a time just after midnight belongs to the next day
    if (est != null && est < sched - 12 * 3600e3) est += 24 * 3600e3;
    out.push({
      key, dir, airline, num: +num, flight: `${airline} ${num}`, other: dir === 'arr' ? from : to, city: rest[0] ?? (dir === 'arr' ? from : to), sched, est, status,
      landed: dir === 'arr' && !!status && /landed|geland/i.test(status), departed: dir === 'dep' && !!status && /departed|vertrokken/i.test(status),
      cancelled: !!status && /cancel|geannuleerd|divert|uitgeweken/i.test(status),
    });
  }
  return out;
}

const when = (r: Row) => r.est ?? r.sched;
/** Landed by now: the board says so, its expected time has passed, or with no expected time it was due a quarter of an hour ago. */
const down = (r: Row, now: number) => !r.cancelled && (!!r.landed || (r.est != null ? r.est <= now : r.sched + 15 * 60e3 < now));
const hour = (t: number) => +new Intl.DateTimeFormat('en-GB', { timeZone: CITY.tz, hour: 'numeric', hourCycle: 'h23' }).format(t);
/** Gone by now: the board says so, or it was due more than half an hour ago. */
const gone = (r: Row, now: number) => !!r.cancelled || !!r.departed || when(r) + 30 * 60e3 < now;

export interface Parked { key: string; arr?: Row; dep?: Row; since: number }

/** Which aircraft stand on the ground now, by pairing each airline's arrivals with its departures. */
export function onStand(rows: Row[], now: number): Parked[] {
  const out: Parked[] = [];
  const by = new Map<string, Row[]>();
  for (const r of rows) if (!r.cancelled) (by.get(r.airline) ?? by.set(r.airline, []).get(r.airline)!).push(r);
  for (const list of by.values()) {
    const arrs = list.filter((r) => r.dir === 'arr').sort((a, b) => when(a) - when(b)), deps = list.filter((r) => r.dir === 'dep').sort((a, b) => when(a) - when(b));
    const pair = new Map<Row, Row>(), used = new Set<Row>();
    // first by route: the next departure back to where an arrival came from, with a neighbouring flight number
    for (const a of arrs) {
      // by timetable, not by expected times: a late arrival can be expected after its return was due
      const d = deps.find((d) => !used.has(d) && d.other === a.other && Math.abs(d.num - a.num) <= 1 && d.sched > a.sched && d.sched - a.sched < 16 * 3600e3);
      if (d) { pair.set(a, d); used.add(d); }
    }
    // then in order of time: an aircraft that came in leaves on the next free departure
    for (const a of arrs) {
      if (pair.has(a)) continue;
      const d = deps.find((d) => !used.has(d) && d.sched > a.sched + 20 * 60e3 && d.sched - a.sched < 16 * 3600e3);
      if (d) { pair.set(a, d); used.add(d); }
    }
    for (const a of arrs) {
      const d = pair.get(a);
      // with no departure after it: an evening arrival stays the night; by day its departure was probably before the board's window
      const night = hour(when(a)) >= 18 || hour(when(a)) < 6;
      if (!down(a, now) || (d && gone(d, now)) || (!d && now - when(a) > (night ? 14 : 3) * 3600e3)) continue;
      out.push({ key: a.key, arr: a, dep: d, since: when(a) });
    }
    for (const d of deps) {
      if (used.has(d) || gone(d, now)) continue;
      const lead = when(d) - now, morning = hour(when(d)) < MORNING;
      if (lead <= BEFORE || (morning && lead <= NIGHT)) out.push({ key: d.key, dep: d, since: Math.min(now, when(d) - BEFORE) });
    }
  }
  return out.sort((a, b) => a.since - b.since || a.key.localeCompare(b.key));
}

const hm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { timeZone: CITY.tz, hour: '2-digit', minute: '2-digit' });
const log = new Map<string, Row>(), stand = new Map<string, number>();
let restored = false;

/** Give each parked aircraft a stand, keeping the one it had. Returns the entities to draw. */
export function draw(parked: Parked[], now: number): Entity[] {
  const keep = new Set(parked.map((p) => p.key));
  for (const k of [...stand.keys()]) if (!keep.has(k)) stand.delete(k);
  const out: Entity[] = [];
  for (const p of parked) {
    let s = stand.get(p.key);
    if (s == null) { const used = new Set(stand.values()); s = STANDS.findIndex((_, i) => !used.has(i)); if (s < 0) continue; stand.set(p.key, s); }
    const [ref, lat, lon, hdg] = STANDS[s], r = p.dep ?? p.arr!, [name, color, type] = AIRLINES[r.airline] ?? [r.airline, '#7d8a94', 'A320'];
    const next = p.dep ? `next ${p.dep.flight} to ${p.dep.city} at ${hm(when(p.dep))}` : 'stays the night';
    const came = p.arr ? `landed from ${p.arr.city} at ${hm(when(p.arr))}` : 'here before the board shows';
    out.push({
      id: `${ID}:${p.key}`, kind: 'aircraft', source: ID, basis: 'estimated', label: `${name} ${p.dep?.flight ?? p.arr!.flight}`,
      lat, lon, alt: GROUND, heading: hdg, speed: 0, t: now, expires: now + 15 * 60e3,
      props: {
        airline: name, color, type, onGround: true, parked: true, stand: ref, from: p.arr?.city, to: p.dep?.city,
        phase: `On the apron (stand estimated): ${came}, ${next}`, routeBasis: 'scheduled',
      },
    });
  }
  return out;
}

export function remember(rows: Row[], now: number) {
  for (const r of rows) log.set(r.key, r);
  for (const [k, r] of log) if (now - when(r) > KEEP) log.delete(k);
}

async function poll(ctx: AdapterContext) {
  const now = Date.now();
  if (!restored) { restored = true; for (const r of ctx.cacheGet<Row[]>('rows') ?? []) log.set(r.key, r); }
  const [arr, dep] = await Promise.all([ctx.text(BASE + 'arrivals', { timeoutMs: 20e3 }), ctx.text(BASE + 'departures', { timeoutMs: 20e3 })]);
  const rows = [...parseBoard(arr, 'arr'), ...parseBoard(dep, 'dep')];
  // a page without flights is a changed page, not an empty airport: keep what was known and say so
  if (!rows.length) throw new Error('no flights found on the airport board; has the page changed?');
  remember(rows, now);
  ctx.cacheSet('rows', [...log.values()], KEEP);
  const parked = onStand([...log.values()], now), ents = draw(parked, now);
  ctx.setEntities(ents);
  ctx.env('apron', { airport: CITY.airport?.iata, parked: ents.length, wanted: parked.length, stands: STANDS.length }, now, 'estimated');
}

export default defineAdapter({ id: ID, intervalMs: 180e3, staleAfterMs: 20 * 60e3, poll });
