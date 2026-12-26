import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { colorOf, meanOf, valueOf, type Field } from '../../../web/src/ui/fields.ts';
import { order, partyColors, share, sum, type Votes, winners } from '../../../web/src/ui/votes.ts';

const at = (f: string) => new URL(`../static/stats/${f}`, import.meta.url), read = (f: string) => JSON.parse(readFileSync(at(f), 'utf8'));
const grid = read('buurten.json') as { w: number; h: number; box: number[] };

describe('noise and heat', () => {
  const { fields } = read('velden.json') as { fields: Field[] };
  it('has both maps, on the grid of the neighbourhood figures', () => {
    expect(fields.map((f) => f.id)).toEqual(['geluid', 'hitte']);
    for (const f of fields) { expect(existsSync(at(`veld-${f.id}.png`))).toBe(true); const b = readFileSync(at(`veld-${f.id}.png`)); expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([grid.w, grid.h]); expect(f.src).toMatch(/RIVM/); expect(f.note).toMatch(/[Bb]erekend/); }
  });
  it('reads a grey level back to its value, and keeps no value apart from zero', () => {
    const [n, t] = fields; expect(valueOf(n, 0)).toBeNull(); expect(valueOf(n, 1)).toBe(n.min); expect(valueOf(n, 36)).toBe(55); expect(valueOf(t, 1)).toBe(0); expect(valueOf(t, 106)).toBeCloseTo(2.1);
    expect(valueOf(n, 255)!).toBeGreaterThan(n.hi); expect(valueOf(t, 255)!).toBeGreaterThan(t.hi);
  });
  it('colours the ends of the scale with its first and last colour', () => {
    const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    for (const f of fields) { expect(hex(colorOf(f, f.lo - 5))).toBe(f.stops[0]); expect(hex(colorOf(f, f.hi + 5))).toBe(f.stops.at(-1)); }
  });
  it('averages only the cells of the neighbourhood that have a value', () => {
    expect(meanOf(fields[0], new Uint8Array([31, 0, 41, 90]), new Uint16Array([7, 7, 7, 8]), 7)).toBe(55); expect(meanOf(fields[0], new Uint8Array([0]), new Uint16Array([7]), 7)).toBeNull();
  });
});

describe('the council election of 2026', () => {
  const d = read('stemmen.json') as Votes;
  it('covers Eindhoven, Helmond and Oirschot, inside the frame', () => {
    expect(d.date).toBe('2026-03-18'); for (const t of ['Eindhoven', 'Helmond', 'Oirschot']) expect(d.towns.map((x) => x.name)).toContain(t);
    for (const p of d.places) { expect(p.x).toBeGreaterThan(grid.box[0]); expect(p.x).toBeLessThan(grid.box[2]); expect(p.y).toBeGreaterThan(grid.box[1]); expect(p.y).toBeLessThan(grid.box[3]); expect(sum(p.v)).toBeGreaterThan(0); }
  });
  it('adds up for Eindhoven: the places and what has no place are the total', () => {
    const i = d.towns.findIndex((t) => t.name === 'Eindhoven'), t = d.towns[i]; expect(sum(t.votes)).toBe(t.total);
    expect(d.places.filter((p) => p.t === i).reduce((a, p) => a + sum(p.v), 0) + t.unplaced[1]).toBe(t.total);
  });
  it('lists the parties of Eindhoven first, by votes', () => { const o = order(d), e = d.towns.find((t) => t.name === 'Eindhoven')!; expect(o.slice(0, 3)).toEqual(e.votes.slice(0, 3).map(([p]) => p)); expect(new Set(o).size).toBe(o.length); });
  it('names the party that came first at most polling stations first', () => {
    const p = (q: number) => ({ t: 0, n: '', x: 0, y: 0, s: [], v: [[q, 9], [1, 2]] as [number, number][] }); expect(winners({ ...d, places: [p(4), p(3), p(3), { ...p(5), v: [] }] })).toEqual([3, 4]);
  });
  it('gives a share of the votes at a place, and a party its colour', () => { expect(share([[2, 30], [5, 10]], 5)).toBe(0.25); expect(share([], 5)).toBe(0); const c = partyColors(d), of = (n: string) => c[d.parties.indexOf(n)]; expect(c.length).toBe(d.parties.length); expect(c.every(Boolean)).toBe(true); expect(of('D66')).not.toBe(of('VVD'));
    // a local party that happens to be called PRO is not GroenLinks/PvdA, which goes by that name since
    expect(of('PRO Eindhoven')).not.toBe(c[d.parties.findIndex((p) => p.startsWith('GroenLinks /'))]); });
});
