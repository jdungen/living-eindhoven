import { Live } from '../live/store.ts';
import { h, fTime, fDay, dayKey, safeUrl } from './dom.ts';
import { CITY } from '../../../shared/city.ts';
import { temp, speed } from '../../../shared/units.ts';
import type { CityEvent } from '../../../shared/model.ts';

/**
 * The city at a glance, for the film page a device gets when the 3D city cannot run: rain on the radar, the next
 * departures from the main station and the roads closed today. Same feeds as the city (the live stream and
 * /api/predictions), no map: text a person can use.
 */

interface Grid { bounds: { west: number; south: number; east: number; north: number }; w: number; h: number; data: string }
export interface Rain { here?: number; max: number; share: number }

/** What the radar grid (env "rain-grid") says: mm/h at one place, the most anywhere, and the share of cells with rain. */
export function rainNow(v: unknown, lat: number, lon: number): Rain | undefined {
  const g = v as Grid | undefined; if (!g?.data || !g.w || !g.h || !g.bounds) return undefined;
  let raw: Uint8Array; try { raw = Uint8Array.from(atob(g.data), (c) => c.charCodeAt(0)); } catch { return undefined; }
  if (raw.length !== g.w * g.h) return undefined;
  let max = 0, wet = 0, seen = 0; for (const b of raw) { if (b === 255) continue; seen++; if (b >= 1) wet++; if (b > max) max = b; }
  const B = g.bounds, inside = lon >= B.west && lon <= B.east && lat >= B.south && lat <= B.north;
  const i = Math.min(g.w - 1, Math.floor(((lon - B.west) / (B.east - B.west)) * g.w)), j = Math.min(g.h - 1, Math.floor(((B.north - lat) / (B.north - B.south)) * g.h)), c = raw[j * g.w + i];
  return { here: inside && c !== 255 ? c / 10 : undefined, max: max / 10, share: seen ? wet / seen : 0 };
}

