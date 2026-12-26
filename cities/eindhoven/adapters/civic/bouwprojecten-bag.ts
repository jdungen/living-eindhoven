import { defineAdapter, distM, ts } from '../../../../server/src/core/adapter.ts';
import { CITY } from '../../../../shared/city.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { onMap, shown, tell, type Known, type Site } from './_bouwplannen.ts';

/**
 * Where homes are being built: buildings in the national register of addresses and buildings (BAG, Kadaster, public
 * domain) with status "Bouwvergunning verleend" (permit granted) or "Bouw gestart" (construction started). The city model
 * has these as buildings one by one (bake/future.py); here they are building sites, one mark for each.
 * Buildings entered with one document belong together. Some documents cover sites all over a town, so a site is the
 * buildings of one document that stand within 150 m of each other. Only sites with two homes or more are shown, and none
 * that the permits show already. The register has no name or address in these records, and none is asked for.
 */
const ID = 'bag-bouwprojecten', DAY = 86400e3, STEP = 150;
const ITEMS = 'https://api.pdok.nl/kadaster/bag/ogc/v2/collections/pand/items';
const STATUS = ['Bouw gestart', 'Bouwvergunning verleend'] as const;
/** By the municipal code that a building's number starts with. */
const TOWN: Record<string, string> = {
  '0743': 'Asten', '0744': 'Baarle-Nassau', '1724': 'Bergeijk', '0753': 'Best', '1728': 'Bladel', '0757': 'Boxtel', '1706': 'Cranendonck', '0762': 'Deurne', '0770': 'Eersel', '0772': 'Eindhoven',
  '1771': 'Geldrop-Mierlo', '1652': 'Gemert-Bakel', '1658': 'Heeze-Leende', '0794': 'Helmond', '1659': 'Laarbeek', '1948': 'Meierijstad', '0820': 'Nuenen', '0823': 'Oirschot', '0847': 'Someren', '0848': 'Son en Breugel',
  '0858': 'Valkenswaard', '0861': 'Veldhoven', '0866': 'Waalre',
};

export interface Pand { properties: { identificatie: string; status: string; bouwjaar?: number | null; documentdatum?: string | null; documentnummer?: string | null; aantal_verblijfsobjecten?: number | null; gebruiksdoel?: string | null }; geometry?: { type: string; coordinates: any } | null }
/** What is kept of a building. */
export interface Bouw { id: string; doc: string; started: boolean; date: number; year?: number; homes: number; mixed: boolean; at: [number, number] }

export function readPand(f: Pand, now = Date.now()): Bouw | undefined {
  const p = f.properties, n = p.aantal_verblijfsobjecten ?? 0, date = ts(p.documentdatum), use = p.gebruiksdoel ?? '';
  // the register keeps permits that were never used, some for ten years and more
  if (!p.documentnummer || !date || date < Date.UTC(new Date(now).getUTCFullYear() - 3, 0, 1) || n < 1 || !use.includes('woonfunctie') || !(STATUS as readonly string[]).includes(p.status)) return;
  const ring: [number, number][] | undefined = f.geometry?.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry?.type === 'MultiPolygon' ? f.geometry.coordinates[0][0] : undefined; if (!ring?.length) return;
  const lo = ring.map((c) => c[0]), la = ring.map((c) => c[1]), at: [number, number] = [+((Math.min(...la) + Math.max(...la)) / 2).toFixed(5), +((Math.min(...lo) + Math.max(...lo)) / 2).toFixed(5)];
  if (!inBounds(...at)) return;
  return { id: p.identificatie, doc: p.identificatie.slice(0, 4) + '|' + p.documentnummer, started: p.status === 'Bouw gestart', date, year: p.bouwjaar ?? undefined, homes: n, mixed: use.includes(','), at };
}

/** The buildings of one document that stand together, as building sites with two homes or more. */
export function sites(list: Bouw[]): Bouw[][] {
  const by = new Map<string, Bouw[]>(); for (const b of new Map(list.map((q) => [q.id, q])).values()) by.set(b.doc, [...(by.get(b.doc) ?? []), b]);
  const out: Bouw[][] = [];
  for (const all of by.values()) {
    const left = new Set(all);
    for (const first of all) {
      if (!left.delete(first)) continue; const site = [first];
      for (let i = 0; i < site.length; i++) for (const q of left) if (distM(...site[i].at, ...q.at) <= STEP) { left.delete(q); site.push(q); }
      if (site.reduce((n, b) => n + b.homes, 0) >= 2) out.push(site);
    }
  }
  return out;
}

