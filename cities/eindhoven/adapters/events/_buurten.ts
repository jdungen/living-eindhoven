import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { toLat, toLon, toX, toZ } from '../../../../shared/geo.ts';

/**
 * Which CBS neighbourhood (buurt) a point lies in, from the same grid the Buurtcijfers panel paints
 * (static/stats/buurten.png and .json, made by bake/cbs.py from the CBS Wijk- en Buurtkaart, CC BY 4.0): one pixel per
 * 20 m, its red and green bytes the neighbourhood's place in the list. Points outside the grid get nothing.
 */
export interface Zone { code: string; buurt: string; gemeente: string; wijk: string }
export interface Grid { box: number[]; w: number; h: number; cell: number; zones: [string, string, string, number, number, string][] }

/** The pixels of an 8-bit RGB or RGBA PNG without interlacing, as written by the bake. */
export function decodePng(buf: Buffer): { w: number; h: number; ch: number; px: Uint8Array } {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let o = 8, w = 0, h = 0, ch = 0; const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); const depth = data[8], ct = data[9]; ch = ct === 2 ? 3 : ct === 6 ? 4 : 0; if (depth !== 8 || !ch || data[12]) throw new Error('unsupported PNG'); }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), px = new Uint8Array(w * h * ch), stride = w * ch;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[row + x - ch] : 0, b = y ? px[row - stride + x] : 0, c = x >= ch && y ? px[row - stride + x - ch] : 0, v = raw[src + x];
      let p = v;
      if (f === 1) p = v + a; else if (f === 2) p = v + b; else if (f === 3) p = v + ((a + b) >> 1);
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      px[row + x] = p & 255;
    }
  }
  return { w, h, ch, px };
}

export class Buurten {
  private ids: Uint16Array;
  constructor(private g: Grid, png: Buffer) {
    const d = decodePng(png); if (d.w !== g.w || d.h !== g.h) throw new Error('buurten grid and picture differ in size');
    this.ids = new Uint16Array(d.w * d.h); for (let i = 0; i < this.ids.length; i++) this.ids[i] = d.px[i * d.ch] | (d.px[i * d.ch + 1] << 8);
  }
  static load(dir = new URL('../../static/stats/', import.meta.url)): Buurten | undefined {
    try { return new Buurten(JSON.parse(readFileSync(new URL('buurten.json', dir), 'utf8')), readFileSync(new URL('buurten.png', dir))); } catch { return undefined; }
  }
  /** The middle of each municipality and district, from the label points of its neighbourhoods: "Helmond" and
   *  "Helmond/Wijk 10 Binnenstad", as [lat, lon]. */
  centres(only?: string[]): Record<string, [number, number]> {
    const acc = new Map<string, [number, number, number]>();
    for (const z of this.g.zones) {
      if (only && !only.includes(z[2])) continue;
      for (const k of [z[2], `${z[2]}/${z[5]}`]) { const a = acc.get(k) ?? [0, 0, 0]; a[0] += z[3]; a[1] += z[4]; a[2]++; acc.set(k, a); }
    }
    return Object.fromEntries([...acc].map(([k, [x, y, n]]) => [k, [+toLat(-y / n).toFixed(5), +toLon(x / n).toFixed(5)]]));
  }
  /** The neighbourhood under a point. Index 0 is "none"; zone i is stored as i + 1, as the panel reads it. */
  at(lat: number, lon: number): Zone | undefined {
    const g = this.g, x = toX(lon), y = -toZ(lat), col = Math.floor((x - g.box[0]) / g.cell), row = Math.floor((g.box[3] - y) / g.cell);
    if (col < 0 || row < 0 || col >= g.w || row >= g.h) return undefined;
    const v = this.ids[row * g.w + col]; const z = v > 0 ? g.zones[v - 1] : undefined;
    return z ? { code: z[0], buurt: z[1], gemeente: z[2], wijk: z[5] } : undefined;
  }
}
