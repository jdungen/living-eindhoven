/**
 * Reading the KNMI 10-minute station observations (dataset 10-minute-in-situ-meteorological-observations, NetCDF4 = HDF5).
 * One file per 10 minutes with every automatic station in the Netherlands; each variable is [station][time].
 */

export interface Station {
  id: string; name: string; lat: number; lon: number;
  /** measured values; NaN where the station does not measure it or had no value */
  v: Record<string, number>;
}
export interface StationFile { t: number; stations: Station[] }

/** The variables we use (KNMI name -> meaning, unit). */
export const VARS = ['ta', 'td', 'rh', 'ff', 'dd', 'fx', 'pp', 'vv', 'n', 'ww', 'qg', 'ss', 'rg', 'pr', 'R1H'] as const;

export async function readStations(bytes: Uint8Array): Promise<StationFile> {
  const h5: any = await import('h5wasm/node'); await h5.ready;
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'knmi-')), path = join(dir, 'o.nc'); writeFileSync(path, bytes);
  const f = new h5.File(path, 'r');
  try {
    const arr = (k: string): any[] => { const d = f.get(k); return d ? Array.from(d.value as ArrayLike<any>) : []; };
    const ids = arr('station').map(String), names = arr('stationname').map(String), lat = arr('lat').map(Number), lon = arr('lon').map(Number);
    const cols = Object.fromEntries(VARS.map((k) => [k, arr(k).map((x) => (x === null || x === undefined ? NaN : Number(x)))]));
    const t = Date.UTC(1950, 0, 1) + Number(arr('time')[0]) * 1000;
    return { t, stations: ids.map((id, i) => ({ id, name: names[i] ?? id, lat: lat[i], lon: lon[i], v: Object.fromEntries(VARS.map((k) => [k, cols[k][i] ?? NaN])) })) };
  } finally { f.close(); rmSync(dir, { recursive: true, force: true }); }
}

type Wx = 'clear' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'sleet' | 'thunder';
/**
 * Present weather from the automatic sensor (WaWa, WMO code table 4680) to the condition the scene draws. Codes 20-26 are
 * about the past hour, not now, so they fall back to the cloud cover.
 */
export function wawa(ww: number, okta: number): Wx | undefined {
  if (!Number.isFinite(ww)) return undefined;
  if (ww >= 90) return 'thunder';
  if (ww >= 70 && ww <= 78) return 'snow';
  if (ww >= 85 && ww <= 87) return 'snow';
  if ([54, 55, 56, 64, 65, 66, 67, 68].includes(ww)) return 'sleet';
  if ((ww >= 40 && ww <= 68) || (ww >= 80 && ww <= 84) || ww === 89) return 'rain';
  if (ww >= 30 && ww <= 35) return 'fog';
  return Number.isFinite(okta) && okta >= 5 ? 'cloudy' : 'clear';
}

/** Distance in km. */
export const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180)));
