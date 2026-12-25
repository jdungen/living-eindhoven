import { describe, expect, it } from 'vitest';
import { exportUrl, homesOf, permits, workOf, type Row } from '../adapters/civic/vergunningen.ts';

const now = Date.parse('2026-12-25T12:00:00Z');
const row = (zaaknummer: string, omschrijving: string, o: Partial<Row> = {}): Row => ({
  zaaknummer, omschrijving, zaaksubproduct_oms: 'Bouwactiviteit (ruimtelijk deel)', status_oms: 'Zaak gestart',
  ddindiening: '2026-12-15T00:00:00+00:00', geo_point_2d: { lat: 51.4445, lon: 5.4608 }, ...o,
});

describe('building permit applications', () => {
  it('tells larger works apart, in the words the municipality uses', () => {
    expect(workOf('nieuwbouw van school')).toBe('New building');
    expect(workOf('bouw van 33 appartementen met vrijstaande fietsenstalling')).toBe('New building');
    expect(workOf('sloop van gebouw')).toBe('Demolition');
    expect(workOf('transformatie voormalig VGZ-kantoor')).toBe('Conversion');
    expect(workOf('uitbreiding HS-station Eindhoven-West')).toBe('Extension');
    expect(workOf('wijzigingen aanvraag De Nieuwe Eindhoven', 180)).toBe('Large renovation');
  });

  it('leaves out small works and how people live', () => {
    for (const t of ['plaatsen van een dakkapel aan achterzijde', 'legaliseren van kamerverhuur t.b.v. 8 kamers', 'verwijderen van draagmuur', 'legalisatie van woningsplitsing naar 2 appartementen',
      'realiseren van appartement verhuur voor huishouden 3 personen', 'verbouwen en uitbreiden woonhuis', 'uitbreiding van woning', 'plaatsen van lichtreclame', 'realisatie van nieuwe woongebouwen op de COA locatie'])
      expect(workOf(t), t).toBeUndefined();
  });

  it('adds up homes', () => {
    expect(homesOf('bouwen van 8 grondgebonden woningen en 32 appartementen')).toBe(40);
    expect(homesOf('nieuwbouwcomplex van 84 sociale huurappartementen')).toBe(84);
    expect(homesOf('nieuwbouw van school')).toBe(0);
  });

  it('makes one mark of a case with many addresses, and of the same work filed twice', () => {
    const ev = permits([row('A', 'nieuwbouw van school'), row('A', 'nieuwbouw van school'), row('B', 'Nieuwbouw van school', { ddindiening: '2026-12-01T00:00:00+00:00' })], now);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: 'eindhoven-vergunningen:A', kind: 'permit', basis: 'scheduled', title: 'New building: nieuwbouw van school', props: { addresses: 2, stage: 'Received' } });
  });

  it('does not repeat a description that may name a person or a front door', () => {
    const say = (t: string) => permits([row('A', t)], now)[0]?.title;
    expect(say('nieuwbouw bedrijfshal voor dhr. Voorbeeld')).toBe('New building');
    expect(say('nieuwbouw bedrijfshal Voorbeeldweg Noord 50')).toBe('New building');
    expect(say('nieuwbouw bedrijfshal, bel 040-1234567')).toBe('New building');
    expect(say('nieuwbouw bedrijfsgebouwen Vaalserbergweg')).toBe('New building: nieuwbouw bedrijfsgebouwen Vaalserbergweg');
  });

  it('drops rows without a place, outside the map or too old, and never asks for addresses', () => {
    expect(permits([row('A', 'nieuwbouw van school', { geo_point_2d: null }), row('B', 'nieuwbouw van school', { geo_point_2d: { lat: 52.4, lon: 4.9 } }), row('C', 'nieuwbouw van school', { ddindiening: '2020-01-01T00:00:00+00:00' })], now)).toEqual([]);
    expect(decodeURIComponent(exportUrl(now))).not.toMatch(/adres|postcode/);
    expect(new URL(exportUrl(now)).searchParams.get('where')).toContain("date'2025-12-25'");
  });
});
