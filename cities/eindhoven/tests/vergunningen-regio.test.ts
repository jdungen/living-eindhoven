import { describe, expect, it } from 'vitest';
import nl from '../static/lang/nl.json' with { type: 'json' };
import { translator, type Words } from '../../../web/src/ui/lang.ts';
import { caseIn, homesIn, keep, noticeText, notices, outcomeIn, planOf, plans, readNotice, stageOf, wordsOf, workIn, type Kept } from '../adapters/civic/vergunningen-regio.ts';

const now = Date.parse('2026-12-26T12:00:00Z'), DAY = 864e5;
const marking = (kind: string, inner: string) => `<overheidwetgeving:gebiedsmarkering scheme="OVERHEIDop.locatietype"><overheidwetgeving:${kind}>${inner}</overheidwetgeving:${kind}></overheidwetgeving:gebiedsmarkering>`;
const point = marking('Adres', '<overheidwetgeving:geometrie>POINT(170000 385000)</overheidwetgeving:geometrie><overheidwetgeving:locatiepunt>51.48 5.65</overheidwetgeving:locatiepunt><overheidwetgeving:locatiegebied>51.48,5.65</overheidwetgeving:locatiegebied>');
// the fields of a record as overheid.nl gives them (26-12-2026), with invented contents
const record = (title: string, o: { id?: string; town?: string; abstract?: string; act?: string; at?: string } = {}) =>
  `<sru:record><sru:recordData><gzd:gzd><dcterms:identifier>${o.id ?? 'gmb-2026-1'}</dcterms:identifier><dcterms:title>${title}</dcterms:title><dcterms:creator scheme="OVERHEID.Gemeente">${o.town ?? 'Helmond'}</dcterms:creator><dcterms:available>2026-06-18</dcterms:available>${o.abstract ? `<dcterms:abstract>${o.abstract}</dcterms:abstract>` : ''}<overheidwetgeving:activiteit scheme="OVERHEIDop.ActiviteitOmgevingsvergunning">${o.act ?? 'bouwen'}</overheidwetgeving:activiteit>${o.at ?? point}</gzd:gzd></sru:recordData></sru:record>`;
const one = (...a: Parameters<typeof record>) => notices(record(...a))[0];
const LAARBEEK = (first: string, work: string) => `<gemeenteblad><kop><titel>Gemeente Laarbeek, aanvraag omgevingsvergunning, Voorbeeldstraat 1 te Lieshout</titel></kop><al>${first}</al><al>Locatie: Voorbeeldstraat 1 te Lieshout</al><al>Voor: ${work}</al><al>Aan deze procedure is het zaaknummer ZOL-2026-001234 gekoppeld.</al><al><nadruk type="vet">Bezwaar</nadruk></al><al>Als een vergunning is geweigerd kunt u bezwaar maken.</al></gemeenteblad>`;

