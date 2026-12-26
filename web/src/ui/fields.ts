import { h } from './dom.ts';
import { LOCALE } from '../../../shared/units.ts';

/** A figure of the data layer that is not one number per neighbourhood: a raster (fields.ts) or votes by place (votes.ts). */
export interface Extra {
  id: string; label: string; group: string;
  /** draw or clear what it adds to the scene */ show?(on: boolean): void;
  /** paint the ground texture, RGBA per cell */ paint(out: Uint8Array): void;
  /** the panel under the choice of figure; `again` draws both once more */ render(again: () => void): (Node | null)[];
  /** a click on the map: on the screen, and in the grid's cells (-1 outside it) */ click(cx: number, cy: number, cell: number): void;
}
export interface Field { id: string; label: string; unit: string; digits: number; min: number; step: number; lo: number; hi: number; stops: string[]; src: string; note: string }

export const valueOf = (f: Field, q: number): number | null => (q ? f.min + (q - 1) * f.step : null);
export function colorOf(f: Field, v: number): [number, number, number] {
  const n = f.stops.length - 1, t = Math.min(0.9999, Math.max(0, (v - f.lo) / (f.hi - f.lo))) * n, i = Math.floor(t), c = [f.stops[i], f.stops[i + 1]].map((s) => [1, 3, 5].map((k) => parseInt(s.slice(k, k + 2), 16)));
  return [0, 1, 2].map((k) => Math.round(c[0][k] + (c[1][k] - c[0][k]) * (t - i))) as [number, number, number];
}
/** Mean of a raster over the cells of one neighbourhood. */
export function meanOf(f: Field, q: Uint8Array, ids: Uint16Array, id: number): number | null {
  let s = 0, n = 0; for (let i = 0; i < q.length; i++) if (q[i] && ids[i] === id) { s += q[i]; n++; } return n ? f.min + (s / n - 1) * f.step : null;
}

/** Rasters on the grid of buurten.json (stats/velden.json with a grey picture each, made by the city's bake). */
export async function loadFields(g: { w: number; h: number; ids: Uint16Array; name: (id: number) => string }): Promise<Extra[]> {
  let fields: Field[]; try { const r = await fetch('/stats/velden.json'); if (!r.ok) return []; fields = ((await r.json()) as { fields: Field[] }).fields; } catch { return []; }
  return fields.map((f): Extra => {
    let q: Uint8Array | null = null, busy = false, failed = false, from = 0, at = -1, avg: number | null = null;
    const fmt = (v: number) => v.toLocaleString(LOCALE, { maximumFractionDigits: f.digits }) + ' ' + f.unit;
    // the picture is fetched when the map is first asked for
    async function need(again: () => void) {
      if (q || busy) return; busy = true;
      try {
        const img = new Image(); img.src = `/stats/veld-${f.id}.png`; await img.decode(); const cv = document.createElement('canvas'); cv.width = g.w; cv.height = g.h;
        const cx = cv.getContext('2d', { willReadFrequently: true })!; cx.drawImage(img, 0, 0); const px = cx.getImageData(0, 0, g.w, g.h).data, a = new Uint8Array(g.w * g.h); for (let i = 0; i < a.length; i++) a[i] = px[i * 4]; q = a;
      } catch { failed = true; } finally { busy = false; }
      again();
    }
    return {
      id: f.id, label: f.label, group: 'Geluid en hitte',
      paint(out) {
        const col = new Uint8Array(256 * 4), least = f.lo + (f.hi - f.lo) * from;
        for (let k = 1; k < 256; k++) { const v = valueOf(f, k)!; col.set(from > 0 && v < least - 1e-9 ? [70, 72, 78, 205] : [...colorOf(f, v), 235], k * 4); }
        if (!q) { out.fill(0); return; }
        for (let i = 0; i < q.length; i++) { const o = q[i] * 4, p = i * 4; out[p] = col[o]; out[p + 1] = col[o + 1]; out[p + 2] = col[o + 2]; out[p + 3] = col[o + 3]; }
      },
      render(again) {
        if (!q && !failed) void need(again);
        const v = at >= 0 && q ? valueOf(f, q[at]) : null, name = at >= 0 ? g.name(g.ids[at]) : '', flt = () => (from > 0 ? `Vanaf ${fmt(f.lo + (f.hi - f.lo) * from)}` : 'Alles getoond');
        const lab = h('p', { class: 'flt' }, flt());
        return [
          h('div', { class: 'ramp', style: `background:linear-gradient(90deg,${f.stops.join(',')})` }),
          h('div', { class: 'ends' }, h('span', {}, `${fmt(f.lo)}${f.lo > f.min ? ' of minder' : ''}`), h('span', {}, `${fmt(f.hi)} of meer`)),
          h('label', {}, 'Alleen tonen vanaf', h('input', { type: 'range', min: 0, max: 1, step: 0.02, value: String(from), 'aria-label': 'Alleen tonen vanaf', onchange: (e: Event) => { from = +(e.target as HTMLInputElement).value; again(); }, oninput: (e: Event) => { from = +(e.target as HTMLInputElement).value; lab.textContent = flt(); } })), lab,
          failed ? h('p', { class: 'hint' }, 'De kaart kon niet worden geladen.') : !q ? h('p', { class: 'hint' }, 'Kaart laden…')
            : at < 0 ? h('p', { class: 'hint' }, 'Klik op de kaart voor de waarde op die plek.')
            : h('div', { class: 'zone' }, h('b', {}, v == null ? 'Geen waarde op deze plek' : fmt(v) + (v === f.min && f.min > 0 ? ' of minder' : '')), name ? h('span', {}, name) : null, avg != null ? h('p', {}, `Gemiddeld in deze buurt: ${fmt(avg)}`) : null, h('button', { class: 'clr', onclick: () => { at = -1; again(); } }, 'Selectie wissen')),
          h('p', { class: 'hint' }, f.note), h('small', { class: 'src' }, f.src + '.'),
        ];
      },
      click(_x, _y, cell) { if (cell < 0 || !q) return; at = cell; avg = g.ids[cell] ? meanOf(f, q, g.ids, g.ids[cell]) : null; },
    };
  });
}
