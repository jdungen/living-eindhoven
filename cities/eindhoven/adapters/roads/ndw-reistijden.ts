import { createGunzip } from 'node:zlib';
import { PassThrough, Readable } from 'node:stream';
import { bearing, defineAdapter, distM } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';

/**
 * How busy the roads are, measured: NDW's travel times (reistijden, DATEX II v3, CC0). Every section has a line, the
 * travel time of the last minutes from floating car data and the time normally expected there; the two together say
 * whether traffic is slower than it should be. City streets come from Gemeente Eindhoven (GEH01) and the province
 * (PNB05), motorways from Rijkswaterstaat (RWS08). Left out: the loop-based RWS01 sections (no expected time) and the
 * long routes of RWS04, RWS09 and HBR04, which run along the same motorways.
 * What "normally expected" means exactly NDW does not say here; on 25-12-2026 it did not change between two readings and
 * sat near the speed limits, so it reads as the time on a quiet road.
 * The files unpack to 143 MB and 56 MB, so both are read as a stream, one section at a time. The sections themselves
 * change rarely: they are read once a day and kept, reduced to what is needed here.
 */
const ID = 'ndw-reistijden', BASE = 'https://opendata.ndw.nu/', MIN = 60e3, DAY = 864e5;
const SITES = 'reistijden_configuratie_meetlocaties.xml.gz', TIMES = 'reistijden_meetgegevens.xml.gz';
const OWNERS = ['GEH01', 'RWS08', 'PNB05'];
type P = [number, number];
export interface Section { id: string; name: string; road: string; path: P[]; m: number }
export interface Reading { s: number; ref: number; t: number }

/** The text between <tag ...> and </tag>, element by element, from a gzipped file, without holding the whole of it. */
export async function* elements(gz: Buffer, tag: string): AsyncGenerator<string> {
  const end = `</${tag}>`, open = new RegExp(`<${tag}[ >]`); let buf = '';
  const src = Readable.from(gz[0] === 0x1f && gz[1] === 0x8b ? parts(gz) : [gz]).pipe(gz[0] === 0x1f && gz[1] === 0x8b ? createGunzip() : new PassThrough());
  src.setEncoding('utf8');
  for await (const c of src as AsyncIterable<string>) {
    buf += c; let at = 0, e: number;
    while ((e = buf.indexOf(end, at)) >= 0) { const s = buf.slice(at, e + end.length), o = s.search(open); at = e + end.length; if (o >= 0) yield s.slice(o); }
    if (at) buf = buf.slice(at);
    if (buf.length > 5e6) throw new Error(`no ${end} in 5 MB: the format changed`);
  }
}
function* parts(b: Buffer) { for (let i = 0; i < b.length; i += 65536) yield b.subarray(i, i + 65536); }
const len = (p: P[]) => p.slice(1).reduce((a, q, i) => a + distM(...p[i], ...q), 0);
const text = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Names the source glues together or cuts short in a way no rule can undo. */
const NAMES = new Map(Object.entries({
  'Franklin DRooseveltlaan': 'Franklin D Rooseveltlaan', THofke: "'t Hofke", Eindhovensewegzuid: 'Eindhovenseweg Zuid', Santheuvelwest: 'Santheuvel West',
  'Afrit Helmondcentrum': 'Afrit Helmond Centrum', 'Toerit Helmondcentrum': 'Toerit Helmond Centrum', Sintoedenrodeseweg: 'Sint-Oedenrodeseweg',
  'Burgemeester Van Hooffln': 'Burgemeester Van Hoofflaan', 'Kanaaldijk Nw': 'Kanaaldijk N.W.', 'Kanaaldijk Zw': 'Kanaaldijk Z.W.',
}));
/** A street name out of a section name: "N069AALS_Koningin..." is the N69, "PrinsBernhardlaan_..." Prins Bernhardlaan. */
export function street(name: string): string {
  const s = name.split('_')[0].trim(), n = /^([AN])[0O]*(\d{1,3})(?:[A-Z]|$)/.exec(s);
  if (n) return n[1] + n[2];
  const t = s === 'RING' ? 'Ring' : s.replace('ItaliAlaan', 'Italiëlaan').replace(/([a-zà-ÿ])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ');
  return NAMES.get(t) ?? (t || 'Road');
}

export function sectionOf(x: string): Section | undefined {
  const id = /\bid="([^"]+)"/.exec(x)?.[1]; if (!id || !OWNERS.includes(id.slice(0, 5))) return;
  const v = /<loc:posList[^>]*>([^<]+)</.exec(x)?.[1].trim().split(/\s+/).map(Number) ?? [], path: P[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) if (Number.isFinite(v[i]) && Number.isFinite(v[i + 1])) path.push([v[i], v[i + 1]]);
  if (path.length < 2 || !inBounds(...path[0]) || !inBounds(...path.at(-1)!)) return;
  const m = +(/<loc:lengthAffected>([\d.]+)</.exec(x)?.[1] ?? 0), drawn = len(path);
  // the line and the stated length have to agree, or the time belongs to another stretch than the one drawn
  if (m < 30 || m > 3000 || drawn < m * 0.7 || drawn > m * 1.4) return;
  const name = text(/<roa:measurementSiteName>[\s\S]*?<com:value(?: [^>]*)?>([^<]*)</.exec(x)?.[1] ?? '');
  const mw = /^RWS08_0*(\d+)_/.exec(id)?.[1];
  return { id, name, road: mw ? `A${mw}` : street(name), path, m };
}

