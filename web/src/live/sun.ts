import { sunMoon, phenology } from '../engine/sky.ts';
import { CITY } from '../../../shared/city.ts';
import { lightAt, type Light, type View } from './skyline.ts';

/** A day at a spot: when it has the sun, from the skyline around it (skyline.ts) and where the sun is. */
const DTF = new Intl.DateTimeFormat('en-CA', { timeZone: CITY.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** The moment it is `hour` o'clock on a day ("2027-06-21") in the city. */
export function moment(day: string, hour: number): number {
  const want = Date.parse(day + 'T00:00:00Z') + hour * 3600e3; let t = want;
  for (let n = 0; n < 2; n++) { const p = Object.fromEntries(DTF.formatToParts(t).map((q) => [q.type, q.value])); t += want - (Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) + (((t % 1000) + 1000) % 1000)); }
  return t;
}
export const nextDay = (day: string, n = 1) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

export interface Span { from: number; to: number; s: Light }
export interface Course { day: string; rise: number; set: number; spans: Span[]; /** broadleaf trees stand in leaf */ leaf: boolean }
/** A flash between two chimneys is no sun to sit in, and a chimney's shadow no reason to move: shorter than this is left out. */
const SHORT = 4 * 60e3, STEP = 60e3;
/** A day at a spot, minute by minute, told in spans from sunrise to sunset. */
export function course(day: string, v: View, x: number, y: number, z: number): Course {
  const from = moment(day, 0), to = moment(nextDay(day), 0), leaf = phenology(moment(day, 12)).leaf >= 0.5, raw: Span[] = []; let rise = 0, set = 0;
  for (let t = from; t < to; t += STEP) {
    const { alt, az } = sunMoon(t).sun; if (alt < -0.833) continue; if (!rise) rise = t; set = t + STEP; const s = lightAt(v, x, y, z, alt, az, leaf), l = raw[raw.length - 1];
    if (l && l.s === s) l.to = t + STEP; else raw.push({ from: t, to: t + STEP, s });
  }
  const spans: Span[] = []; for (const r of raw) { const l = spans[spans.length - 1]; if (l && (l.s === r.s || r.to - r.from < SHORT)) l.to = r.to; else spans.push({ ...r }); }
  return { day, rise, set, spans, leaf };
}
/** The spans with direct sun. */
export const sunny = (c: Course) => c.spans.filter((s) => s.s === 'sun');
export const spanAt = (c: Course, t: number) => c.spans.find((s) => t >= s.from && t < s.to) ?? null;
