import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { BOUNDS } from '../../../../shared/model.ts';
import { readRadar, resample } from './_radar.ts';

/**
 * Rain per place, from the KNMI precipitation radar: the gauge-corrected 5-minute accumulations over the Netherlands
 * (dataset nl_rdr_data_rtcor_5m, 1 km, eight Dutch, Belgian and German radars, CC BY 4.0). A file comes every 5 minutes,
 * about 1.5 minutes after the interval ends. The adapter resamples it onto a grid of about half a kilometre over the
 * city's bounds; the scene lets the drops fall only where that grid has rain, and the Precipitation radar layer drapes it.
 *
 * The radar sees 1 km squares, about 1.5 km up. Rain can land a few hundred metres downwind of where it was measured, so
 * differences finer than a kilometre are not in this data.
 */
const API = 'https://api.dataplatform.knmi.nl/open-data/v1/datasets/nl_rdr_data_rtcor_5m/versions/1.0/files';
let last: { file: string; value: any; t: number } | undefined;

export default defineAdapter({
  id: 'knmi-radar',
  intervalMs: 2.5 * 60e3,
  staleAfterMs: 30 * 60e3,
  requires: ['KNMI_API_KEY'],
  async poll(ctx) {
    const headers = { Authorization: ctx.secret('KNMI_API_KEY')! };
    const list = await ctx.json(`${API}?orderBy=created&sorting=desc&maxKeys=3`, { headers });
    const file = (list.files ?? []).map((f: any) => String(f.filename)).find((n: string) => /\.h5$/.test(n));
    if (!file) throw new Error('no radar file in the KNMI listing');
    if (last?.file !== file) {
      const u = await ctx.json(`${API}/${encodeURIComponent(file)}/url`, { headers });
      const bytes = await ctx.buffer(u.temporaryDownloadUrl, { timeoutMs: 30e3, maxBytes: 5e6 });
      const r = await readRadar(bytes);
      if (!Number.isFinite(r.t)) throw new Error(`no time in ${file}`);
      const m = 0.02; // a margin, so drops at the edge of the view still find a cell
      const g = resample(r.mmh, r.grid, { west: BOUNDS.west - m, south: BOUNDS.south - m, east: BOUNDS.east + m, north: BOUNDS.north + m });
      last = { file, t: r.t, value: { ...g, provider: 'KNMI precipitation radar (gauge-corrected 5-minute accumulation, 1 km)', units: 'mm/h ×10 per byte, 255 = no data', attribution: 'KNMI, CC BY 4.0', file } };
    }
    ctx.env('rain-grid', last!.value, last!.t);
  },
});
