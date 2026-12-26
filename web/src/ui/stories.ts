import { LOCALE } from '../../../shared/units.ts';
import type { Artwork, Monument, Person, StoryBook } from '../live/stories.ts';
import { h } from './dom.ts';

/** The cards for a city's stories: one monument, one work of art, or the people a Stolperstein remembers. */
const row = (k: string, v: any) => (v == null || v === '' ? null : h('div', { class: 'row' }, h('dt', {}, k), h('dd', {}, v)));
const rows = (...l: (Node | null)[]) => h('dl', {}, ...(l.filter(Boolean) as Node[]));
const PDF = 'https://beeldmateriaal.eindhoven.nl/monumenten/', pdf = (id: string) => h('a', { href: `${PDF}${id}.pdf`, target: '_blank', rel: 'noopener noreferrer' }, 'Read the file (PDF, Dutch)');
const date = (d: string | null) => (d && /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(d + 'T12:00:00Z').toLocaleDateString(LOCALE, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }) : null);

const monument = (id: string, m: Monument) => [
  rows(row('Status', id.startsWith('GM') ? 'Municipal monument' : 'Building of historic interest'), row('Name', m.n), row('Kind', m.t), row('Address', m.a), row('Built', m.y), row('Architect', m.w), row('Part of', m.c), row('Listed', m.d)),
  h('p', { class: 'credits' }, pdf(id), ' · ', 'Municipality of Eindhoven, public domain')];
const art = (id: string, a: Artwork) => [
  rows(row('Title', a.n), row('Work', a.o), row('Artist', a.w), row('Made', a.y), row('Address', a.a), row('Where', a.l), row('Note', a.r)),
  h('p', { class: 'credits' }, pdf(id), ' · ', 'Municipality of Eindhoven, public domain')];
/** One person, in the plain words of the stone: born when and where, died when and where. */
export function person(p: Person) {
  const [name, born, from, died, where] = p, missing = where === 'Vermist', life = (d: string | null, at: string | null) => [date(d), at].filter(Boolean).join(', ');
  return h('div', { class: 'person' }, h('b', {}, name), h('dl', {}, ...([row('Born', life(born, from)), missing ? row('Died', 'missing') : row('Died', life(died, where))].filter(Boolean) as Node[])));
}

/** The body of the card for a mark on the map, by its number; null when it is not one of ours. */
export function storyCard(book: StoryBook, source: string, ref: string): Node[] | null {
  const s = book.s;
  if (/^heritage-/.test(source) && s.monuments[ref]) return monument(ref, s.monuments[ref]);
  if (/^art-/.test(source) && s.art[ref]) return art(ref, s.art[ref]);
  if (/^stones-/.test(source) && s.stones[ref]) return [...s.stones[ref].p.map(person), h('p', { class: 'credits' }, 'A Stolperstein is a small brass stone in the pavement, at the last home people chose themselves before their persecution under National Socialism. Names and dates as the municipality of Eindhoven records them, public domain.')];
  return null;
}
/** What to add under a building's own record, and the Wikidata item it has, if any. */
export function buildingStories(book: StoryBook, refs: string[]): { parts: Node[]; wiki: string | null } {
  const parts: Node[] = [];
  for (const r of refs.filter((x) => book.s.monuments[x]).slice(0, 2)) parts.push(h('h3', { class: 'part' }, 'Monument'), ...monument(r, book.s.monuments[r]));
  const works = refs.filter((x) => book.s.art[x]).slice(0, 4);
  for (const r of works) parts.push(h('h3', { class: 'part' }, 'Art from the post-war years'), ...art(r, book.s.art[r]));
  const wiki = refs.find((x) => book.s.wiki[x]) ?? null, no = wiki ? book.s.wiki[wiki][5] : null;
  if (no && /^\d{1,7}$/.test(no)) parts.unshift(h('h3', { class: 'part' }, 'National monument'), rows(row('Name', book.s.wiki[wiki!][0])), h('p', { class: 'credits' }, h('a', { href: `https://monumentenregister.cultureelerfgoed.nl/monumenten/${no}`, target: '_blank', rel: 'noopener noreferrer' }, `Rijksmonument ${no}`)));
  return { parts, wiki };
}
