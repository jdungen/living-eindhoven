import { inflateRawSync } from 'node:zlib';
import type { AdapterContext } from '../../../../server/src/core/adapter.ts';
import { csv } from '../../../../server/src/core/adapter.ts';
import type { GtfsRoute } from '../../../../server/src/adapters/transit/_gtfs.ts';

/**
 * OVapi publishes the whole country's timetable as one GTFS zip of about 280 MB, too big to fetch every day for a list of
 * route names. Its server answers byte ranges, so this reads the zip's directory from the tail and then only routes.txt
 * (about 50 kB compressed). The query strings only keep the two requests apart in the fetcher's cache.
 */
export const OVAPI_GTFS = 'https://gtfs.ovapi.nl/nl/gtfs-nl.zip';

export async function zipMember(ctx: AdapterContext, url: string, name: string): Promise<string> {
  const tail = await ctx.buffer(url + '?part=tail', { headers: { range: 'bytes=-65536' }, timeoutMs: 30e3, maxBytes: 70e3 });
  let e = tail.length - 22; while (e >= 0 && tail.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('no zip directory in the last 64 kB');
  const cdSize = tail.readUInt32LE(e + 12), n = tail.readUInt16LE(e + 10);
  let p = e - cdSize; if (p < 0) throw new Error('zip directory larger than 64 kB');
  for (let k = 0; k < n && tail.readUInt32LE(p) === 0x02014b50; k++) {
    const method = tail.readUInt16LE(p + 10), csize = tail.readUInt32LE(p + 20), nl = tail.readUInt16LE(p + 28), xl = tail.readUInt16LE(p + 30), cl = tail.readUInt16LE(p + 32), off = tail.readUInt32LE(p + 42);
    if (tail.toString('utf8', p + 46, p + 46 + nl) === name) {
      const end = off + 30 + 1024 + csize;
      const b = await ctx.buffer(`${url}?part=${encodeURIComponent(name)}`, { headers: { range: `bytes=${off}-${end}` }, timeoutMs: 60e3, maxBytes: end - off + 2 });
      if (b.readUInt32LE(0) !== 0x04034b50) throw new Error('range request did not return the member (no byte ranges?)');
      const body = b.subarray(30 + b.readUInt16LE(26) + b.readUInt16LE(28)).subarray(0, csize);
      return (method === 8 ? inflateRawSync(body, { maxOutputLength: 20e6 }) : body).toString('utf8');
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error(`${name} not in the zip`);
}

export interface Route extends GtfsRoute { agency: string }
export async function ovapiRoutes(ctx: AdapterContext): Promise<Record<string, Route>> {
  const out: Record<string, Route> = {};
  for (const r of csv(await zipMember(ctx, OVAPI_GTFS, 'routes.txt'))) {
    out[r.route_id] = {
      name: r.route_long_name || r.route_short_name, short: r.route_short_name || undefined, agency: r.agency_id,
      color: /^[0-9a-f]{6}$/i.test(r.route_color) ? '#' + r.route_color : undefined, type: r.route_type === '' ? undefined : +r.route_type,
    };
  }
  if (Object.keys(out).length < 100) throw new Error('routes.txt looks truncated');
  return out;
}

/** Bravo is the brand of the province's buses, run by Hermes (Transdev) and Arriva. */
export const AGENCY: Record<string, string> = { 'BRAVO:CXX': 'Bravo (Hermes)', 'BRAVO:ARR': 'Bravo (Arriva)', CXX: 'Hermes', HERMES: 'Hermes', ARR: 'Arriva', NS: 'NS', IFF_ARR: 'Arriva' };
