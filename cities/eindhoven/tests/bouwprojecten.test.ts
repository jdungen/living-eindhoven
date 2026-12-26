import { describe, expect, it } from 'vitest';
import nl from '../static/lang/nl.json' with { type: 'json' };
import { translator, type Words } from '../../../web/src/ui/lang.ts';
import { known, onMap, shown, tell } from '../adapters/civic/_bouwplannen.ts';
import { boxes, itemsUrl, marks, readPand, sites, type Bouw, type Pand } from '../adapters/civic/bouwprojecten-bag.ts';
import { areaOf, fromRd, homesNamed, nameOf, phaseOf, planMarks, planNotices, projects, readPlan, spotOf, type Plan } from '../adapters/civic/ruimtelijke-plannen.ts';
import { exportUrl, workOf } from '../adapters/civic/vergunningen.ts';

const now = Date.parse('2026-12-26T12:00:00Z'), DAY = 864e5, M = 1 / 111195; // a metre in degrees of latitude
const at = (north = 0): [number, number] => [51.44 + north * M, 5.48];

describe('one mark for one site', () => {
  it('knows a site by its case, or by its place and number of homes', () => {
    expect(onMap({ spots: [at()], homes: 40, case: 'A' }, [{ at: at(5000), case: 'A' }])).toBe(true);
    expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(100), homes: 43 }])).toBe(true); expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(200), homes: 40 }])).toBe(true);
    // the neighbours' project, one too far away, and one on the spot that gives no number
    expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(120), homes: 12 }])).toBe(false);
    expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(400), homes: 40 }])).toBe(false);
    expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(20) }])).toBe(true);
    expect(onMap({ spots: [at()], homes: 40 }, [{ at: at(20), other: true }])).toBe(false); expect(onMap({ spots: [at()], homes: 40, case: 'A' }, [{ at: at(60), homes: 40, case: 'B' }])).toBe(false);
    // a part of a larger one, and one that is there in parts
    expect(onMap({ spots: [at()], homes: 20 }, [{ at: at(40), homes: 88 }])).toBe(true);
    expect(onMap({ spots: [at()], homes: 100 }, [{ at: at(60), homes: 40 }, { at: at(-70), homes: 30 }])).toBe(true); expect(onMap({ spots: [at()], homes: 17 }, [{ at: at(120), homes: 9 }, { at: at(-120), homes: 7 }])).toBe(true);
  });

  it('remembers what a source said when that source is still quiet after a restart', () => {
    const kv = new Map<string, unknown>(), ctx = { cacheGet: (k: string) => kv.get(k) as any, cacheSet: (k: string, v: unknown) => void kv.set(k, v) };
    expect(shown(ctx, ['x'])).toEqual([]); kv.set('seen:x', [{ at: at() }]); expect(shown(ctx, ['x'])).toHaveLength(1);
    tell('x', []); expect(shown(ctx, ['x'])).toEqual([]); expect(kv.get('seen:x')).toEqual([]);
    expect(known([{ id: 'a', kind: 'permit', source: 'x', basis: 'scheduled', title: 't', t: 1, severity: 0, lat: 51.4, lon: 5.4, props: { homes: 3, case: 'Z' } }])).toEqual([{ at: [51.4, 5.4], homes: 3, case: 'Z' }]);
  });
});

