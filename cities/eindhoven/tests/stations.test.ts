import { describe, expect, it } from 'vitest';
import { stationsOf } from '../adapters/transit/stations.ts';
import type { Doc } from '../adapters/transit/ns.ts';
import { layerOfEntity } from '../../../web/src/live/layers.ts';

const doc: Doc = {
  feed: 'test',
  stops: { a1: [51.443, 5.479, 'Eindhoven Centraal'], a2: [51.445, 5.481, 'Eindhoven Centraal'], h: [51.4678, 5.6307, "Helmond 't Hout"], q: [51.44, 5.5, 'Closed halt'], u: [52.09, 5.11, 'Utrecht Centraal'] },
  routes: { ic: ['NS', 'IC27', '', '2', 'FFC917'], icd: ['NS', 'Intercity direct', '', '2', ''], s: ['NS', 'S65', '', '2', ''], es: ['EU', 'European Sleeper', '', '2', ''] },
  services: {}, shapes: {},
  trips: [
    ['1', 'ic', 'x', '1', 'Utrecht', '', '', [['a1', 0, 0, 0], ['u', 9, 9, 9]]], ['2', 's', 'x', '2', 'Deurne', '', '', [['a2', 0, 0, 0], ['h', 9, 9, 9]]],
    ['3', 'icd', 'x', '3', 'Breda', '', '', [['a1', 0, 0, 0]]], ['4', 'es', 'x', '4', 'Praha', '', '', [['a1', 0, 0, 0]]],
  ],
};

describe('train stations', () => {
  const l = stationsOf(doc, 1), by = Object.fromEntries(l.map((e) => [e.props.stopId, e]));
  it('makes one mark per station in the area that trains call at, between its platforms', () => {
    expect(Object.keys(by).sort()).toEqual(['eindhoven-centraal', 'helmond-t-hout']);
    expect(by['eindhoven-centraal'].lat).toBeCloseTo(51.444, 6);
    expect(by['eindhoven-centraal'].lon).toBeCloseTo(5.48, 6);
  });
  it('names the kinds of train rather than every line, each with a colour', () => {
    expect(by['eindhoven-centraal'].props.names).toEqual(['European Sleeper', 'Intercity', 'Sprinter']);
    expect(by['eindhoven-centraal'].props.colors).toHaveLength(3);
    expect(by['helmond-t-hout'].props.names).toEqual(['Sprinter']);
  });
  it('is in the Stations layer, with a stop id the departures route accepts', () => {
    for (const e of l) { expect(layerOfEntity(e)).toMatchObject({ id: 'stations', on: true }); expect(e.props.stopId).toMatch(/^[\w.-]{1,40}$/); }
  });
});
