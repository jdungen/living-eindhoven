// Install the baked city into the tiles folder, for a server that has no checkout to run tools/get-city.sh in.
// Reads cities/<CITY>/tiles.env (file name, checksum, address), downloads the file, checks it and unpacks it.
// Does nothing when the tiles already there are that version. Used by the Portainer stack beside this file.
//
// A file too large for one upload is published in pieces, <file>.part00, <file>.part01 ... and tiles.env then says
// how many in CITY_PARTS. The checksum is of the whole file. The pieces are unpacked as they arrive, into a folder
// beside the old tiles, and take their place only once the checksum holds, so a failed download leaves the old city.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const city = process.env.CITY || 'eindhoven';
const env = Object.fromEntries(
  readFileSync(`cities/${city}/tiles.env`, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const { CITY_FILE: file, CITY_SHA256: sha, CITY_URL: base } = env;
if (!file || !sha || !base) throw new Error(`cities/${city}/tiles.env must give CITY_FILE, CITY_SHA256 and CITY_URL`);
const parts = Number(env.CITY_PARTS || 0);
const want = /-city-([0-9a-f]+)\.tar$/.exec(file)?.[1];
const dir = join(process.env.TILES_DIR || 'web/public', 'city');
mkdirSync(dir, { recursive: true });

const meta = join(dir, 'meta.json');
const have = existsSync(meta) ? JSON.parse(readFileSync(meta, 'utf8')) : null;
if (have && have.v === want && have.city === city) {
  console.log(`tiles ${want} for ${city} are already installed`);
  process.exit(0);
}

const NEW = '.incoming';
const fresh = join(dir, NEW);
rmSync(fresh, { recursive: true, force: true });
mkdirSync(fresh);
const tar = spawn('tar', ['-xf', '-', '-C', fresh, '--strip-components=1'], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((ok, bad) => { tar.on('error', bad); tar.on('close', (code) => (code === 0 ? ok() : bad(new Error(`tar failed with status ${code}`)))); });
const hash = createHash('sha256');
let bytes = 0;
const names = parts > 0 ? Array.from({ length: parts }, (_, i) => `${file}.part${String(i).padStart(2, '0')}`) : [file];
try {
  for (const name of names) {
    console.log(`downloading ${base}/${name}`);
    const res = await fetch(`${base}/${name}`);
    if (!res.ok) throw new Error(`download of ${name} failed: HTTP ${res.status}`);
    for await (const chunk of res.body) {
      hash.update(chunk); bytes += chunk.length;
      if (!tar.stdin.write(chunk)) await new Promise((r) => tar.stdin.once('drain', r));
    }
  }
  tar.stdin.end();
  await done;
  const got = hash.digest('hex');
  if (got !== sha) throw new Error(`checksum mismatch: expected ${sha}, got ${got}`);
} catch (e) {
  tar.kill();
  rmSync(fresh, { recursive: true, force: true });
  throw e;
}

// the folder itself may be a mounted volume, so swap its contents rather than the folder
for (const name of readdirSync(dir)) if (name !== NEW) rmSync(join(dir, name), { recursive: true, force: true });
for (const name of readdirSync(fresh)) renameSync(join(fresh, name), join(dir, name));
rmSync(fresh, { recursive: true, force: true });
console.log(`tiles ${want} for ${city} installed (${(bytes / 1e6).toFixed(0)} MB)`);
