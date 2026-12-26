import { defineAdapter, distM, HttpError, plain } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { tell } from './_bouwplannen.ts';
import { homesOf, workOf, type Work } from './vergunningen.ts';

/**
 * What is going to be built around Eindhoven: the notices about building permits that the other municipalities publish in
 * their Gemeenteblad, from the official publications search (SRU) of overheid.nl. Government publications carry no
 * copyright. Eindhoven itself comes from its own open data (vergunningen.ts), which has more of its applications.
 *
 * The same larger works are shown as there, and no single homes. A notice names an address and sometimes more, so nothing
 * of its text is shown: only the kind of work, the number of homes, the municipality and whether the permit was granted.
 * Neither the search nor its fields say what the notice is about: that is read from its title and summary, and from the
 * notice itself where those hold only an address (Best, Laarbeek, Boxtel) or do not say how the municipality decided.
 * An application and the decision on it are separate notices. They are joined on the case number, or else on the same kind
 * of work at the same place. Plans that were refused, withdrawn or not taken up are left out.
 */
const ID = 'gemeenteblad-bouwen', DAY = 86400e3, DAYS = 365, SRU = 'https://repository.overheid.nl/sru';
export const PAGE = (id: string) => `https://zoek.officielebekendmakingen.nl/${id}.html`;
export const DOC = (id: string) => `https://repository.overheid.nl/frbr/officielepublicaties/gmb/${id.split('-')[1]}/${id}/1/xml/${id}.xml`;
/** The municipalities on the map, without Eindhoven. */
export const TOWNS = ['Helmond', 'Oirschot', 'Veldhoven', 'Best', 'Son en Breugel', 'Nuenen, Gerwen en Nederwetten', 'Geldrop-Mierlo', 'Waalre', 'Valkenswaard', 'Laarbeek', 'Someren', 'Eersel', 'Heeze-Leende', 'Gemert-Bakel', 'Meierijstad', 'Asten', 'Bergeijk', 'Boxtel', 'Deurne', 'Cranendonck'];

export type Stage = 'applied' | 'draft' | 'granted' | 'decided' | 'not needed' | 'off' | 'skip';
export interface Notice { id: string; town: string; title: string; abstract: string; date: number; at?: [number, number]; q: number; acts: string[] }
export type Use = 'homes' | 'farm building' | 'business premises' | 'school' | 'hotel' | '';
export interface Plan { work: Work; use: Use; homes: number }
/** What is kept of a notice: no title, no text, no address. `todo` means that the notice itself still has to be read. */
export interface Kept { id: string; town: string; date: number; at: [number, number]; /** how exact the place is: 1 a street, 2 a point, 3 an address, 4 a plot */ q: number; stage: Stage; plan?: Plan; case?: string; todo?: boolean }

/** Where a notice is about, as [lat, lon] and how exact that is: a plot rather than an address, a point or a stretch of
 *  street, and never a whole town. Notices of one plan differ in this, and some carry a stray point beside the plot. */
