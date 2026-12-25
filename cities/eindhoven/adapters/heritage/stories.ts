import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { Entity } from '../../../../shared/model.ts';
import { toLat, toLon } from '../../../../shared/geo.ts';
import stories from '../../static/stories/stories.json' with { type: 'json' };

/**
 * The municipality's monuments, its post-war art and the Stolpersteine as marks on the map. A mark holds only its name and
 * its number: the card reads the rest from the same file the app ships (static/stories, made by bake/stories.py), so the
 * live feed stays small. No request upstream.
 */
interface Item { x: number; z: number; n?: string; t?: string; a?: string; o?: string; p?: unknown[] }
const AT = Date.parse('2026-12-25');
const mark = (source: string, kind: Entity['kind'], ref: string, m: Item, label: string): Entity => ({ id: `${source}:${ref}`, kind, source, basis: 'historical', label, lat: +toLat(m.z).toFixed(6), lon: +toLon(m.x).toFixed(6), t: AT, props: { story: ref } });
const list = (l: object) => Object.entries(l) as [string, Item][];

export const marks = {
  'heritage-eindhoven-monuments': () => list(stories.monuments).map(([k, m]) => mark('heritage-eindhoven-monuments', 'place', k, m, m.n ?? [m.t, m.a].filter(Boolean).join(', '))),
  'art-eindhoven-postwar': () => list(stories.art).map(([k, m]) => mark('art-eindhoven-postwar', 'art', k, m, m.n ?? m.o ?? k)),
  'stones-eindhoven': () => list(stories.stones).map(([k, m]) => mark('stones-eindhoven', 'place', k, m, (m.p as [string][]).length === 1 ? (m.p as [string][])[0][0] : `${(m.p as [string][])[0][0]} + ${(m.p as [string][]).length - 1}`)),
};
export default Object.entries(marks).map(([id, make]) => defineAdapter({ id, intervalMs: 86400e3, async poll(ctx) { ctx.setEntities(make()); } }));
