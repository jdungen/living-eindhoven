import { ALL, CATS, counts, dayOf, dayStart, decodeFilter, encodeFilter, endOf, filtered, PINNED, WHENS, type Cat, type Feed, type Filter, type WhatsOn, type When } from '../../../shared/whatson.ts';
import { ago, fDay, fTime, h, safeUrl, svg } from './dom.ts';

/**
 * What's on: the coming thirty days as a list with filters (works without WebGL: the film page shows it too) and, over
 * the 3D city, as counts per municipality when far out, per district closer in, and single pins only when near.
 * The data is /api/whatson (made by the city's whatson adapter). A city without it gets no button.
 */

export interface MapHost {
  /** metres per pixel at the focus, and the camera distance it goes with */
  mpp(): number;
  dist(): number;
  /** screen position of a place, or null when it is behind or far off screen */
  project(lat: number, lon: number): [number, number] | null;
  fly(lat: number, lon: number, dist: number): void;
}

const WHEN: Record<When, string> = { today: 'Today', weekend: 'This weekend', '30d': 'Next 30 days' };
const CAT: Record<Cat, string> = { kids: 'Kids', free: 'Free', music: 'Music', culture: 'Culture', sport: 'Sport' };
const COLOR: Record<string, string> = { music: '#c96fae', culture: '#7f8fd0', sport: '#d9774a', kids: '#e0b84a', '': '#e9c98c' };
const PREC: Record<string, string> = {
  source: 'Venue location from the source.',
  address: 'Address found in the BAG (Kadaster).',
  street: 'Only the street is known: listed, not pinned on the map.',
  place: 'Only the town is known: listed, not pinned on the map.',
};
export const ICON = 'M7 4v3M17 4v3M4 9h16M5 6h14v14H5zM9 13h2M13 13h2M9 16.500h2';
/** "Wijk 10 Binnenstad" is written as CBS names it; people say Binnenstad. */
export const wijkName = (w: string) => w.replace(/^Wijk\s+\d+\s+/i, '');
/** Far out a municipality is one number; closer, its districts; near, the events themselves (metres per pixel). */
export const LEVEL = { city: 9, wijk: 2.2 };
export const level = (mpp: number) => (mpp >= LEVEL.city ? 'city' : mpp >= LEVEL.wijk ? 'wijk' : 'pin');

/** When an event is on, in a few words: "Sat 12 Dec, 20:30", "Sat 12 Dec", "Fri 5 Dec – Sun 4 Jan", "until Sun 4 Jan". */
export function when(e: WhatsOn, now: number): string {
  const end = endOf(e), last = e.allDay ? end - 1 : end, multi = (e.end != null || e.allDay) && dayOf(e.start) !== dayOf(last);
  if (multi) return e.start < dayStart(now) ? `until ${fDay(last)}` : `${fDay(e.start)} – ${fDay(last)}`;
  if (e.allDay) return fDay(e.start);
  return `${fDay(e.start)}, ${fTime(e.start)}${e.end && e.end > e.start ? `–${fTime(e.end)}` : ''}`;
}
/** Venue (or address), the district where the town is a city, and the town. */
export const placeLine = (e: WhatsOn) => [e.venue ?? e.address, e.wijk && e.town === e.gemeente ? wijkName(e.wijk) : null, e.town].filter(Boolean).join(' · ');
const colorOf = (e: WhatsOn) => COLOR[(['music', 'culture', 'sport', 'kids'] as Cat[]).find((c) => e.cats.includes(c)) ?? ''];

export class WhatsOnPanel {
  feed: Feed | null = null; f: Filter = { ...ALL, cats: [] }; sel: string | null = null; here: string[] | null = null; shown = false;
  box = h('section', { class: 'wobox', 'aria-label': "What's on", hidden: true });
  marks = h('div', { class: 'wo-map', 'aria-hidden': 'false' });
  private now = Date.now(); private key = ''; private pool = new Map<string, HTMLButtonElement>(); private srcOpen = false; private placeSel: HTMLSelectElement | null = null;
  /** called when what the link should say changes */
  onChange: () => void = () => {};
  /** whether the pins show (the layer is on) */
  mapOn: () => boolean = () => true;

  constructor(private map?: MapHost, inline = false) { if (inline) { this.box.classList.add('inline'); this.box.hidden = false; this.shown = true; } }

  async load(): Promise<boolean> {
    try { const r = await fetch('/api/whatson'); if (!r.ok) return false; this.feed = await r.json(); } catch { return false; }
    this.now = Date.now(); this.key = ''; this.render(); return true;
  }
  /** keeps the agenda fresh while the page is open */
  every(ms = 5 * 60e3) { setInterval(() => { if (!document.hidden) void this.load(); }, ms); }