export function readingOf(x: string): [string, Reading] | undefined {
  const id = /<roa:measurementSiteReference [^>]*\bid="([^"]+)"/.exec(x)?.[1]; if (!id) return;
  const took = /<roa:travelTime[ >][\s\S]*?<\/roa:travelTime>/.exec(x)?.[0] ?? '', norm = /<roa:normallyExpectedTravelTime[ >][\s\S]*?<\/roa:normallyExpectedTravelTime>/.exec(x)?.[0] ?? '';
  const sec = (s: string) => (/<com:dataError>\s*true/.test(s) ? 0 : +(/<roa:duration>([-\d.]+)</.exec(s)?.[1] ?? 0));
  const s = sec(took), ref = sec(norm), t = Date.parse(/<roa:timeValue>([^<]+)</.exec(x)?.[1] ?? '');
  return s > 0 && ref > 0 && Number.isFinite(t) ? [id, { s, ref, t }] : undefined;
}

/** The city and the province measure some of the same streets. Keeps one of each: a section goes when most of it lies on
 *  sections, in the same direction, of an owner before it. Directions of one street often share a line, so both stay. */
export function dedupe(all: Section[]): Section[] {
  const rank = (s: Section) => (s.id.startsWith('PNB05_RVM') ? 3 : OWNERS.indexOf(s.id.slice(0, 5))), CELL = 20, grid = new Map<string, [number, number, number][]>(), out: Section[] = [];
  const lat0 = 51.45, kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540, step = 12;
  const dots = (p: P[]) => { const d: [number, number, number][] = []; for (let i = 0; i + 1 < p.length; i++) { const L = distM(...p[i], ...p[i + 1]), n = Math.max(1, Math.round(L / step)), b = bearing(...p[i], ...p[i + 1]); for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; d.push([(p[i][1] + (p[i + 1][1] - p[i][1]) * f) * kx, (p[i][0] + (p[i + 1][0] - p[i][0]) * f) * ky, b]); } } return d; };
  const near = ([x, y, b]: [number, number, number]) => { const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [u, v, c] of grid.get(`${cx + i},${cy + j}`) ?? []) if (Math.hypot(u - x, v - y) < 14 && Math.abs(((b - c + 540) % 360) - 180) < 40) return true; return false; };
  for (let r = 0; r <= 3; r++) {
    const kept: [number, number, number][] = [];
    for (const s of all) { if (rank(s) !== r) continue; const d = dots(s.path); if (r && d.filter(near).length > d.length * 0.6) continue; out.push(s); kept.push(...d); }
    for (const q of kept) { const k = `${Math.floor(q[0] / CELL)},${Math.floor(q[1] / CELL)}`, l = grid.get(k); if (l) l.push(q); else grid.set(k, [q]); }
  }
  return out;
}

/** The carriageways themselves (RWS08_.._HRL_.. and _HRR_..). The lettered sections (_a_ to _d_, _m_) look like ramps and
 *  links: on a quiet Friday night the same ones were 10 seconds late in every reading, and no carriageway was. */
export const isMotorway = (id: string) => /^RWS08_\d+_HR[LR]_/.test(id);
/** 1 for as fast as expected, less when slower. Up to 20 seconds on a street or a ramp is a traffic light or a bend and
 *  not a queue. Set on one quiet night; not yet compared with a weekday rush hour. */
export function ratioOf(r: Reading, motorway: boolean): number {
  const late = r.s - r.ref;
  return late < (motorway ? 3 : 20) ? 1 : Math.max(0.05, r.ref / r.s);
}
const BANDS: [number, string][] = [[0.85, 'As fast as normal'], [0.6, 'Slower than normal'], [0.35, 'Slow'], [0, 'Very slow']];
const band = (r: number) => BANDS.findIndex(([min]) => r > min || min === 0);
/** Stands in for the exact ratio, so a line only changes when its colour does. */
const SHOWN = [1, 0.75, 0.5, 0.2];

/** Moves a line a little to its right, so the two directions of a street lie side by side. */
export function toRight(p: P[], m: number): P[] {
  return p.map(([la, lo], i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], h = ((bearing(...a, ...b) + 90) * Math.PI) / 180; return [+(la + (Math.cos(h) * m) / 111195).toFixed(5), +(lo + (Math.sin(h) * m) / (111195 * Math.cos((la * Math.PI) / 180))).toFixed(5)]; });
}

