import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineAdapter, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import { areasOf, endOf, HORIZON, merge, type Feed, type SourceState, type WhatsOn } from '../../../../shared/whatson.ts';
import { Buurten } from './_buurten.ts';
import { AREAS, checkRows, fromPermits, fromTicketmaster, type Granted, geocode, placeIn, readRows, setFeed, tmQuery, townOf } from './_whatson.ts';

/**
 * What's on in Eindhoven, Helmond and Oirschot in the coming thirty days (the What's on layer and list; /api/whatson).
 *
 * The local agendas (This is Eindhoven, Visit Helmond, Visit Oirschot, VisitBrabant) allow neither fetching nor
 * republishing (see cities/eindhoven/registry/whatson.json), so they are only linked to. What is shown comes from:
 *  - entries a person checked by hand: cities/eindhoven/whatson/*.json|csv, and WHATSON_DIR on the server, read on
 *    every poll, so a file dropped there shows within a quarter of an hour without a new release;
 *  - Ticketmaster's Discovery API where TICKETMASTER_API_KEY is set, every six hours;
 *  - event permits the municipalities granted, as the gemeenteblad-events adapter shares them (env 'event-permits'):
 *    no hours and no price, and never an application.
 * Each source keeps its last good list: when one fails, that list stays and the page says since when.
 */
const ID = 'whatson', TM_EVERY = 6 * 3600e3, TM_RETRY = 30 * 60e3;
const HERE = fileURLToPath(new URL('../../whatson/', import.meta.url));
interface Kept { items: WhatsOn[]; lastSuccess?: number; lastAttempt?: number; error?: string; note?: string }

/** The agendas that are only linked to: what they are and why they are not read. */
export const LINKS: SourceState[] = [
  { id: 'thisiseindhoven', name: 'This is Eindhoven', url: 'https://www.thisiseindhoven.com/nl/evenementen', note: 'Eindhoven365 does not allow copying or republishing without written permission; no feed.' },
  { id: 'visithelmond', name: 'Visit Helmond', url: 'https://www.visithelmond.nl/nl/agenda', note: 'Helmond Marketing publishes no feed and no licence for reuse.' },
  { id: 'visitoirschot', name: 'Visit Oirschot', url: 'https://www.visitoirschot.nl/nl/uitagenda', note: 'No feed and no licence for reuse.' },
  { id: 'visitbrabant', name: 'VisitBrabant', url: 'https://www.visitbrabant.com/nl/evenementen', note: 'Brabant Partners forbids copying without written permission; its data platform is for partners only.' },
].map((s) => ({ ...s, kind: 'link' as const, active: false, ok: true, count: 0, areas: {} }));

let grid: Buurten | undefined | null = null;
const buurten = () => (grid === null ? (grid = Buurten.load()) : grid);
/** Where a point with coordinates lies: the CBS grid first, then the town the source names. */
function where(lat: number, lon: number, city?: string) {
  const z = buurten()?.at(lat, lon), t = townOf(city);
  if (!z) return t;                                   // beyond the grid: the town the source names
  if (!AREAS.includes(z.gemeente)) return undefined;
  return t?.gemeente === z.gemeente ? t : { gemeente: z.gemeente, town: z.gemeente };
}

/** The hand-made files: name and text, from the repository and from WHATSON_DIR. Examples and notes are skipped. */
export function manualFiles(dirs: string[]): { name: string; text: string; mtime: number }[] {
  const out: { name: string; text: string; mtime: number }[] = [];
  for (const d of dirs) {
    if (!d || !existsSync(d)) continue;
    for (const f of readdirSync(d).sort()) {
      if (!/\.(json|csv)$/i.test(f) || /example|voorbeeld|^_/i.test(f)) continue;
      const p = join(d, f); out.push({ name: f, text: readFileSync(p, 'utf8'), mtime: statSync(p).mtimeMs });
    }
  }
  return out;
}

async function manual(ctx: AdapterContext, prev: Kept, now: number): Promise<Kept> {
  const items: WhatsOn[] = [], errors: string[] = [];
  for (const f of manualFiles([HERE, process.env.WHATSON_DIR ?? ''])) {
    try { const r = checkRows(readRows(f.name, f.text), f.name, now); items.push(...r.items); errors.push(...r.errors); }
    catch (e) { errors.push(`${f.name}: ${(e as Error).message}`); }
  }
  for (const e of errors.slice(0, 20)) ctx.log(e);
  // the BAG through PDOK; when it cannot be reached, an address placed before keeps its place and a new one waits
  let failed = 0; const old = new Map(prev.items.map((e) => [e.id, e]));
  const placed = await Promise.all(items.map(async (e) => {
    try { return await geocode(ctx, e); }
    catch { failed++; const o = old.get(e.id); return o?.lat != null && o.address === e.address ? { ...e, lat: o.lat, lon: o.lon, wijk: o.wijk, buurt: o.buurt, buurtCode: o.buurtCode } : { ...e, precision: 'street' as const }; }
  }));
  const ids = new Set<string>(), unique = placed.filter((e) => !ids.has(e.id) && ids.add(e.id));
  const note = [errors.length ? `${errors.length} row${errors.length > 1 ? 's' : ''} refused (see the server log)` : '', failed ? `${failed} address${failed > 1 ? 'es' : ''} not yet placed: the BAG could not be reached` : ''].filter(Boolean).join('; ');
  return { items: unique, lastSuccess: now, lastAttempt: now, ...(note ? { note } : {}) };
}

