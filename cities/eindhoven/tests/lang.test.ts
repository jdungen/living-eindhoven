import { describe, expect, it } from 'vitest';
import nl from '../static/lang/nl.json' with { type: 'json' };
import en from '../static/lang/en.json' with { type: 'json' };
import { translator, type Words } from '../../../web/src/ui/lang.ts';
import { pickLang } from '../../../shared/lang.ts';
import { CITY } from '../../../shared/city.ts';

const NL = translator(nl as unknown as Words), EN = translator(en as unknown as Words);
describe('Dutch and English', () => {
  it('goes by the choice made, then by the browser, then by the first language', () => {
    const l = CITY.languages!; expect(l).toEqual(['en', 'nl']);
    expect(pickLang(l, null, ['nl-NL', 'en'])).toBe('nl'); expect(pickLang(l, null, ['de-DE', 'nl'])).toBe('nl'); expect(pickLang(l, null, ['fr'])).toBe('en');
    expect(pickLang(l, 'en', ['nl-NL'])).toBe('en'); expect(pickLang(l, 'xx', ['nl'])).toBe('nl'); expect(pickLang([], 'nl', ['nl'])).toBe('en');
  });
  it('says a text once: what is translated is not changed again', () => {
    for (const [w, t] of [[nl, NL], [en, EN]] as const) for (const v of Object.values(w.text)) expect(t(v), v).toBe(v);
  });
  it('fills in the texts with something in them', () => {
    for (const [a, b] of [
      ['Southwest wind 21 km/h', 'Zuidwestenwind 21 km/h'], [' · 5 min ago', ' · 5 min geleden'], ['30 min ago', '30 min geleden'], ['17 m above sea level', '17 m boven zeeniveau'], ['Intercity to Maastricht', 'Intercity naar Maastricht'],
      ['Homes, shops, gathering (restaurants, worship, venues), 1,201 homes', 'Woningen, winkels, bijeenkomst (horeca, kerk, zaal), 1,201 woningen'],
      [', permit granted, expected 2027, for use not yet registered, about 2 floors (estimated)', ', vergunning verleend, verwacht 2027, gebruik nog niet bekend, ongeveer 2 verdiepingen (geschat)'],
      ['Raining in the centre now, 1.2 mm/h.', 'Het regent nu in het centrum, 1,2 mm/h.'], ['Bus 401 to Airport', 'Bus 401 naar Vliegveld'], ['1.230 m', '1.230 m'], [' Built up by 1921 (next map 1941), newest in orange · Municipality of Eindhoven', ' Bebouwd in 1921 (volgende kaart 1941), nieuwste in oranje · Gemeente Eindhoven'],
      ['Last quarter moon, Wed 30 Dec at 20:00', 'Laatste kwartier van de maan, wo 30 dec om 20:00'], ['Layers  L', 'Lagen  L'], ['Nothing on Treinen right now', 'Nu niets op Treinen'],
    ]) expect(NL(a)).toBe(b);
    expect(EN('12,4 tot 48,1 % · 90 van 212 buurten')).toBe('12,4 to 48,1 % · 90 of 212 neighbourhoods');
    expect(EN('Verandering 2014 → 2025')).toBe('Change 2014 → 2025'); expect(EN('Nothing on Treinen right now')).toBe('Nothing on Trains right now'); expect(EN('Inwoners: 1,250')).toBe('Residents: 1,250');
  });
  it('leaves names and what a source says alone', () => {
    for (const s of ['Best', 'Strijp-S', 'Kruisstraat 12', 'A2 dicht tussen knooppunt Batadorp en Best', 'Glow Eindhoven 2026', 'Salomon Meiboom']) { expect(NL(s)).toBe(s); expect(EN(s)).toBe(s); }
  });
  it('has English for every layer and heading, and for every neighbourhood figure', async () => {
    const stats = (await import('../static/stats/buurten.json')).default as any, same = new Set(['Webcams', 'Routes', 'Water', 'Sport']);
    for (const s of [...Object.values(CITY.text!.layers!), ...Object.keys(CITY.layers!.groups!), ...stats.ind.flatMap((i: any) => [i.label, i.group])]) if (!same.has(s)) expect(EN(s), s).not.toBe(s);
  });
  it('has English for the tours the city ships and for the noise, heat and votes maps', async () => {
    const { tours } = (await import('../static/tours/tours.json')).default as any, { fields } = (await import('../static/stats/velden.json')).default as any, votes = (await import('../static/stats/stemmen.json')).default as any;
    for (const t of tours.filter((q: any) => q.id === 'van-gogh-nuenen')) for (const s of [t.about, t.credit, ...t.stops.flatMap((q: any) => [q.n, ...q.t.split(/\n\n+/), q.d, ...q.i.slice(1)])]) if (s) expect(EN(s), s).not.toBe(s);
    for (const s of fields.flatMap((f: any) => [f.label, f.note, f.src + '.'])) expect(EN(s), s).not.toBe(s); expect(EN(votes.source + '.')).toMatch(/^Result: /);
    expect(EN('Eindhoven · stembureau 12, 13')).toBe('Eindhoven · polling station 12, 13'); expect(EN('1,234 geldige stemmen')).toBe('1,234 valid votes'); expect(EN('45 dB of minder')).toBe('45 dB or less'); expect(EN('Gemeenteraad 2026 per stembureau')).toBe('City council 2026 per polling station');
    expect(EN('Je mag in je gemeente bij elk stembureau stemmen. De uitslag van een stembureau is dus niet precies die van de buurt eromheen. Niet op de kaart: 3 stembureaus zonder vaste of bekende plek, samen 1,234 stemmen.')).toMatch(/Not on the map: 3 without/);
  });
  it('has Dutch for the measured roads and the permits', () => {
    for (const s of ['Slower than normal', 'Very slow', 'Average Speed', 'Stage', 'Checked against the rules']) expect(NL(s), s).not.toBe(s);
    expect(NL('New building: nieuwbouw van school')).toBe('Nieuwbouw: nieuwbouw van school');
  });
  it('has Dutch for what the road, shared bike and aircraft feeds send', () => {
    for (const [a, b] of [
      ['Road closed (construction)', 'Weg dicht (bouwwerkzaamheden)'], ['A58: Lane closed (road works)', 'A58: Rijstrook dicht (wegwerkzaamheden)'], ['Road closed (market)', 'Weg dicht (markt)'], ['Event on the road: fair', 'Evenement op de weg: kermis'], ['Event on the road: Glow', 'Evenement op de weg: Glow'],
      ['Op de A58 is een rijstrook dicht. Reported by RWS.', 'Op de A58 is een rijstrook dicht. Gemeld door RWS.'], ['Afsluiting Markt! Reported by Gemeente Oirschot.', 'Afsluiting Markt! Gemeld door Gemeente Oirschot.'],
      ['Shared 2 bikes, 1 scooter', 'Deelvervoer: 2 fietsen, 1 scooter'], ['Shared 1 bike', 'Deelvervoer: 1 fiets'], ['MaintenanceWorks', 'Onderhoud'], ['Nature', 'Natuur'],
      ['Altitude is compressed in the scene above 250 m. Routes are community schedules and can be wrong.', "Boven 250 m is de hoogte in beeld samengedrukt. Routes komen uit schema's van vrijwilligers en kunnen fout zijn."],
    ]) expect(NL(a)).toBe(b);
  });
});
