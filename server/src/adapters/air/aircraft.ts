import { defineAdapter, distM, FT, HttpError, MPS_PER_KNOT, ts, type AdapterContext } from '../../core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { AIRLINE, CARRIERS, isHeli, isMilitary, privateId, withhold, type Ac } from './_privacy.ts';
import { airlineName, route, warm } from './_routes.ts';
import { AIRPORT, classify, RunwayLog } from './_runways.ts';
import { CITY } from '../../../../shared/city.ts';

/** Where to ask around: the city's own choice, or 40 nautical miles about its centre. */
const AT = CITY.air ?? { lat: +CITY.center.lat.toFixed(2), lon: +CITY.center.lon.toFixed(2), nm: 40 }, HUB = AIRPORT ?? CITY.center;
const FI = `https://opendata.adsb.fi/api/v3/lat/${AT.lat}/lon/${AT.lon}/dist/${AT.nm}`, LOL = `https://api.adsb.lol/v2/point/${AT.lat}/${AT.lon}/${AT.nm}`;
/** adsb.lol allows 500 requests a day without a key (1,000 with a free one). */
const LOL_EVERY = { keyless: 175e3, keyed: 90e3 };
/** GPS height minus sea-level height here (geoid undulation, metres). Left out of city.json, heights can be a few tens of metres off. */
const GEOID = AIRPORT?.geoidM ?? 0;
/** whether this city shows military aircraft (public ADS-B, but the engine hides them unless asked) */
const MIL = { military: !!CITY.air?.military };

const st = { fiAfter: 0, fiFails: 0, lolAfter: 0, lolAt: 0, fiError: undefined as unknown };
const log = new RunwayLog();
/** hex → last time adsb.fi (which carries owners and privacy flags) showed it may be published */
const cleared = new Map<string, number>();
const typeTitle = (s: string) => s.replace(/(?<![\w-])([A-Z])([A-Z]{2,})(?![\w-])/g, (_, a, b) => a + b.toLowerCase()).replace(/\b(Airbus A)-(\d)/, '$1$2');

async function snapshot(ctx: AdapterContext): Promise<{ list: Ac[]; now: number; via: 'adsb.fi' | 'adsb.lol' } | undefined> {
  const prefer = ctx.secret('AIRCRAFT_PROVIDER'), t = Date.now();
  if (prefer !== 'adsb.lol' && t >= st.fiAfter) {
    try {
      const d = await ctx.json<any>(FI, { timeoutMs: 8000 });
      st.fiFails = 0; st.fiError = undefined;
      return { list: d.aircraft ?? d.ac ?? [], now: ts(d.now) ?? t, via: 'adsb.fi' };
    } catch (e) {
      // errors count toward adsb.fi's limit, so step back well below one request a second
      st.fiError = e; st.fiFails++;
      st.fiAfter = t + Math.max(e instanceof HttpError ? e.retryAfterMs ?? 0 : 0, Math.min(20e3 * 2 ** st.fiFails, 600e3));
    }
  }
  if (t >= st.lolAfter) {
    const key = ctx.secret('ADSB_LOL_API_KEY');
    st.lolAfter = t + (key ? LOL_EVERY.keyed : LOL_EVERY.keyless);
    const d = await ctx.json<any>(LOL, { timeoutMs: 25e3, headers: key ? { 'x-api-key': key } : {} });
    st.lolAt = Date.now();
    return { list: d.ac ?? d.aircraft ?? [], now: ts(d.now) ?? t, via: 'adsb.lol' };
  }
  // Between budgeted fallback polls there is nothing new to say; past that, admit the outage.
  if (t - st.lolAt < 200e3) return undefined;
  throw st.fiError ?? new Error('no aircraft provider available');
}

/* Aircraft at the stands. A transponder is switched off at the gate and receivers rarely see the apron, so an airliner
 * that was last seen low on its way in, and then not at all, is taken to be parked: it is shown at a free stand, marked
 * as inferred, until it is seen again or half a day has gone by. The apron is kept in the adapter's cache, so a restart
 * of the server (or a deploy) does not empty it. */
