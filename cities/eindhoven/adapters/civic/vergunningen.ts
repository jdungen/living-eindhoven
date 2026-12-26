import { defineAdapter, plain, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';
import { tell } from './_bouwplannen.ts';

/**
 * What is going to be built: applications for building and demolition permits from Gemeente Eindhoven's open data
 * (aangevraagde-vergunningen, public domain, refreshed daily). One application has a row for every address it covers
 * (151 for one apartment block), so rows are joined on the case number.
 * Only larger works are shown: new buildings, demolition, conversions and extensions of anything but a single home.
 * Dormers, room rental, splitting a home and the like are left out: they say more about a household than about the city.
 * The address and postcode are not even requested, and a description that seems to name a person is not repeated.
 * The dataset does not say whether a permit was granted or refused; the municipality leaves that out on purpose. Its field
 * "ddbeschikking" (decision date) is filled in for cases that have only just been opened, so it is not used.
 */
const ID = 'eindhoven-vergunningen', DAY = 86400e3, DAYS = 365;
const PAGE = 'https://data.eindhoven.nl/explore/dataset/aangevraagde-vergunningen/';
const EXPORT = 'https://data.eindhoven.nl/api/explore/v2.1/catalog/datasets/aangevraagde-vergunningen/exports/json';

export interface Row { zaaknummer?: string | null; omschrijving?: string | null; zaaksubproduct_oms?: string | null; status_oms?: string | null; ddindiening?: string | null; geo_point_2d?: { lat: number; lon: number } | null }
export type Work = 'New building' | 'Demolition' | 'Conversion' | 'Extension' | 'Large renovation';

const STATUS: Record<string, string> = {
  'Zaak gestart': 'Received', 'Intake afgerond': 'Received', 'Getoetst aan regelgeving': 'Checked against the rules',
  'Wachten op aanvullende stukken': 'Waiting for more documents', 'Beschikking vastgesteld': 'Decision made', 'Zaak afgerond': 'Closed',
};
const HOMES = /(\d+)\s*(?:[a-zé-]+\s+){0,2}?\w*(?:appartement|woning|studio|wooneenhe|zorgeenhe|woonunit)/gi;
/** How many homes a description adds up to: "8 grondgebonden woningen en 32 appartementen" is 40. */
export const homesOf = (text: string) => [...text.matchAll(HOMES)].reduce((n, m) => n + (+m[1] < 2000 ? +m[1] : 0), 0);
// about how somebody lives or lets, shelter for people who may need to stay unfound, or a change on paper only: left out whatever the size
const NEVER = /kamerverhuur|kamerbewoning|\bverhuur|huishoud|legalis|splits|mantelzorg|zonwer|reclame|logo\b|ivm sloop|^afsluiten|\bCOA\b|asiel|opvang|ingetrokken|in de tuin\b|gebruiksmogelijkhe|\bdak van\b|(?:bestemming|gebruik)\b.* van bedrijf naar /i;
// works on one home, its garden or its front, and small changes to any building
const SMALL = /dakkapel|kozijn|airco|draagmuur|dragende muur|doorbraak|deurspar|scheidingswand|vluchtweg|steiger|uithang|erfafscheiding|schutting|hekwerk|veranda|carport|garage|berging|schuur|tuinhuis|tuinkamer|bijgebouw|poolhouse|zwembad|dakopbouw|opbouw|aanbouw|dakterras|terras|balkon|zonnepane|schoorsteen|warmtepomp|toilet|wijnkelder|penthouse|onderdoorgang|laadinfra|scootmobiel|waterbuffer|houten ombouw|woonwagen|woonhuis|hoekwoning|bungalow|bovenwoning|\b(?:de|een|1|bestaande|eigen|mijn|vrijstaande|van) woning\b|gevelopening|gevelherstel|voordeur|raam|ramen|inrit|uitweg|trap\b/i;
const BUILDING = /gebouw|woning|appartement|studio|complex|\w*hal(?:len)?\b|school|kerk\b|hotel|paviljoen|kantoor|units\b|station\b|winkel|museum|theater|zorg|hoogbouw|toren|factory|terrein|fietsenstalling|opslag|bunker|enclosure|street\b|wooneenhe|huisvesting/i;
// anything that may point at a person or a front door: titles, "family", contact details, a postcode, a street with a number
const PERSON = /\b(?:dhr|mevr|mw|hr|fam|familie|de heer|mevrouw|erven|eigena(?:ar|ren|resse)|bewoner|namens|aanvrager|contactpersoon)\b|@|\b\d{4}\s?[A-Z]{2}\b|\b0\d{1,3}[- ]?\d{6,8}\b|(?:straat|laan|weg|plein|hof|dreef|pad|singel|kade|dijk)\s+(?:[A-Z]\w+\s+)?\d+/i;

/** What kind of larger work a description stands for, or undefined when it is a small or private one. */
export function workOf(text: string, addresses = 1): Work | undefined {
  const big = homesOf(text) >= 5 || addresses >= 20;
  if (NEVER.test(text) || (!big && SMALL.test(text))) return;
  const down = /\bslo(?:op|pen)\b|gesloopt|sloopvergunning/i.test(text) && !/gedeeltelijk|intern|asbest|vloer|\bpui(?:en)?\b|plafond/i.test(text);
  if (/transform|transformatie|ombouw|herbestem|herontwikkel|(?:wijzig|verander)\w* (?:van )?(?:de )?(?:bestaande )?(?:gebruiks|kantoor|winkel)?functie|naar (?:\d+ )?(?:appartement|woning|kantoor|school)/i.test(text)) return 'Conversion';
  if (/nieuwbouw|\b(?:bouw|bouwen|realiseren|realisatie|oprichten|oprichting)\b|plaatsen van .*(?:gebouw|hal|woningen)/i.test(text) && BUILDING.test(text)) return 'New building';
  if (down) return 'Demolition';
  if (/uitbreid|vergrot/i.test(text)) return 'Extension';
  return addresses >= 20 ? 'Large renovation' : undefined;
}

export function permits(rows: Row[], now = Date.now()): CityEvent[] {
  const cases = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.zaaknummer || !r.omschrijving || !r.geo_point_2d || !inBounds(r.geo_point_2d.lat, r.geo_point_2d.lon)) continue;
    const l = cases.get(r.zaaknummer); if (l) l.push(r); else cases.set(r.zaaknummer, [r]);
  }
  const out = new Map<string, CityEvent>();
  for (const [nr, l] of cases) {
    const text = plain(l[0].omschrijving, 160), t = ts(l[0].ddindiening), work = workOf(text, l.length);
    if (!work || !t || t > now + DAY || t < now - (DAYS + 1) * DAY) continue;
    const at = l[l.length >> 1].geo_point_2d!, homes = homesOf(text) || undefined, said = PERSON.test(text) ? undefined : text;
    // an owner may file the same work once per block or part: one mark for it, the newest
    const same = `${text.toLowerCase()}|${at.lat.toFixed(2)}|${at.lon.toFixed(2)}`, had = out.get(same); if (had && had.t >= t) continue;
    out.set(same, {
      id: `${ID}:${nr}`, kind: 'permit', source: ID, basis: 'scheduled', title: said ? `${work}: ${said.length > 110 ? said.slice(0, 107).trimEnd() + '...' : said}` : work,
      detail: 'A permit was applied for. The municipality does not publish whether it was granted.',
      lat: at.lat, lon: at.lon, t, url: PAGE, severity: 0, expires: now + 3 * DAY,
      props: { stage: STATUS[l[0].status_oms ?? ''] ?? undefined, homes, addresses: l.length > 1 ? l.length : undefined, heritage: /monument/i.test(l[0].zaaksubproduct_oms ?? '') ? 'Listed building' : undefined, case: nr },
    });
  }
  return [...out.values()].sort((a, b) => b.t - a.t);
}

export const exportUrl = (now = Date.now()) => `${EXPORT}?` + new URLSearchParams({
  select: 'zaaknummer,omschrijving,zaaksubproduct_oms,status_oms,ddindiening,geo_point_2d',
  where: `ddindiening>=date'${new Date(now - DAYS * DAY).toISOString().slice(0, 10)}' and startswith(zaakproduct_oms,'OV') and (zaaksubproduct_oms like 'Bouwactiviteit' or zaaksubproduct_oms like 'Sloop' or zaaksubproduct_oms like 'Slopen' or zaaksubproduct_oms like 'Buitenplanse' or zaaksubproduct_oms like 'Monumenten' or zaaksubproduct_oms is null)`,
});

export default defineAdapter({
  id: ID,
  intervalMs: 6 * 3600e3,
  staleAfterMs: 2 * DAY,
  async poll(ctx) {
    const rows = await ctx.json<Row[]>(exportUrl(), { timeoutMs: 60e3 });
    if (!Array.isArray(rows)) throw new Error('unexpected answer from data.eindhoven.nl');
    const list = permits(rows); tell(ID, list); ctx.setEvents(list);
  },
});