describe('building sites from the building register', () => {
  // the fields of a building as PDOK gives them (26-12-2026), with invented numbers
  const pand = (id: number, o: Partial<Pand['properties']> = {}, north = 0): Pand => {
    const [la, lo] = at(north), d = 5 * M;
    return { properties: { identificatie: `0772100000${id}`, status: 'Bouw gestart', bouwjaar: 2027, documentdatum: '2025-06-15', documentnummer: 'EHV-ZP2025-000001-029-003', aantal_verblijfsobjecten: 12, gebruiksdoel: 'woonfunctie', ...o },
      geometry: { type: 'Polygon', coordinates: [[[lo - d, la - d], [lo + d, la - d], [lo + d, la + d], [lo - d, la + d], [lo - d, la - d]]] } };
  };
  const read = (...l: Pand[]) => l.map((p) => readPand(p, now)).filter(Boolean) as Bouw[];

  it('keeps buildings with homes, and no old permits, sheds or other statuses', () => {
    expect(readPand(pand(1), now)).toMatchObject({ doc: '0772|EHV-ZP2025-000001-029-003', started: true, homes: 12, mixed: false });
    for (const o of [{ documentdatum: '2017-03-29' }, { aantal_verblijfsobjecten: 0 }, { gebruiksdoel: null }, { gebruiksdoel: 'kantoorfunctie' }, { status: 'Pand in gebruik' }, { documentnummer: null }]) expect(readPand(pand(1, o), now), JSON.stringify(o)).toBeUndefined();
  });

  it('makes a site of what stands together under one document', () => {
    const one = { aantal_verblijfsobjecten: 1 };
    expect(sites(read(pand(1, one), pand(2, one, 100), pand(3, one, 200), pand(4, one, 2000), pand(5, { ...one, documentnummer: 'X' })))).toMatchObject([[{ id: '07721000001' }, { id: '07721000002' }, { id: '07721000003' }]]);
    expect(sites(read(pand(1, one), pand(1, one)))).toEqual([]);
  });

  it('shows a site once, without an address, and not when a permit shows it', () => {
    const l = read(pand(1), pand(2, { gebruiksdoel: 'winkelfunctie,woonfunctie', status: 'Bouwvergunning verleend' }, 60)), ev = marks(l, [], now);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: 'bag-bouwprojecten:07721000001', kind: 'permit', title: 'New building: about 24 homes', place: 'Eindhoven', props: { stage: 'Under construction', homes: 24, expected: '2027' } });
    expect(marks(l, [{ at: at(9000), case: 'EHV-ZP2025-000001' }], now)).toEqual([]);
  });

  it('asks for the map in boxes', () => {
    expect(boxes()).toHaveLength(24);
    expect(new URL(itemsUrl([5.22, 51.34, 5.3, 51.4], 'Bouw gestart')).searchParams.get('bbox')).toBe('5.220000,51.340000,5.300000,51.400000');
  });
});

