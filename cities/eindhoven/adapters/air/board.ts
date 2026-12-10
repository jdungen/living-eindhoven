import { defineAdapter, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import type { Entity } from '../../../../shared/model.ts';

/**
 * Aircraft at the stands of Eindhoven Airport, from the airport's own arrivals and departures board.
 * The site's pages fill their list in the browser from /api/flights: base64 of JSON, 30 flights a page, both directions,
 * in time order; offset 0 starts about an hour back and other offsets page through yesterday and tomorrow.
 *
 * ADS-B receivers hardly see the apron and a parked aircraft has its transponder off, so the live feed cannot say what
 * stands there. The board can: an aircraft is on the ground from the moment its arrival has landed until its next
 * departure has left. Arrivals and departures are paired per airline, first by route (W6 2271 from Budapest and W6 2272
 * back to Budapest), then in order of time. A departure with no arrival before it on the board is an aircraft that was
 * already here (overnight, or landed before the board's window): it is counted from three hours before it leaves, or
 * through the night for the first wave of the morning. An evening arrival with no departure after it stays the night.
 * Five pages (offsets -60 to 60) cover yesterday afternoon to tomorrow morning; rows are also kept in the adapter's cache
 * for a day and a half, so a missed poll changes nothing.
 * Which stand each aircraft is given is not known: they are filled in order, and the entity says so.
 */
const ID = 'eindhoven-airport-board', API = 'https://www.eindhovenairport.nl/api/flights?pageSize=30&dayOffset=0&offset=';
const OFFSETS = [-60, -30, 0, 30, 60];
const STANDS = CITY.airport?.stands ?? [], GROUND = CITY.airport?.groundM ?? 0;
const KEEP = 36 * 3600e3, BEFORE = 3 * 3600e3, NIGHT = 12 * 3600e3, MORNING = 10;

export interface Row {
  /** flight and date, as in the board's link: W62272_EIN-BUD-2026-12-10 */
  key: string; callsign?: string; dir: 'arr' | 'dep'; airline: string; num: number; flight: string; other: string; city: string;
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

/** One page of /api/flights as the site serves it (base64 of JSON), or the JSON itself. */
export function decodePage(body: string): any {
  const t = body.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  return JSON.parse(Buffer.from(t.startsWith('"') ? JSON.parse(t) : t, 'base64').toString('utf8'));
}

const ms = (s?: string) => { const t = s ? Date.parse(s) : NaN; return Number.isFinite(t) ? t : undefined; };

/** The flights of one page. Arrivals carry in-block times (on the stand), departures off-block times (pushed back). */
export function parseFlights(page: any): Row[] {
  const out: Row[] = [];
  for (const f of page?.flights ?? []) {
    const dir = f.flightDirection === 'A' ? 'arr' : f.flightDirection === 'D' ? 'dep' : undefined, n = f.flightNumber ?? {};
    if (!dir || !f.link || !n.prefixIATA) continue;
    const end = dir === 'arr' ? f.route?.origin : f.route?.destination;
    const sched = ms(dir === 'arr' ? f.scheduledInBlockTime : f.scheduledOffBlockTime) ?? ms(f.publicTime);
    if (sched == null) continue;
    const est = dir === 'arr' ? ms(f.actualInBlockTime) ?? ms(f.actualLandingTime) ?? ms(f.estimatedInBlockTime) ?? ms(f.estimatedLandingTime)
      : ms(f.actualOffBlockTime) ?? ms(f.estimatedOffBlockTime);
    out.push({
      key: f.link, dir, airline: n.prefixIATA, num: +n.number || 0, flight: n.flightName ?? `${n.prefixIATA} ${n.number}`, callsign: f.callSign || undefined,
      other: end?.codeIATA ?? '', city: end?.name ?? end?.codeIATA ?? '', sched, est, status: f.flightStatus,
      landed: dir === 'arr' && !!(f.actualInBlockTime || f.actualLandingTime), departed: dir === 'dep' && !!(f.actualOffBlockTime || f.actualTakeOffTime),
      // X cancelled, V diverted (the site's own reading of these codes)
      cancelled: f.flightStatus === 'X' || f.flightStatus === 'V',
    });
  }
  return out;
}

const when = (r: Row) => r.est ?? r.sched;
/** Landed by now: its actual or expected time has passed, or with neither it was due a quarter of an hour ago (the board lags). */
const down = (r: Row, now: number) => !r.cancelled && (r.est != null ? r.est <= now : r.sched + 15 * 60e3 < now);
/** Gone by now: pushed back, or due more than half an hour ago without word. */
const gone = (r: Row, now: number) => !!r.cancelled || (r.departed ? when(r) <= now : when(r) + 30 * 60e3 < now);
const hour = (t: number) => +new Intl.DateTimeFormat('en-GB', { timeZone: CITY.tz, hour: 'numeric', hourCycle: 'h23' }).format(t);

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
        airline: name, color, type, callsign: r.callsign, onGround: true, parked: true, stand: ref, from: p.arr?.city, to: p.dep?.city,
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
  const pages = await Promise.all(OFFSETS.map((o) => ctx.text(API + o, { timeoutMs: 20e3, headers: { accept: 'application/json, text/plain, */*' } })));
  const rows = pages.flatMap((p) => parseFlights(decodePage(p)));
  // no flights at all is a changed interface, not an empty airport: keep what was known and say so
  if (!rows.length) throw new Error('no flights in the airport\'s /api/flights; has it changed?');
  remember(rows, now);
  ctx.cacheSet('rows', [...log.values()], KEEP);
  const parked = onStand([...log.values()], now), ents = draw(parked, now);
  ctx.setEntities(ents);
  ctx.env('apron', { airport: CITY.airport?.iata, parked: ents.length, wanted: parked.length, stands: STANDS.length }, now, 'estimated');
}

export default defineAdapter({ id: ID, intervalMs: 300e3, staleAfterMs: 20 * 60e3, poll });
