import { stationDepartures } from './ns.ts';

/**
 * What the engine's /api/predictions route calls for Eindhoven: the next trains from a station, taken from the train
 * timetable and live delays of transit-ns (no request of its own). The stop is a timetable stop id or a station name as
 * a slug, "eindhoven-centraal". Buses have no departure feed here (OVapi gives positions only), so a bus stop has none.
 */
export const PREDICTIONS = { adapter: 'transit-ns', local: true, run: async (_ctx: unknown, stop: string) => stationDepartures(stop) };