describe('spatial plans', () => {
  it('tells from the title how far a plan is, and leaves out what is not about homes in one place', () => {
    expect(phaseOf('Kennisgeving voornemen wijziging Omgevingsplan gemeente Eindhoven ‘TAM-Omgevingsplan Voorbeeldhoef’')).toBe('announced');
    expect(phaseOf('Kennisgeving ontwerpwijzigingsbesluit TAM-omgevingsplan Voorbeeldhoef')).toBe('draft');
    expect(phaseOf('Vastgestelde wijziging omgevingsplan TAM-omgevingsplan Voorbeeldhoef')).toBe('adopted');
    for (const t of ['Ontwerp omgevingsprogramma Gezonde Leefomgeving', 'Voorbereidingsbesluit bedrijfsunits', 'Vastgesteld bestemmingsplan Buitengebied 2023', 'Omgevingsvisie']) expect(phaseOf(t), t).toBeUndefined();
  });

  it('finds the name, without house numbers', () => {
    for (const [t, n, town = 'Eindhoven'] of [
      ['Kennisgeving voornemen wijziging Omgevingsplan gemeente Eindhoven ‘TAM-Omgevingsplan Voorbeeldhoef’', 'Voorbeeldhoef'], ['Vastgestelde wijziging omgevingsplan TAM-omgevingsplan Voorbeeldweg 75-83', 'Voorbeeldweg'],
      ['Vastgesteld bestemmingsplan IX Wijk (Voorbeeldlaan 76 en 80)', 'Voorbeeldlaan'], ['Kennisgeving voornemen Wijziging Omgevingsplan gemeente Eindhoven - ontwikkeling Voorbeeldpad', 'Voorbeeldpad'],
      ['Kennisgeving ontwerpwijzigingsbesluit TAM-omgevingsplan Voorbeeldtoren, besluit vormvrije m.e.r.-beoordeling en ontwerpbesluit omgevingsvergunning EHV-ZP2025-1', 'Voorbeeldtoren'], ['Vastgesteld bestemmingsplan ‘Voorbeeld-Zuid fase 1’', 'Voorbeeld-Zuid fase 1', 'Someren'],
      ['Vastgesteld TAM-omgevingsplan Hoofdstuk 22b Voorbeeldroot', 'Voorbeeldroot', 'Valkenswaard'], ['Kennisgeving ontwerp omgevingsplan', '', 'Best'],
    ]) expect(nameOf(t, town), t).toBe(n);
  });

  it('counts the homes a plan is for', () => {
    for (const [t, n] of [
      ['Het plan maakt 117 woningen mogelijk.', 117], ['Er komen maximaal 1.100 woningen.', 1100], ['Het plan voorziet in 10 grondgebonden woningen en 15 appartementen.', 25], ['In totaal 88 woningen, waarvan 30 sociale huurwoningen.', 88],
      ['Het plan maakt 150 woningen mogelijk. In de hele wijk komen 880 woningen.', 150], ['De bouw van 40 appartementen na de sloop van 12 woningen.', 40], ['Tussen 20 en 30: 20 tot 30 woningen.', 30], ['Het perceel Voorbeeldweg 24 wordt herontwikkeld.', 0],
      ['Het gaat om 53 woningen.\nDe bouw van 53 woningen en 10 garages.\nEerder waren dat 60 woningen.', 53],
      ['Hiervan worden 150 van de 310 woningen bestemd.', 150], ['Er komen in totaal 24 sociale huurappartementen en 11 grondgebonden woningen.', 35], ['Zo worden 118 oude sociale huurwoningen vervangen door 207 nieuwe appartementen.', 207],
      ['Er zijn 31 wooneenheden (17 huurwoningen, 12 geschakelde woningen).', 31], ['Dit geldt niet meer vanaf 50 woningen.', 0],
    ] as const) expect(homesNamed(t), t).toBe(n);
  });

  it('reads places in Rijksdriehoek, and picks the map of the plan itself', () => {
    expect(fromRd(162014.39, 383472.02)).toEqual([51.4403, 5.48809]);
    const gml = (x: number, y: number, d: number) => `<gml:posList srsDimension="2">${x} ${y} ${x + d} ${y} ${x + d} ${y + d} ${x} ${y}</gml:posList>`;
    const near = [0, 20, 40].map((d) => areaOf(gml(162000 + d, 383000, 80), 'zone')!), wide = areaOf(gml(158000, 380000, 6000), 'gemeente')!, other = areaOf(gml(165000, 385000, 50), 'zone')!, named = areaOf(gml(160000, 384000, 300), 'Voorbeeldhoef')!;
    expect(near[0].size).toBeCloseTo(113, 0); expect(areaOf('<gml:pos>5.4 51.4</gml:pos>')).toBeUndefined();
    expect(near.map((a) => a.at)).toContainEqual(spotOf([wide, other, ...near], 'Voorbeeldhoef')); expect(spotOf([wide, ...near, named], 'Voorbeeldhoef')).toEqual(named.at); expect(spotOf([wide], 'Voorbeeldhoef')).toBeUndefined();
  });

  const plan = (id: number, o: Partial<Plan> = {}): Plan => ({ id: `gmb-2026-${id}`, town: 'Eindhoven', date: now - (100 - id) * DAY, phase: 'announced', name: 'Voorbeeldhoef', at: at(), q: 2, homes: 117, ...o });
  it('joins the notices of a plan and shows where it stands', () => {
    const l = [plan(1), plan(2, { phase: 'draft', name: 'Anders', imro: 'A' }), plan(3, { phase: 'adopted', imro: 'A', homes: 120 }), plan(4, { town: 'Best', at: at(3000) })];
    expect(projects(l)).toHaveLength(2);
    expect(planMarks(l, {}, [], now).find((e) => e.place === 'Eindhoven')).toMatchObject({ id: 'ruimtelijke-plannen:gmb-2026-1', kind: 'development', title: 'Planned: about 120 homes', url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-3.html', props: { plan: 'Voorbeeldhoef', stage: 'Plan adopted' } });
    expect(planMarks([plan(1, { homes: 9 }), plan(2, { name: 'Weg', phase: 'off' })], {}, [], now)).toEqual([]);
    expect(planMarks([plan(1)], {}, [{ at: at(100), homes: 110 }], now)).toEqual([]);
  });

  it('shows no plan with shelter in it, nor one that was turned down', () => {
    const p = readPlan(plan(1, { todo: true }), '<Al>Opvang van asielzoekers en 92 woningen.</Al>'); expect(p.shelter).toBe(true); expect(planMarks([p, plan(2)], {}, [], now)).toEqual([]);
    expect(phaseOf('Niet vaststellen bestemmingsplan Voorbeeldhoef')).toBe('off');
  });

  it('reads the stage from the notice when the title does not say it, and keeps numbered plans apart', () => {
    const p = plan(1, { todo: true, phase: 'draft', unsaid: true });
    expect(readPlan(p, '<Al>De gemeenteraad heeft op 1 juli het plan vastgesteld.</Al>').phase).toBe('adopted'); expect(readPlan(p, '<x>proceduretype_ontwerp</x><Al>De raad heeft eerder een plan vastgesteld.</Al>').phase).toBe('draft');
    expect(projects([plan(1, { name: 'Voorbeeldvelden', imro: 'A' }), plan(2, { name: 'De Voorbeeldvelden', imro: 'B' })])).toHaveLength(2); expect(projects([plan(1, { name: 'Voorbeeldvelden' }), plan(2, { name: 'De Voorbeeldvelden', imro: 'B' })])).toHaveLength(1);
  });

  it('uses the maps of the plan when the notices have no place', () => {
    const l = [plan(1, { at: undefined, text: 'gmb-2026-2' }), plan(2, { at: undefined, name: 'x', homes: 900, maps: ['/join/id/regdata/a'] })];
    expect(planMarks(l, {}, [], now)).toEqual([]); expect(planMarks(l, { 'gmb-2026-2': at(500) }, [], now)).toMatchObject([{ title: 'Planned: about 117 homes', lat: at(500)[0] }]);
    expect(readPlan(plan(1, { todo: true }), '<x><informatieobjectRef>/join/id/regdata/gm0772/2026/ab/nld@2026-12-08;1</informatieobjectRef><Al>maximaal 275 woningen</Al></x>')).toMatchObject({ homes: 275, maps: ['/join/id/regdata/gm0772/2026/ab/nld@2026-12-08;1'], todo: undefined });
  });

  it('takes the national number of a plan from the search', () => {
    const r = '<sru:record><dcterms:identifier>gmb-2025-5</dcterms:identifier><dcterms:title>Ontwerpbestemmingsplan Voorbeeldhoef</dcterms:title><dcterms:creator>Someren</dcterms:creator><dcterms:available>2025-08-28</dcterms:available><overheidwetgeving:bekendmakingBetreffendePlan>NL.IMRO.0847.BP01-ON01</overheidwetgeving:bekendmakingBetreffendePlan></sru:record>';
    expect(planNotices(r)).toMatchObject([{ id: 'gmb-2025-5', town: 'Someren', phase: 'draft', imro: 'NL.IMRO.0847.BP01', name: 'Voorbeeldhoef', todo: true }]);
  });
});

describe('more of the applications in Eindhoven', () => {
  it('asks for applications outside the plan and without a kind, and leaves out what these add by mistake', () => {
    const w = new URL(exportUrl(now)).searchParams.get('where')!; for (const s of ['Buitenplanse', 'Monumenten', 'is null']) expect(w).toContain(s);
    expect(workOf('bouw van 105 woningen en een koffie / wasbar')).toBe('New building');
    for (const t of ['slopen van de betonnen vloer', 'slopen van puien, plafonds en balustraden', 'wijziging gebruik van het pand van bedrijf naar kantoor', 'bouwen van een extra woning in de tuin', 'uitbreiden gebruiksmogelijkheden parkeerplaatsen']) expect(workOf(t), t).toBeUndefined();
  });
});

describe('in Dutch', () => {
  it('translates what the cards say', () => {
    const NL = translator(nl as unknown as Words);
    expect(NL('New building: about 24 homes')).toBe('Nieuwbouw: ongeveer 24 woningen'); expect(NL('Planned: about 117 homes')).toBe('Gepland: ongeveer 117 woningen');
    const ev = [...planMarks([{ id: 'gmb-2026-1', town: 'Best', date: now - DAY, phase: 'draft', name: 'X', at: at(), q: 2, homes: 20 }], {}, [], now)];
    for (const s of ['Announced', 'Draft plan', 'Plan adopted', 'Under construction', 'Expected', 'Development', ev[0].detail!, 'The national building register says that construction has started.', 'The national building register has a permit for this; construction has not started.']) expect(NL(s), s).not.toBe(s);
  });
});