const STANDS = AIRPORT?.stands ?? [], PARK_MAX = 14 * 3600e3;
const lastIn = new Map<string, { e: Entity; t: number }>(), parked = new Map<string, { e: Entity; since: number; stand: number }>();
let restored = false, savedKey = '';
type Apron = { lastIn: [string, { e: Entity; t: number }][]; parked: [string, { e: Entity; since: number; stand: number }][] };
function apron(ctx: AdapterContext, out: Entity[], seen: Set<string>, t0: number) {
  if (!AIRPORT || !STANDS.length) return;
  if (!restored) {
    restored = true;
    const was = ctx.cacheGet<Apron>('apron');
    for (const [h, l] of was?.lastIn ?? []) lastIn.set(h, l);
    for (const [h, p] of was?.parked ?? []) if (p.stand < STANDS.length) parked.set(h, p);
  }
  for (const h of seen) parked.delete(h);
  for (const [h, p] of parked) if (t0 - p.since > PARK_MAX) parked.delete(h);
  for (const [h, l] of lastIn) {
    if (seen.has(h)) continue;
    if (t0 - l.t > 20 * 60e3) { lastIn.delete(h); continue; }
    if (t0 - l.t < 90e3) continue;
    const used = new Set([...parked.values()].map((p) => p.stand)), k = STANDS.findIndex((_, i) => !used.has(i)); lastIn.delete(h);
    if (k >= 0) parked.set(h, { e: l.e, since: l.t, stand: k });
  }
  // a city that reads its airport's own board (env 'apron') draws the stands from that; this guess then stands back
  const board = ctx.getEnv('apron');
  for (const p of board && t0 - board.t < 20 * 60e3 ? [] : parked.values()) {
    const [ref, lat, lon, hdg] = STANDS[p.stand];
    out.push({ ...p.e, basis: 'estimated', lat, lon, alt: AIRPORT.groundM ?? 0, heading: hdg, speed: 0, t: t0, expires: t0 + 400e3,
      props: { ...p.e.props, onGround: true, vr: undefined, runway: undefined, parked: true, stand: ref, phase: `At stand ${ref}, landed ${new Date(p.since).toLocaleTimeString('en-GB', { timeZone: CITY.tz, hour: '2-digit', minute: '2-digit' })}` } });
  }
  // written only when someone arrives, parks or leaves, not on every poll
  const key = [...lastIn.keys(), '|', ...parked.keys()].join(',');
  if (key !== savedKey) { savedKey = key; ctx.cacheSet('apron', { lastIn: [...lastIn], parked: [...parked] } satisfies Apron, PARK_MAX); }
}

