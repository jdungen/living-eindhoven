import { defineAdapter, distM, HttpError } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { onMap, shown, tell, type Known } from './_bouwplannen.ts';
import { DOC, NUM, noticeText, notices, PAGE, rest, TOWNS } from './vergunningen-regio.ts';

/**
 * Homes that are still on the drawing board: spatial plans (changes of an omgevingsplan, bestemmingsplannen) for ten homes
 * or more, from the notices of the municipalities on overheid.nl. Government publications carry no copyright.
 *
 * A plan comes by several times: announced, as a draft, adopted. Its notices are joined on the national number of the
 * plan or on its name. The number of homes is read from the text of the notice with rules and can be wrong. Newer plans
 * have no place in the notice; that is looked up in the maps that belong to the text of the plan.
 * A plan that the permits or the building register show already is left out. House numbers are taken out of the names.
 */
const ID = 'ruimtelijke-plannen', DAY = 86400e3, DAYS = 730, LEAST = 10, SRU = 'https://repository.overheid.nl/sru';
export type Phase = 'announced' | 'draft' | 'adopted' | 'off';
/** What is kept of a notice. `maps` are the maps that a plan's own text refers to, `text` the plan's text a notice links to. */
export interface Plan { id: string; town: string; date: number; phase: Phase; name: string; imro?: string; at?: [number, number]; q: number; homes: number; maps?: string[]; text?: string; todo?: boolean; /** shelter is part of it */ shelter?: boolean; tries?: number; /** the title does not say which stage it is */ unsaid?: boolean }

// not about one place to build: visions and programmes, whole areas, cables, roads, and land the municipality wants to buy
const NO_PLACE = /visie|programma|voorbereidingsbesluit|beleid|hoogspanning|fietspad|voorkeursrecht|verordening|buitengebied|doorstroming|verplaatsen|actieplan|structuur|windpark|zonnepark|zonneveld/i;
export function phaseOf(title: string): Phase | undefined {
  const t = title.toLowerCase(); if (NO_PLACE.test(t)) return;
  if (/ingetrokken|intrekking|intrekken|niet vast(?:ge)?stel|weigering|vernietig/.test(t)) return 'off';
  if (/voornemen/.test(t)) return 'announced';
  if (/ontwerp(?!en)/.test(t)) return 'draft';
  return /vastgesteld|vaststelling|vaststellen|herstelbesluit|reparatiebesluit|onherroepelijk/.test(t) ? 'adopted' : /plan\b/.test(t) ? 'draft' : undefined;
}

/** The name of a plan, without the words around it and without house numbers. */
export function nameOf(title: string, town: string): string {
  let s = title.replace(/[‘’“”"']/g, "'").replace(/,? (?:en|,) ?(?:het )?(?:ontwerp)?(?:besluit|omgevingsvergunning|vaststelling|hogere|beeldkwaliteit)\b.*$/i, '').replace(/, (?:ontwerp)?besluit.*$/i, '');
  const q = /'([^']{4,})'/.exec(s)?.[1]; if (q) s = q;
  for (const m of [...s.matchAll(/(?:tam-?\s?)?(?:omgevingsplanwijziging|omgevingsplan|bestemmingsplan|wijzigingsplan|uitwerkingsplan|chw)\b(?: gemeente)?/gi)].reverse()) { const r = s.slice(m.index + m[0].length); if (/[a-z]{4}/i.test(r.replace(town.split(/[ ,]/)[0], ''))) { s = r; break; } }
  s = s.replace(/^\W*hoo?fd?stuk\s+\d+\s?[a-z]?\b[\s:,-]*/i, '').replace(/'?\s*(?:gewijzigd\s+)?vastgesteld\W*$/i, '').replace(/\s+\((?:met |geen )?zienswijzen\)$/i, '');
  s = s.replace(new RegExp(`^\\W*${town.split(/[,]/)[0]}\\b`), '').replace(/^[\W\d]+/, '').replace(/^(?:ontwikkeling|woningbouw|herontwikkeling)\s+(?=[A-Z])/i, '');
  // an old plan for a whole district, changed for the spot between brackets
  const spot = /^[IVX]+ .*\(([^)]{4,})\)/.exec(s)?.[1]; if (spot) s = spot;
  s = s.replace(/(?<!fase|deelgebied|blok|deel|plandeel)(?<=[a-z)]) \d+[a-z]?(?:\s?(?:-|–|,|\/|en|t\/m|tot)\s?\d+[a-z]?)*(?=[\s,)(]|$)/gi, '').replace(/\s+([,)])/g, '$1').replace(/\s+/g, ' ').replace(/[\s\-–,;:.(]+$/, '').trim();
  s = s.replace(/\s+ter inzage$/i, ''); if (/^(?:kennisgeving|ingetrokken|besluit|bekendmaking|ontwerp)\b/i.test(s)) return ''; // no name in it
  return (s.length > 60 ? s.slice(0, 58).replace(/\s\S*$/, '') : s).replace(/^./, (c) => c.toUpperCase());
}
const plainName = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/\b(?:e\.?o\.?|en omgeving|gemeente|plan|20\d\d)\b/g, '').replace(/[^a-z0-9]/g, '');

