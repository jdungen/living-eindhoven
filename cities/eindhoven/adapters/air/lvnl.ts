import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';

/**
 * Airspace where drones may not simply fly: the control zones (CTR) around Eindhoven, Volkel and De Peel and, where they
 * reach the city, aerodrome traffic zones, helicopter protection zones and prohibited, restricted and danger areas.
 * Air Traffic Control the Netherlands (LVNL) publishes the outlines from its aeronautical database on its geoportal under
 * CC BY 4.0, refreshed every AIRAC cycle (28 days).
 *
 * Not here: individual drone permits (ILT and the Ministry of Defence do not publish them), and the former "drone no-fly
 * zones" set of PDOK, which LVNL took out of production on 30 June 2026. Temporary areas for military drones are announced
 * in the Staatscourant and come from the mla-exercises adapter; the helicopter low-flying area GLV 5 comes from there too.
 */
const ID = 'lvnl-airspace';
const SERVICE = 'https://services-eu1.arcgis.com/OtUwzhpKSdeXgRIB/arcgis/rest/services/Airspaces_data/FeatureServer';
const PORTAL = 'https://geoportaal.lvnl.nl/maps/f70d761a86654aea8a7f1764c83d183a';
/** layer id in the service and what it means for someone with a drone */
export const LAYERS: { id: number; what: string; rule: string }[] = [
  { id: 15, what: 'Control zone', rule: 'Flying a drone here needs permission from air traffic control.' },
  { id: 7, what: 'Aerodrome traffic zone', rule: 'Flying a drone here needs permission from the aerodrome.' },
  { id: 9, what: 'Helicopter protection zone', rule: 'Drones may not fly here.' },
  { id: 19, what: 'Prohibited area', rule: 'No flying at all, drones included.' },
  { id: 18, what: 'Restricted area', rule: 'Flying is restricted here; drones need permission.' },
  { id: 17, what: 'Danger area', rule: 'Dangerous activity in the air when active; keep drones out.' },
];

type P = [number, number];
interface Feature { properties: Record<string, any>; geometry: { type: string; coordinates: any } | null }

/** Outer rings as [lat, lon], with points closer than about `metres` to the last kept one dropped. */
export function rings(geom: Feature['geometry'], metres = 40): P[][] {
  if (!geom) return [];
  const polys: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  const d = metres / 111e3;
  return polys.map((poly) => {
    const out: P[] = [];
    for (const [lon, lat] of poly[0] ?? []) {
      const p: P = [+lat.toFixed(5), +lon.toFixed(5)], q = out[out.length - 1];
      if (!q || Math.hypot(p[0] - q[0], (p[1] - q[1]) * Math.cos((p[0] * Math.PI) / 180)) >= d) out.push(p);
    }
    if (out.length > 2 && (out[0][0] !== out[out.length - 1][0] || out[0][1] !== out[out.length - 1][1])) out.push(out[0]);
    return out;
  }).filter((r) => r.length >= 4);
}

/** Area centroid of a closed ring (vertices crowd on arcs, so their plain average would drift). */
export function centroid(r: P[]): P {
  let a = 0, y = 0, x = 0;
  for (let i = 0; i < r.length - 1; i++) {
    const k = r[i][1] * r[i + 1][0] - r[i + 1][1] * r[i][0];
    a += k; x += (r[i][1] + r[i + 1][1]) * k; y += (r[i][0] + r[i + 1][0]) * k;
  }
  return a ? [y / (3 * a), x / (3 * a)] : r[0];
}

const limit = (v: unknown, unit: unknown, ref: unknown) =>
  v == null ? '' : +v === 0 && /SFC|GND/i.test(String(ref ?? '')) ? 'the ground' : `${v} ${String(unit ?? 'FT').toLowerCase()}${ref && !/SFC|GND/i.test(String(ref)) ? ` ${ref}` : ''}`;
const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Ctr|Atz|Hpz|Htz|Tma)\b/g, (m) => m.toUpperCase());

/** One event per zone that reaches the city. */
export function zoneEvents(layer: (typeof LAYERS)[number], features: Feature[], now = Date.now()): CityEvent[] {
  const out: CityEvent[] = [];
  for (const f of features) {
    const p = f.properties ?? {};
    if (p.EndDate && +p.EndDate < now) continue;
    for (const [i, ring] of rings(f.geometry).entries()) {
      const c = centroid(ring);
      const name = title(String(p.Name ?? p.Designator ?? layer.what).trim());
      const from = limit(p.LowerLimit, p.LowerLimitUnit, p.LowerLimitReference), to = limit(p.UpperLimit, p.UpperLimitUnit, p.UpperLimitReference);
      out.push({
        id: `${ID}:${p.Designator ?? p.Id ?? p.OBJECTID}:${i}`, kind: 'drone-zone', source: ID,
        title: `Drone zone: ${name}`,
        detail: [
          `${layer.what}${p.Designator ? ` ${p.Designator}` : ''}${p.Class ? `, class ${p.Class}` : ''}${from && to ? `, from ${from} to ${to}` : ''}.`,
          layer.rule,
          'Outline from the aeronautical data of LVNL; before an actual flight check the GoDrone map of LVNL (map.godrone.nl) and the NOTAMs.',
        ].join(' '),
        ...(inBounds(c[0], c[1]) ? { lat: +c[0].toFixed(5), lon: +c[1].toFixed(5) } : {}),
        place: name, t: Number(p.EffectiveDate) || now, severity: 0, basis: 'observed', url: PORTAL,
        props: { polygon: ring, designator: p.Designator, type: p.LocalType ?? p.Type, ...(from ? { lower: from } : {}), ...(to ? { upper: to } : {}) },
      });
    }
  }
  return out;
}

const B = CITY.bounds;
export const query = (layer: number) => `${SERVICE}/${layer}/query?${new URLSearchParams({
  where: '1=1', geometry: `${B.west},${B.south},${B.east},${B.north}`, geometryType: 'esriGeometryEnvelope', inSR: '4326',
  spatialRel: 'esriSpatialRelIntersects', outFields: '*', outSR: '4326', returnGeometry: 'true', f: 'geojson',
})}`;

export default defineAdapter({
  id: ID,
  intervalMs: 24 * 3600e3,
  staleAfterMs: 7 * 24 * 3600e3,
  async poll(ctx) {
    const ev: CityEvent[] = [];
    for (const l of LAYERS) {
      const fc = await ctx.json<{ features?: Feature[]; error?: { message?: string } }>(query(l.id), { timeoutMs: 45e3, maxBytes: 8e6 });
      if (fc.error) throw new Error(`layer ${l.id}: ${fc.error.message ?? 'error'}`);
      ev.push(...zoneEvents(l, fc.features ?? []));
    }
    ctx.setEvents(ev);
  },
});
