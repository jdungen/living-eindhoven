import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';

/**
 * Shared bikes and scooters parked in public space: Dott's e-bikes, Felyx's e-mopeds and whatever else the operators in
 * the area report, from the Dashboard Deelmobiliteit (CROW, with more than 30 governments), whose open API collects the
 * GBFS and MDS feeds of all operators in the Netherlands (docs.dashboarddeelmobiliteit.nl/api_docs/available_vehicles).
 *
 * The API has no parameters and returns every available vehicle in the country (about 5 MB, not compressed), so it is
 * read every 10 minutes and cut to the bounds here. Vehicles are counted per cell of about 250 m rather than shown one by
 * one: a parked bike is not a moving thing, the counts stay readable at city scale, and the payload stays in the hundreds.
 * Cars are left out: shared cars include peer-to-peer cars (SnappCar), which stand at people's homes.
 * Vehicle ids in this API are generated afresh after every rental, so they say nothing about a user, and none are kept.
 */
const ID = 'deelmobiliteit', FEED = 'https://api.datadeelmobiliteit.nl/vehicles';
const D_LAT = 0.00225, D_LON = 0.0036;   // about 250 m by 250 m at Eindhoven's latitude
const OPERATOR: Record<string, string> = { dott: 'Dott', felyx: 'Felyx', check: 'Check', donkey: 'Donkey Republic', cykl: 'Cykl', baqme: 'BAQME', gosharing: 'GO Sharing', cooltra: 'Cooltra', bolt: 'Bolt', lime: 'Lime', tier: 'TIER', hely: 'Hely' };
const name = (s: string) => OPERATOR[s] ?? s.replace(/[_-]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const BIKE = new Set(['bicycle', 'cargo_bicycle']), SCOOTER = new Set(['moped', 'scooter', 'scooter_standing', 'scooter_seated']);

export function cells(vehicles: any[], t: number): Entity[] {
  const by = new Map<string, { lat: number; lon: number; bikes: number; ebikes: number; cargo: number; scooters: number; ops: Set<string> }>();
  for (const v of vehicles) {
    const ff = String(v.form_factor ?? ''), lat = +v.lat, lon = +v.lon;
    if (v.is_disabled || v.is_reserved || (!BIKE.has(ff) && !SCOOTER.has(ff)) || !Number.isFinite(lat) || !inBounds(lat, lon)) continue;
    const k = `${Math.floor(lat / D_LAT)}_${Math.floor(lon / D_LON)}`, c = by.get(k) ?? { lat: 0, lon: 0, bikes: 0, ebikes: 0, cargo: 0, scooters: 0, ops: new Set<string>() };
    const n = c.bikes + c.scooters; c.lat = (c.lat * n + lat) / (n + 1); c.lon = (c.lon * n + lon) / (n + 1);
    if (BIKE.has(ff)) { c.bikes++; if (v.propulsion_type && v.propulsion_type !== 'human') c.ebikes++; if (ff === 'cargo_bicycle') c.cargo++; } else c.scooters++;
    c.ops.add(name(String(v.system_id ?? ''))); by.set(k, c);
  }
  return [...by].map(([k, c]): Entity => {
    const parts = [c.bikes && `${c.bikes} ${c.bikes === 1 ? 'bike' : 'bikes'}`, c.scooters && `${c.scooters} ${c.scooters === 1 ? 'scooter' : 'scooters'}`].filter(Boolean).join(', ');
    return {
      id: `${ID}:${k}`, kind: 'bikeshare', source: ID, label: `Shared ${parts}`, lat: +c.lat.toFixed(5), lon: +c.lon.toFixed(5), t, basis: 'observed', expires: t + 30 * 60e3,
      props: { bikes: c.bikes, ebikes: c.ebikes || undefined, cargo: c.cargo || undefined, scooters: c.scooters, capacity: c.bikes + c.scooters, operators: [...c.ops].sort().join(', '), area: 'within about 125 m' },
    };
  });
}

export default defineAdapter({
  id: ID,
  intervalMs: 10 * 60e3,
  staleAfterMs: 60 * 60e3,
  async poll(ctx) {
    const d = await ctx.json(FEED, { timeoutMs: 60e3, maxBytes: 25e6 });
    const out = cells(d.data?.vehicles ?? [], ts(d.last_updated) ?? Date.now());
    if (!out.length) throw new Error('no shared bikes or scooters in the bounds');
    ctx.setEntities(out);
  },
});
