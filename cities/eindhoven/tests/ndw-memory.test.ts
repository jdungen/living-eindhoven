import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { read, situations } from '../adapters/roads/ndw.ts';

setFlagsFromString('--expose-gc');
const gc = runInNewContext('gc') as () => void;
/** Memory in use after a collection. A long text can sit on the heap or beside it, so both count. */
const used = async () => { gc(); await new Promise((r) => setTimeout(r, 50)); gc(); const m = process.memoryUsage(); return m.heapUsed + m.external; };
const now = Date.parse('2026-12-11T15:00:00Z');

describe('reading NDW files', () => {
  it('finds the same in a gzipped or plain file as in its whole text', async () => {
    const raw = readFileSync(new URL('./fixtures/ndw/oirschot-event.xml', import.meta.url)), all = JSON.parse(JSON.stringify(situations(raw.toString('utf8'), now)));
    expect(all.length).toBeGreaterThan(0);
    expect(await read(gzipSync(raw), now)).toEqual(all);
    expect(await read(raw, now)).toEqual(all);
  });

  it('does not keep the file in memory with the few events cut from it', async () => {
    const filler = '<com:value>Werkzaamheden, café bereikbaar, € 0</com:value>'.repeat(200);
    const one = (i: number) => `<sit:situation id="NDW03_${i}_plan_works"><sit:situationRecord xsi:type="sit:MaintenanceWorks"><com:value>Gemeente Eindhoven, wegbeheer</com:value><loc:latitude>${i % 50 ? 52.9 : 51.44}</loc:latitude><loc:longitude>${i % 50 ? 6.1 : 5.47}</loc:longitude>${filler}</sit:situationRecord></sit:situation>`;
    const gz = gzipSync(Array.from({ length: 2500 }, (_, i) => one(i)).join('')); // about 30 MB of text
    const before = await used(), kept = await read(gz, now);
    const grown = await used() - before;
    expect(kept).toHaveLength(50);
    expect(grown).toBeLessThan(10e6);
  });
});
