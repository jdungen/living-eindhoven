// Probe: run the Gemeenteblad permit adapter's parsing against the live SRU search and print what it finds.
// Usage: CITY=eindhoven npx tsx tools/dev/probe-gemeenteblad.ts
import { TOWNS, dedupe, permitDates, permitFound, permitName, permitRecords, permitText } from '../../cities/eindhoven/adapters/events/gemeenteblad.ts';

const since = new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10);
const q = `c.product-area==officielepublicaties and dt.type="evenementenvergunning" and dt.date>=${since} and (${TOWNS.map((t) => `dt.creator="${t}"`).join(' or ')})`;
const recs: ReturnType<typeof permitRecords> = [];
for (let s = 1; s < 1500; s += 100) {
  const r = await fetch(`https://repository.overheid.nl/sru?query=${encodeURIComponent(q)}&maximumRecords=100&startRecord=${s}&recordSchema=gzd`);
  if (!r.ok) throw new Error(`SRU ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const page = permitRecords(await r.text()); recs.push(...page); if (page.length < 100) break;
}
const local = (t: number) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
let fetched = 0;
for (const r of recs) if (!permitDates(`${r.title}\n${r.abstract}`) && r.pts.length && fetched < 400) { fetched++; r.text = permitText(await (await fetch(r.xml!)).text()); }
const found = dedupe(recs.map((r) => permitFound(r)).filter((f) => !!f));
console.log(`records ${recs.length}, with place ${recs.filter((r) => r.pts.length).length}, texts read ${fetched}, kept (named, dated, in bounds, not over) ${found.length}`);
for (const f of found) console.log(`${f!.id}\t${f!.town}\t${local(f!.start)}..${local(f!.end - 1)}\t${f!.applied ? 'APPLIED\t' : ''}${f!.name}\t| ${recs.find((r) => r.id === f!.id)!.title.slice(0, 160)}`);
console.log('\nDropped, not over (first 60):');
const now = Date.now();
for (const r of recs.filter((r) => !found.some((f) => f!.id === r.id) && !(permitDates(`${r.title}\n${r.abstract}`, now) && permitDates(`${r.title}\n${r.abstract}`, now)![1] < now)).slice(0, 60)) console.log(`${r.id}\t${r.town}\t${r.pts.length ? 'place' : 'NO place'}\t${permitName(r.title, r.abstract) ?? 'NO NAME'}\t| ${r.title.slice(0, 140)}`);
