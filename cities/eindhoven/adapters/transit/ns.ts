import { existsSync, readFileSync, statSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { defineAdapter, localDate, localTime } from '../../../../server/src/core/adapter.ts';
import { tilesDir } from '../../../../server/src/core/load.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { pb } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { AGENCY } from './_ovapi.ts';

/**
 * Trains through Eindhoven, Best and the rest of the area. The Dutch open feeds have no train positions, so this places
 * each train on its track from the timetable and moves it by the live delays in OVapi's GTFS-realtime train updates:
 * basis "estimated" when the train has live times, "scheduled" when it has none. Cancelled trains are left out.
 *
 * The timetable is cut from the national GTFS at bake time (cities/eindhoven/bake/gtfs_cut.py -> <tiles>/nl/rail.json.gz):
 * only trains that call in the area, their stops here with one either side, distances along the track, and the track.
 * It runs a year ahead; bake again to pick up a new timetable.
 *
 * With NS_API_KEY set (a key for the NS API portal, apiportal.ns.nl), trains are put where NS says they are: the Virtual
 * Train API's positions (GPS from the trains, OBIS, or the KV6 messages), basis "observed", with their speed and heading.
 * Number, destination and delay still come from the timetable and the live updates, joined on the train number; a
 * position is snapped to the train's track and carried along it by its speed until the next one comes (at most once a
 * minute, so about 1,440 calls a day). Without the key, or when that call fails, every train is the timetable estimate.
 */
const ID = 'transit-ns', UPDATES = 'https://gtfs.ovapi.nl/nl/trainUpdates.pb', VEHICLES = 'https://gateway.apiportal.ns.nl/virtual-train-api/vehicle';
type Seen = { lat: number; lon: number; kmh: number; dir: number; acc: number; src: string };
let seen: { at: number; by: Map<string, Seen> } | undefined;
type Stop = [id: string, arr: number, dep: number, dist: number];
export interface Doc {
  feed: string; stops: Record<string, [number, number, string]>; routes: Record<string, [string, string, string, string, string]>;
  services: Record<string, string[]>; shapes: Record<string, [number, number, number][]>;
  trips: [id: string, route: string, service: string, num: string, headsign: string, shape: string, rt: string, stops: Stop[]][];
}
let doc: { at: number; d: Doc; days: Map<string, Set<string>> } | undefined;
export function timetable(): Doc | undefined {
  const f = join(tilesDir(), 'nl/rail.json.gz');
  if (!existsSync(f)) return undefined;
  const m = statSync(f).mtimeMs;
  if (!doc || doc.at !== m) {
    const d = JSON.parse(gunzipSync(readFileSync(f)).toString('utf8')) as Doc, days = new Map<string, Set<string>>();
    for (const [s, ds] of Object.entries(d.services)) for (const x of ds) (days.get(x) ?? days.set(x, new Set()).get(x)!).add(s);
    doc = { at: m, d, days };
  }
  return doc.d;
}

/** trip id -> live delays (seconds) by stop, in the order given, or 'cancelled' */
export type Live = Map<string, 'cancelled' | { stop: string; arr?: number; dep?: number; skip: boolean }[]>;
function updates(buf: Buffer): Live {
  const out: Live = new Map();
  const m = (x: Map<number, any[]> | undefined, n: number) => { const v = x?.get(n)?.[0]; return Buffer.isBuffer(v) ? pb(v) : undefined; };
  const s = (x: Map<number, any[]> | undefined, n: number) => { const v = x?.get(n)?.[0]; return Buffer.isBuffer(v) ? v.toString('utf8') : undefined; };
  const n = (x: Map<number, any[]> | undefined, k: number) => { const v = x?.get(k)?.[0]; return typeof v === 'number' ? v : undefined; };
  // delays are int32 varints: a negative one arrives as a 64-bit two's complement
  const i32 = (v: number | undefined) => (v == null ? undefined : v > 2 ** 31 ? v - 2 ** 64 : v);
  for (const e of pb(buf).get(2) ?? []) {
    if (!Buffer.isBuffer(e)) continue;
    const tu = m(pb(e), 3), trip = m(tu, 1), id = s(trip, 1); if (!tu || !id) continue;
    if (n(trip, 4) === 3) { out.set(id, 'cancelled'); continue; }
    out.set(id, (tu.get(2) ?? []).filter(Buffer.isBuffer).map((b) => {
      const u = pb(b as Buffer);
      return { stop: s(u, 4) ?? '', arr: i32(n(m(u, 2), 1)), dep: i32(n(m(u, 3), 1)), skip: n(u, 5) === 1 };
    }));
  }
  return out;
}

/** point and heading at a distance along a shape of [lat, lon, dist] */
function along(sh: [number, number, number][], d: number): [number, number, number] | undefined {
  if (!sh?.length) return undefined;
  let lo = 0, hi = sh.length - 1;
  if (d <= sh[0][2]) hi = 1; else if (d >= sh[hi][2]) lo = hi - 1;
  else while (hi - lo > 1) { const k = (lo + hi) >> 1; if (sh[k][2] <= d) lo = k; else hi = k; }
  const a = sh[lo], b = sh[Math.min(hi, sh.length - 1)]; if (!b) return [a[0], a[1], 0];
  const f = b[2] > a[2] ? Math.min(1, Math.max(0, (d - a[2]) / (b[2] - a[2]))) : 0;
  const hd = (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, (hd + 360) % 360];
}

/** the live updates of the last poll, for the departure board between polls */
let lastLive: { at: number; live: Live } | undefined;
export const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface Departure { route: string; name: string; color: string; headsign: string; minutes: number; t: number; status: string; vehicle: string; basis: 'estimated' | 'scheduled' }

/**
 * The next trains leaving one station, from the same timetable and live delays the trains on the map are placed by.
 * `stop` is a stop id from the timetable or the station's name written as a slug ("eindhoven-centraal"). A train that
 * ends at the station is not a departure; one cancelled, or not calling there today, is listed as cancelled.
 */
export function departuresAt(d: Doc, days: Map<string, Set<string>>, live: Live, stop: string, now = Date.now(), limit = 8, aheadMin = 90): Departure[] {
  const ids = new Set(Object.entries(d.stops).filter(([id, s]) => id === stop || slug(s[2]) === stop).map(([id]) => id)), out: Departure[] = [];
  if (!ids.size) return out;
  for (const back of [0, 1]) {
    const day = localDate(now - back * 86400e3), running = days.get(day.replace(/-/g, '')); if (!running) continue;
    const base = localTime(`${day} 12:00`)! - 12 * 3600e3;
    for (const [tid, rid, sid, num, head, , , stops] of d.trips) {
      if (!running.has(sid)) continue;
      const i = stops.findIndex((st) => ids.has(st[0])); if (i < 0 || i === stops.length - 1) continue;
      const plan = base + stops[i][2] * 1000; if (plan < now - 30 * 60e3 || plan > now + aheadMin * 60e3) continue;
      const u = live.get(tid), r = d.routes[rid] ?? ['', '', '', '2', ''];
      // a delay holds for the stops after it until another is given (GTFS-realtime propagation)
      let late: number | undefined, skip = false;
      if (u && u !== 'cancelled') { const by = new Map(u.map((x) => [x.stop, x])); for (let k = 0; k <= i; k++) { const x = by.get(stops[k][0]); if (!x) continue; const v = x.dep ?? x.arr; if (v != null) late = v; if (k === i) skip = x.skip; } }
      const gone = u === 'cancelled' || skip, t = plan + (late ?? 0) * 1000, mins = Math.round((late ?? 0) / 60);
      out.push({
        route: rid, name: r[1] || r[2] || 'Train', color: r[4] ? '#' + r[4] : '#ffc917', headsign: head, vehicle: num, t, minutes: Math.max(0, Math.round((t - now) / 60e3)),
        status: gone ? 'Cancelled' : late == null ? '' : mins >= 1 ? `+${mins} min` : 'On time', basis: late == null && !gone ? 'scheduled' : 'estimated',
      });
    }
  }
  // a train that splits runs as two trips with one number: list it once, and say when only one part is cancelled
  const one = new Map<string, Departure>();
  for (const x of out) {
    const k = x.vehicle + '|' + x.headsign, o = one.get(k);
    if (!o || Math.abs(o.t - x.t) > 10 * 60e3) { one.set(o ? k + '|' + x.t : k, x); continue; }
    const a = o.status === 'Cancelled', b = x.status === 'Cancelled';
    if (a && b) continue;
    const run = a ? x : o; one.set(k, a !== b ? { ...run, status: 'Part cancelled' + (run.status && run.status !== 'On time' ? `, ${run.status}` : '') } : run);
  }
  return [...one.values()].filter((x) => x.t >= now - 30e3 && x.t <= now + aheadMin * 60e3).sort((a, b) => a.t - b.t).slice(0, limit);
}

/** The departure board for one station now: the baked timetable with the live delays of the last poll (if fresh). */
export function stationDepartures(stop: string, now = Date.now()): Departure[] {
  const d = timetable(); if (!d || !doc) return [];
  return departuresAt(d, doc.days, lastLive && now - lastLive.at < 180e3 ? lastLive.live : new Map(), stop, now);
}

export default defineAdapter({
  id: ID,
  intervalMs: 30e3,
  staleAfterMs: 240e3,
  async poll(ctx) {
    const d = timetable(); if (!d) throw new Error('no train timetable: bake the city (nl/rail.json.gz is missing from the tiles)');
    let live: Live = new Map(), liveOk = true;
    try { live = updates(await ctx.buffer(UPDATES, { timeoutMs: 20e3 })); lastLive = { at: Date.now(), live }; } catch (e) { liveOk = false; ctx.log(`train updates: ${(e as Error).message}; timetable only`); }
    const key = process.env.NS_API_KEY; let posNote = key ? '' : 'NS_API_KEY not set: timetable estimates only.';
    if (key && (!seen || Date.now() - seen.at > 55e3)) {
      try {
        const r = await ctx.json<any>(VEHICLES, { headers: { 'Ocp-Apim-Subscription-Key': key }, timeoutMs: 20e3 }), by = new Map<string, Seen>();
        for (const t of r?.payload?.treinen ?? []) if (typeof t.lat === 'number' && typeof t.lng === 'number') by.set(String(t.treinNummer), { lat: t.lat, lon: t.lng, kmh: +t.snelheid || 0, dir: +t.richting || 0, acc: +t.horizontaleNauwkeurigheid || 0, src: String(t.bron ?? '') });
        seen = { at: Date.now(), by };
      } catch (e) { posNote = `NS positions unavailable (${(e as Error).message}); timetable estimates.`; ctx.log(posNote); }
    }
    const obs = key && seen && Date.now() - seen.at < 180e3 ? seen : undefined, placed = new Set<string>();
    const now = Date.now(), out: Entity[] = [];
    for (const back of [0, 1]) {
      const day = localDate(now - back * 86400e3), ymd = day.replace(/-/g, ''), running = doc!.days.get(ymd); if (!running) continue;
      // GTFS times count from noon minus 12 hours, which is midnight except on the two days the clocks change
      const base = localTime(`${day} 12:00`)! - 12 * 3600e3, sNow = (now - base) / 1000;
      for (const [tid, rid, sid, num, head, shape, , stops] of d.trips) {
        if (!running.has(sid) || sNow < stops[0][1] - 1800 || sNow > stops[stops.length - 1][2] + 3600) continue;
        const u = live.get(tid); if (u === 'cancelled') continue;
        // a delay holds for the stops after it until another is given (GTFS-realtime propagation)
        const by = new Map((u ?? []).map((x) => [x.stop, x])); let carry = 0; const ev: [number, number][] = [];
        const first = stops.map((st) => by.get(st[0])).find((x) => x && (x.arr ?? x.dep) != null);
        carry = first ? (first.arr ?? first.dep)! : 0;
        for (const st of stops) {
          const x = by.get(st[0]); const a: number = x?.arr ?? x?.dep ?? carry, dp: number = x?.dep ?? x?.arr ?? a; carry = dp;
          ev.push([st[1] + a, Math.max(st[1] + a, st[2] + dp)]);
        }
        if (sNow < ev[0][1] || sNow > ev[ev.length - 1][0]) continue;
        let dist = stops[0][3], speed = 0, ni: number = stops.length - 1;
        for (let i = 0; i < stops.length; i++) {
          if (sNow <= ev[i][1]) { dist = stops[i][3]; ni = i; break; }
          if (i + 1 < stops.length && sNow < ev[i + 1][0]) {
            const f = (sNow - ev[i][1]) / Math.max(1, ev[i + 1][0] - ev[i][1]);
            dist = stops[i][3] + (stops[i + 1][3] - stops[i][3]) * f; speed = (stops[i + 1][3] - stops[i][3]) / Math.max(1, ev[i + 1][0] - ev[i][1]); ni = i + 1; break;
          }
        }
        const o = obs?.by.get(num); let p = along(d.shapes[shape], dist), basis: Entity['basis'] = u ? 'estimated' : 'scheduled', spd = speed || undefined, at = now;
        if (obs && o) {
          // where NS saw it, on its own track, and on by its speed since
          const sh = d.shapes[shape], age = (now - obs.at) / 1000; let best = Infinity, bd = 0;
          for (const q of sh ?? []) { const dd = (q[0] - o.lat) ** 2 + ((q[1] - o.lon) * Math.cos((o.lat * Math.PI) / 180)) ** 2; if (dd < best) { best = dd; bd = q[2]; } }
          const off = Math.sqrt(best) * 111e3, fw = sh?.length ? along(sh, bd + 1) : undefined, ahead = fw ? Math.abs((((fw[2] - o.dir) % 360) + 540) % 360 - 180) < 90 : true;
          const q = sh?.length && off < 800 ? along(sh, bd + (ahead ? 1 : -1) * (o.kmh / 3.6) * Math.min(age, 90)) : undefined;
          p = q ? [q[0], q[1], ahead ? q[2] : (q[2] + 180) % 360] : [o.lat, o.lon, o.dir]; basis = 'observed'; spd = o.kmh / 3.6; at = obs.at;
        }
        if (!p || !inBounds(p[0], p[1], 0.02)) continue;
        placed.add(num);
        const r = d.routes[rid] ?? ['', '', '', '2', ''], delay = Math.round((ev[ni][0] - stops[ni][1]) / 60), next = stops[ni][0];
        out.push({
          id: `${ID}:${tid}`, kind: 'commuter', source: ID, basis, label: `${r[1] || 'Train'} to ${head}`,
          lat: p[0], lon: p[1], heading: p[2], speed: spd, t: at, expires: now + 90e3,
          props: {
            route: rid, routeName: r[2] || r[1], agency: AGENCY[r[0]] ?? r[0], vehicle: num, train: num, headsign: head,
            nextStop: d.stops[next]?.[2], delayMin: u ? delay : undefined, color: r[4] ? '#' + r[4] : undefined,
            note: basis === 'observed' ? `Position from NS (${o!.src}, within about ${Math.round(o!.acc)} m), moved on along the track by its speed.` : (u ? 'Placed from the timetable and live delays.' : liveOk ? 'Placed from the timetable; no live times for this train.' : 'Placed from the timetable; live delays unavailable.') + (posNote ? ' ' + posNote : obs ? ' NS gave no position for this train.' : ''),
          },
        });
      }
    }
    // trains NS sees here that the timetable cut does not hold (empty stock, diversions): shown by number only
    if (obs) for (const [num, o] of obs.by) {
      if (placed.has(num) || !inBounds(o.lat, o.lon, 0)) continue;
      out.push({ id: `${ID}:nr${num}`, kind: 'commuter', source: ID, basis: 'observed', label: `Train ${num}`, lat: o.lat, lon: o.lon, heading: o.dir, speed: o.kmh / 3.6, t: obs.at, expires: now + 120e3,
        props: { vehicle: num, train: num, note: `Position from NS (${o.src}); not in the timetable for this area, so no destination is known.` } });
    }
    ctx.setEntities(out);
  },
});
