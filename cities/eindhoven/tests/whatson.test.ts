import { describe, expect, it } from 'vitest';
import { counts, dayOf, decodeFilter, encodeFilter, filtered, matches, merge, period, wall, within, type WhatsOn } from '../../../shared/whatson.ts';
import { bagHit, checkRows, fromTicketmaster, placeIn, readRows, townOf } from '../adapters/events/_whatson.ts';
import { Buurten } from '../adapters/events/_buurten.ts';
import { manualFiles } from '../adapters/events/whatson.ts';
import { decodeLink, encodeLink } from '../../../web/src/ui/share.ts';

const at = (s: string) => { const [d, t = '00:00'] = s.split(' '); const [y, m, dd] = d.split('-').map(Number), [h, mi] = t.split(':').map(Number); return wall(y, m, dd, h, mi); };
const ev = (o: Partial<WhatsOn> & { title: string; start: number }): WhatsOn => ({ id: `${o.source ?? 'manual'}:${o.sourceId ?? o.title}`, source: 'manual', sourceId: o.title, precision: 'place', cats: [], price: 'unknown', status: 'scheduled', url: 'https://example.org/e', town: 'Eindhoven', gemeente: 'Eindhoven', ...o });

describe('days and weekends, in Amsterdam time', () => {
  it('counts the weekend as Saturday and Sunday: the coming one on a weekday, this one at the weekend', () => {
    expect(period('weekend', at('2026-12-11 23:59'))).toEqual([at('2026-12-12'), at('2026-12-14')]);       // Friday night
    expect(period('weekend', at('2026-12-12 15:00'))).toEqual([at('2026-12-12 15:00'), at('2026-12-14')]); // Saturday
    expect(period('weekend', at('2026-12-13 22:00'))).toEqual([at('2026-12-13 22:00'), at('2026-12-14')]); // Sunday evening
    expect(period('weekend', at('2026-12-14 00:00'))).toEqual([at('2026-12-19'), at('2026-12-21')]);       // Monday
  });
  it('keeps the weekend whole across the change of clocks', () => {
    const [a, b] = period('weekend', at('2027-03-24 12:00'));     // summer time starts Sunday 28 March 2027
    expect(new Date(a).toISOString()).toBe('2027-03-26T23:00:00.000Z');
    expect(new Date(b).toISOString()).toBe('2027-03-28T22:00:00.000Z');
    expect(b - a).toBe(47 * 3600e3);
  });
  it('ends today at midnight in Amsterdam, not in UTC', () => {
    expect(period('today', at('2026-12-12 23:30'))[1]).toBe(at('2026-12-13'));
    expect(new Date(at('2026-12-13')).toISOString()).toBe('2026-12-12T23:00:00.000Z');
    expect(dayOf(Date.parse('2026-12-12T23:30:00Z'))).toBe('2026-12-13');
  });
  it('takes in events that run on: a market that started last week and closes next week is on today', () => {
    const now = at('2026-12-12 10:00');
    const fair = ev({ title: 'Winterfair', start: at('2026-12-05'), end: at('2027-01-05'), allDay: true });
    const over = ev({ title: 'Gisteren', start: at('2026-12-11'), allDay: true });
    const tonight = ev({ title: 'Concert', start: at('2026-12-12 20:30') });
    const later = ev({ title: 'Later', start: at('2027-01-20') });
    expect(filtered([fair, over, tonight, later], { when: 'today', cats: [] }, now).map((e) => e.title)).toEqual(['Winterfair', 'Concert']);
    expect(filtered([fair, over, tonight, later], { when: '30d', cats: [] }, now).map((e) => e.title)).toEqual(['Winterfair', 'Concert']);
    // a day without a time lasts until midnight, a time without an end three hours
    expect(within(over, at('2026-12-11 23:00'), at('2026-12-12'))).toBe(true);
    expect(within(tonight, at('2026-12-12 23:00'), at('2026-12-13'))).toBe(true);
    expect(within(tonight, at('2026-12-12 23:31'), at('2026-12-13'))).toBe(false);
  });
});

