// Install the baked city into the tiles folder, for a server that has no checkout to run tools/get-city.sh in.
// Reads cities/<CITY>/tiles.env (file name, checksum, address), downloads the file, checks it and unpacks it.
// Does nothing when the tiles already there are that version. Used by the Portainer stack beside this file.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const city = process.env.CITY || 'eindhoven';
const env = Object.fromEntries(
  readFileSync(`cities/${city}/tiles.env`, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const { CITY_FILE: file, CITY_SHA256: sha, CITY_URL: base } = env;
if (!file || !sha || !base) throw new Error(`cities/${city}/tiles.env must give CITY_FILE, CITY_SHA256 and CITY_URL`);
const want = /-city-([0-9a-f]+)\.tar$/.exec(file)?.[1];
const dir = join(process.env.TILES_DIR || 'web/public', 'city');
mkdirSync(dir, { recursive: true });

const meta = join(dir, 'meta.json');
const have = existsSync(meta) ? JSON.parse(readFileSync(meta, 'utf8')) : null;
if (have && have.v === want && have.city === city) {
  console.log(`tiles ${want} for ${city} are already installed`);
  process.exit(0);
}

console.log(`downloading ${base}/${file}`);
const res = await fetch(`${base}/${file}`);
if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
const tar = Buffer.from(await res.arrayBuffer());
const got = createHash('sha256').update(tar).digest('hex');
if (got !== sha) throw new Error(`checksum mismatch: expected ${sha}, got ${got}`);

// the folder itself may be a mounted volume, so empty it rather than replace it
for (const name of readdirSync(dir)) rmSync(join(dir, name), { recursive: true, force: true });
const out = spawnSync('tar', ['-xf', '-', '-C', dir, '--strip-components=1'], { input: tar, stdio: ['pipe', 'inherit', 'inherit'], maxBuffer: 1 << 30 });
if (out.status !== 0) throw new Error(`tar failed with status ${out.status}`);
console.log(`tiles ${want} for ${city} installed (${(tar.length / 1e6).toFixed(0)} MB)`);
