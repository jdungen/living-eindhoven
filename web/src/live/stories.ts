/**
 * What is known about a building beyond the register of buildings: a monument, a work of art on it, a Wikipedia article.
 * A city may ship /stories/stories.json with the app (static files, so no new tiles are needed): each story once, and a list
 * "at" of building middles in scene metres with the stories that belong there. A city without the file simply has none.
 */
export interface Monument { x: number; z: number; /** name */ n?: string; /** address */ a?: string; /** what it is */ t?: string; /** built, as recorded: "ca. 1905", "1910-1916" */ y?: string; /** architect */ w?: string; /** part of */ c?: string; /** year listed */ d?: number }
export interface Artwork { x: number; z: number; /** title */ n?: string; /** what it is made as */ o: string; /** maker */ w?: string; y?: string; a?: string; /** where in or on the building */ l?: string; /** remark of the register: moved, in storage, not visible */ r?: string }
/** name, born, birthplace, died, place of death */
export type Person = [string, string | null, string | null, string | null, string | null];
/** name, English name, has an English article, has a Dutch one, has a picture, national monument number */
export type WikiItem = [string, string | null, number, number, number, string | null];
export interface Stories { monuments: Record<string, Monument>; art: Record<string, Artwork>; stones: Record<string, { x: number; z: number; p: Person[] }>; wiki: Record<string, WikiItem>; at: [number, number, ...string[]][] }

const NEAR = 2, key = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
export class StoryBook {
  private cells = new Map<string, Stories['at']>();
  constructor(readonly s: Stories) { for (const a of s.at) { const k = key(a[0], a[1]), l = this.cells.get(k); if (l) l.push(a); else this.cells.set(k, [a]); } }
  /** The stories of the building whose middle is here (a picked building gives the middle of its box). */
  at(x: number, z: number): string[] {
    let best: string[] = [], bd = NEAR;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const a of this.cells.get(key(x + i * 8, z + j * 8)) ?? []) { const d = Math.hypot(a[0] - x, a[1] - z); if (d < bd) { bd = d; best = a.slice(2) as string[]; } }
    return best;
  }
}
let book: Promise<StoryBook | null> | undefined;
/** Read once, when the first card asks. */
export const stories = () => (book ??= fetch('/stories/stories.json').then(async (r) => (r.ok ? new StoryBook((await r.json()) as Stories) : null)).catch(() => { book = undefined; return null; }));