/** One line about rain: at the centre first, then the rest of the area. */
export function rainText(r: Rain | undefined, w: any): string {
  if (r) {
    const mm = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} mm/h`;
    if ((r.here ?? 0) >= 0.1) return `Raining in the centre now, ${mm(r.here!)}.`;
    if (r.share > 0) return `Dry in the centre. Rain on the radar over ${Math.max(1, Math.round(r.share * 100))}% of the area, up to ${mm(r.max)}.`;
    return 'Dry across the whole area on the radar.';
  }
  if (w?.precipMmH > 0) return `Rain, about ${w.precipMmH.toFixed(1)} mm/h.`;
  return w ? 'No rain reported.' : '';
}

const isClosure = (e: CityEvent) => e.kind === 'road-closure' || !!e.props?.isEvent;
const quiet = (e: CityEvent) => /geen gevolgen voor (het )?verkeer/i.test(e.detail ?? '');

/** Road closures and event closures on now or starting within a day: on now first, named events before the rest. */
export function closures(evs: Iterable<CityEvent>, now: number, n = 5): { list: CityEvent[]; more: number } {
  const all = [...evs].filter((e) => isClosure(e) && !quiet(e) && (!e.end || e.end > now) && (e.start == null || e.start < now + 24 * 3600e3));
  const on = (e: CityEvent) => (e.start == null || e.start <= now ? 0 : 1), named = (e: CityEvent) => (e.props?.permit || e.props?.road ? 0 : 1);
  all.sort((a, b) => on(a) - on(b) || named(a) - named(b) || (a.start ?? 0) - (b.start ?? 0));
  return { list: all.slice(0, n), more: Math.max(0, all.length - n) };
}

/** When a closure holds, in the city's own way of writing dates: "until Sat 20 Dec", "today 10:00–18:00", "from 19:00". */
export function span(e: CityEvent, now: number): string {
  const s = e.start, t = e.end, today = dayKey(now);
  if (s != null && s > now) return dayKey(s) === today ? (t != null && dayKey(t) === today ? `today ${fTime(s)}–${fTime(t)}` : `from ${fTime(s)}`) : `from ${fDay(s)}, ${fTime(s)}`;
  if (t == null) return 'until further notice';
  return dayKey(t) === today ? `until ${fTime(t)}` : `until ${fDay(t)}`;
}

/** where a closure is from the centre, for a list without a map: "in the centre", "4 km north-west" */
export function where(e: CityEvent, c = CITY.center): string {
  if (e.lat == null || e.lon == null) return '';
  const dy = (e.lat - c.lat) * 111.2, dx = (e.lon - c.lon) * 111.2 * Math.cos((c.lat * Math.PI) / 180), km = Math.hypot(dx, dy);
  if (km < 1.2) return 'in the centre';
  const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8];
  return `${Math.round(km)} km ${dir} of the centre`;
}

/** the description of a closure without the "Reported by" line, cut to a sentence or two */
export function what(e: CityEvent): string {
  const d = (e.detail ?? '').replace(/\s*Reported by .*$/, '').split(' · ')[0].trim();
  return d.length > 120 ? d.slice(0, 117).replace(/\s+\S*$/, '') + '…' : d;
}

export function glance(): HTMLElement {
  const live = new Live(), dep = CITY.departures;
  const wx = h('p', { class: 'g-wx' }), rain = h('p', {}), deps = h('div', {}), roads = h('div', {}), stamp = h('p', { class: 'g-stamp' });
  const box = h('section', { class: 'glance', 'aria-live': 'polite' },
    h('div', {}, h('h2', {}, 'Weather'), wx, rain),
    dep ? h('div', {}, h('h2', {}, `Trains from ${dep.name}`), deps) : null,
    h('div', {}, h('h2', {}, 'Roads closed'), roads), stamp);
  const draw = () => {
    const now = live.now(), w: any = live.get('weather'), p: string[] = [];
    if (w?.tempC != null) p.push(temp(w.tempC)); if (w?.text) p.push(String(w.text)); if (w?.windMps > 5) p.push(`wind ${speed(w.windMps)}`);
    wx.textContent = p.join(' · ') || (live.connected ? 'No weather reading yet.' : 'Connecting…');
    rain.textContent = rainText(rainNow(live.get('rain-grid'), CITY.center.lat, CITY.center.lon), w);
    const c = closures(live.events.values(), now);
    roads.replaceChildren(...(c.list.length ? c.list.map((e) => {
      const url = safeUrl(e.url), t = what(e);
      return h('div', { class: 'g-row' }, h('b', {}, url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, e.title) : e.title), h('em', {}, [span(e, now), where(e)].filter(Boolean).join(' · ')), t ? h('span', {}, t) : null);
    }) : [h('p', { class: 'quiet' }, live.connected ? 'No closures reported for today.' : '')]), c.more ? h('p', { class: 'quiet' }, `and ${c.more} more in the area`) : '');
    stamp.textContent = live.connected ? `Live · ${fTime(now)}` : 'Reconnecting…';
  };
  const trains = async () => {
    if (!dep || !box.isConnected) return;
    try {
      const r = await fetch('/api/predictions?stop=' + encodeURIComponent(dep.stop));
      if (r.ok) {
        const l = (await r.json()) as any[];
        deps.replaceChildren(...(l.length ? l.slice(0, 6).map((x) => h('div', { class: 'g-dep' + (x.status === 'Cancelled' ? ' gone' : '') }, h('b', {}, fTime(x.t)), h('span', {}, `${x.name} to ${x.headsign}`), h('em', { class: x.basis === 'scheduled' ? 'sch' : '', title: x.basis === 'scheduled' ? 'Timetable only' : 'With live delay' }, x.status || ''))) : [h('p', { class: 'quiet' }, 'No departures in the next hour and a half.')]));
      }
    } catch { /* kept until the next try */ }
    setTimeout(trains, 60e3);
  };
  live.onEnv.push(draw); live.onEvents.push(draw); live.onState.push(draw); live.start(); setInterval(draw, 30e3); draw();
  requestAnimationFrame(() => void trains());
  return box;
}
