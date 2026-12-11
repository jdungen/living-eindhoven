import { defineAdapter, type AdapterContext } from '../../../../server/src/core/adapter.ts';
import engine from '../../../../server/src/adapters/env/weather.ts';
import { CENTER } from '../../../../shared/model.ts';
import { km, readStations, wawa, type Station, type StationFile } from './_stations.ts';

/**
 * Current weather for Eindhoven: measured by the KNMI weather station Eindhoven Airport (06370), every 10 minutes, on top
 * of the Open-Meteo model the engine uses everywhere. What the station measures (temperature, wind, gusts, visibility, cloud
 * cover, present weather, sunshine, radiation, humidity, pressure) replaces the model; what it does not (snow depth,
 * apparent temperature, cloud layers) stays from the model. When the station is out, the next nearest is used.
 * Data: dataset 10-minute-in-situ-meteorological-observations on the KNMI Data Platform, CC BY 4.0.
 *
 * Rain per place comes from the radar (knmi-radar); the stations around the city are also published as env
 * "weather-stations", so a panel can show that it is sunny in Volkel while it rains in Eindhoven.
 */
const API = 'https://api.dataplatform.knmi.nl/open-data/v1/datasets/10-minute-in-situ-meteorological-observations/versions/1.0/files';
const HOME = '06370', NEAR_KM = 60;
const WORDS = { clear: 'Clear', cloudy: 'Cloudy', fog: 'Fog', rain: 'Rain', snow: 'Snow', sleet: 'Sleet', thunder: 'Thunderstorm' } as const;
let cache: { file: string; obs: StationFile } | undefined;

const ok = (v: number) => Number.isFinite(v);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The observation the scene uses: the home station, or the nearest one that measured temperature. */
export function pick(obs: StationFile): Station | undefined {
  const live = obs.stations.filter((s) => ok(s.v.ta));
  return live.find((s) => s.id === HOME) ?? live.sort((a, b) => km(a, CENTER) - km(b, CENTER)).find((s) => km(s, CENTER) < NEAR_KM);
}

/** Station values in the shape of the engine's weather reading (only what was measured). */
export function observed(s: Station): Record<string, unknown> {
  const v = s.v, out: Record<string, unknown> = {};
  if (ok(v.ta)) out.tempC = r1(v.ta);
  if (ok(v.td)) out.dewC = r1(v.td);
  if (ok(v.rh)) out.humidity = Math.round(v.rh);
  if (ok(v.ff)) out.windMps = r1(v.ff);
  if (ok(v.dd)) out.windDir = Math.round(v.dd);
  if (ok(v.fx)) out.gustMps = r1(v.fx);
  if (ok(v.pp)) out.pressureHpa = r1(v.pp);
  if (ok(v.vv)) out.visibilityM = Math.round(v.vv);
  if (ok(v.n)) out.cloud = Math.round((Math.min(8, v.n) / 8) * 100) / 100;
  if (ok(v.qg)) out.solarWm2 = Math.round(v.qg);
  if (ok(v.ss)) out.sunMin = r1(v.ss);
  if (ok(v.rg)) { out.precipMmH = r1(v.rg); }
  if (ok(v.R1H)) out.rainLastHourMm = r1(v.R1H);
  const wx = wawa(v.ww, v.n);
  if (wx) { out.wx = wx; out.text = WORDS[wx]; if (wx !== 'rain' && wx !== 'thunder' && wx !== 'sleet' && out.precipMmH === undefined) out.precipMmH = 0; }
  return out;
}

async function stations(ctx: AdapterContext): Promise<StationFile | undefined> {
  const headers = { Authorization: ctx.secret('KNMI_API_KEY')! };
  const list = await ctx.json(`${API}?orderBy=created&sorting=desc&maxKeys=3`, { headers });
  // the newest file is published before every station has reported, and filled in at the next round
  const files: string[] = (list.files ?? []).map((f: any) => String(f.filename)).filter((n: string) => /\.nc$/.test(n)).sort().reverse();
  for (const file of files.slice(0, 2)) {
    if (cache?.file === file) { if (pick(cache.obs)?.id === HOME) return cache.obs; continue; }
    const u = await ctx.json(`${API}/${encodeURIComponent(file)}/url`, { headers });
    const obs = await readStations(await ctx.buffer(u.temporaryDownloadUrl, { timeoutMs: 30e3, maxBytes: 5e6 }));
    cache = { file, obs };
    if (pick(obs)?.id === HOME) return obs;
  }
  return cache?.obs;
}

export default defineAdapter({
  id: 'weather-now',
  intervalMs: 5 * 60e3,
  staleAfterMs: 60 * 60e3,
  optional: ['KNMI_API_KEY'],
  async poll(ctx) {
    // the model first, caught rather than written, so the station can be laid over it
    let model: { value: any; t?: number } | undefined, modelErr: unknown;
    const spy = new Proxy(ctx, { get: (o, k) => (k === 'env' ? (key: string, value: any, t?: number) => { if (key === 'weather') model = { value, t }; else o.env(key, value, t); } : (o as any)[k]) });
    try { await engine.poll!(spy); } catch (e) { modelErr = e; }
    let obs: StationFile | undefined, s: Station | undefined;
    if (ctx.secret('KNMI_API_KEY')) { try { obs = await stations(ctx); s = obs && pick(obs); } catch (e) { ctx.log(`KNMI stations: ${(e as Error).message}`); } }
    const fresh = !!(obs && s && Date.now() - obs.t < 45 * 60e3);
    if (!model && !fresh) throw modelErr ?? new Error('no weather from the model or the stations');
    const value: any = { ...(model?.value ?? {}) };
    if (fresh) {
      Object.assign(value, observed(s!));
      value.station = { id: s!.id, name: s!.name, km: Math.round(km(s!, CENTER) * 10) / 10 };
      value.sources = [`KNMI ${s!.name} (${s!.id}), measured`, ...(model ? ['Open-Meteo (model) for the rest'] : [])];
      ctx.env('weather-stations', obs!.stations.filter((x) => km(x, CENTER) < NEAR_KM && ok(x.v.ta)).map((x) => ({ id: x.id, name: x.name, lat: x.lat, lon: x.lon, km: Math.round(km(x, CENTER)), ...observed(x) })), obs!.t, 'observed');
    }
    ctx.env('weather', Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined && v !== null)), fresh ? obs!.t : model!.t, fresh ? 'observed' : 'estimated');
  },
});
