import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { vehiclePositions } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { kindOf } from '../../../../server/src/adapters/transit/gtfs-rt.ts';
import { ovapiRoutes, AGENCY, type Route } from './_ovapi.ts';

/**
 * Buses around Eindhoven and Oirschot (Bravo, run by Hermes and Arriva) from OVapi's national GTFS-realtime vehicle
 * positions. It replaces the engine's generic transit-ovapi feed, which would fetch the whole 280 MB national timetable for
 * route names: this reads only routes.txt out of it (see _ovapi.ts). Route keys match tools/bake/shapes.py, so buses
 * follow the lines baked from the cut of the same timetable (cities/eindhoven/bake/gtfs_cut.py).
 * Trains are not in this feed; adapters/transit/ns.ts places them from the timetable and live delays.
 */
const URL = 'https://gtfs.ovapi.nl/nl/vehiclePositions.pb';
const ID = 'transit-ovapi';
let routes: { at: number; r: Record<string, Route> } | undefined;

export default defineAdapter({
  id: ID,
  intervalMs: 20e3,
  staleAfterMs: 150e3,
  async poll(ctx) {
    const d = vehiclePositions(await ctx.buffer(URL, { timeoutMs: 15e3 })), now = Date.now();
    if (!routes || now - routes.at > 24 * 3600e3) {
      // a failed read keeps yesterday's names and is tried again in an hour
      const r = await ovapiRoutes(ctx).catch((e) => { ctx.log(`route names: ${e.message}`); return undefined; });
      routes = r ? { at: now, r } : { at: now - 23 * 3600e3, r: routes?.r ?? {} };
    }
    const out: Entity[] = [];
    for (const v of d.vehicles) {
      if (!v.id || !inBounds(v.lat, v.lon, 0.03)) continue;
      const t = v.t ?? d.t ?? now; if (now - t > 10 * 60e3) continue;
      const r = v.route ? routes.r[v.route] : undefined, kind = kindOf(r?.type), rail = kind !== 'bus';
      const short = r?.short ?? v.route ?? '', op = v.id.split(':')[1] ?? '', agency = AGENCY[r?.agency ?? ''] ?? r?.agency ?? AGENCY[op] ?? op;
      out.push({
        id: `${ID}:${v.id}`, kind, source: ID, basis: 'observed', label: rail ? r?.name || short : short || 'Bus',
        lat: v.lat, lon: v.lon, heading: v.bearing, speed: v.speed, t, expires: now + 90e3,
        props: { route: rail ? v.route : short || v.route, routeName: r?.name || undefined, agency, vehicle: v.label ?? v.id, color: r?.color, trip: v.trip, dir: v.dir },
      });
    }
    ctx.setEntities(out);
  },
});
