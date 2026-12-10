import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { areas, decisionEvents, decisionText, GLV5, records, validity, windows } from '../adapters/air/mla.ts';

// decisions of the Military Aviation Authority as published in the Staatscourant in 2026, the decision part only
const doc = (id: string) => ({ id, title: readFileSync(new URL(`./fixtures/mla/${id}.txt`, import.meta.url), 'utf8').split('\n')[0], text: readFileSync(new URL(`./fixtures/mla/${id}.txt`, import.meta.url), 'utf8'), available: '2026-03-23' });
const local = (s: string) => Date.parse(s);   // ISO with offset

describe('Staatscourant decisions on military exercises', () => {
  it('reads the drone area on the Oirschotse Heide, its nights and its validity', () => {
    const d = doc('stcrt-2026-10987'), a = areas(d.text);
    expect(a).toHaveLength(1);
    expect(a[0].name).toBe('Oirschotse Heide');
    expect(a[0].ring).toHaveLength(10);
    expect(a[0].ring[0]).toEqual([51.4925, 5.311944]);
    expect(windows(d.text)).toEqual([
      [local('2026-04-28T23:00:00+02:00'), local('2026-04-29T07:00:00+02:00')],
      [local('2026-04-29T23:00:00+02:00'), local('2026-04-30T07:00:00+02:00')],
      [local('2026-04-30T23:00:00+02:00'), local('2026-05-01T07:00:00+02:00')],
    ]);
    expect(validity(d.text)).toEqual([local('2026-04-28T00:00:00+02:00'), local('2026-05-02T00:00:00+02:00')]);
  });

  it('turns it into an event that lights up only during the announced hours', () => {
    const d = doc('stcrt-2026-10987');
    const before = decisionEvents(d, local('2026-04-20T12:00:00+02:00')), during = decisionEvents(d, local('2026-04-29T01:00:00+02:00'));
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ kind: 'military-exercise', basis: 'scheduled', severity: 0, place: 'Oirschotse Heide', url: 'https://zoek.officielebekendmakingen.nl/stcrt-2026-10987.html' });
    expect(before[0].title).toBe('Military drone flights: Oirschotse Heide');
    expect(before[0].start).toBe(local('2026-04-28T23:00:00+02:00'));
    expect((before[0].props as any).polygon).toHaveLength(10);
    expect(during[0].severity).toBe(1);
    expect(decisionEvents(d, local('2026-05-02T12:00:00+02:00'))).toEqual([]);
  });

  it('expands a range of days and puts air-base decisions without an area on the air base', () => {
    const d = doc('stcrt-2026-4139'), w = windows(d.text);
    expect(w).toHaveLength(10);
    expect(w[0]).toEqual([local('2026-03-23T22:00:00+01:00'), local('2026-03-23T23:00:00+01:00')]);
    expect(w[4]).toEqual([local('2026-03-27T17:00:00+01:00'), local('2026-03-27T23:00:00+01:00')]);
    expect(w[5][0]).toBe(local('2026-03-30T22:00:00+02:00'));   // summer time
    const [e] = decisionEvents(d, local('2026-03-20T12:00:00+01:00'));
    expect(e.title).toBe('Extra military training flights at Eindhoven air base (Orange Bull)');
    expect(e.place).toBe('Eindhoven air base');
    expect(e.lat).toBeTypeOf('number');
  });

  it('draws circles and keeps out areas far from the city', () => {
    const r = doc('stcrt-2026-24562'), c = areas(r.text);
    expect(c).toHaveLength(1);
    expect(c[0].name).toBe('Raamsdonksveer');
    expect(c[0].ring).toHaveLength(37);
    // Raamsdonksveer is 50 km from Eindhoven: not shown
    expect(decisionEvents(r, local('2026-09-01T12:00:00+02:00'))).toEqual([]);
    const p = areas(doc('stcrt-2026-10213').text);
    expect(p.map((x) => x.name)).toEqual(['Port Defender A', 'Port Defender B Hoog', 'Eemshaven']);
    expect(p[0].ring[0]).toEqual([52.060511, 4.166633]);
    expect(decisionEvents(doc('stcrt-2026-10213'), local('2026-04-01T12:00:00+02:00'))).toEqual([]);
  });

  it('shows an area across half the country as region-wide, without an outline', () => {
    const d = doc('stcrt-2026-25302'), [e, ...rest] = decisionEvents(d, local('2026-09-08T12:00:00+02:00'));
    expect(rest).toEqual([]);
    expect(e.title).toBe('Military low flying: Falcon Leap');
    expect(e.lat).toBeUndefined();
    expect((e.props as any).polygon).toBeUndefined();
    expect(e.severity).toBe(1);
    expect(e.end).toBe(local('2026-09-19T23:59:00+02:00'));
  });

  it('shows the standing helicopter area on the Oirschotse Heide', () => {
    expect((GLV5.props as any).polygon).toHaveLength(10);
    expect(GLV5.end).toBeUndefined();
  });

  it('reads the search results and the decision text', () => {
    const sru = `<sru:records><sru:record><dcterms:identifier>stcrt-2026-10987</dcterms:identifier><dcterms:title>Instelling tijdelijk gebied met beperkingen Oirschotse heide (RPAS-vluchten), Ministerie van Defensie</dcterms:title><dcterms:available>2026-03-23</dcterms:available><gzd:itemUrl manifestation="xml">https://repository.overheid.nl/frbr/officielepublicaties/stcrt/2026/stcrt-2026-10987/1/xml/stcrt-2026-10987.xml</gzd:itemUrl></sru:record></sru:records>`;
    expect(records(sru)).toEqual([expect.objectContaining({ id: 'stcrt-2026-10987', available: '2026-03-23', xml: expect.stringContaining('/xml/stcrt-2026-10987.xml') })]);
    expect(decisionText('<al>Besluit:</al><al>van 1 mei</al><kop>TOELICHTING</kop><al>uitleg</al>')).toBe('Besluit:\nvan 1 mei\n');
  });
});
