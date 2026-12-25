import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { slug, timetable, type Doc } from './ns.ts';

/**
 * The train stations of the area as things to click: one mark per station, whose card shows the next departures
 * (web/src/ui/app.ts asks /api/predictions with `stopId`, answered by _predictions.ts). Names, places and the kinds of
 * train that call come from the timetable transit-ns already runs on, so this makes no request of its own.
 */
const ID = 'stations-ns';

export function stationsOf(d: Doc, now = Date.now()): Entity[] {
  const by = new Map<string, { name: string; at: [number, number][]; routes: Set<string> }>(), of = new Map<string, string>();
  for (const [id, [lat, lon, name]] of Object.entries(d.stops)) {
    if (!inBounds(lat, lon, 0)) continue;
    const k = slug(name); of.set(id, k);
    const s = by.get(k) ?? { name, at: [], routes: new Set<string>() }; s.at.push([lat, lon]); by.set(k, s);
  }
  for (const [, rid, , , , , , stops] of d.trips) for (const st of stops) { const k = of.get(st[0]); if (k) by.get(k)!.routes.add(rid); }
  return [...by].filter(([, s]) => s.routes.size).map(([k, s]) => {
    // one chip per kind of train, in the colour the timetable gives it; a line number (IC27, S64) says its kind
    const kinds = new Map<string, string>();
    for (const rid of s.routes) { const r = d.routes[rid], s = r?.[1] || r?.[2] || '', n = /^(ICD?\s?\d|Intercity)/.test(s) ? 'Intercity' : /^S\s?\d/.test(s) ? 'Sprinter' : s; if (n && !kinds.has(n)) kinds.set(n, r[4] ? '#' + r[4] : '#ffc917'); }
    const names = [...kinds.keys()].sort().slice(0, 6), mid = (i: 0 | 1) => s.at.reduce((t, p) => t + p[i], 0) / s.at.length;
    return { id: `${ID}:${k}`, kind: 'station', source: ID, basis: 'observed', label: s.name, lat: mid(0), lon: mid(1), t: now, props: { stopId: k, names, colors: names.map((n) => kinds.get(n)) } } as Entity;
  });
}

export default defineAdapter({
  id: ID,
  intervalMs: 3600e3,
  async poll(ctx) {
    const d = timetable(); if (!d) throw new Error('no train timetable: bake the city (nl/rail.json.gz is missing from the tiles)');
    ctx.setEntities(stationsOf(d));
  },
});