/** Eindhoven's documents start with the number of the permit's case. */
const caseOf = (doc: string) => /\|(EHV-ZP\d{4}-\d{6})/.exec(doc)?.[1];
export function marks(list: Bouw[], others: Known[], now = Date.now()): CityEvent[] {
  return sites(list).flatMap((l): CityEvent[] => {
    const homes = l.reduce((n, b) => n + b.homes, 0), mixed = l.some((b) => b.mixed), site: Site = { spots: l.map((b) => b.at), homes, case: caseOf(l[0].doc) };
    if (onMap(site, others)) return [];
    // the building nearest the middle carries the mark, so that it stands on the site and not beside it
    const la = l.reduce((n, b) => n + b.at[0], 0) / l.length, lo = l.reduce((n, b) => n + b.at[1], 0) / l.length, mid = l.reduce((a, b) => (distM(...b.at, la, lo) < distM(...a.at, la, lo) ? b : a));
    const started = l.some((b) => b.started), last = l.reduce((a, b) => (b.date > a.date ? b : a)), year = Math.max(...l.map((b) => b.year ?? 0));
    return [{
      id: `${ID}:${l.map((b) => b.id).sort()[0]}`, kind: 'permit', source: ID, basis: 'scheduled', title: `New building: ${mixed ? 'about ' : ''}${homes} homes`,
      detail: started ? 'The national building register says that construction has started.' : 'The national building register has a permit for this; construction has not started.',
      place: TOWN[mid.id.slice(0, 4)], lat: mid.at[0], lon: mid.at[1], t: last.date, url: `https://bagviewer.kadaster.nl/lvbag/bag-viewer/?objectId=${mid.id}`, severity: 0, expires: now + 3 * DAY,
      props: { stage: started ? 'Under construction' : 'Granted', homes, expected: year >= new Date(now).getUTCFullYear() ? String(year) : undefined },
    }];
  }).sort((a, b) => b.t - a.t);
}

type Box = [number, number, number, number];
/** The map in 24 boxes: asked for the whole map at once, the service fails on the second page. */
export function boxes(b = CITY.bounds, nx = 6, ny = 4): Box[] {
  const w = (b.east - b.west) / nx, h = (b.north - b.south) / ny;
  return Array.from({ length: nx * ny }, (_, i) => { const x = b.west + (i % nx) * w, y = b.south + Math.floor(i / nx) * h; return [x, y, x + w, y + h]; });
}
const quarter = ([w, s, e, n]: Box): Box[] => { const x = (w + e) / 2, y = (s + n) / 2; return [[w, s, x, y], [x, s, e, y], [w, y, x, n], [x, y, e, n]]; };
export const itemsUrl = (b: Box, status: string) => `${ITEMS}?f=json&limit=1000&bbox=${b.map((c) => c.toFixed(6)).join(',')}&status=${encodeURIComponent(status)}`;

export default defineAdapter({
  id: ID,
  // the register is read once a day; in between only what the other sources show is compared again
  intervalMs: 3 * 3600e3,
  staleAfterMs: 3 * DAY,
  async poll(ctx) {
    let had = ctx.cacheGet<{ at: number; list: Bouw[] }>('sites-1');
    if (!had || Date.now() - had.at > DAY - 3600e3) {
      const list = new Map<string, Bouw>(), todo = STATUS.flatMap((status) => boxes().map((box) => ({ box, status, deep: 0 })));
      for (let q = todo.shift(); q; q = todo.shift()) {
        if (ctx.signal.aborted) return;
        const r = await ctx.json<{ features?: Pand[]; links?: { rel: string }[] }>(itemsUrl(q.box, q.status), { timeoutMs: 60e3 });
        if (!Array.isArray(r.features)) throw new Error('unexpected answer from api.pdok.nl');
        if (r.links?.some((l) => l.rel === 'next') && q.deep < 4) { todo.push(...quarter(q.box).map((box) => ({ ...q!, box, deep: q!.deep + 1 }))); continue; }
        for (const f of r.features) { const b = readPand(f); if (b) list.set(b.id, b); }
      }
      if (!list.size) throw new Error('no buildings from api.pdok.nl');
      had = { at: Date.now(), list: [...list.values()] }; ctx.cacheSet('sites-1', had, 30 * DAY);
    }
    const ev = marks(had.list, shown(ctx, ['eindhoven-vergunningen', 'gemeenteblad-bouwen'])); tell(ID, ev); ctx.setEvents(ev);
  },
});