const stem = (id: string) => id.replace(/_?\d+(?:\.\d+)?(?:_\d+)?$/, '');
/** Sections that follow each other on the same road and are equally busy become one line. */
export function roads(sections: Section[], ratios: Map<string, { ratio: number; r: Reading }>, now = Date.now()): Entity[] {
  const groups = new Map<string, Section[]>();
  for (const s of sections) { const q = ratios.get(s.id); if (!q || now - q.r.t > 20 * MIN) continue; const k = `${stem(s.id)}|${s.road}|${band(q.ratio)}`, l = groups.get(k); if (l) l.push(s); else groups.set(k, [s]); }
  const out: Entity[] = [], follows = (a: Section, b: Section) => distM(...a.path.at(-1)!, ...b.path[0]) < 25 && Math.abs(((bearing(...a.path.at(-2)!, ...a.path.at(-1)!) - bearing(...b.path[0], ...b.path[1]) + 540) % 360) - 180) < 60;
  for (const l of groups.values()) {
    const left = new Set(l);
    while (left.size) {
      const chain = [left.values().next().value!]; left.delete(chain[0]);
      for (let go = true; go;) { go = false; for (const s of left) { if (follows(chain.at(-1)!, s)) chain.push(s); else if (follows(s, chain[0])) chain.unshift(s); else continue; left.delete(s); go = true; } }
      const mw = chain[0].id.startsWith('RWS'), qs = chain.map((s) => ratios.get(s.id)!), b = band(qs[0].ratio), m = chain.reduce((a, s) => a + s.m, 0), secs = qs.reduce((a, q) => a + q.r.s, 0), late = qs.reduce((a, q) => a + Math.max(0, q.r.s - q.r.ref), 0);
      const line = chain.flatMap((s, i) => (i ? s.path.slice(1) : s.path)), path = mw ? line.map(([x, y]): P => [+x.toFixed(5), +y.toFixed(5)]) : toRight(line, 3), mid = path[path.length >> 1];
      out.push({
        id: `${ID}:${chain[0].id}`, kind: 'roadsegment', source: ID, basis: 'observed', label: chain[0].road, lat: mid[0], lon: mid[1], t: Math.min(...qs.map((q) => q.r.t)), expires: now + 25 * MIN,
        props: { path, ratio: SHOWN[b], traffic: BANDS[b][1], averageSpeed: `${Math.max(5, Math.round((m / secs) * 3.6 / 5) * 5)} km/h`, delay: b ? (late < 60 ? `${Math.max(10, Math.round(late / 10) * 10)} s` : `${Math.round(late / 60)} min`) : undefined },
      });
    }
  }
  return out;
}

let sites: { at: number; list: Section[] } | undefined; const last = new Map<string, number[]>();
const mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1];
export default defineAdapter({
  id: ID,
  intervalMs: 5 * MIN,
  staleAfterMs: 25 * MIN,
  async poll(ctx) {
    sites ??= ctx.cacheGet('sections');
    if (!sites || Date.now() - sites.at > DAY) {
      try {
        const list: Section[] = [];
        for await (const x of elements(await ctx.buffer(BASE + SITES, { timeoutMs: 120e3, maxBytes: 30e6 }), 'roa:measurementSite')) { const s = sectionOf(x); if (s) list.push(JSON.parse(JSON.stringify(s))); } // a copy: a name cut from the text would keep that stretch of the file in memory
        if (!list.length) throw new Error('no sections in the site file');
        sites = { at: Date.now(), list: dedupe(list) }; ctx.cacheSet('sections', sites, 14 * DAY); ctx.log(`${list.length} sections, ${sites.list.length} without overlap`);
      } catch (e) { if (!sites) throw e; sites = { ...sites, at: Date.now() - DAY + 3600e3 }; ctx.log(`sections: ${(e as Error).message}`); }
    }
    const want = new Map(sites.list.map((s) => [s.id, s])), now = new Map<string, { ratio: number; r: Reading }>();
    for await (const x of elements(await ctx.buffer(BASE + TIMES, { timeoutMs: 60e3, maxBytes: 12e6 }), 'roa:siteMeasurements')) {
      const q = readingOf(x), s = q && want.get(q[0]); if (!q || !s) continue;
      // the middle of the last three readings: one car behind a bus is not a traffic jam
      const l = [...(last.get(s.id) ?? []), ratioOf(q[1], isMotorway(s.id))].slice(-3); last.set(s.id, l);
      now.set(s.id, { ratio: mid(l), r: q[1] });
    }
    for (const id of last.keys()) if (!now.has(id)) last.delete(id);
    if (!now.size) throw new Error('no travel times for the sections here');
    ctx.setEntities(roads(sites.list, now));
  },
});
