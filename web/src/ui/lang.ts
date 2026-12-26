import { LANG, LANGS } from '../../../shared/lang.ts';
import { CITY } from '../../../shared/city.ts';

/**
 * The page in another language. The engine and the adapters write their texts where they are used; this looks at what
 * reaches the page and puts it in the visitor's language by the city's list for it (/lang/<language>.json):
 *   text   whole texts, as written
 *   like   texts with something in them: a pattern and what to make of it; what $1 to $9 stand for is looked up too
 *   swap   lists of known words: a pattern the whole text has to fit, and the words to change in it
 *   last   small things in any text, such as a decimal comma
 * A text that is in none of them stays as it is: names, and what a source says in its own words. Anything under
 * translate="no" is left alone, as the map's own labels are.
 */
export interface Words { text: Record<string, string>; like?: [string, string][]; swap?: [string, Record<string, string>][]; last?: [string, string][] }
export type Tr = (s: string) => string;

export function translator(w: Words): Tr {
  const text = new Map(Object.entries(w.text)), like = (w.like ?? []).map(([a, b]) => [new RegExp(a, 's'), b] as const), last = (w.last ?? []).map(([a, b]) => [new RegExp(a, 'g'), b] as const);
  const swap = (w.swap ?? []).map(([a, m]) => [new RegExp(a, 's'), new RegExp(`(?<![\\w-])(?:${Object.keys(m).sort((p, q) => q.length - p.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'gi'), new Map(Object.entries(m).map(([k, v]) => [k.toLowerCase(), v])), m] as const);
  // a word listed in lower case keeps the capital it had; one listed with a capital (a weekday) becomes what is listed
  const cap = (s: string, as: string, m: Record<string, string>) => (/^[A-Z]/.test(as) && !(as in m) ? s.replace(/^./, (c) => c.toUpperCase()) : s);
  const one = (s: string, deep: number): string => {
    const core = s.trim(); if (!core || !/[a-z]/i.test(core)) return s; const put = (t: string) => s.replace(core, () => t);
    const t = text.get(core); if (t !== undefined) return put(t);
    for (const [re, to] of like) { const m = re.exec(core); if (m) return put(to.replace(/\$(\d)/g, (_x, i) => (m[+i] == null ? '' : deep ? one(m[+i], deep - 1) : m[+i]))); }
    for (const [re, find, map, m] of swap) if (re.test(core)) return put(core.replace(find, (x) => cap(map.get(x.toLowerCase())!, x, m)));
    if (deep && core.includes(' · ')) return put(core.split(' · ').map((p) => one(p, deep - 1)).join(' · '));
    return s;
  };
  const memo = new Map<string, string>();
  return (s) => { let t = memo.get(s); if (t === undefined) { t = one(s, 3); for (const [re, to] of last) t = t.replace(re, to); if (memo.size > 4000) memo.clear(); memo.set(s, t); } return t; };
}

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'label'];
let tr: Tr = (s) => s;
/** For the few texts that never reach the page as text, such as a notification. */
export const say: Tr = (s) => tr(s);
const off = (n: Node | null) => !!(n instanceof Element ? n : n?.parentElement)?.closest('[translate="no"], script, style, noscript');
function attrs(e: Element) { for (const a of ATTRS) { const v = e.getAttribute(a); if (v) { const t = tr(v); if (t !== v) e.setAttribute(a, t); } } if (e instanceof HTMLInputElement && e.type === 'submit') { const t = tr(e.value); if (t !== e.value) e.value = t; } }
function put(n: Node) { const v = n.nodeValue ?? '', t = tr(v); if (t !== v) n.nodeValue = t; }
function walk(n: Node) {
  if (off(n)) return; if (n.nodeType === 3) { put(n); return; } if (!(n instanceof Element)) return; attrs(n);
  const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (q) => (q instanceof Element && q.matches('[translate="no"], script, style, noscript') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  for (let q = w.nextNode(); q; q = w.nextNode()) if (q.nodeType === 3) put(q); else attrs(q as Element);
}
/** Called once, before anything is drawn. What is already on the page is changed when the list arrives; the rest as it comes, before it is painted. */
export async function speak() {
  if (LANGS.length < 2) return; document.documentElement.lang = LANG;
  try {
    const r = await fetch(`/lang/${LANG}.json`); if (!r.ok) return; const w = (await r.json()) as Words;
    // in the language the engine is written in, the city's own words for the Layers panel go back to the engine's
    if (LANG === LANGS[0]) w.text = { ...Object.fromEntries(Object.entries(CITY.text?.ui ?? {}).map(([a, b]) => [b, a])), ...w.text };
    tr = translator(w);
  } catch { return; }
  new MutationObserver((l) => { for (const m of l) { if (m.type === 'childList') m.addedNodes.forEach(walk); else if (off(m.target)) continue; else if (m.type === 'characterData') put(m.target); else attrs(m.target as Element); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
}
/** A button to the next language; the page is read again in it, at the same place. */
export function langButton(cls = 'ib'): HTMLElement | null {
  if (LANGS.length < 2) return null; const to = LANGS[(LANGS.indexOf(LANG) + 1) % LANGS.length], b = document.createElement('button');
  const name = new Intl.DisplayNames([to], { type: 'language' }).of(to) ?? to; b.className = `${cls} lang`; b.id = 'b-lang'; b.lang = to; b.title = name; b.setAttribute('aria-label', name); b.setAttribute('translate', 'no'); b.textContent = to.toUpperCase();
  b.addEventListener('click', () => { try { localStorage.setItem('lb.lang', JSON.stringify(to)); } catch { return; } location.reload(); }); return b;
}
