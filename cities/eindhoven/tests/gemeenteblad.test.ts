import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { localTime } from '../../../server/src/core/adapter.ts';
import { permitDates, permitEvent, permitFound, permitName, permitRecords, permitText } from '../adapters/events/gemeenteblad.ts';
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