  toggle(on = !this.shown) { this.shown = on; this.box.hidden = !on; if (on) this.render(); this.onChange(); }
  /** What of the state goes into a link: the filter when the panel or the pins are in use, and the chosen event. */
  extra(): Record<string, string> { return this.shown || this.mapOn() ? encodeFilter(this.f) : {}; }
  apply(w: string | undefined, wp: string | undefined, id?: string) {
    const f = decodeFilter(w ?? null, wp ?? null); if (f) this.f = f; if (id) this.sel = id; if (f || id) this.toggle(true);
  }
  items() { return this.feed ? filtered(this.feed.items, this.f, this.now) : []; }

  // ------------------------------------------------------------------------------------------- the list
  render() {
    if (!this.feed) return; this.now = Date.now(); this.key = '';
    const d = this.feed, all = this.items(), list = this.here ? all.filter((e) => this.here!.includes(e.id)) : all, sel = this.sel ? d.items.find((e) => e.id === this.sel) : undefined;
    const chip = (on: boolean, label: string, fn: () => void, extra = '') => h('button', { class: `chip${on ? ' on' : ''}${extra}`, 'aria-pressed': String(on), onclick: () => { fn(); this.sel = null; this.here = null; this.render(); this.onChange(); } }, label);
    const head = h('h2', {}, "What's on", this.box.classList.contains('inline') ? null : h('button', { class: 'x', 'aria-label': 'Close', onclick: () => this.toggle(false) }, '×'));
    const whens = h('div', { class: 'chips' }, WHENS.map((w) => chip(this.f.when === w, WHEN[w], () => { this.f.when = w; })));
    const cats = h('div', { class: 'chips' }, CATS.map((c) => chip(this.f.cats.includes(c), CAT[c], () => { this.f.cats = this.f.cats.includes(c) ? this.f.cats.filter((x) => x !== c) : [...this.f.cats, c]; }, ' small')));
    const place = this.placeSelect();
    const warn = this.warnings();
    const body = sel ? this.detail(sel) : this.listOf(list);
    this.box.replaceChildren(head, whens, place, cats, ...warn, body, this.sourcesBox());
  }
  private placeSelect() {
    const d = this.feed!, base = filtered(d.items, { ...this.f, place: undefined }, this.now), byG = counts(base);
    const s = h('select', { 'aria-label': 'Place', onchange: () => { this.f.place = s.value || undefined; this.sel = null; this.here = null; this.render(); this.onChange(); } },
      h('option', { value: '' }, `Everywhere (${base.length})`),
      d.areas.flatMap((g) => [h('option', { value: g }, `${g} (${byG.get(g) ?? 0})`), ...[...counts(base, g)].filter(([w]) => w).sort((a, b) => wijkName(a[0]).localeCompare(wijkName(b[0]))).map(([w, n]) => h('option', { value: `${g}/${w}` }, ` ${wijkName(w)} (${n})`))]));
    s.value = this.f.place ?? ''; if (s.value !== (this.f.place ?? '')) { const o = h('option', { value: this.f.place! }, `${this.f.place!.split('/').map(wijkName).join(', ')} (0)`); s.append(o); s.value = this.f.place!; }
    this.placeSel = s; return s;
  }
  private warnings(): HTMLElement[] {
    const d = this.feed!, out: HTMLElement[] = [], last = Math.max(0, ...d.sources.filter((s) => s.active && s.lastSuccess).map((s) => s.lastSuccess!));
    for (const s of d.sources) if (s.active && !s.ok) out.push(h('p', { class: 'wo-warn', role: 'status' }, `${s.name} could not be read${s.lastAttempt ? ` at ${fTime(s.lastAttempt)}` : ''}. ${s.lastSuccess ? `Showing what it gave ${ago(this.now - s.lastSuccess)} ago.` : 'Nothing from it yet.'}`));
    if (this.now - d.updated > 3 * 3600e3) out.push(h('p', { class: 'wo-warn', role: 'status' }, `This agenda was last put together ${ago(this.now - d.updated)} ago.`));
    out.push(h('p', { class: 'wo-meta' }, last ? `Updated ${fDay(last) === fDay(this.now) ? fTime(last) : fDay(last) + ', ' + fTime(last)}. ` : '', 'Not a complete agenda: only what the sources below give.'));
    return out;
  }
  private listOf(list: WhatsOn[]) {
    const wrap = h('div', { class: 'wo-list' });
    if (this.here) wrap.append(h('p', { class: 'wo-here' }, `${list.length} at ${list[0]?.venue ?? 'this place'} `, h('button', { class: 'clr', onclick: () => { this.here = null; this.render(); } }, 'show all')));
    if (!list.length) { wrap.append(h('p', { class: 'hint' }, this.feed!.items.length ? 'Nothing found with these filters.' : 'Nothing entered for the coming 30 days yet. The agendas below have more.')); return wrap; }
    const today = dayStart(this.now); let cur = '';
    for (const e of list.slice(0, 400)) {
      const k = e.start < today ? 'Already running' : fDay(e.start) === fDay(this.now) ? 'Today' : fDay(e.start);
      if (k !== cur) { cur = k; wrap.append(h('h3', {}, k)); }
      wrap.append(h('button', { class: `wo-row${e.status !== 'scheduled' ? ' off' : ''}`, onclick: () => this.select(e.id, true) },
        h('i', { style: `background:${colorOf(e)}` }),
        h('span', {}, h('b', {}, e.title), h('small', {}, [when(e, this.now), placeLine(e)].filter(Boolean).join(' · ')),
          e.status !== 'scheduled' || e.price === 'free' || !PINNED.has(e.precision) ? h('em', {}, [e.status === 'cancelled' ? 'Cancelled' : e.status === 'postponed' ? 'Postponed' : '', e.price === 'free' ? 'Free' : '', PINNED.has(e.precision) ? '' : 'not on the map'].filter(Boolean).join(' · ')) : null)));
    }
    if (list.length > 400) wrap.append(h('p', { class: 'hint' }, `And ${list.length - 400} more: narrow the filters.`));
    return wrap;
  }
  private detail(e: WhatsOn) {
    const src = this.feed!.sources.find((s) => s.id === e.source), name = e.sourceName ?? src?.name ?? e.source, url = safeUrl(e.url);
    const row = (k: string, v: unknown) => (v ? h('div', { class: 'wo-kv' }, h('span', {}, k), h('span', {}, String(v))) : null);
    return h('div', { class: 'wo-detail' },
      h('button', { class: 'clr', onclick: () => { this.sel = null; this.render(); this.onChange(); } }, '‹ back to the list'),
      e.status !== 'scheduled' ? h('p', { class: 'wo-warn' }, e.status === 'cancelled' ? 'Cancelled, as the source says.' : 'Postponed, as the source says.') : null,
      h('h3', {}, e.title),
      row('When', when(e, this.now)), row('Where', [e.venue, e.address, e.town].filter(Boolean).join(', ')),
      row('Area', e.wijk ? `${wijkName(e.wijk)}${e.buurt && e.buurt !== wijkName(e.wijk) ? ` (${e.buurt})` : ''}, ${e.gemeente}` : e.gemeente),
      row('Price', e.price === 'free' ? 'Free' : e.price === 'paid' ? 'Tickets or entry fee' : 'Not known'),
      h('p', { class: 'wo-meta' }, e.source === 'permits' ? `The municipality granted a permit for this event; the place is the one in the permit. Hours, entry and programme are not in it: check with the organiser.` : PREC[e.precision]),
      h('p', {}, 'Source: ', url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, name) : name, ...(e.also ?? []).flatMap((a) => { const s = this.feed!.sources.find((x) => x.id === a.source), u = safeUrl(a.url); return [', also ', u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, s?.name ?? a.source) : s?.name ?? a.source]; })),
      h('div', { class: 'wo-act' },
        this.map && PINNED.has(e.precision) && e.lat != null ? h('button', { onclick: () => this.map!.fly(e.lat!, e.lon!, (this.map!.dist() / this.map!.mpp()) * 0.9) }, 'Show on the map') : null,
        h('button', { onclick: (ev: Event) => { this.onChange(); const b = ev.currentTarget as HTMLButtonElement; void navigator.clipboard?.writeText(location.href).then(() => { b.textContent = 'Link copied'; }, () => { b.textContent = 'Copy the address bar'; }); } }, 'Copy link')));
  }
  private sourcesBox() {
    const d = this.feed!, box = h('details', { class: 'wo-src', open: this.srcOpen || undefined, ontoggle: () => { this.srcOpen = box.open; } }, h('summary', {}, 'Sources and what they cover'));
    for (const s of d.sources) {
      const areas = d.areas.map((a) => `${a} ${s.areas[a] ?? 0}`).join(' · ');
      box.append(h('div', { class: `wo-s${s.active ? '' : ' off'}` },
        h('b', {}, safeUrl(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.name) : s.name),
        s.active ? h('span', {}, `${s.count} events: ${areas}. `, s.ok ? (s.lastSuccess ? `Read ${ago(this.now - s.lastSuccess)} ago.` : '') : `Failing${s.lastSuccess ? `; last good read ${ago(this.now - s.lastSuccess)} ago` : ''}.`) : h('span', {}, s.kind === 'link' ? 'Not read here; open their agenda. ' : 'Off. '),
        s.note ? h('small', {}, s.note) : null));
    }
    return box;
  }
  select(id: string | null, fly = false) {
    this.sel = id; this.toggle(true);
    const e = id ? this.feed?.items.find((x) => x.id === id) : undefined;
    if (fly && e && this.map && PINNED.has(e.precision) && e.lat != null && this.map.mpp() > LEVEL.wijk) this.map.fly(e.lat, e.lon!, (this.map.dist() / this.map.mpp()) * 1.4);
  }

  // ------------------------------------------------------------------------------------------- over the 3D city
  /** Called every frame: groups and places the markers. Grouping is redone only when the zoom level or the data change. */
  frame() {
    const m = this.map; if (!m || !this.feed) return;
    const on = this.mapOn(); this.marks.hidden = !on; if (!on) return;
    const lv = level(m.mpp()), k = `${lv}|${JSON.stringify(this.f)}|${this.feed.updated}|${this.sel}`;
    if (k !== this.key) { this.key = k; this.group(lv); }
    for (const b of this.pool.values()) { const g = (b as any).g as { lat: number; lon: number }, p = m.project(g.lat, g.lon); b.hidden = !p; if (p) b.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px) translate(-50%,-50%)`; }
  }
  private group(lv: 'city' | 'wijk' | 'pin') {
    const items = this.items(), groups = new Map<string, { label: string; lat: number; lon: number; n: number; ids: string[]; place?: string; pin?: WhatsOn }>();
    const add = (k: string, label: string, e: WhatsOn, place?: string) => { let g = groups.get(k); if (!g) groups.set(k, (g = { label, lat: 0, lon: 0, n: 0, ids: [], place })); g.ids.push(e.id); g.n++; if (e.lat != null) { g.lat += e.lat; g.lon += e.lon!; } };
    const centre = this.feed!.centres ?? {};
    for (const e of items) {
      if (!e.gemeente) continue;
      if (lv === 'city') add(e.gemeente, e.gemeente, e, e.gemeente);
      else if (lv === 'wijk') { if (e.wijk && PINNED.has(e.precision)) add(`${e.gemeente}/${e.wijk}`, wijkName(e.wijk), e, `${e.gemeente}/${e.wijk}`); }
      else if (PINNED.has(e.precision) && e.lat != null) add(`${e.lat.toFixed(4)},${e.lon!.toFixed(4)}`, e.venue ?? e.title, e);
    }
    const keep = new Set<string>();
    for (const [k, g] of groups) {
      const pinned = g.ids.filter((id) => { const e = items.find((x) => x.id === id); return e?.lat != null; }).length, c = centre[k];
      // a municipality's number stands where its events are, or at its middle when none of them has a pin
      const lat = c && (lv !== 'pin' || !pinned) ? c[0] : pinned ? g.lat / pinned : NaN, lon = c && (lv !== 'pin' || !pinned) ? c[1] : pinned ? g.lon / pinned : NaN;
      if (!Number.isFinite(lat)) continue;
      const id = lv + ':' + k; keep.add(id); let b = this.pool.get(id);
      const first = items.find((x) => x.id === g.ids[0])!;
      if (!b) {
        b = h('button', { class: lv === 'pin' ? 'wo-pin' : `wo-cl ${lv}` }); this.pool.set(id, b); this.marks.append(b);
        b.addEventListener('click', () => this.clickGroup(lv, (b as any).g));
      }
      (b as any).g = { ...g, lat, lon };
      if (lv === 'pin') { b.replaceChildren(g.n > 1 ? h('span', {}, String(g.n)) : ''); b.style.background = colorOf(first); b.classList.toggle('off', g.ids.every((x) => items.find((e) => e.id === x)?.status !== 'scheduled')); b.classList.toggle('sel', g.ids.includes(this.sel ?? '')); b.title = g.n > 1 ? `${g.n} events at ${g.label}` : `${first.title} · ${when(first, this.now)}`; }
      else { b.replaceChildren(h('b', {}, String(g.n)), h('span', {}, g.label)); b.title = `${g.n} in ${g.label}: click to look closer`; }
    }
    for (const [id, b] of this.pool) if (!keep.has(id)) { b.remove(); this.pool.delete(id); }
  }
  private clickGroup(lv: 'city' | 'wijk' | 'pin', g: { lat: number; lon: number; n: number; ids: string[]; place?: string }) {
    const m = this.map!, perPx = m.dist() / m.mpp();
    if (lv === 'pin') { if (g.n === 1) this.select(g.ids[0]); else { this.here = g.ids; this.sel = null; this.toggle(true); } return; }
    this.f.place = g.place; this.sel = null; this.here = null;
    // on a phone the list is a sheet over half the map: keep it closed so the next level stays in sight
    if (!matchMedia('(max-width: 640px)').matches) this.toggle(true);
    this.render(); this.onChange();
    m.fly(g.lat, g.lon, perPx * (lv === 'city' ? (LEVEL.city + LEVEL.wijk) / 2 : LEVEL.wijk * 0.6));
  }
}

export { CATS, WHENS };
export const ICON_SVG = () => svg(ICON);