describe('filters', () => {
  const now = at('2026-12-12 10:00');
  const a = ev({ title: 'Kindervoorstelling', start: at('2026-12-13 14:00'), cats: ['kids', 'culture'], price: 'free', gemeente: 'Helmond', town: 'Helmond', wijk: 'Wijk 10 Binnenstad' });
  const b = ev({ title: 'Jazz', start: at('2026-12-13 20:00'), cats: ['music'], price: 'unknown' });
  const c = ev({ title: 'Loop', start: at('2026-12-13 10:00'), cats: ['sport'], price: 'paid', gemeente: 'Oirschot', town: 'Middelbeers' });
  it('never counts an unknown price as free', () => {
    expect(filtered([a, b, c], { when: '30d', cats: ['free'] }, now).map((e) => e.title)).toEqual(['Kindervoorstelling']);
  });
  it('widens with topics and narrows with free', () => {
    expect(filtered([a, b, c], { when: '30d', cats: ['music', 'sport'] }, now).map((e) => e.title)).toEqual(['Loop', 'Jazz']);
    expect(filtered([a, b, c], { when: '30d', cats: ['music', 'free'] }, now)).toEqual([]);
  });
  it('filters by municipality and district', () => {
    expect(matches(a, { when: '30d', cats: [], place: 'Helmond' }, now)).toBe(true);
    expect(matches(a, { when: '30d', cats: [], place: 'Helmond/Wijk 10 Binnenstad' }, now)).toBe(true);
    expect(matches(a, { when: '30d', cats: [], place: 'Helmond/Brandevoort' }, now)).toBe(false);
    expect([...counts([a, b, c])]).toEqual([['Helmond', 1], ['Eindhoven', 1], ['Oirschot', 1]]);
    expect([...counts([a, b, c], 'Helmond')]).toEqual([['Wijk 10 Binnenstad', 1]]);
  });
  it('travels in a link, with the camera and without losing other parts', () => {
    const f = { when: 'weekend' as const, cats: ['free' as const, 'kids' as const], place: 'Helmond/Wijk 10 Binnenstad' };
    const hash = encodeLink({ x: 1, z: 2, dist: 3000, az: 10, tilt: 40 }, { t: 'whatson', id: 'manual:x' }, ['whatson'], encodeFilter(f));
    const l = decodeLink('#' + hash);
    expect(decodeFilter(l.extra.w ?? null, l.extra.wp ?? null)).toEqual({ when: 'weekend', cats: ['kids', 'free'], place: 'Helmond/Wijk 10 Binnenstad' });
    expect(l.sel).toEqual({ t: 'whatson', id: 'manual:x' });
    expect(l.layers).toEqual(['whatson']);
    expect(decodeFilter('nonsense.music.bogus', null)).toEqual({ when: '30d', cats: ['music'] });
  });
});

describe('the same event twice', () => {
  const d = at('2027-01-09 20:00');
  it('keeps one per source id, the newest', () => {
    const out = merge([[ev({ title: 'Oud', sourceId: 'x1', start: d }), ev({ title: 'Nieuw', sourceId: 'x1', start: d })]]);
    expect(out.map((e) => e.title)).toEqual(['Nieuw']);
  });
  it('merges between sources on title, place and time, and keeps the better place', () => {
    const hand = ev({ title: 'The Dirty Daddies - Live!', start: d, venue: 'Effenaar', precision: 'street' });
    const tm = ev({ source: 'ticketmaster', sourceId: 'T9', title: 'THE DIRTY DADDIES live', start: d + 15 * 60e3, venue: 'Effenaar Eindhoven', lat: 51.4465, lon: 5.4743, precision: 'source', url: 'https://tm.example/T9', status: 'cancelled' });
    const out = merge([[hand], [tm]]);
    expect(out).toHaveLength(1);
    expect(out[0].source).toBe('ticketmaster');
    expect(out[0].also).toEqual([{ source: 'manual', url: 'https://example.org/e' }]);
    expect(out[0].status).toBe('cancelled');
  });
  it('keeps two shows of one play on one day apart', () => {
    const m = ev({ title: 'Assepoester', start: at('2027-01-09 14:00'), venue: 'Parktheater' }), n = ev({ source: 'ticketmaster', sourceId: 'T1', title: 'Assepoester', start: at('2027-01-09 19:30'), venue: 'Parktheater' }), o = ev({ source: 'ticketmaster', sourceId: 'T2', title: 'Assepoester', start: at('2027-01-09 14:00'), venue: 'Parktheater' });
    expect(merge([[m], [n, o]]).map((e) => [e.start === m.start, e.also?.length ?? 0])).toEqual([[true, 1], [false, 0]]);
  });
  it('does not merge the same title in another town or on another day', () => {
    const a = ev({ title: 'Kerstmarkt', start: at('2026-12-19'), allDay: true, town: 'Oirschot', gemeente: 'Oirschot' });
    const b = ev({ source: 'ticketmaster', sourceId: 'K', title: 'Kerstmarkt', start: at('2026-12-19'), allDay: true, town: 'Helmond', gemeente: 'Helmond' });
    const c = ev({ source: 'ticketmaster', sourceId: 'L', title: 'Kerstmarkt', start: at('2026-12-20'), allDay: true, town: 'Oirschot', gemeente: 'Oirschot' });
    expect(merge([[a], [b, c]])).toHaveLength(3);
  });
});

