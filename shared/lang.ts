import { CITY } from './city.ts';
/**
 * The language the page is in. A city lists the ones it offers in city.json ("languages": ["en", "nl"]) and ships
 * /lang/<language>.json for each; the first is what the server writes in. The visitor's choice is kept, and until there is
 * one the browser's language decides. A city with no list stays as it is written, with no button.
 */
export const LANGS: readonly string[] = CITY.languages ?? [];
export const pickLang = (langs: readonly string[], saved: unknown, wants: readonly string[]) => langs.length < 2 ? langs[0] ?? 'en' : typeof saved === 'string' && langs.includes(saved) ? saved : wants.map((w) => w.slice(0, 2).toLowerCase()).find((w) => langs.includes(w)) ?? langs[0];
const saved = () => { try { return JSON.parse(localStorage.getItem('lb.lang') ?? 'null'); } catch { return null; } };
export const LANG = typeof document === 'undefined' ? LANGS[0] ?? 'en' : pickLang(LANGS, saved(), navigator.languages ?? [navigator.language]);
