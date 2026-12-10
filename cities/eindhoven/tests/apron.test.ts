import { describe, expect, it, vi } from 'vitest';
import type { AdapterContext } from '../../../server/src/core/adapter.ts';
import type { Entity } from '../../../shared/model.ts';

/** A fake context: adsb.fi answers with `list`, the cache is a plain map that outlives a module reload (a restart). */
function harness(cache: Map<string, unknown>) {
  let list: any[] = [], ents: Entity[] = [];
  const ctx = {
    json: async () => ({ now: Date.now() / 1000, aircraft: list }),
    setEntities: (l: Entity[]) => { ents = l; }, env: () => {}, getEnv: () => undefined,
    cacheGet: (k: string) => cache.get(k), cacheSet: (k: string, v: unknown) => { cache.set(k, JSON.parse(JSON.stringify(v))); },
    secret: () => undefined, log: () => {}, alive: () => {}, text: async () => '', buffer: async () => Buffer.alloc(0),
  } as unknown as AdapterContext;
  return { ctx, feed: (l: any[]) => { list = l; }, ents: () => ents };
}

// Transavia on final for runway 21, about 9 km out: far beyond the 6 km within which a low aircraft used to count as arriving.
const onFinal = { hex: '484abc', flight: 'TRA5512 ', t: 'B738', category: 'A3', lat: 51.5277, lon: 5.4614, alt_geom: 1900, geom_rate: -700, gs: 140, track: 215, seen_pos: 1 };

describe('aircraft at the stands', () => {
  it('parks an arrival that the receivers lose on final, and keeps it parked across a restart', async () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
    const cache = new Map<string, unknown>();
    let { default: ad } = await import('../../../server/src/adapters/air/aircraft.ts');
    let h = harness(cache);
    h.feed([onFinal]); await ad.poll!(h.ctx);
    expect(h.ents()[0].props.phase).toMatch(/^Landing runway/);
    h.feed([]); vi.setSystemTime(new Date('2026-12-10T09:03:00Z')); await ad.poll!(h.ctx);
    const parked = h.ents().find((e) => e.props.parked);
    expect(parked?.basis).toBe('estimated'); expect(parked?.props.onGround).toBe(true); expect(parked?.props.stand).toBe('S7');

    // a restart: a fresh module, the same cache
    vi.resetModules(); ({ default: ad } = await import('../../../server/src/adapters/air/aircraft.ts')); h = harness(cache);
    h.feed([]); vi.setSystemTime(new Date('2026-12-10T09:10:00Z')); await ad.poll!(h.ctx);
    expect(h.ents().map((e) => e.props.stand)).toEqual(['S7']);

    // seen again on the ground (taxiing out): drawn where it is, no longer at the stand
    h.feed([{ ...onFinal, alt_geom: undefined, alt_baro: 'ground', lat: 51.457, lon: 5.388, gs: 8, geom_rate: undefined }]); await ad.poll!(h.ctx);
    expect(h.ents().length).toBe(1); expect(h.ents()[0].props.parked).toBeUndefined(); expect(h.ents()[0].props.onGround).toBe(true);
    vi.useRealTimers();
  });
});
