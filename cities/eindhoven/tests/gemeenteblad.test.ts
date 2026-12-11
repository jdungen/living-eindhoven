import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localTime } from '../../../server/src/core/adapter.ts';
import { NOT_AN_EVENT, applied, dedupe, permitDates, permitDays, permitFor, permitEvent, permitFound, permitName, permitRecords, permitText } from '../adapters/events/gemeenteblad.ts';
import { named, situations } from '../adapters/roads/ndw.ts';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const now = Date.parse('2026-12-11T15:00:00Z');
const recs = permitRecords(fx('gemeenteblad/sru.xml'));

describe('event permits from the Gemeenteblad', () => {
  it('reads id, title, municipality and place from the SRU records', () => {
    expect(recs.map((r) => r.id)).toEqual(['gmb-2026-563597', 'gmb-2026-530409', 'gmb-2026-999001']);
    expect(recs[0].town).toBe('Oirschot');
    expect(recs[0].pts[0]).toEqual([51.542184, 5.281118]);   // WKT is lon lat
    expect(recs[1].pts[0]).toEqual([51.5884018027139, 5.32702561057638]);   // a point is lat lon
  });

  it('finds the event name in the title', () => {
    expect(permitName(recs[0].title, recs[0].abstract)).toBe('Groenbeurs Brabant');
    expect(permitName(recs[1].title)).toBe('Winterparadijs Boxtel');
    expect(permitName('Vergunning voor het organiseren van het evenement Kerstmarkt Rijpelberg op 12 december 2026 aan Ruysdaelplein 1 5702 BS Helmond')).toBe('Kerstmarkt Rijpelberg');
    expect(permitName('Vergunning aan 5688LK Oirschot')).toBeUndefined();
  });

  it('reads the days, not the day the permit was granted', () => {
    expect(permitDates(recs[0].title, now)).toEqual([localTime('2027-01-13 00:00'), localTime('2027-01-15 00:00')]);
    const text = permitText(fx('gemeenteblad/tekst-boxtel.xml'));
    expect(text).not.toContain('bezwaar');
    expect(permitDates(text, Date.parse('2026-11-12'))).toEqual([localTime('2026-12-16 00:00'), localTime('2027-01-04 00:00')]);
    expect(permitDates('op 5, 6 en 7 juni', Date.parse('2026-12-01'))).toEqual([localTime('2027-06-05 00:00'), localTime('2027-06-08 00:00')]);
  });

  it('keeps permits inside the bounds as events, without the address', () => {
    const found = recs.map((r) => permitFound(r, now)).filter(Boolean);
    expect(found.map((f) => f!.id)).toEqual(['gmb-2026-563597', 'gmb-2026-999001']);   // Boxtel lies outside
    const e = permitEvent(found[0]!, now);
    expect(e).toMatchObject({ kind: 'market', title: 'Groenbeurs Brabant', place: 'Oirschot', basis: 'scheduled', url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-563597.html' });
    expect(JSON.stringify(e)).not.toContain('Nieuwedijk');
  });

  it('names an NDW event closure after the permit next to it', () => {
    const found = recs.map((r) => permitFound(r, now)).filter(Boolean) as NonNullable<ReturnType<typeof permitFound>>[];
    const ndw = situations(fx('ndw/oirschot-event.xml'), now);
    const wal = named(ndw.find((e) => e.id === 'ndw-roads:NDW03_999999_test')!, found);
    expect(wal.title).toBe('Event on the road: Oud en Nieuw op de Wal');
    expect(wal.props).toMatchObject({ event: 'Oud en Nieuw op de Wal', permit: 'gmb-2026-999001' });
    // the Oirschot closure has no permit nearby for those days: it keeps NDW's own label
    const oir = named(ndw.find((e) => e.id === 'ndw-roads:NDW03_651577_46cf8')!, found);
    expect(oir.title).toBe('Event on the road: fair');
    expect(oir.props.event).toBe('Braderie');
  });
});

describe('names and dates in the usual title forms', () => {
  it('reads "voor (het evenement) X", applications, and a summary with "organiseren van"', () => {
    expect(permitName('Toestemming voor het evenement Winter Event van 11 december 2026 tot en met 3 januari 2027 op het Kerkplein in Son en Breugel')).toBe('Winter Event');
    expect(permitName('Aanvraag vergunning voor Veulenkeuring Gerwen op 12 december 2026 aan Papenvoortse Heide')).toBe('Veulenkeuring Gerwen');
    expect(permitName('Evenementenvergunning verleend', 'organiseren van het Dickensfestijn Wintelre op 12 en 13 december 2026')).toBe('Dickensfestijn Wintelre');
    expect(permitName('Vergunning voor organisatie carnavalsoptocht De Bremspoersen op 7 februari 2027 en rondgang carnavalskrant op 23 januari 2027')).toBe('Carnavalsoptocht De Bremspoersen');
    expect(applied('Aanvraag vergunning voor Veulenkeuring Gerwen')).toBe(true);
    expect(applied('Toestemming voor Veulenkeuring Gerwen')).toBe(false);
  });

  it('keeps separate days apart instead of one long period', () => {
    const t = 'optocht op 7 februari 2027 en rondgang carnavalskrant op 23 januari 2027';
    expect(permitDates(t, now)).toEqual([localTime('2027-01-23 00:00'), localTime('2027-01-24 00:00')]);
    expect(permitDates(t, now, Date.parse('2027-01-25'))).toEqual([localTime('2027-02-07 00:00'), localTime('2027-02-08 00:00')]);
    expect(permitDates('van 11 december 2026 tot en met 3 januari 2027', now)).toEqual([localTime('2026-12-11 00:00'), localTime('2027-01-04 00:00')]);
    expect(permitDates('12 t/m 14 juni 2027', now)).toEqual([localTime('2027-06-12 00:00'), localTime('2027-06-15 00:00')]);
  });

  it('keeps the permit, not the application before it', () => {
    const base = { name: 'Veulenkeuring Gerwen', town: 'Nuenen', start: 1, end: 2, lat: 51.47, lon: 5.6, pts: [], url: '' };
    const out = dedupe([{ ...base, id: 'gmb-2026-1', applied: true }, { ...base, id: 'gmb-2026-2', applied: false }]);
    expect(out.map((f) => f.id)).toEqual(['gmb-2026-2']);
  });
});

describe('forms found in the live Gemeenteblad', () => {
  it('reads weekdays, ", en", typos and numeric dates', () => {
    expect(permitDates('Rouwen en Vieren 2026 van zaterdag 12 tot en met zondag 27 december 2026', now)).toEqual([localTime('2026-12-12 00:00'), localTime('2026-12-28 00:00')]);
    expect(permitDates('Carnaval Gerwen 2027 op 29, 30, en 31 januari 2027 en 5 tot en mrt 9 februari 2027', now)).toEqual([localTime('2027-01-29 00:00'), localTime('2027-02-01 00:00')]);
    expect(permitDates('Team Holzken Fightnight op 12 en 23 januari 2027', now)).toEqual([localTime('2027-01-12 00:00'), localTime('2027-01-13 00:00')]);
    expect(permitDates('KadootjesMarkt 13-12-2026, Corridor', now)).toEqual([localTime('2026-12-13 00:00'), localTime('2026-12-14 00:00')]);
    expect(permitDates('De gemeente heeft op 01-12-2026 een vergunning verleend', now)).toBeUndefined();
  });

  it('finds names after a colon, in quotes with an apostrophe, and in bare titles; skips generic words', () => {
    expect(permitName("Vergunning voor Venijn in 't Klein op 7 februari 2027")).toBe("Venijn in 't Klein");
    expect(permitName('Ingekomen evenementenaanvraag: VERSUS Fight Weekend 2027, Klokgebouw 50')).toBe('VERSUS Fight Weekend 2027');
    expect(permitName('Sinterklaasintocht 2026')).toBe('Sinterklaasintocht 2026');
    expect(permitName('Kuukesbal 2026 - Evenementenvergunning')).toBe('Kuukesbal 2026');
    expect(permitName('Evenementenvergunning', 'KadootjesMarkt 13-12-2026, Corridor, Eindhovenseweg, Markt')).toBe('KadootjesMarkt');
    expect(permitName('Ontvangen aanvraag voor een evenementenvergunning, Ekkersweijer 3')).toBeUndefined();
  });

  it('leaves out what is no event: parts of a parade, charging a car', () => {
    expect(NOT_AN_EVENT.test('Aanvraag vergunning voor een oplegger tijdens optocht vriendengroep De Trekjanussen')).toBe(true);
    expect(NOT_AN_EVENT.test('Vergunning voor privaat laden in de openbare ruimte')).toBe(true);
    expect(NOT_AN_EVENT.test('Vergunning voor Carnavalsoptocht Mierlo-Hout')).toBe(false);
  });

  it('takes an application and a permit with a year in its name as one', () => {
    const base = { town: 'Nuenen', start: 1, end: 2, lat: 51.47, lon: 5.6, pts: [], url: '' };
    expect(dedupe([{ ...base, id: 'gmb-2026-496465', name: 'Veulenkeuring Gerwen', applied: true }, { ...base, id: 'gmb-2026-532468', name: 'Veulenkeuring Gerwen 2026', applied: false }]).map((f) => f.id)).toEqual(['gmb-2026-532468']);
  });
});

describe('last round of live forms', () => {
  it('lists every day of an event with separate days', () => {
    const r = { id: 'gmb-2026-1', title: 'Vergunning voor Team Holzken Fightnight op 12 en 23 januari 2027', abstract: '', town: 'Helmond', date: '2026-12-01', pts: [[51.48, 5.66]] as [number, number][] };
    const f = permitFound(r, now)!;
    expect(f.days).toHaveLength(2);
    expect(permitEvent(f, now).detail).toContain('Days: 12 Jan, 23 Jan.');
  });
  it('drops "Aanvraag evenementenvergunning" from a name, and a decision on an application is no application', () => {
    expect(permitName('Aanvraag evenementenvergunning Winterdorp Heeze')).toBe('Winterdorp Heeze');
    expect(applied('Besluit op aanvraag evenementenvergunning Kerstmarkt Woensel West')).toBe(false);
    expect(permitName('Meerjarenvergunning uitbreiding carnaval')).toBeUndefined();
  });
});

describe('linking permits to closures, as checked on the live data of 11-12-2026', () => {
  const f = (name: string, lat: number, lon: number, s: string, e: string) => ({ id: name, name, applied: false, town: '', start: localTime(`${s} 00:00`)!, end: localTime(`${e} 00:00`)!, lat, lon, pts: [] as [number, number][], url: '' });
  const winter = f('Winter Village Eersel', 51.357, 5.318, '2026-12-01', '2027-01-04'), kado = f('KadootjesMarkt', 51.35, 5.46, '2026-12-13', '2026-12-14');
  it('takes a permit right at the closure even for one day of a long event', () => {
    expect(permitFor([winter], [51.357, 5.318], localTime('2026-12-20 08:00'), localTime('2026-12-20 20:00'))?.name).toBe('Winter Village Eersel');
  });
  it('does not take a long permit 100 m away for a one-day closure, nor a one-day market for a three-week closure', () => {
    expect(permitFor([winter], [51.3579, 5.318], localTime('2026-12-13 08:00'), localTime('2026-12-13 20:00'))).toBeUndefined();
    expect(permitFor([kado], [51.3505, 5.46], localTime('2026-12-10 08:00'), localTime('2026-12-30 20:00'))).toBeUndefined();
    expect(permitFor([kado], [51.3501, 5.46], localTime('2026-12-13 08:00'), localTime('2026-12-13 20:00'))?.name).toBe('KadootjesMarkt');
  });
});

describe('after the roll-out of 11-12-2026', () => {
  it('does not name a year-long closure after a one-day market right next to it', () => {
    const kado = { id: 'k', name: 'KadootjesMarkt', applied: false, town: '', start: localTime('2026-12-13 00:00')!, end: localTime('2026-12-14 00:00')!, lat: 51.35, lon: 5.46, pts: [] as [number, number][], url: '' };
    expect(permitFor([kado], [51.35, 5.46], localTime('2026-12-10 00:00'), localTime('2027-12-30 00:00'))).toBeUndefined();
  });
  it('lists days named in both title and summary once', () => {
    expect(permitDays('rondgang op 23 januari 2027\nrondgang op 23 januari 2027', now)).toEqual([[localTime('2027-01-23 00:00'), localTime('2027-01-24 00:00')]]);
  });
});
