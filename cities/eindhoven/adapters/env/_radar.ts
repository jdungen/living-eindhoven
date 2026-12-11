/**
 * Reading a KNMI radar composite (KNMI HDF5) and turning it into a small rain grid over the city.
 *
 * The composites are a 1 km grid on a polar stereographic projection (north pole, true at 60° N). This file holds the
 * projection, the calibration and the resampling; the adapter in radar.ts only fetches. Kept free of network code so
 * the tests can run it on a sample file.
 */

/** KNMI's ellipsoid for the radar grid, in km (from the file's projection_proj4_params). */
export interface Proj { a: number; b: number; lat0ts: number; lon0: number }
export const KNMI_PROJ: Proj = { a: 6378.14, b: 6356.75, lat0ts: 60, lon0: 0 };

const D = Math.PI / 180;
/** Parse "+proj=stere +lat_0=90 +lon_0=0 +lat_ts=60 +a=6378.14 +b=6356.75 ...". */
export function parseProj(s: string | undefined): Proj {
  const g = (k: string) => { const m = new RegExp(`\\+${k}=([-\\d.]+)`).exec(s ?? ''); return m ? +m[1] : undefined; };
  // the files give the ellipsoid in metres next to +units=km; the grid itself is in km
  const km = (v: number | undefined, d: number) => (v === undefined ? d : v > 1e5 ? v / 1000 : v);
  return { a: km(g('a'), KNMI_PROJ.a), b: km(g('b'), KNMI_PROJ.b), lat0ts: g('lat_ts') ?? KNMI_PROJ.lat0ts, lon0: g('lon_0') ?? KNMI_PROJ.lon0 };
}

/** Ellipsoidal north polar stereographic, lon/lat in degrees -> x/y in km. */
export function stere(lon: number, lat: number, p: Proj = KNMI_PROJ): [number, number] {
  const e = Math.sqrt(1 - (p.b * p.b) / (p.a * p.a));
  const t = (f: number) => Math.tan(Math.PI / 4 - f / 2) / Math.pow((1 - e * Math.sin(f)) / (1 + e * Math.sin(f)), e / 2);
  const m = (f: number) => Math.cos(f) / Math.sqrt(1 - e * e * Math.sin(f) ** 2);
  const fc = p.lat0ts * D, rho = (p.a * m(fc) * t(lat * D)) / t(fc), l = (lon - p.lon0) * D;
  return [rho * Math.sin(l), -rho * Math.cos(l)];
}

/** Where a pixel sits: column/row (0-based, at the pixel's centre) for a projected x/y. */
export interface Grid { cols: number; rows: number; colOff: number; rowOff: number; px: number; py: number; proj: Proj }
export function pixelOf(x: number, y: number, g: Grid): [number, number] {
  // KNMI: x = (col + colOff) * px, y = (row + rowOff) * py, with py negative (rows run south)
  return [x / g.px - g.colOff - 0.5, y / g.py - g.rowOff - 0.5];
}

/** "GEO=0.500000*PV+-32.000000" -> [0.5, -32]. */
export function parseCalibration(s: string | undefined): [number, number] | undefined {
  const m = /GEO\s*=\s*([-\d.eE+]+)\s*\*\s*PV\s*\+?\s*([-\d.eE+]+)/.exec(s ?? '');
  return m ? [+m[1], +m[2]] : undefined;
}

/** Reflectivity (dBZ) to rain rate (mm/h), Marshall-Palmer Z = 200 R^1.6, the relation KNMI uses for its composites. */
export const mmh = (dbz: number) => (dbz < 7 ? 0 : Math.pow(Math.pow(10, dbz / 10) / 200, 1 / 1.6));

export interface RainGrid {
  /** lon/lat of the grid's edges */
  bounds: { west: number; south: number; east: number; north: number };
  w: number; h: number;
  /** row-major from the north-west corner; each byte is mm/h × 10 (so 0-25.5 mm/h), 255 = no radar data */
  data: string;
  /** largest rate in the grid and share of cells with any rain, for the side panel */
  maxMmH: number; wetShare: number;
}

/**
 * Resample the radar onto a regular lon/lat grid of about `km` per cell over `b`, bilinear between radar pixels.
 * `value(col,row)` gives mm/h at a radar pixel or NaN where there is no data.
 */
