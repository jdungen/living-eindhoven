import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { readings } from '../../../../server/src/adapters/env/_readings.ts';

/**
 * Air quality in and around Eindhoven, from two networks.
 *
 * 1. Luchtmeetnet (RIVM and the provinces): the official monitoring stations, hourly averages and the air quality index
 *    (LKI, 1 to 11). Open API without a key, fair use of at most 100 requests per 5 minutes (api-docs.luchtmeetnet.nl).
 *    The stations inside the bounds are listed below; there are three (checked 10-12-2026 against all 103 stations).
 * 2. The regional network ILM2 (Innovatief Luchtmeetnet Zuidoost-Brabant: about 50 TNO sensor units for 21 municipalities,
 *    in the consortium that grew out of the AiREAS citizens' initiative): PM1, PM2.5, PM10, NO2 and ultrafine particles,
 *    published hourly by the municipality of Eindhoven on data.eindhoven.nl (dataset real-time-fijnstof-monitoring,
 *    publisher TNO, CC BY-SA 4.0). These are indicative sensors, not reference instruments.
 */
const LMN = 'https://api.luchtmeetnet.nl/open_api', STATIONS = ['NL10236', 'NL10237', 'NL10247'];
const NAME: Record<string, string> = { PM25: 'PM2.5', PM10: 'PM10', NO2: 'NO₂', O3: 'Ozone', NO: 'NO', FN: 'Soot', SO2: 'SO₂', CO: 'CO', NH3: 'Ammonia' };
/** LKI 1-11, as Luchtmeetnet names its bands */
export const lkiBand = (v: number) => (v <= 3 ? 'Good' : v <= 6 ? 'Moderate' : v <= 8 ? 'Insufficient' : v <= 10 ? 'Poor' : 'Very poor');
const iso = (t: number) => new Date(t).toISOString().slice(0, 19) + 'Z';

const luchtmeetnet = defineAdapter({
  id: 'luchtmeetnet',
  intervalMs: 20 * 60e3,   // hourly data, published some minutes after the hour
  staleAfterMs: 4 * 3600e3,
  async poll(ctx) {
    const now = Date.now(), q = `start=${iso(now - 4 * 3600e3)}&end=${iso(now)}&order_by=timestamp_measured&order_direction=desc`, out: Entity[] = [];
    for (const nr of STATIONS) {
      let st = ctx.cacheGet<{ name: string; lat: number; lon: number; type: string }>('st:' + nr);
      if (!st) {
        const d = (await ctx.json(`${LMN}/stations/${nr}`)).data, [lon, lat] = d.geometry.coordinates;
        st = { name: d.location, lat, lon, type: d.type }; ctx.cacheSet('st:' + nr, st, 7 * 864e5);
      }
      if (!inBounds(st.lat, st.lon)) continue;
      const m = (await ctx.json(`${LMN}/measurements?station_number=${nr}&${q}`)).data ?? [], latest = new Map<string, any>();
      for (const x of m) if (!latest.has(x.formula) || x.timestamp_measured > latest.get(x.formula).timestamp_measured) latest.set(x.formula, x);
      const lki = ((await ctx.json(`${LMN}/lki?station_number=${nr}&${q}`)).data ?? [])[0];
      const rows = [...latest.values()].filter((x) => NAME[x.formula] && +x.value >= 0);   // a sensor near zero can report a small negative value
      if (!rows.length) continue;
      const t = Math.max(...rows.map((x) => ts(x.timestamp_measured)!));
      out.push({
        id: 'luchtmeetnet:' + nr, kind: 'sensor', source: 'luchtmeetnet', basis: 'observed', label: `Air monitoring station, ${st.name}`, lat: st.lat, lon: st.lon, t,
        props: {
          readings: readings([...(lki ? [['Air quality index (1-11)', +lki.value, ''] as [string, number, string]] : []), ...rows.map((x): [string, number, string] => [NAME[x.formula], +x.value, 'µg/m³'])]),
          status: lki ? `${lkiBand(+lki.value)} air quality` : undefined, station: st.type === 'Traffic' ? 'Traffic station' : st.type ? `${st.type} station` : undefined,
          url: `https://www.luchtmeetnet.nl/meetpunt/${nr}`,
        },
      });
    }
    if (!out.length) throw new Error('no recent Luchtmeetnet measurements in the bounds');
    ctx.setEntities(out);
  },
});

/** Newest row per sensor from the ILM2 records, with display-ready readings. Exported for tests. */
export function ilmSensors(records: any[], now = Date.now()): Entity[] {
  const by = new Map<number, any>();
  for (const r of records) { const p = by.get(r.location); if (!p || r.lossetimestamps_timestamp > p.lossetimestamps_timestamp) by.set(r.location, r); }
  const out: Entity[] = [];
  for (const [id, r] of by) {
    const lat = +r.latitude, lon = +r.longitude, t = ts(r.lossetimestamps_timestamp);
    if (!t || now - t > 6 * 3600e3 || !Number.isFinite(lat) || !inBounds(lat, lon)) continue;
    out.push({
      id: 'ilm2:' + id, kind: 'sensor', source: 'ilm2', basis: 'observed', label: `Air sensor ${id}, regional network`, lat, lon, t,
      props: { readings: readings([['PM2.5', r.pm25, 'µg/m³'], ['PM10', r.pm10, 'µg/m³'], ['PM1', r.pm1, 'µg/m³'], ['NO₂', r.no2, 'µg/m³'], ['Ultrafine particles', r.ufp, '/cm³']]), status: 'Indicative sensor (ILM2, TNO)', url: 'https://ilm2.site.dustmonitoring.nl/' },
    });
  }
  return out;
}

const ilm2 = defineAdapter({
  id: 'ilm2',
  intervalMs: 30 * 60e3,   // refreshed hourly on data.eindhoven.nl
  staleAfterMs: 4 * 3600e3,
  async poll(ctx) {
    const d = await ctx.json('https://data.eindhoven.nl/api/explore/v2.1/catalog/datasets/real-time-fijnstof-monitoring/records?order_by=lossetimestamps_timestamp%20desc&limit=100');
    const out = ilmSensors(d.results ?? []);
    if (!out.length) throw new Error('no recent ILM2 sensor readings in the bounds');
    ctx.setEntities(out);
  },
});

export default [luchtmeetnet, ilm2];