const HOME = '(?:[a-zé-]+\\s+){0,3}?[a-z-]*(?:woningen|appartementen|wooneenheden|studio\'?s|woningbouw)\\b';
/** The number of homes a notice says there will be, or 0. */
export function homesNamed(text: string): number {
  const t = text.replace(/(\d)\.(\d{3})\b/g, '$1$2').replace(/\b(twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\b/gi, (w) => String(NUM[w.toLowerCase()])), found: number[] = [];
  for (let s of t.split(/\n|(?<=[a-z)\d][.;!?])\s+(?=[A-Z])/)) {
    if (/(?:hele|gehele|totale) (?:wijk|gemeente|project|ontwikkeling)|per jaar|wijk .*in totaal|uiteindelijk|jurisprudentie|in de regio|woningvoorraad|\boverige \d|(?:meer dan|vanaf) \d|(?:vakantie|recreatie)(?:woning|park|verblij)|moet(?:en)? (?:er |ten )|woningbouwontwikkeling van/i.test(s)) continue;
    // "150 of the 310 homes": this plan is the 150
    const share = /(\d+) van de \d+ (?:[a-z]+ )?(?:woningen|appartementen)/i.exec(s)?.[1]; if (share) return +share;
    // what makes way does not count, and neither does what the total is made up of
    s = s.replace(/\b(?:sloop|slopen|slopen van|vervang\w*|in plaats van|ter vervanging van|bestaande) (?:van )?(?:de |het )?(?:bestaande )?\d+ [^,.]*?(?:woningen|appartementen)/gi, '');
    s = s.replace(/^.*\bvervangen door\b/i, '').replace(/\b(?:waar|waarop|er staan) nu\b.*$/i, '').replace(/\b(?:omzet\w*|wijzig\w*) van \d+ [^,.]*?woningen/gi, '').replace(/(\d[^()]*(?:woningen|appartementen|wooneenheden)[^()]*)\([^)]*\)/gi, '$1');
    const all = new RegExp(`(?:in totaal|totaal|maximaal|ten hoogste|maximum van|maximum aantal van)\\s+(?:circa |ongeveer |maximaal |ca\\.? )?(\\d+)\\s+${HOME}(?:\\s+en\\s+(\\d+)\\s+${HOME})?`, 'i').exec(s);
    if (all && +all[1] > 1) { found.push(+all[1] + +(all[2] ?? 0)); continue; }
    const cut = s.split(/\b(?:waarvan|waaronder|bestaande uit|verdeeld over|te weten)\b|:\s/i), part = new RegExp(`\\d+\\s+${HOME}`, 'i').test(cut[0]) ? cut[0] : s;
    const n = [...part.replace(/\b\d+ (?:tot|à|a|-|–) (?=\d+ )/g, '').matchAll(new RegExp(`(?<![\\d.,/-])(\\d+)\\s+${HOME}`, 'gi'))].reduce((k, m) => k + (+m[1] < 1500 ? +m[1] : 0), 0);
    if (n > 1) found.push(n);
  }
  // said most often, and else said first
  const times = (n: number) => found.filter((q) => q === n).length; return found.reduce((a, b) => (times(b) > times(a) ? b : a), found[0] ?? 0);
}

