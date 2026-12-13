export const DOT_NL = 'ndw-dot-nl';
export const RDW_PARKING = 'rdw-parking-eindhoven';
export const MOBILITY_MAX_AGE = 10 * 60e3;

/** Fresh in provider time, not fetch time. A repeated cached response cannot renew a status. */
export function freshMobilityStatus(t: number, now: number): boolean {
  return Number.isFinite(t) && t > 0 && t <= now + 60e3 && now - t <= MOBILITY_MAX_AGE;
}