describe('entries checked by hand', () => {
  const now = at('2026-12-12 10:00');
  const base = { title: 'Lichtjesavond', start: '2027-01-08T19:00', town: 'Helmond', url: 'https://organiser.example/lichtjes', source_name: 'Organiser', checked: '2026-12-12' };
  it('pins only a full address or coordinates from a source; a street or town alone is listed without a pin', () => {
    const r = checkRows([
      { ...base, id: 'a', address: 'Markt 1', postcode: '5701rm' },
      { ...base, id: 'b', address: 'Markt' },
      { ...base, id: 'c' },
      { ...base, id: 'd', lat: '51.48', lon: '5.66', coords_from: 'organiser' },
    ], 'f.csv', now);
    expect(r.errors).toEqual([]);
    expect(r.items.map((e) => [e.sourceId, e.precision, e.lat ?? null, e.gemeente])).toEqual([['a', 'address', null, 'Helmond'], ['b', 'street', null, 'Helmond'], ['c', 'place', null, 'Helmond'], ['d', 'source', 51.48, 'Helmond']]);
    expect(r.items[0].address).toBe('Markt 1, 5701 RM');
    expect(r.items[2].price).toBe('unknown');
  });
  it('refuses rows that miss what makes them checkable, and says why', () => {
    const r = checkRows([
      { ...base, id: 'a', url: '' }, { ...base, id: 'b', town: 'Best' }, { ...base, id: 'c', start: '9 januari' }, { ...base, id: 'd', checked: '' },
      { ...base, id: 'e', lat: '51.4', lon: '5.4' }, { ...base, id: 'f', categories: 'music;party' }, { ...base, id: 'f' }, { ...base, id: 'g', end: '2027-01-07' },
      { ...base, id: 'h', town: 'Middelbeers', gemeente: 'Eindhoven' },
    ], 'f.json', now);
    expect(r.items).toEqual([]);
    expect(r.errors.map((e) => e.replace(/^f\.json row \d+: /, '').split(':')[0])).toEqual(['url', 'town "Best" is not in Eindhoven, Helmond, Oirschot', 'start', 'checked', 'coords_from', 'categories', 'id f is used twice', 'end is not after start', 'town Middelbeers is not in gemeente Eindhoven']);
  });
  it('reads a day-only end as through that day, keeps the villages of Oirschot, and leaves out what is over', () => {
    const r = checkRows([{ ...base, id: 'a', start: '2026-12-26', end: '2026-12-28', town: 'Oostelbeers', price: '0' }, { ...base, id: 'b', start: '2026-11-01' }, { ...base, id: 'c', status: 'cancelled', price: '12,50' }], 'f.csv', now);
    expect(r.items[0]).toMatchObject({ town: 'Oostelbeers', gemeente: 'Oirschot', allDay: true, start: at('2026-12-26'), end: at('2026-12-29'), price: 'free' });
    expect(r.items.map((e) => e.sourceId)).toEqual(['a', 'c']);
    expect(r.items[1]).toMatchObject({ status: 'cancelled', price: 'paid' });
  });
  it('reads CSV with a header and JSON lists, and skips templates and examples', () => {
    expect(readRows('x.csv', '﻿id,title\n1,"A, B"\n')).toEqual([{ id: '1', title: 'A, B' }]);
    expect(readRows('x.json', '{"events":[{"id":"1"}]}')).toEqual([{ id: '1' }]);
    expect(manualFiles([new URL('../whatson/', import.meta.url).pathname]).map((f) => f.name)).toEqual([]);
  });
  it('knows which towns belong to which of the three municipalities', () => {
    expect(townOf('Mierlo-Hout')).toEqual({ gemeente: 'Helmond', town: 'Helmond' });
    expect(townOf('westelbeers')).toEqual({ gemeente: 'Oirschot', town: 'Westelbeers' });
    expect(townOf('Veldhoven')).toBeUndefined();
  });
});

