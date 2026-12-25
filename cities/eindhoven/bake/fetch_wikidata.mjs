// What Wikidata (CC0) knows in the area: names, Dutch and English Wikipedia articles, pictures on Commons, monument numbers.
//   CITY=eindhoven node cities/eindhoven/bake/fetch_wikidata.mjs <OUT>/wikidata.json     read by stories.py
// Only the list is fetched. The words and pictures are asked for one at a time when somebody opens a card (server/src/main.ts).
import { readFileSync, writeFileSync } from 'node:fs';
const { bounds: B } = JSON.parse(readFileSync(new URL('../city.json', import.meta.url), 'utf8'));
const rest = (ms) => new Promise((r) => setTimeout(r, ms)), id = (u) => u.split('/').pop();
async function ask(query) {
  for (let n = 1; n <= 6; n++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', signal: AbortSignal.timeout(65000), headers: { 'user-agent': 'open-data-client/1.0', accept: 'application/sparql-results+json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query }) });
      if (r.ok) { const j = await r.json(); await rest(1500); return j.results.bindings; }
      console.log('http', r.status);
    } catch (e) { console.log(String(e)); }
    await rest(6000 * n);
  }
  throw new Error('wikidata did not answer');
}
// the query service times out on the whole area at once, so it is asked in squares
const items = {}, K = 4, title = (u) => decodeURIComponent(u.split('/wiki/')[1]).replace(/_/g, ' ');
for (let i = 0; i < K; i++) for (let j = 0; j < K; j++) {
  const at = (a, b, k) => a + ((b - a) * k) / K, w = at(B.west, B.east, i), e = at(B.west, B.east, i + 1), s = at(B.south, B.north, j), n = at(B.south, B.north, j + 1);
  for (const b of await ask(`SELECT ?item ?loc ?nl ?en ?anl ?aen ?image ?type ?rm WHERE {
    SERVICE wikibase:box { ?item wdt:P625 ?loc . bd:serviceParam wikibase:cornerSouthWest "Point(${w} ${s})"^^geo:wktLiteral . bd:serviceParam wikibase:cornerNorthEast "Point(${e} ${n})"^^geo:wktLiteral . }
    OPTIONAL { ?item rdfs:label ?nl . FILTER(LANG(?nl)="nl") } OPTIONAL { ?item rdfs:label ?en . FILTER(LANG(?en)="en") } OPTIONAL { ?item wdt:P18 ?image } OPTIONAL { ?item wdt:P31 ?type } OPTIONAL { ?item wdt:P359 ?rm }
    OPTIONAL { ?anl schema:about ?item ; schema:isPartOf <https://nl.wikipedia.org/> } OPTIONAL { ?aen schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> } }`)) {
    const q = id(b.item.value), [, lon, lat] = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.loc.value), t = (items[q] ??= { q, lon: +lon, lat: +lat, t: [] });
    if (b.nl) t.nl = b.nl.value; if (b.en) t.en = b.en.value; if (b.anl) t.anl = title(b.anl.value); if (b.aen) t.aen = title(b.aen.value); if (b.rm) t.rm = b.rm.value;
    if (b.image) t.i ??= decodeURIComponent(b.image.value.split('/Special:FilePath/')[1]); if (b.type && !t.t.includes(id(b.type.value))) t.t.push(id(b.type.value));
  }
  console.log(`square ${i},${j}: ${Object.keys(items).length} so far`);
}
// kinds of thing that are an "architectural structure" (b), and structures that are no longer there (x)
const all = async (l, k, q) => { const out = new Set(); for (let i = 0; i < l.length; i += k) for (const b of await ask(q(l.slice(i, i + k).map((x) => 'wd:' + x).join(' ')))) out.add(id(b.o.value)); return out; };
const built = await all([...new Set(Object.values(items).flatMap((v) => v.t))], 25, (v) => `SELECT ?o WHERE { VALUES ?o { ${v} } ?o wdt:P279* wd:Q811979 }`);
const out = Object.values(items).filter((v) => v.anl || v.aen || v.i).map((v) => ({ ...v, b: v.t.some((t) => built.has(t)) ? 1 : 0 }));
const gone = await all(out.filter((v) => v.b).map((v) => v.q), 250, (v) => `SELECT DISTINCT ?o WHERE { VALUES ?o { ${v} } { ?o wdt:P576 ?d } UNION { ?o wdt:P5816 wd:Q56556915 } }`);
for (const v of out) if (gone.has(v.q)) v.x = 1;
writeFileSync(process.argv[2], JSON.stringify(out));
console.log(out.length, 'kept,', out.filter((v) => v.b).length, 'structures,', gone.size, 'of them gone');