/** The records of a search as plans still to be read; those without anything to build are left out. */
export function planNotices(xml: string): Plan[] {
  const imro = new Map([...xml.matchAll(/<sru:record>([\s\S]*?)<\/sru:record>/g)].map(([, r]) => [/<dcterms:identifier[^>]*>([^<]*)</.exec(r)?.[1], /<overheidwetgeving:bekendmakingBetreffendePlan[^>]*>([^<]*)</.exec(r)?.[1]]));
  return notices(xml).flatMap((n): Plan[] => {
    const phase = phaseOf(n.title); if (!phase || (n.at && !inBounds(...n.at)) || (n.town !== 'Eindhoven' && !TOWNS.includes(n.town))) return [];
    return [{ id: n.id, town: n.town, date: n.date, phase, name: nameOf(n.title, n.town), imro: imro.get(n.id)?.replace(/-[a-z0-9]+$/i, ''), at: n.at, q: n.q, homes: 0, todo: true, unsaid: (phase === 'draft' && !/ontwerp/i.test(n.title)) || undefined }];
  });
}
export function readPlan(p: Plan, xml: string): Plan {
  const maps = [...xml.matchAll(/<informatieobjectRef>(\/join\/id\/regdata\/[^<\s]+)<\/informatieobjectRef>/g)].map((m) => m[1]);
  // the plan itself runs to hundreds of pages about everything; its first part says what it is for
  const text = noticeText(xml).slice(0, maps.length ? 60e3 : 200e3), to = [...xml.matchAll(/officielebekendmakingen\.nl\/(gmb-\d{4}-\d+)/g)].map((m) => m[1]).find((id) => id !== p.id);
  // shelter is not shown, whatever else a plan makes possible; a plan's own text names it in its general rules
  const shelter = (!maps.length && /asielzoek|vluchteling|statushouder|arbeidsmigrant/i.test(text)) || undefined;
  // a decision says of itself whether it is a draft or final; a notice about it says that the council has adopted the plan
  const kind = /proceduretype_(ontwerp|definitief)/.exec(xml)?.[1], done = kind ? kind === 'definitief' : /\b(?:heeft|hebben)\b[^.]{0,250}\b(?:vastgesteld|vast te stellen)|\bis vastgesteld(?: door|\. )|gewijzigd vastgesteld;/i.test(text.slice(0, 4000).replace(/\s+/g, ' '));
  const phase: Phase = p.unsaid ? (done ? 'adopted' : 'draft') : p.phase;
  return { ...p, phase, shelter, homes: homesNamed(text), maps: maps.length ? maps.slice(0, 14) : undefined, text: to, todo: undefined };
}

/** Rijksdriehoek to [lat, lon], within a metre (the usual polynomial approximation). */
export function fromRd(x: number, y: number): [number, number] {
  const p = (x - 155000) * 1e-5, q = (y - 463000) * 1e-5;
  const la = 3235.65389 * q - 32.58297 * p * p - 0.2475 * q * q - 0.84978 * p * p * q - 0.0655 * q ** 3 - 0.01709 * p * p * q * q - 0.00738 * p + 0.0053 * p ** 4 - 0.00039 * p * p * q ** 3 + 0.00033 * p ** 4 * q - 0.00012 * p * q;
  const lo = 5260.52916 * p + 105.94684 * p * q + 2.45656 * p * q * q - 0.81885 * p ** 3 + 0.05594 * p * q ** 3 - 0.05607 * p ** 3 * q + 0.01199 * q - 0.00256 * p ** 3 * q * q + 0.00128 * p * q ** 4 + 0.00022 * q * q - 0.00022 * p * p + 0.00026 * p ** 5;
  return [+(52.1551744 + la / 3600).toFixed(5), +(5.38720621 + lo / 3600).toFixed(5)];
}
export interface Area { at: [number, number]; size: number; title: string }
/** The middle and the size of what a map (GML, Rijksdriehoek) draws. */
export function areaOf(gml: string, title = ''): Area | undefined {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const m of gml.matchAll(/<gml:pos(?:List)?[^>]*>([^<]*)</g)) { const c = m[1].trim().split(/\s+/).map(Number); for (let i = 0; i + 1 < c.length; i += 2) { w = Math.min(w, c[i]); e = Math.max(e, c[i]); s = Math.min(s, c[i + 1]); n = Math.max(n, c[i + 1]); } }
  if (!(w > 7000 && e < 300000 && s > 289000 && n < 629000)) return;
  return { at: fromRd((w + e) / 2, (s + n) / 2), size: Math.hypot(e - w, n - s), title };
}
/** A plan refers to maps of its own site and of whole districts: the map with its name, or else where most small maps lie. */
export function spotOf(list: Area[], name: string): [number, number] | undefined {
  const n = plainName(name), own = list.filter((a) => n.length >= 5 && a.size < 1500 && plainName(a.title).includes(n)).sort((a, b) => b.size - a.size)[0]; if (own) return own.at;
  const small = list.filter((a) => a.size < 600), votes = (a: Area) => small.filter((b) => distM(...a.at, ...b.at) < 150).length;
  return small.sort((a, b) => votes(b) - votes(a) || b.size - a.size)[0]?.at;
}

