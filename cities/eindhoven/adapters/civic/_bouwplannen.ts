import { distM, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';

/**
 * Four sources tell about the same building sites, each at its own moment: a spatial plan, then the permit, then the
 * building register. A site gets one mark, from the source that says most about it: the permits first, then the building
 * register, then the spatial plans. Each source tells here what it shows; a later one leaves out what is there already.
 */
export interface Known { at: [number, number]; homes?: number; case?: string }
const board = new Map<string, Known[]>();

export const known = (l: CityEvent[]): Known[] => l.filter((e) => e.lat != null).map((e) => ({ at: [e.lat!, e.lon!], homes: (e.props?.homes as number) || undefined, case: e.props?.case as string | undefined }));
export const tell = (id: string, l: CityEvent[]) => { board.set(id, known(l)); };
/** What other sources show. After a restart they may stay quiet for hours, so what they last said is kept here as well. */
export function shown(ctx: Pick<AdapterContext, 'cacheGet' | 'cacheSet'>, ids: string[]): Known[] {
  return ids.flatMap((id) => { const l = board.get(id); if (l) { ctx.cacheSet('seen:' + id, l, 60 * 86400e3); return l; } return ctx.cacheGet<Known[]>('seen:' + id) ?? []; });
}

export interface Site { /** one or more spots on the site */ spots: [number, number][]; homes: number; case?: string }
const near = (s: Site, k: Known) => Math.min(...s.spots.map((p) => distM(...p, ...k.at)));
const alike = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, 0.25 * Math.max(a, b));
/** Whether a site is on the map already. Two projects can be neighbours, so a mark close by is not enough: the case is
 *  the same, or the number of homes is about the same, or the site is part of the other or is covered by its parts. */
export function onMap(s: Site, others: Known[], reach = 150): boolean {
  if (s.case && others.some((k) => k.case === s.case)) return true;
  const by = others.map((k) => ({ k, d: near(s, k) })).filter((q) => q.d <= reach);
  if (by.some(({ k, d }) => (k.homes ? alike(k.homes, s.homes) || (d <= 75 && k.homes > s.homes) : d <= 50))) return true;
  return by.reduce((n, { k }) => n + (k.homes && k.homes < s.homes ? k.homes : 0), 0) >= 0.6 * s.homes;
}
