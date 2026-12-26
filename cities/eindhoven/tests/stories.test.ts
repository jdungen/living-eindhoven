import { describe, expect, it, vi } from 'vitest';
import data from '../static/stories/stories.json' with { type: 'json' };
import wiki from '../static/stories/wiki.json' with { type: 'json' };
import adapters, { marks } from '../adapters/heritage/stories.ts';
import { StoryBook, type Stories } from '../../../web/src/live/stories.ts';
import { layerOfEntity } from '../../../web/src/live/layers.ts';
import { inBounds, type Entity } from '../../../shared/model.ts';
import { toX, toZ } from '../../../shared/geo.ts';
import type { AdapterContext } from '../../../server/src/core/adapter.ts';

const s = data as unknown as Stories, book = new StoryBook(s);
describe('stories at buildings', () => {
  it('puts every kind in its own layer, off at first, inside the map, with only a number to look the rest up by', async () => {
    const layers = { 'heritage-eindhoven-monuments': 'heritage', 'art-eindhoven-postwar': 'art', 'stones-eindhoven': 'stones' } as Record<string, string>;
    expect(adapters.map((a) => a.id)).toEqual(Object.keys(layers));
    for (const a of adapters) {
      const setEntities = vi.fn<(l: Entity[]) => void>(); await a.poll!({ setEntities } as unknown as AdapterContext);
      const l = setEntities.mock.calls[0][0]; expect(l.length).toBeGreaterThan(90); expect(new Set(l.map((e) => e.id)).size).toBe(l.length);
      for (const e of l) { expect(layerOfEntity(e)).toMatchObject({ id: layers[a.id], on: false }); expect(inBounds(e.lat, e.lon)).toBe(true); expect(e.label).toBeTruthy(); expect(Object.keys(e.props)).toEqual(['story']); }
    }
    expect(Object.keys(marks)).toHaveLength(3);
  });
  it('finds what belongs to a building by its middle, and nothing for its neighbour', () => {
    const dame = s.at.find((a) => a.slice(2).some((r) => s.wiki[r as string]?.[0] === 'Witte Dame'))!;
    expect(book.at(dame[0] + 0.3, dame[1] - 0.3)).toEqual(dame.slice(2));
    expect(book.at(dame[0] + 5, dame[1] + 5)).not.toEqual(dame.slice(2));
    expect(Math.hypot(dame[0] - toX(5.4739), dame[1] - toZ(51.4393))).toBeLessThan(200);
  });
  it('names only stories that exist, at most one article per building, and lists each article for the server', () => {
    for (const [, , ...refs] of s.at) { for (const r of refs) expect(s.monuments[r] ?? s.art[r] ?? s.wiki[r], r).toBeTruthy(); expect(refs.filter((r) => s.wiki[r]).length).toBeLessThan(2); }
    expect(Object.keys(wiki)).toEqual(Object.keys(s.wiki)); for (const q of Object.keys(wiki)) expect(q).toMatch(/^Q\d{1,12}$/);
  });
  it('writes the names on the Stolpersteine as people wrote them', () => {
    const people = Object.values(s.stones).flatMap((x) => x.p), names = people.map((p) => p[0]);
    expect(people).toHaveLength(235); for (const n of names) expect(n).not.toMatch(/,|van-|de-/);
    expect(names).toContain('Henrietta Helena de Vries-Vecht'); expect(names).toContain('Emma Cahn-van Dam');
  });
});