/** Notices of one plan, oldest first. */
export function projects(list: Plan[]): Plan[][] {
  let all: Plan[][] = [];
  for (const p of list.filter((q) => !q.todo).sort((a, b) => a.date - b.date || a.id.localeCompare(b.id, 'en', { numeric: true }))) {
    const n = plainName(p.name), same = all.filter((l) => l.some((q) => q.town === p.town && ((p.imro && p.imro === q.imro) || (n.length >= 5 && plainName(q.name) === n) || (n.length >= 8 && !(p.imro && q.imro) && p.at && q.at && distM(...p.at, ...q.at) < 500 && plainName(q.name).length >= 8 && (n.includes(plainName(q.name)) || plainName(q.name).includes(n))) || q.text === p.id || p.text === q.id || (p.text && p.text === q.text))));
    if (same.length) all = [...all.filter((l) => !same.includes(l)), [...same.flat(), p].sort((a, b) => a.date - b.date)]; else all.push([p]);
  }
  return all;
}
/** What a plan comes down to: the last number of homes its notices give, and its most exact place. */
export function sumUp(l: Plan[]) {
  const said = l.filter((p) => p.homes && !p.maps), last = (said.length ? said : l.filter((p) => p.homes)).at(-1), at = l.filter((p) => p.at).reduce<Plan | undefined>((a, b) => (!a || b.q >= a.q ? b : a), undefined)?.at;
  return { homes: l.some((p) => p.shelter) ? 0 : last?.homes ?? 0, at, phase: l.at(-1)!.phase };
}

const STAGE: Record<Exclude<Phase, 'off'>, string> = { announced: 'Announced', draft: 'Draft plan', adopted: 'Plan adopted' };
const SAID: Record<Exclude<Phase, 'off'>, string> = {
  announced: 'The municipality has announced a plan to make these homes possible.', draft: 'The municipality has published a draft plan that makes these homes possible.',
  adopted: 'The municipality has adopted a plan that makes these homes possible. A permit is usually still needed.',
};
export function planMarks(list: Plan[], found: Record<string, [number, number] | null>, others: Known[], now = Date.now()): CityEvent[] {
  return projects(list.filter((p) => p.date > now - (DAYS + 1) * DAY && p.date < now + DAY)).flatMap((l): CityEvent[] => {
    const { homes, at: own, phase } = sumUp(l), at = own ?? l.map((p) => found[p.id]).find(Boolean); if (phase === 'off' || homes < LEAST || !at || !inBounds(...at)) return [];
    if (onMap({ spots: [at], homes }, others, homes >= 200 ? 300 : 200)) return [];
    const last = l.at(-1)!, page = l.filter((p) => !p.maps).at(-1) ?? last;
    return [{
      id: `${ID}:${l[0].id}`, kind: 'development', source: ID, basis: 'scheduled', title: `Planned: about ${homes} homes`, detail: SAID[phase], place: last.town.replace(/, .*/, ''), lat: at[0], lon: at[1], t: last.date,
      url: PAGE(page.id), severity: 0, expires: now + 3 * DAY, props: { plan: last.name || undefined, stage: STAGE[phase], homes },
    }];
  }).sort((a, b) => b.t - a.t);
}