async function ticketmaster(ctx: AdapterContext, key: string, now: number): Promise<WhatsOn[]> {
  const out: WhatsOn[] = [];
  for (let page = 0; page < 5; page++) {
    const d = await ctx.json(tmQuery(key, now, page), { timeoutMs: 20e3 });
    out.push(...fromTicketmaster(d, where));
    if (page + 1 >= (d?.page?.totalPages ?? 0)) break;
  }
  return out;
}

export default defineAdapter({
  id: ID,
  intervalMs: 15 * 60e3,
  staleAfterMs: 13 * 3600e3,
  optional: ['TICKETMASTER_API_KEY'],
  async poll(ctx) {
    const now = Date.now(), get = (k: string): Kept => ctx.cacheGet<Kept>('src:' + k) ?? { items: [] };
    const put = (k: string, v: Kept) => { ctx.cacheSet('src:' + k, v, 30 * 864e5); return v; };

    let man = get('manual');
    try { man = put('manual', await manual(ctx, man, now)); }
    catch (e) { man = put('manual', { ...man, lastAttempt: now, error: (e as Error).message }); }

    const key = ctx.secret('TICKETMASTER_API_KEY'); let tm = get('ticketmaster');
    if (key && (!tm.lastSuccess || now - tm.lastSuccess > TM_EVERY) && (!tm.error || now - (tm.lastAttempt ?? 0) > TM_RETRY)) {
      try { tm = put('ticketmaster', { items: await ticketmaster(ctx, key, now), lastSuccess: now, lastAttempt: now }); }
      catch (e) { tm = put('ticketmaster', { ...tm, lastAttempt: now, error: (e as Error).message }); ctx.log(`ticketmaster: ${(e as Error).message}`); }
    }

    // granted permits, shared by the gemeenteblad-events adapter (hourly); kept here so a restart does not lose them
    const env = ctx.getEnv('event-permits'); let pm = get('permits');
    if (Array.isArray(env?.value)) pm = put('permits', { items: fromPermits(env.value as Granted[], where), lastSuccess: now, lastAttempt: now });

    const g = buurten() ?? undefined;
    const items = merge([man.items, key ? tm.items : [], pm.items]).map((e) => placeIn(e, g)).filter((e) => endOf(e) > now && e.start < now + HORIZON);
    const state = (id: string, name: string, url: string, k: Kept, active: boolean, extra: Partial<SourceState> = {}): SourceState => ({
      id, name, url, kind: id === 'manual' ? 'manual' : 'api', active, ok: !k.error, count: items.filter((e) => e.source === id || e.also?.some((a) => a.source === id)).length, areas: areasOf(items, id, AREAS),
      ...(k.lastAttempt ? { lastAttempt: k.lastAttempt } : {}), ...(k.lastSuccess ? { lastSuccess: k.lastSuccess } : {}), ...(k.error ? { error: k.error } : {}), ...(k.note ? { note: k.note } : {}), ...extra,
    });
    const sources = [
      state('manual', 'Checked by hand', 'https://github.com/jdungen/living-eindhoven/tree/main/cities/eindhoven/whatson', man, true, { note: ['Entries a person checked against the organiser or agenda; each links to where it was announced.', man.note].filter(Boolean).join(' ') }),
      state('ticketmaster', 'Ticketmaster', 'https://www.ticketmaster.nl/', tm, !!key, key ? { note: 'Only what Ticketmaster sells: mostly larger concerts, shows and matches.' } : { ok: true, note: 'Not switched on: needs a Ticketmaster API key.' }),
      state('permits', 'Event permits (Gemeenteblad)', 'https://zoek.officielebekendmakingen.nl/', pm, true, { note: 'Events the municipality granted a permit for: markets, fairs, festivals, parades, runs. No hours or prices; an application is not shown.' }),
      ...LINKS,
    ];
    const feed: Feed = { updated: now, items, sources, areas: AREAS, ...(g ? { centres: g.centres(AREAS) } : {}) };
    setFeed(feed); ctx.cacheSet('feed', feed, 30 * 864e5);
    const failing = sources.filter((s) => s.active && !s.ok);
    if (failing.length && failing.length === sources.filter((s) => s.active).length) throw new Error(failing.map((s) => `${s.name}: ${s.error}`).join('; '));
  },
});