describe('places', () => {
  const doc = { type: 'adres', straatnaam: 'Markt', huisnummer: 1, postcode: '5701RM', woonplaatsnaam: 'Helmond', gemeentenaam: 'Helmond', wijknaam: 'Wijk 10 Binnenstad', buurtnaam: 'Centrum', buurtcode: 'BU07941000', centroide_ll: 'POINT(5.6556 51.4816)' };
  it('takes a BAG address only when it is the one asked for', () => {
    expect(bagHit(doc, 'Markt 1', 'Helmond', '5701 RM')).toMatchObject({ lat: 51.4816, lon: 5.6556, buurtCode: 'BU07941000' });
    expect(bagHit(doc, 'Markt 11', 'Helmond')).toBeUndefined();
    expect(bagHit(doc, 'Markt 1', 'Helmond', '5701 AA')).toBeUndefined();
    expect(bagHit(doc, 'Markt 1', 'Eindhoven')).toBeUndefined();
    expect(bagHit(doc, 'Kerkstraat 1', 'Helmond')).toBeUndefined();
    expect(bagHit({ ...doc, type: 'weg' }, 'Markt 1', 'Helmond')).toBeUndefined();
  });
  it('gives a pinned event the district and neighbourhood of the CBS grid', () => {
    const g = Buurten.load(new URL('../static/stats/', import.meta.url));
    expect(g).toBeTruthy();
    const e = placeIn(ev({ title: 'x', start: 0, lat: 51.4416, lon: 5.4697, precision: 'source' }), g);
    expect(e).toMatchObject({ wijk: 'Centrum', buurtCode: expect.stringMatching(/^BU0772/) });
    // not pinned: no district guessed
    expect(placeIn(ev({ title: 'x', start: 0, lat: 51.4416, lon: 5.4697, precision: 'street' }), g).wijk).toBeUndefined();
  });
  it('reads Ticketmaster: venue pins, cancellations, categories, and only the three municipalities', () => {
    const v = (city: string, lat: string, lon: string) => ({ name: 'Venue', city: { name: city }, address: { line1: 'Dommelstraat 2' }, location: { latitude: lat, longitude: lon } });
    const d = { _embedded: { events: [
      { id: 'A', name: 'Band', url: 'https://www.ticketmaster.nl/event/A', dates: { start: { localDate: '2027-01-09', localTime: '20:00:00', dateTime: '2027-01-09T19:00:00Z' }, status: { code: 'canceled' } }, classifications: [{ segment: { name: 'Music' } }], priceRanges: [{ min: 25, max: 40 }], _embedded: { venues: [v('Eindhoven', '51.4465', '5.4743')] } },
      { id: 'B', name: 'Kids show', dates: { start: { localDate: '2027-01-10', timeTBA: true } }, classifications: [{ family: true, segment: { name: 'Arts & Theatre' } }], _embedded: { venues: [v('Helmond', '', '')] } },
      { id: 'C', name: 'Elsewhere', dates: { start: { dateTime: '2027-01-09T19:00:00Z', localTime: '20:00:00' } }, _embedded: { venues: [v('Tilburg', '51.56', '5.08')] } },
    ] } };
    const out = fromTicketmaster(d, (lat, lon, city) => (lat > 51.43 && lat < 51.46 ? townOf('Eindhoven') : townOf(city)));
    expect(out.map((e) => [e.sourceId, e.status, e.precision, e.cats.join(), e.price, e.gemeente, e.allDay ?? false])).toEqual([
      ['A', 'cancelled', 'source', 'music', 'paid', 'Eindhoven', false],
      ['B', 'scheduled', 'address', 'culture,kids', 'unknown', 'Helmond', true],
    ]);
    expect(out[0].start).toBe(at('2027-01-09 20:00'));
  });
});