/** Aircraft around the city from community ADS-B receivers: adsb.fi, falling back to adsb.lol. */
export default defineAdapter({
  id: 'aircraft',
  intervalMs: 5000,
  staleAfterMs: 60e3,
  optional: ['AIRCRAFT_PROVIDER', 'ADSB_LOL_API_KEY'],
  async poll(ctx) {
    const snap = await snapshot(ctx); if (!snap) return;
    const { list, now, via } = snap, t0 = Date.now();
    for (const [h, t] of cleared) if (t0 - t > 24 * 3600e3) cleared.delete(h);
    // regional pressure setting, from what crews have dialled in, turns pressure altitude into height near the ground
    const qnhs = list.map((a) => a.nav_qnh).filter((q): q is number => !!q && q > 940 && q < 1060 && Math.abs(q - 1013.25) > 0.3).sort((a, b) => a - b);
    const qnh = qnhs.length >= 5 ? qnhs[qnhs.length >> 1] : 1013.25;
    const out: Entity[] = [], calls: string[] = []; let withheld = 0; const seen = new Set<string>();
    for (const a of list) {
      if (a.lat == null || a.lon == null) continue;
      const ground = a.alt_baro === 'ground', age = a.seen_pos ?? 0;
      if (age > (ground ? 120 : 60)) continue;
      const mil = MIL.military && isMilitary(a);
      if (via === 'adsb.lol' ? withhold(a, MIL) || !(mil || cleared.has(a.hex) || CARRIERS.has(a.flight?.slice(0, 3) ?? '') && AIRLINE.test(a.flight?.trim() ?? '')) : withhold(a, MIL)) { withheld++; cleared.delete(a.hex); continue; }
      if (via === 'adsb.fi') cleared.set(a.hex, t0);
      // a military callsign (RCH123, NATO01) looks like an airline's but has no timetable: shown as it is
      const t = now - age * 1000, call = a.flight?.trim() || undefined, airline = !mil && call && AIRLINE.test(call) ? call : undefined;
      const alt = ground ? (AIRPORT && distM(a.lat, a.lon, AIRPORT.lat, AIRPORT.lon) < 4000 ? AIRPORT.groundM ?? 0 : undefined)
        : a.alt_geom != null ? Math.max(0, a.alt_geom * FT - GEOID)
        : typeof a.alt_baro === 'number' ? Math.max(0, a.alt_baro * FT + (qnh - 1013.25) * 8.23) : undefined;
      const vr = (a.geom_rate ?? a.baro_rate) != null ? (a.geom_rate ?? a.baro_rate)! * FT / 60 : undefined;
      const gs = a.gs != null ? a.gs * MPS_PER_KNOT : undefined, heading = a.track ?? a.true_heading;
      let rw: { op: 'arr' | 'dep'; rwy: string } | undefined;
      const heli = isHeli(a);
      if (AIRPORT && !ground && !heli && alt != null && gs != null && a.track != null && vr != null && distM(a.lat, a.lon, AIRPORT.lat, AIRPORT.lon) < 20e3) {
        rw = classify({ lat: a.lat, lon: a.lon, alt, track: a.track, gs, vr });
        if (rw && airline) log.add(a.hex, rw.op, rw.rwy, t);
      }
      if (airline) calls.push(airline);
      const leg = airline ? route(airline, a.lat, a.lon, rw?.op) : undefined, name = airline && airlineName(airline);
      const typeName = a.desc ? typeTitle(a.desc) : undefined;
      out.push({
        id: 'aircraft:' + (airline || mil ? a.hex : privateId(a.hex)), kind: heli ? 'helicopter' : 'aircraft', source: 'aircraft', basis: 'observed',
        // a registration used as a callsign identifies its owner, so private aircraft are described by type only
        label: mil ? call ?? `Military ${typeName ?? a.t ?? (heli ? 'helicopter' : 'aircraft')}` : airline ? (name ? `${name} ${AIRLINE.exec(airline)![2]}` : airline) : typeName ?? a.t ?? (heli ? 'Helicopter' : 'Private aircraft'),
        lat: a.lat, lon: a.lon, alt: alt == null ? undefined : Math.round(alt), heading: heading ?? undefined, speed: gs == null ? undefined : +gs.toFixed(1), t,
        expires: t0 + (via === 'adsb.fi' ? 60e3 : 200e3),
        props: {
          callsign: airline ?? (mil ? call : undefined), military: mil || undefined, color: mil ? '#5f6b3a' : undefined, type: a.t, typeName, category: a.category, onGround: ground || undefined, vr: vr == null ? undefined : +vr.toFixed(1),
          squawk: a.squawk, airline: name, from: leg?.from, to: leg?.to, routeBasis: leg ? 'scheduled' : undefined,
          runway: rw?.rwy, phase: rw ? (rw.op === 'arr' ? `Landing runway ${rw.rwy}` : `Departing runway ${rw.rwy}`) : undefined, via,
        },
      });
      if (airline && AIRPORT && !heli) {
        seen.add(a.hex);
        const near = distM(a.lat, a.lon, AIRPORT.lat, AIRPORT.lon), agl = alt == null ? 9e9 : alt - (AIRPORT.groundM ?? 0);
        if (rw?.op === 'dep' || (!ground && agl > 600)) lastIn.delete(a.hex);
        // an arrival on final counts from as far out as the runway check reaches: receivers often lose it well before touchdown
        else if (rw?.op === 'arr' || (near < 6000 && (ground || (agl < 300 && (vr ?? 0) <= 0)))) lastIn.set(a.hex, { e: out[out.length - 1], t: t0 });
      }
    }
    apron(ctx, out, seen, t0);
    ctx.setEntities(out);
    const low = out.filter((e) => inBounds(e.lat, e.lon, 0.2) && (e.alt ?? 0) < 3000).sort((x, y) => distM(x.lat, x.lon, HUB.lat, HUB.lon) - distM(y.lat, y.lon, HUB.lat, HUB.lon));
    warm(ctx, [...low.map((e) => e.props.callsign as string | undefined).filter((c): c is string => !!c), ...calls]);
    const s = log.summary();
    if (s.last) ctx.env('runways', { airport: AIRPORT?.iata, ...s, last: undefined }, s.last, 'estimated');
  },
});
