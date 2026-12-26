import { distM, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';

/**
 * Four sources tell about the same building sites, each at its own moment: a spatial plan, then the permit, then the
 * building register. A site gets one mark, from the source that says most about it: the permits first, then the building
 * register, then the spatial plans. Each source tells here what it shows; a later one leaves out what is there already.
 */
export interface Known { at: [number, number]; homes?: number; case?: string; /** what is built there is not homes, or it does not say */ other?: boolean }
const board = new Map<string, Known[]>();

export const known = (l: CityEvent[]): Known[] => l.filter((e) => e.lat != null).map((e) => ({ at: [e.lat!, e.lon!], homes: (e.props?.homes as number) || undefined, case: e.props?.case as string | undefined, other: (!e.props?.homes && !/homes|woning|appartement|woon/i.test(e.title)) || undefined }));
export const tell = (id: string, l: CityEvent[]) => { board.set(id, known(l)); };
/** What other sources show. After a restart they may stay quiet for hours, so what they last said is kept here as well. */
export function shown(ctx: Pick<AdapterContext, 'cacheGet' | 'cacheSet'>, ids: string[]): Known[] {
  return ids.flatMap((id) => { const l = board.get(id); if (l) { ctx.cacheSet('seen:' + id, l, 60 * 86400e3); return l; } return ctx.cacheGet<Known[]>('seen:' + id) ?? []; });
}

export interface Site { /** one or more spots on the site */ spots: [number, number][]; homes: number; case?: string }
const near = (s: Site, k: Known) => Math.min(...s.spots.map((p) => distM(...p, ...k.at)));
const alike = (a: number, b: number, by: number) => Math.abs(a - b) <= Math.max(1, by * Math.max(a, b));
/** Whether a site is on the map already. Building projects stand side by side, so a mark close by is not enough: the case
 *  is the same, or the number of homes is about the same (the further off, the closer it has to be), or the site is part of
 *  a larger one on the same spot, or it is there in parts. */
export function onMap(s: Site, others: Known[], reach = 150): boolean {
  if (s.case && others.some((k) => k.case === s.case)) return true;
  // two case numbers that differ are two projects, but for a change of the same permit on the same spot
  const by = others.map((k) => ({ k, d: near(s, k), apart: !!(s.case && k.case) })).filter((q) => q.d <= Math.max(reach, 250));
  if (by.some(({ k, d, apart }) => {
    if (!k.homes) return !apart && d <= (k.other ? 15 : 50);
    if (apart) return d <= 30 && alike(k.homes, s.homes, 0.1);
    // some notices name only the street, so the very same number may lie further off
    if (k.homes === s.homes) return d <= (s.homes >= 10 ? 250 : reach);
    return d <= 50 ? alike(k.homes, s.homes, 0.25) || k.homes > s.homes : d <= 110 && s.homes >= 20 && alike(k.homes, s.homes, 0.1);
  })) return true;
  const parts = (far: number) => by.reduce((n, { k, d, apart }) => n + (d <= far && !apart && k.homes && k.homes < s.homes ? k.homes : 0), 0);
  return parts(75) >= 0.6 * s.homes || (s.homes >= 10 && s.homes < 100 && alike(parts(reach), s.homes, 0.1));
}