describe('building permits in the Gemeenteblad', () => {
  it('reads a record, with a point, an outline or no place', () => {
    expect(one('Aanvraag vergunning voor het oprichten van 48 appartementen aan Voorbeeldstraat 1 te Helmond')).toMatchObject({ id: 'gmb-2026-1', town: 'Helmond', at: [51.48, 5.65], acts: ['bouwen'], date: Date.parse('2026-06-18') });
    expect(one('x', { at: marking('Vlak', '<overheidwetgeving:locatiegebied>POLYGON((5.30 51.50,5.302 51.50,5.302 51.502,5.30 51.50))</overheidwetgeving:locatiegebied>') }).at).toEqual([51.501, 5.301]);
    expect(one('x', { at: marking('Woonplaats', '<overheidwetgeving:locatiegebied>POLYGON((5.30 51.50,5.302 51.50,5.302 51.502,5.30 51.50))</overheidwetgeving:locatiegebied>') }).at).toBeUndefined();
    const plot = marking('Vlak', '<overheidwetgeving:locatiegebied>POLYGON((5.30 51.50,5.302 51.50,5.302 51.502,5.30 51.50))</overheidwetgeving:locatiegebied>');
    expect(one('x', { at: point + plot })).toMatchObject({ at: [51.501, 5.301], q: 4 });
  });

  it('puts a plan on two streets where these come closest', () => {
    const street = (name: string, pts: string) => marking('Weg', `<overheidwetgeving:locatiegebied>LINESTRING(${pts})</overheidwetgeving:locatiegebied><overheidwetgeving:geometrielabel>${name}, Helmond</overheidwetgeving:geometrielabel>`);
    expect(one('x', { at: street('A', '5.72 51.47,5.71 51.47') + street('A', '5.68 51.476,5.67 51.476') + street('B', '5.68 51.476,5.68 51.48') })).toMatchObject({ at: [51.476, 5.68], q: 1 });
    expect(one('x', { at: street('A', '5.73 51.47,5.71 51.47') + street('B', '5.68 51.476,5.68 51.477,5.68 51.478') }).at).toEqual([51.477, 5.68]);
  });

  it('tells from the title where a permit stands', () => {
    for (const [t, s, town] of [
      ['Aanvraag vergunning voor het wijzigen van de gevel', 'applied'], ['Toestemming voor het vergroten van een woning', 'granted'], ['Vergunning voor het bouwen van een woning', 'granted'], ['Besluit op een aanvraag voor een omgevingsvergunning, X 1', 'decided'],
      ['Ingediende aanvraag omgevingsvergunning X 1', 'applied'], ['Kennisgeving verlenging beslistermijn voor de nieuwbouw', 'skip'], ['Vergunning geweigerd voor de transformatie', 'off'], ['Ingetrokken vergunning voor het uitbreiden', 'off'], ['Melding uitwegen X 1', 'skip'],
      ['Voornemen vergunning voor bouwen van 6 woningen', 'draft'], ['Gemeente Meierijstad - omgevingsvergunning - bouwen van een loods - X 1', 'applied', 'Meierijstad'], ['Gemeente Meierijstad - te verlenen - omgevingsvergunning - bouwen - X 1', 'granted', 'Meierijstad'],
    ] as const) expect(stageOf(t, town), t).toBe(s);
  });

  it('finds the words about the work, and not the address', () => {
    expect(wordsOf(one('Aanvraag vergunning voor het oprichten van een bedrijfshal aan Zwembadweg 1 te Helmond'))).toBe('het oprichten van een bedrijfshal');
    expect(wordsOf(one('Gemeente Meierijstad - omgevingsvergunning - bouwen van een loods - X 1', { town: 'Meierijstad' }))).toBe('bouwen van een loods');
    expect(wordsOf(one('Ontvangen aanvraag voor een omgevingsvergunning, Voorbeeldstraat 1 in Best', { town: 'Best', abstract: 'Voorbeeldstraat 1 in Best' }))).toBe('');
    expect(wordsOf(one('Ingediende aanvraag omgevingsvergunning X 1', { town: 'Veldhoven', abstract: 'bouwen van 88 appartementen' }))).toBe('bouwen van 88 appartementen');
    expect(wordsOf(one('Aanvraag omgevingsvergunning X 1', { town: 'Someren', abstract: 'Oprichten bedrijfshal en kantoor Schoolstraat 17' }))).toBe('Oprichten bedrijfshal en kantoor');
  });

  it('counts the homes there will be', () => {
    for (const [t, n] of [['het bouwen van 53 woningen na sloop van 29 woningen', 53], ['het transformeren van twee woningen tot 9 appartementen', 9], ['3 appartementengebouwen met in totaal 47 appartementen', 47], ['bouwen van een 2 onder 1 kapwoning', 2], ['het bouwen van twee twee-onder-één-kapwoningen', 4], ['bouwen van 4 woningen en 16 appartementen', 20], ['3 groepswoningen, in totaal 25 wooneenheden', 25], ['20 appartementen en 20 beneden-/bovenwoningen', 40], ['oprichten van 70 (zorg)appartementen', 70], ['bouwblok met drie woonlagen met koopappartementen', 0], ['bouwen van een loods', 0]] as const) expect(homesIn(t), t).toBe(n);
  });

  it('keeps larger works, and leaves out one home, small works and how people live', () => {
    expect(planOf('het oprichten van 48 appartementen')).toEqual({ work: 'New building', use: 'homes', homes: 48 });
    expect(planOf('herbouwen van een kippenstal')).toEqual({ work: 'New building', use: 'farm building', homes: 0 });
    expect(planOf('bouwen van een bedrijfsruimte en het aanleggen van een inrit')).toEqual({ work: 'New building', use: 'business premises', homes: 0 });
    expect(planOf('het herbestemmen van het kasteel tot hotel met wellness')).toEqual({ work: 'Conversion', use: 'hotel', homes: 0 });
    expect(planOf('het bouwen van een nieuw schoolgebouw')?.use).toBe('school');
    for (const t of ['het bouwen van een vrijstaande woning', 'het bouwen entresolvloeren', 'oprichten agrarische bedrijfswoning', 'het ombouwen van kantoor naar woning', 'plaatsen van een dakkapel', 'het uitbreiden van het hoofdgebouw', 'bouwen van een faunatoren', 'het bouwen van een transportverdeelstation',
      'oprichten gebouw tbv huisvesten arbeidsmigranten', 'plaatsen van 10 tijdelijke woonunits tijdens de renovatie van 53 woningen', 'uitbreiden van de zolder', 'huisvestingsvergunning nieuwbouwproject', 'realiseren woning in bestaande kantoorruimte van bedrijfshal', 'wijzigen van de functie voor een pilatesstudio']) expect(planOf(t), t).toBeUndefined();
  });

  it('keeps no title, text or address, and nothing off the map or without building in it', () => {
    const k = keep(one('Aanvraag vergunning voor het oprichten van 48 appartementen aan Voorbeeldstraat 1 te Helmond'))!;
    expect(JSON.stringify(k)).not.toMatch(/Voorbeeldstraat|oprichten/);
    expect(k).toMatchObject({ stage: 'applied', todo: true });
    expect(keep(one('Aanvraag vergunning voor het plaatsen van een dakkapel aan X 1'))).toBeUndefined();
    expect(keep(one('Aanvraag vergunning X 1', { act: 'kappen' }))).toBeUndefined();
    expect(keep(one('Aanvraag vergunning voor het oprichten van 48 appartementen', { town: 'Eindhoven' }))).toBeUndefined();
    expect(keep(one('Aanvraag vergunning voor het oprichten van 48 appartementen', { at: '' }))).toBeUndefined();
  });

  it('reads the notice for the work, the case and the decision', () => {
    const k: Kept = { id: 'gmb-2026-2', town: 'Laarbeek', date: now, at: [51.5, 5.6], q: 4, stage: 'applied', todo: true };
    expect(readNotice(k, LAARBEEK('Het college heeft de volgende aanvraag ontvangen:', 'het bouwen van 12 appartementen'))).toMatchObject({ stage: 'applied', case: 'ZOL-2026-001234', plan: { homes: 12 }, todo: undefined });
    expect(readNotice(k, LAARBEEK('Een aanvraag om een omgevingsvergunning die buiten behandeling is gelaten:', 'het bouwen van 12 appartementen'))?.stage).toBe('off');
    expect(readNotice({ ...k, stage: 'decided' }, LAARBEEK('Het college maakt bekend dat het een omgevingsvergunning verleent.', 'het bouwen van 12 appartementen'))?.stage).toBe('granted');
    expect(readNotice({ ...k, stage: 'granted' }, LAARBEEK('Het college maakt de weigering van een omgevingsvergunning bekend.', 'het bouwen van 12 appartementen'))?.stage).toBe('off');
    expect(readNotice(k, LAARBEEK('Het college heeft de volgende aanvraag ontvangen:', 'het plaatsen van een dakkapel'))).toBeUndefined();
    expect(workIn(noticeText('<al>x</al><al>Op 2 juli 2026 ontving de gemeente Best een vergunningaanvraag voor bouwen van 15 woningen.</al>'))).toBe('bouwen van 15 woningen.');
    expect(workIn(noticeText('<al>Aangevraagd op 26-10-2026:</al><li><li.nr>•</li.nr><al>Voorbeeldstraat 1 in Liempde: het uitbreiden van ligboxenstal</al></li>'))).toBe('het uitbreiden van ligboxenstal');
    expect(caseIn('Dossiernummer:\nZ2026-00001234')).toBe('Z2026-00001234'); expect(caseIn('Zaaknummer 079452896105', 'Helmond')).toBe('079452896105'); expect(caseIn('zaak 55198-2026', 'Gemert-Bakel')).toBe('55198-2026'); expect(outcomeIn('Registratienummer 1234567\nVerleend en verzonden op 07-05-2026')).toBe('granted');
  });

  it('makes one mark of an application and its decision, and none of a plan that is off', () => {
    const k = (id: number, o: Partial<Kept> = {}): Kept => ({ id: `gmb-2026-${id}`, town: 'Helmond', date: now - (100 - id) * DAY, at: [51.48, 5.65], q: 3, stage: 'applied', plan: { work: 'New building', use: 'homes', homes: 48 }, case: `Z${id}`, ...o });
    const ev = plans([k(2, { stage: 'granted', at: [51.4805, 5.65] }), k(1)], now);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: 'gemeenteblad-bouwen:gmb-2026-1', kind: 'permit', title: 'New building: 48 homes', place: 'Helmond', url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-2.html', props: { stage: 'Granted', homes: 48 } });
    expect(plans([k(1), k(2, { stage: 'off', case: 'Z1', plan: { work: 'New building', use: '', homes: 0 } })], now)).toEqual([]);
    expect(plans([k(1), k(2, { at: [51.49, 5.65] }), k(3, { town: 'Laarbeek' }), k(4, { todo: true, at: [51.5, 5.6] }), k(5, { date: now - 400 * DAY, at: [51.4, 5.6] })], now)).toHaveLength(3);
  });

  it('joins by case or by place, and keeps apart what only looks alike', () => {
    const k = (id: number, o: Partial<Kept> = {}): Kept => ({ id: `gmb-2026-${id}`, town: 'Helmond', date: now - (100 - id) * DAY, at: [51.48, 5.65], q: 3, stage: 'applied', plan: { work: 'New building', use: 'business premises', homes: 0 }, case: `Z${id}`, ...o });
    const homes = (n: number) => ({ work: 'New building' as const, use: 'homes' as const, homes: n });
    expect(plans([k(1), k(2, { at: [51.4803, 5.65] })], now)).toHaveLength(2);
    expect(plans([k(1), k(2)], now)).toHaveLength(1);
    expect(plans([k(1, { plan: homes(67) }), k(2, { case: 'Z1', plan: homes(65), stage: 'granted' })], now)).toMatchObject([{ title: 'New building: 65 homes' }]);
    // the decision gives only a street, far away: the plan stays at the address
    expect(plans([k(1), k(2, { case: 'Z1', stage: 'granted', q: 1, at: [51.5, 5.65] })], now)).toMatchObject([{ lat: 51.48, props: { stage: 'Granted' } }]);
    // the technical part of the same building, and a decision on one part of it
    expect(plans([k(1, { plan: homes(48), stage: 'granted' }), k(2, { plan: homes(48) })], now)).toMatchObject([{ props: { stage: 'Granted' } }]);
    expect(plans([k(1, { plan: homes(26) }), k(2, { case: 'Z1', plan: homes(18), stage: 'granted' })], now)).toMatchObject([{ title: 'New building: 26 homes' }]);
    expect(plans([k(1, { plan: homes(48) }), k(2, { plan: homes(48) }), k(3, { case: 'Z2', plan: homes(48), stage: 'off' })], now)).toMatchObject([{ props: { stage: 'Applied for' } }]);
    expect(plans([k(1, { town: 'Someren', case: undefined }), k(2, { town: 'Someren', stage: 'off' })], now)).toEqual([]);
  });

  it('is said in Dutch too', () => {
    const NL = translator(nl as unknown as Words);
    expect(NL('New building: 48 homes')).toBe('Nieuwbouw: 48 woningen'); expect(NL('Conversion: homes')).toBe('Verbouwing: woningen'); expect(NL('New building: farm building')).toBe('Nieuwbouw: agrarisch gebouw'); expect(NL('Extension: business premises')).toBe('Uitbreiding: bedrijfsgebouw');
    for (const s of ['Applied for', 'Granted', 'Draft decision', 'No permit needed', 'The municipality granted a permit for this.']) expect(NL(s), s).not.toBe(s);
  });
});