describe('granted event permits', () => {
  const at = () => ({ gemeente: 'Helmond', town: 'Helmond' });
  const base = { town: 'Helmond', lat: 51.48, lon: 5.66, url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-1.html' };
  it('leaves applications out and keeps granted permits, without a price', async () => {
    const { fromPermits } = await import('../adapters/events/_whatson.ts');
    const out = fromPermits([
      { ...base, id: 'gmb-2026-1', name: 'Kerstmarkt Rijpelberg', applied: false, start: Date.UTC(2026, 11, 19, 23), end: Date.UTC(2026, 11, 20, 23) },
      { ...base, id: 'gmb-2026-2', name: 'Zomerfestival', applied: true, start: Date.UTC(2026, 11, 19, 23), end: Date.UTC(2026, 11, 20, 23) },
    ], at);
    expect(out.map((e) => e.id)).toEqual(['permits:gmb-2026-1']);
    expect(out[0]).toMatchObject({ price: 'unknown', allDay: true, precision: 'source', gemeente: 'Helmond' });
  });
  it('makes one entry per run of days, and guesses topics from the name', async () => {
    const { fromPermits } = await import('../adapters/events/_whatson.ts');
    const d = (n: number) => Date.UTC(2026, 11, n, 23);
    const out = fromPermits([{ ...base, id: 'gmb-2026-3', name: 'Sinterklaasintocht en concert', applied: false, start: d(12), end: d(20), days: [[d(12), d(13)], [d(19), d(20)]] }], at);
    expect(out.map((e) => e.id)).toEqual(['permits:gmb-2026-3-1', 'permits:gmb-2026-3-2']);
    expect(out[0].cats).toEqual(expect.arrayContaining(['music', 'kids']));
  });
  it('drops a permit outside the three gemeenten', async () => {
    const { fromPermits } = await import('../adapters/events/_whatson.ts');
    expect(fromPermits([{ ...base, id: 'gmb-2026-4', name: 'Braderie', applied: false, start: 0, end: 1 }], () => undefined)).toEqual([]);
  });
});

describe('a permit published twice', () => {
  it('is shown once', async () => {
    const { fromPermits } = await import('../adapters/events/_whatson.ts');
    const p = { town: 'Eindhoven', lat: 51.44, lon: 5.47, url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-9.html', applied: false, start: Date.UTC(2026, 11, 30, 23), end: Date.UTC(2026, 11, 31, 23) };
    const out = fromPermits([{ ...p, id: 'gmb-2026-9', name: 'New Years EHVE' }, { ...p, id: 'gmb-2026-10', name: 'New Years EHVE 2026', lat: 51.441 }], () => ({ gemeente: 'Eindhoven', town: 'Eindhoven' }));
    expect(out).toHaveLength(1);
  });
  it('also when one notice adds the place to the name', async () => {
    const { fromPermits } = await import('../adapters/events/_whatson.ts');
    const p = { town: 'Eindhoven', lat: 51.435, lon: 5.48, url: 'https://zoek.officielebekendmakingen.nl/gmb-2026-11.html', applied: false, start: Date.UTC(2026, 11, 30, 23), end: Date.UTC(2026, 11, 31, 23) };
    const at = () => ({ gemeente: 'Eindhoven', town: 'Eindhoven' });
    expect(fromPermits([{ ...p, id: 'gmb-2026-11', name: 'New Years EHVE' }, { ...p, id: 'gmb-2026-12', name: 'New Years EHVE Stadhuisplein Eindhoven' }], at)).toHaveLength(1);
    expect(fromPermits([{ ...p, id: 'gmb-2026-13', name: 'Genneperparkenloop 2027' }, { ...p, id: 'gmb-2026-14', name: 'Genneper Parkenloop 2027' }], at)).toHaveLength(1);
    // a different event at the same square stays
    expect(fromPermits([{ ...p, id: 'gmb-2026-15', name: 'New Years EHVE' }, { ...p, id: 'gmb-2026-16', name: 'Kerstmarkt' }], at)).toHaveLength(2);
  });
});