interface State { since: Record<string, number>; list: Plan[]; /** by the text of the plan: where its maps say it is, or null when they do not */ found: Record<string, [number, number] | null> }
const KEY = 'plans-1', PAGE_SIZE = 100, TEXTS = 400;
export default defineAdapter({
  id: ID,
  intervalMs: 3 * 3600e3,
  staleAfterMs: 2 * DAY,
  async poll(ctx) {
    const st: State = ctx.cacheGet(KEY) ?? { since: {}, list: [], found: {} }, now = Date.now(), list = new Map(st.list.filter((p) => p.date > now - (DAYS + 1) * DAY).map((p) => [p.id, p]));
    const save = () => { st.list = [...list.values()]; ctx.cacheSet(KEY, st, 60 * DAY); };
    let busy = 0;
    /** One request at a time, and patience when overheid.nl says it is busy; undefined when it did not work out. */
    const get = async (url: string, maxBytes = 4e6) => {
      await rest(400, ctx.signal);
      try { return await ctx.text(url, { timeoutMs: 45e3, maxBytes }); }
      catch (e) { if (e instanceof HttpError && e.status === 429) { busy++; await rest(Math.min(e.retryAfterMs ?? 15e3, 60e3), ctx.signal); } return; }
    };
    for (const town of ['Eindhoven', ...TOWNS]) {
      const from = new Date(Math.max(now - DAYS * DAY, (st.since[town] ?? 0) - 5 * DAY)).toISOString().slice(0, 10);
      const q = `c.product-area==officielepublicaties and dt.type="ruimtelijk plan of omgevingsdocument" and dt.date>=${from} and dt.creator="${town}"`;
      for (let start = 1; start < 2000 && !ctx.signal.aborted; start += PAGE_SIZE) {
        const xml = await ctx.text(`${SRU}?query=${encodeURIComponent(q)}&maximumRecords=${PAGE_SIZE}&startRecord=${start}&recordSchema=gzd`, { timeoutMs: 45e3, maxBytes: 20e6 });
        if (!xml.includes('searchRetrieveResponse')) throw new Error('unexpected answer from overheid.nl');
        for (const p of planNotices(xml)) if (!list.has(p.id)) list.set(p.id, p);
        if ((xml.match(/<sru:record>/g)?.length ?? 0) < PAGE_SIZE) break;
        await rest(400, ctx.signal);
      }
      if (ctx.signal.aborted) return;
      st.since[town] = now;
    }
    save();
    const todo = [...list.values()].filter((p) => p.todo).sort((a, b) => b.date - a.date); let read = 0, failed = 0;
    for (const p of todo.slice(0, TEXTS)) {
      if (ctx.signal.aborted) return; if (busy >= 10 || failed >= 5) break;
      const xml = await get(DOC(p.id), 12e6); if (xml) { list.set(p.id, readPlan(p, xml)); read++; failed = 0; continue; }
      // a text that fails three times is given up, so that it is not fetched for ever
      failed++; const tries = (p.tries ?? 0) + 1; list.set(p.id, { ...p, tries, todo: tries < 3 || undefined });
    }
    save();
    // the plans without a place, by the maps of their own text
    for (const l of projects([...list.values()])) {
      const { homes, at } = sumUp(l), src = l.filter((p) => p.maps && !(p.id in st.found)).at(-1); if (homes < LEAST || at || !src || l.some((p) => st.found[p.id])) continue;
      const areas: Area[] = []; let missed = 0;
      for (const ref of src.maps!) {
        if (ctx.signal.aborted || busy >= 10) break;
        const html = await get(`https://identifier.overheid.nl${ref}`), gml = html && /href="(https:\/\/repository\.officiele-overheidspublicaties\.nl\/[^"]+\.gml)"/.exec(html)?.[1], map = gml && (await get(gml)); if (!map) { missed++; continue; }
        const a = areaOf(map, /<title>([^|<]*)/.exec(html)?.[1].trim()); if (a) areas.push(a);
      }
      if (ctx.signal.aborted) return; if (missed <= src.maps!.length / 4) { st.found[src.id] = spotOf(areas, src.name) ?? null; save(); }
    }
    if (todo.length > read) ctx.log(`${read} notices read, ${todo.length - read} to go`);
    const ev = planMarks([...list.values()], st.found, shown(ctx, ['eindhoven-vergunningen', 'gemeenteblad-bouwen', 'bag-bouwprojecten'])); tell(ID, ev); ctx.setEvents(ev);
  },
});