export function resample(value: (c: number, r: number) => number, g: Grid, b: RainGrid['bounds'], km = 0.5): RainGrid {
  const midLat = (b.south + b.north) / 2;
  const w = Math.max(2, Math.round(((b.east - b.west) * 111.32 * Math.cos(midLat * D)) / km));
  const h = Math.max(2, Math.round(((b.north - b.south) * 110.57) / km));
  const out = new Uint8Array(w * h); let max = 0, wet = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const lon = b.west + ((i + 0.5) / w) * (b.east - b.west), lat = b.north - ((j + 0.5) / h) * (b.north - b.south);
    const [x, y] = stere(lon, lat, g.proj), [c, r] = pixelOf(x, y, g);
    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0;
    let s = 0, n = 0;
    for (const [dc, dr, wt] of [[0, 0, (1 - fc) * (1 - fr)], [1, 0, fc * (1 - fr)], [0, 1, (1 - fc) * fr], [1, 1, fc * fr]] as const) {
      const cc = c0 + dc, rr = r0 + dr; if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue;
      const v = value(cc, rr); if (!Number.isFinite(v)) continue; s += v * wt; n += wt;
    }
    if (n < 0.25) { out[j * w + i] = 255; continue; }
    const v = s / n; out[j * w + i] = Math.min(254, Math.round(v * 10)); if (v > max) max = v; if (v >= 0.1) wet++;
  }
  return { bounds: { ...b }, w, h, data: Buffer.from(out).toString('base64'), maxMmH: Math.round(max * 10) / 10, wetShare: Math.round((wet / (w * h)) * 100) / 100 };
}

/** Rain at a lon/lat from a grid (mm/h), or undefined outside it or where the radar had no data. */
export function rainAt(g: RainGrid, lon: number, lat: number, bytes = Buffer.from(g.data, 'base64')): number | undefined {
  const b = g.bounds; if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) return undefined;
  const i = Math.min(g.w - 1, Math.floor(((lon - b.west) / (b.east - b.west)) * g.w)), j = Math.min(g.h - 1, Math.floor(((b.north - lat) / (b.north - b.south)) * g.h));
  const v = bytes[j * g.w + i]; return v === 255 ? undefined : v / 10;
}

/** Attribute value as a plain string or number, whatever h5wasm hands back. */
export const attr = (v: unknown): any => (ArrayBuffer.isView(v) || Array.isArray(v) ? (v as any)[0] : v);

/** What one KNMI radar file holds, read with h5wasm. */
export interface RadarFile { grid: Grid; t: number; corners: [number, number][]; mmh: (c: number, r: number) => number; product: string }

/**
 * Open a KNMI radar HDF5 file from bytes. Handles both the gauge-corrected 5-minute accumulation (RAC, mm per 5 min,
 * uint16) and the reflectivity composite (PCP, dBZ, uint8): calibration and missing values come from the file.
 */
export async function readRadar(bytes: Uint8Array): Promise<RadarFile> {
  const h5: any = await import('h5wasm/node'); await h5.ready;
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'knmi-')), path = join(dir, 'r.h5'); writeFileSync(path, bytes);
  const f = new h5.File(path, 'r');
  try {
    const A = (g: string, k: string) => attr(f.get(g)?.attrs?.[k]?.value);
    const proj = parseProj(String(A('geographic/map_projection', 'projection_proj4_params') ?? ''));
    const grid: Grid = {
      cols: +A('geographic', 'geo_number_columns'), rows: +A('geographic', 'geo_number_rows'),
      colOff: +A('geographic', 'geo_column_offset'), rowOff: +A('geographic', 'geo_row_offset'),
      px: +A('geographic', 'geo_pixel_size_x'), py: +A('geographic', 'geo_pixel_size_y'), proj,
    };
    const cornersRaw = f.get('geographic')?.attrs?.geo_product_corners?.value as ArrayLike<number> | undefined;
    const corners: [number, number][] = []; if (cornersRaw) for (let i = 0; i + 1 < cornersRaw.length; i += 2) corners.push([+cornersRaw[i], +cornersRaw[i + 1]]);
    const product = String(A('image1', 'image_product_name') ?? A('overview', 'product_group_name') ?? '');
    const cal = parseCalibration(String(A('image1/calibration', 'calibration_formulas') ?? ''));
    if (!cal) throw new Error('no calibration formula in the radar file');
    const miss = new Set<number>([A('image1/calibration', 'calibration_missing_data'), A('image1/calibration', 'calibration_out_of_image')].filter((v) => v !== undefined && v !== null).map(Number));
    const data = f.get('image1/image_data').value as ArrayLike<number>;
    // the time of the image: "11-DEC-2026;13:25:00.000"
    const when = String(A('overview', 'product_datetime_end') ?? A('image1', 'image_datetime_valid') ?? '');
    const m = /(\d{1,2})-([A-Z]{3})-(\d{4});(\d{2}):(\d{2})/.exec(when), MON = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC';
    const t = m ? Date.UTC(+m[3], MON.indexOf(m[2]) / 3, +m[1], +m[4], +m[5]) : NaN;
    const accum = cal[1] >= 0; // RAC: mm = 0.01·PV; PCP: dBZ = 0.5·PV − 32
    const minutes = Number(A('image1', 'image_accumulation_period') ?? 5) || 5;
    const mmh = (c: number, r: number) => {
      const pv = data[r * grid.cols + c]; if (miss.has(pv) || (!accum && pv === 0)) return NaN;
      const v = cal[0] * pv + cal[1]; return accum ? (v * 60) / minutes : mmhOf(v);
    };
    return { grid, t, corners, mmh, product };
  } finally { f.close(); rmSync(dir, { recursive: true, force: true }); }
}
const mmhOf = (dbz: number) => mmh(dbz);