function placeOf(r: string): { at?: [number, number]; q: number } {
  let best: { at?: [number, number]; q: number } = { q: 0 }; const streets = new Map<string, [number, number][]>();
  for (const [, g] of r.matchAll(/<overheidwetgeving:gebiedsmarkering[^>]*>([\s\S]*?)<\/overheidwetgeving:gebiedsmarkering>/g)) {
    if (/<overheidwetgeving:Woonplaats[ >]/.test(g)) continue;
    const geo = /<overheidwetgeving:locatie(?:punt|gebied)>([^<]*)</.exec(g)?.[1] ?? '', q = /LINESTRING/.test(geo) ? 1 : /POLYGON/.test(geo) ? 4 : /<overheidwetgeving:Adres[ >]/.test(g) ? 3 : 2;
    const n = (geo.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number), la: number[] = [], lo: number[] = [];
    // points come as "lat lon", outlines and lines as "lon lat": the latitude is the one near 51
    for (let i = 0; i + 1 < n.length; i += 2) { const flip = n[i] < 45; la.push(n[flip ? i + 1 : i]); lo.push(n[flip ? i : i + 1]); }
    if (q === 1) { const k = /<overheidwetgeving:geometrielabel>([^<]*)</.exec(g)?.[1] ?? ''; streets.set(k, [...(streets.get(k) ?? []), ...la.map((a, i): [number, number] => [a, lo[i]])]); }
    if (!la.length || q <= best.q) continue;
    const s = Math.min(...la), e = Math.max(...la), w = Math.min(...lo), o = Math.max(...lo);
    if (distM(s, w, e, o) < 3000) best = { at: [+((s + e) / 2).toFixed(5), +((w + o) / 2).toFixed(5)], q };
  }
  // two streets and nothing better: where they come closest; when the stretches drawn do not meet, the middle of the shortest
  if (best.q === 1 && streets.size > 1) {
    const [a, b] = [...streets.values()]; let d = Infinity;
    for (const p of a.slice(0, 500)) for (const q of b.slice(0, 500)) { const m = distM(...p, ...q); if (m < d) { d = m; best.at = [+((p[0] + q[0]) / 2).toFixed(5), +((p[1] + q[1]) / 2).toFixed(5)]; } }
    const long = (l: [number, number][]) => distM(...l[0], ...l.at(-1)!);
    if (d > 300) { const l = long(a) < long(b) ? a : b, m = l[l.length >> 1]; best.at = [+m[0].toFixed(5), +m[1].toFixed(5)]; }
  }
  return best;
}
export function notices(xml: string): Notice[] {
  return [...xml.matchAll(/<sru:record>([\s\S]*?)<\/sru:record>/g)].map(([, r]) => {
    const g = (t: string) => new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`).exec(r)?.[1] ?? '';
    return {
      id: g('dcterms:identifier'), town: plain(g('dcterms:creator'), 80), title: plain(g('dcterms:title'), 500), abstract: plain(g('dcterms:abstract'), 500),
      date: Date.parse(g('dcterms:available') || g('dcterms:date')), ...placeOf(r), acts: [...r.matchAll(/<overheidwetgeving:activiteit[^>]*>([^<]*)</g)].map((a) => a[1]),
    };
  }).filter((n) => /^gmb-\d{4}-\d+$/.test(n.id) && Number.isFinite(n.date));
}

/** What a notice announces, from its title. 'skip' is a notice that changes nothing: a longer decision period, a report. */
export function stageOf(title: string, town = ''): Stage {
  const t = title.toLowerCase();
  if (/op verzoek van publicerende|opschort|uitgesteld|melding/.test(t) || (/verleng|uitstel/.test(t) && /termijn|uitstel|beslis/.test(t))) return 'skip';
  if (/intrek|ingetrokken|gestopte|introk|weiger|afgewezen|afwijz|buiten behandeling|niet in behandeling|niet.ontvankelijk/.test(t)) return 'off';
  if (/geen (toestemming|omgevingsvergunning) nodig|vergunningsvrij/.test(t)) return 'not needed';
  if (/ontwerp(?!en)|^voornemen/.test(t)) return 'draft';
  if (/te verlenen/.test(t)) return 'granted';
  if (town === 'Meierijstad' && /^(?:gemeente meierijstad\W+)?omgevingsvergunning\W/.test(t)) return 'applied';
  if (/verleen|verlenen|verlening|toestemming voor|toegekend|^(?:omgevings)?vergunning\b/.test(t) && !/^aan(?:vraag|gevraag)/.test(t)) return 'granted';
  if (/aanvraag.*besluit(?! aanvraag)|^\W*(gemeente [\w\- ,.]+)?(kennisgeving |rectificatie |definitief )*besluit|besluit (op|aanvraag)|definitief besluit/.test(t)) return 'decided';
  return /aanvraag|aangevraagd|ontvangst|ontvangen|ingediend|ingekomen/.test(t) ? 'applied' : 'skip';
}

const PERMIT = '(?:omgevings?-?\\s?vergunning(?:en|saanvraag|aanvraag)?)';
/** Cuts a text where an address starts: a street called Zwembadweg says nothing about a swimming pool. */
function noAddress(s: string) {
  s = s.replace(/\s*[-–]?\s*\b(?:DSO|Zaak)\b.*$/, '');
  for (const m of s.matchAll(/(?:,\s*| aan (?:de |het )?| op (?:de |het )?| in | te | nabij | tussen )(?=[A-Z'’0-9])/g)) if (m.index > 8) return s.slice(0, m.index);
  return s.replace(/(?<=.{8}) (?:[A-Z][\w'’.-]+ )+\d+\s?[a-zA-Z]{0,2}$/, '');
}
const VERB = /^(?:kap|plaats|bouw|realis|sloop|slopen|verbouw|uitbreid|wijzig|aanleg|vervang|opricht|verwijder|nieuwbouw|herbouw|splits|renov|legalis|verleng|vergrot|gebruik|verduurz|dak|inrit|uitrit|starten|tijdelijk|tweede|vernieuw|mantelzorg|reclame|gevel|isol|intern|doorbraak|aanpass|afwijk|vestig|huisvest|omgevingsplan|transform|gewijzigd|omzet|herontwikkel|herbestem|ombouw)/i;
const PLACE = /^(?:nabij|ongenummerd|hoek|kavel|naast|tegenover|tussen|sectie|perceel|hoogte|achter|nummer|kadastraal)$/;
function onlyAddress(a: string) {
  const w = a.match(/[A-Za-zÀ-ÿ'’-]+/g); if (!w) return true;
  return !VERB.test(w[0]) && !w.some((x) => x.length >= 4 && /^[a-zà-ÿ]/.test(x) && !PLACE.test(x));
}
/** The work in the words of the title or summary; empty when those hold only an address. */
export function wordsOf(n: Pick<Notice, 'title' | 'abstract' | 'town'>): string {
  const a = n.abstract.trim(), t = n.title.trim();
  if (n.town === 'Meierijstad') { const p = t.split(/\s+[-–]\s+/), k = p.findIndex((x) => /omgevingsvergunning/i.test(x)); return k >= 0 && p.length > k + 2 ? p.slice(k + 1, -1).join(' - ') : ''; }
  if (a && !t.startsWith(a) && !/^Bekendmaking van|^(?:een )?(?:besluit|vergunningaanvraag|uitstel beslissing|ontheffing\w*|ontwerpbesluit|intrekking|weigering|\w+ ?\w*)\s*;/i.test(a)) {
    const b = n.town === 'Geldrop-Mierlo' ? a.replace(/^.*?\s-\s/, '') : a;
    if (!onlyAddress(b)) return noAddress(b);
  }
  const v = new RegExp(`\\bvoor (?!(?:een |de |het )?(?:${PERMIT}|ontheffing|vergunning))(.+)`, 'i').exec(t)?.[1];
  return v && !/^(?:besluit|aanvraag) /.test(v) ? noAddress(v) : '';
}

/** The text of a notice up to the part about objections and where to see the papers. */
export function noticeText(xml: string): string {
  return xml.replace(/<meta[ >][\s\S]*?<\/meta>|<metadata>[\s\S]*?<\/metadata>|<!--[\s\S]*?-->/g, '').replace(/<\/(?:al|li|p|titel|kop|entry)>/g, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&#xA0;|&#160;|&nbsp;/gi, ' ').replace(/&amp;/g, '&').replace(/[ \t\r\u00a0]+/g, ' ').replace(/\n\s*/g, '\n').trim();
}
const body = (t: string) => t.split(/\n(?:Bezwaar|Bent u het|Rechtsmiddelen|Inzage|Informatie|Besluit bekijken|Aanvraag bekijken)\b/)[0];
export function workIn(text: string): string {
  const o = body(text);
  for (const r of [/(?:Omschrijving|Projectomschrijving)\s*:\s*\n?\s*([^\n]+)/, /\nVoor:\s*([^\n]+)/, /vergunningaanvraag voor (?:het |de |een )?([^\n]+)/, /omschrijving:? ?["“”' ]*([^"“”\n]+?)["“”]?(?:\.|, met zaaknummer| en zaaknummer|$)/m, /(?:in|te) (?:Boxtel|Liempde|Esch)\s?: ([^\n]+)/, /inzake ([^\n]+)/]) {
    const m = r.exec(o)?.[1].trim(); if (m) return m;
  }
  return '';
}
export function caseIn(text: string, town = ''): string | undefined {
  // two municipalities print a bare number: 079452896105 and 55198-2026
  const own = town === 'Helmond' ? /\b0\d{11}\b/ : town === 'Gemert-Bakel' ? /\b\d{4,6}-20\d\d\b/ : undefined;
  return own?.exec(text)?.[0] ?? /\b(?:Z-?\d{4}-\d{6,}|ZOL-\d{4}-\d+|VHZ\d{4}-\d+|HZ-\d{4}-\d+|OW-\d{4}-\d+|Z\/\d+)/.exec(text)?.[0]
    ?? /(?:zaaknummer|registratienummer|kenmerk|onder nummer|zaaknr)[^\d\n]{0,48}\n?\s*(\d[\d-]{5,})/i.exec(text)?.[1];
}
/** How a decision turned out. Only for decisions: an application often explains what happens once a permit "is verleend". */
export function outcomeIn(text: string): Stage {
  const l = body(text).toLowerCase();
  if (/geweigerd|te weigeren|weigert|weigering|buiten behandeling|afgebroken|ingetrokken/.test(l)) return 'off';
  if (/niet vergunning|geen vergunning nodig|vergunnings?vrij/.test(l)) return 'not needed';
  return /verleend|verlenen|verleent/.test(l) ? 'granted' : 'decided';
}

export const NUM: Record<string, number> = { twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10 };
/** The number of homes there will be: not those that make way, and not the buildings they are in. */
export function homesIn(text: string): number {
  const pair = /\b(?:(twee|drie|vier|2|3|4) )?(?:twee|2)[- ]?onder[- ]?(?:een|één|1)[- ]?kap/i.exec(text);
  if (pair) return 2 * (NUM[pair[1]?.toLowerCase()] ?? +(pair[1] ?? 1));
  if (/\belk\b/i.test(text)) return 0;
  const all = /in totaal (\d+) \S*(?:woning|appartement|eenhe)/i.exec(text); if (all) return +all[1];
  text = text.replace(/\((\w+)\)(?=\w)/g, '$1').replace(/beneden-? ?\/ ?(?=boven)/gi, '').replace(/\S+ (?:woon|bouw)?lagen\b/gi, '');
  const to = /\b(?:transform|verbouw|ombouw|omzet|wijzig)[^]*\b(?:naar|tot)\b([^]*)$/i.exec(text)?.[1] ?? text;
  return homesOf(to.replace(/\b(?:na sloop|ter vervanging|i\.?p\.?v\.?|in plaats van)\b.*$/i, '').replace(/\b(twee|drie|vier|vijf|zes|zeven|acht|negen|tien)\b/gi, (w) => String(NUM[w.toLowerCase()])).replace(/\S*gebouw(?:en)?\b/gi, 'pand'));
}

// housing for workers from abroad is left out like other shelter; the rest is no building, or a small part of one
const NEVER = /arbeidsmigrant|seizoen(?:s)?arbeid|onzelfstandig|huisvestingsvergunning|hogere waarde/i;
const NO_PLAN = /faunatoren|speeltoren|koeltoren|bouwkeet|(?:verdeel|regel)\w*station|trafo|transformator|middenspanning|parkeergelegenheid|fietsenstalling|overkapping|zolder|werkterrein|stellingen|techniekruimte|woonunits|(?:t\.?b\.?v\.?|tijdens de) (?:de )?(?:renovatie|verbouwing)|energie-?opslag|batterij|karschop|veldschu|onderbouw|maaiveld|verdieping|dakophoging|recreatiewoning|zorgwoning$|van appartementen$|\bdaken\b|hoeveelheid|wijze van|pilates|tijdelijke unit\b|groenstrook|bestaand gebouw|^(?:het )?(?:plaatsen|realiseren|maken|aanbrengen) van \S* ?(?:nieuwe )?entresol|^(?:het )?bouwen (?:van )?(?:een )?entresol|^wijzigen woning/i;
const FARM = /\bstal(?:len)?\b|\w+stal(?:len)?\b|varken|pluimvee|kippen|veehouder|agrarisch|melkvee|landbouw|sleufsilo|\bkas(?:sen)?\b/i;
const BUSINESS = /bedrijf|loods|\w*hal(?:len)?\b|magazijn|kantoor|distributie|fabriek|winkel|supermarkt|werkplaats|showroom|industrie|laborator|opslag|cleanroom|commerci/i;
const HOME = /woning|appartement|wo(?:on|ning)(?:gebouw|complex|vorm|zorg|-zorg|eenhe|functie|bouw)|wonen\b|woonzorg|studio'?s/i;
const MANY = /(?:woningen|appartementen|studio'?s|wooneenheden|woonfuncties)\b|woongebouw|woningbouw|wooncomplex|appartementen ?complex|woonvorm|woon-?zorg/i;
const LARGE = /bedrijf|loods|\w*hal(?:len)?\b|kantoor|winkel|school|magazijn|stal(?:len)?\b|silo|praktijk|hotel|opslag|station\b|woongebouw|accomm?odatie|centrale|fabriek|industrie/i;

/** The larger work a description stands for, or undefined when it is small, one home, or no building at all. */
export function planOf(text: string): Plan | undefined {
  const homes = homesIn(text); if (NEVER.test(text) || ((homes < 5 || /^wijzigen woning/i.test(text)) && NO_PLAN.test(text)) || /woonunits|renovatie van \d/i.test(text)) return;
  // words these municipalities use that the rules for Eindhoven do not know, and a driveway that comes with the work
  const said = text.replace(/\b(?:en|,) (?:het )?(?:aanleg\w*|maken)(?: van)?(?: een| nieuwe)? (?:inrit|uitweg)\S*/gi, '').replace(/herbouw/gi, 'bouw').replace(/\S*loods(?:en)?\b/gi, 'hal')
    .replace(/bedrijfs(?:pand(?:en)?|ruimten?|ruimtes)\b/gi, 'bedrijfsgebouw').replace(/(?:\w+stal(?:len)?|\bstal(?:len)?)\b/gi, 'bedrijfsgebouw').replace(/tot (?=hal\b)/i, 'als ');
  const work = workOf(said); if (!work) return;
  const home = homes > 0 || HOME.test(text), many = homes >= 2 || (!homes && MANY.test(text.replace(/^[^]*\b(?:naar|tot)\b/i, '')));
  // one home, new or in another building, is somebody's own; so is "the main building" of a plot
  if (home && !many && work !== 'Demolition') return;
  if (work === 'Extension' && !LARGE.test(text)) return;
  if (work === 'Demolition' && home && homes < 2) return;
  const use: Use = /vakantie|rijhal(?!.*stal)(?<!stal.*)/i.test(text) ? '' : home && many ? 'homes' : /\b(?:basis|hoge)?school(?:gebouw(?:en)?)?\b|onderwijs/i.test(text) ? 'school' : /hotel/i.test(text) ? 'hotel' : FARM.test(text) && work !== 'Conversion' ? 'farm building' : BUSINESS.test(text) && work !== 'Conversion' ? 'business premises' : '';
  return { work, use, homes: use === 'homes' && homes >= 2 ? homes : 0 };
}

const TRIVIAL = new Set(['kappen', 'uitweg en inrit', 'reclame']);
/** What to keep of a notice from the search, if anything. */
export function keep(n: Notice): Kept | undefined {
  const stage = stageOf(n.title, n.town);
  if (stage === 'skip' || !n.at || !inBounds(...n.at) || !TOWNS.includes(n.town) || (n.town === 'Meierijstad' && !/omgevingsvergunning/i.test(n.title))) return;
  if (n.acts.length && n.acts.every((a) => TRIVIAL.has(a))) return;
  const words = wordsOf(n), plan = words ? planOf(words) : undefined;
  return !words || plan ? { id: n.id, town: n.town, date: n.date, at: n.at, q: n.q, stage, plan, todo: true } : undefined;
}
/** Fills in what only the notice itself says; undefined when it turns out to be a small work. */
export function readNotice(k: Kept, xml: string): Kept | undefined {
  const t = noticeText(xml), plan = k.plan ?? planOf(workIn(t)); if (!plan) return;
  const said = body(t).toLowerCase(), stage = k.stage === 'decided' || k.stage === 'granted' ? outcomeIn(t) : k.stage === 'applied' && /buiten behandeling (?:is |wordt |te )?(?:ge)?la|buiten behandeling (?:is )?gesteld/.test(said) ? 'off' : k.stage;
  return { ...k, plan, case: caseIn(t, k.town), stage: k.stage === 'granted' && stage === 'decided' ? 'granted' : stage, todo: undefined };
}

const STAGE: Partial<Record<Stage, string>> = { applied: 'Applied for', draft: 'Draft decision', granted: 'Granted', decided: 'Decision made', 'not needed': 'No permit needed' };
const SAID: Partial<Record<Stage, string>> = { granted: 'The municipality granted a permit for this.', decided: 'The municipality has decided on this permit; its notice says how.', 'not needed': 'The municipality says that this needs no permit.', draft: 'The municipality has published a draft decision on this permit.' };
/** These towns give an application and its decision different numbers, or often none. */
const LOOSE = new Set(['Boxtel', 'Asten', 'Meierijstad', 'Someren']);
/** Whether two notices are about one plan: the same case, or the same work at the same place. */
function together(a: Kept, b: Kept): boolean {
  if (a.town !== b.town) return false;
  if (a.case && a.case === b.case) return true;
  const p = a.plan!, q = b.plan!; if (p.work !== q.work || p.use !== q.use || (p.homes !== q.homes && p.homes && q.homes)) return false;
  const d = distM(...a.at, ...b.at), street = a.q === 1 || b.q === 1;
  // a school, a hotel or so many homes is seldom there twice, whatever the number of the case (a technical part has its own)
  if ((p.homes >= 4 && p.homes === q.homes) || p.use === 'hotel' || p.use === 'school') return d < (street && p.homes >= 50 ? 3000 : 150);
  // the technical part of a work has a number of its own as well, at the same spot
  return d < (!a.case || !b.case || LOOSE.has(a.town) ? 60 : 10);
}
const ORDER: Stage[] = ['applied', 'draft', 'not needed', 'decided', 'granted'];
/** How a plan stands after its notices, oldest first: as far as any of its cases got, or 'off' when all of them ended.
 *  A later application, for another part of the work, does not undo a permit. */
export function standOf(l: Kept[]): Stage {
  const by = new Map<string, Stage>();
  for (const k of l) {
    const key = k.case ?? '', open = [...by].filter(([, s]) => s === 'applied' || s === 'draft');
    // a decision under a number not seen before belongs to the one application still open
    if (!by.has(key) && k.stage !== 'applied' && open.length === 1) by.delete(open[0][0]);
    const had = by.get(key); if (k.stage === 'applied' && had && had !== 'off') continue;
    by.set(key, k.stage);
  }
  return [...by.values()].filter((s) => s !== 'off').sort((a, b) => ORDER.indexOf(b) - ORDER.indexOf(a))[0] ?? 'off';
}
/** One mark for each plan: its notices joined, at the most exact place any of them gives. */
export function plans(list: Kept[], now = Date.now()): CityEvent[] {
  let all: Kept[][] = [];
  for (const k of list.filter((q) => q.plan && !q.todo && q.date > now - (DAYS + 1) * DAY && q.date < now + DAY).sort((a, b) => a.date - b.date || a.id.localeCompare(b.id, 'en', { numeric: true }))) {
    // a notice can tie two plans together that looked apart until then
    const same = all.filter((l) => l.some((q) => together(q, k)));
    if (same.length) all = [...all.filter((l) => !same.includes(l)), [...same.flat(), k].sort((a, b) => a.date - b.date)]; else all.push([k]);
  }
  return all.flatMap((l): CityEvent[] => {
    const stage = standOf(l), said = STAGE[stage]; if (!said) return [];
    const k = l.filter((q) => q.stage === stage).at(-1) ?? l.at(-1)!, at = l.reduce((a, b) => (b.q >= a.q ? b : a)).at, big = l.reduce((a, b) => (b.plan!.homes > a.plan!.homes ? b : a), k), { work, use } = big.plan!;
    // the decision has the last word on the number, unless it is so much lower that it covers only a part
    const homes = k.plan!.homes >= big.plan!.homes * 0.8 ? k.plan!.homes : big.plan!.homes;
    return [{
      id: `${ID}:${l[0].id}`, kind: 'permit', source: ID, basis: 'scheduled', title: use ? `${work}: ${homes ? `${homes} homes` : use}` : work,
      detail: SAID[stage] ?? 'A permit was applied for.', place: k.town.replace(/, .*/, ''), lat: at[0], lon: at[1], t: k.date, url: PAGE(k.id), severity: 0, expires: now + 3 * DAY,
      props: { stage: said, homes: homes || undefined },
    }];
  }).sort((a, b) => b.t - a.t);
}

interface State { since: Record<string, number>; list: Kept[] }
const KEY = 'plans-1', PAGE_SIZE = 100, TEXTS = 600;
export const rest = (ms: number, s: AbortSignal) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); s.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
export default defineAdapter({
  id: ID,
  intervalMs: 3 * 3600e3,
  staleAfterMs: 2 * DAY,
  async poll(ctx) {
    const st: State = ctx.cacheGet(KEY) ?? { since: {}, list: [] }, now = Date.now(), known = new Map(st.list.filter((k) => k.date > now - (DAYS + 1) * DAY).map((k) => [k.id, k]));
    const save = () => { st.list = [...known.values()]; ctx.cacheSet(KEY, st, 60 * DAY); };
    const gone = new Set<string>(ctx.cacheGet<string[]>('small') ?? []);
    // a year the first time, after that the last days again: notices can be added a little late
    for (const town of TOWNS) {
      const from = new Date(Math.max(now - DAYS * DAY, (st.since[town] ?? 0) - 5 * DAY)).toISOString().slice(0, 10);
      const q = `c.product-area==officielepublicaties and dt.type="omgevingsvergunning" and dt.date>=${from} and dt.creator="${town}"`;
      for (let start = 1; start < 6000 && !ctx.signal.aborted; start += PAGE_SIZE) {
        const xml = await ctx.text(`${SRU}?query=${encodeURIComponent(q)}&maximumRecords=${PAGE_SIZE}&startRecord=${start}&recordSchema=gzd`, { timeoutMs: 45e3, maxBytes: 20e6 });
        if (!xml.includes('searchRetrieveResponse')) throw new Error('unexpected answer from overheid.nl');
        for (const n of notices(xml)) if (!known.has(n.id) && !gone.has(n.id)) { const k = keep(n); if (k) known.set(k.id, k); }
        if ((xml.match(/<sru:record>/g)?.length ?? 0) < PAGE_SIZE) break;
        await rest(400, ctx.signal);
      }
      if (ctx.signal.aborted) return;
      st.since[town] = now; save();
    }
    // the notices themselves, newest first; a full year is spread over a few rounds
    const todo = [...known.values()].filter((k) => k.todo).sort((a, b) => b.date - a.date); let failed = 0, read = 0, busy = 0;
    for (const k of todo.slice(0, TEXTS)) {
      if (ctx.signal.aborted) return;
      try { const r = readNotice(k, await ctx.text(DOC(k.id), { timeoutMs: 30e3, maxBytes: 2e6 })); if (r) known.set(k.id, r); else { known.delete(k.id); gone.add(k.id); } read++; failed = 0; }
      catch (e) {
        // overheid.nl answers 429 above about three requests a second: wait, and leave the rest for the next round if it stays busy
        const full = e instanceof HttpError && e.status === 429; if (full) busy++;
        if (++failed >= 5 || busy >= 10) { ctx.log(`notices: ${(e as Error).message}`); break; }
        if (full) await rest(Math.min(e.retryAfterMs ?? 15e3, 60e3), ctx.signal);
      }
      await rest(400, ctx.signal);
    }
    save(); ctx.cacheSet('small', [...gone].slice(-5000), 60 * DAY);
    if (todo.length > read) ctx.log(`${read} notices read, ${todo.length - read} to go`);
    const list = plans([...known.values()], now); tell(ID, list); ctx.setEvents(list);
  },
});
