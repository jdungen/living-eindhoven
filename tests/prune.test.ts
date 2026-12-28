import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Db } from '../server/src/core/db.ts';
import { pruning } from '../server/src/core/prune.mjs';

const dir = mkdtempSync(join(tmpdir(), 'prune-')); afterAll(() => rmSync(dir, { recursive: true, force: true }));
const DAY = 864e5, now = Date.now();
function fill(d: Db) {
  for (const [age, id] of [[40, 'old'], [1, 'new']] as const) {
    const t = now - age * DAY;
    d.db.prepare('insert into frames values(?,1,?)').run(Math.floor(t / 1000), Buffer.from('x'));
    d.db.prepare('insert into events(id, last_seen, body) values(?,?,?)').run(id, t, '{}');
    d.db.prepare('insert into env values(?,?,?)').run('rain', t, '{}');
    d.db.prepare('insert into obs values(?,?,?)').run(id, t, '{}');
  }
  d.kvSet('expired', 1, -1000); d.kvSet('valid', 1, DAY); d.kvSet('forever', 1);
}
const counts = (d: Db) => ['frames', 'events', 'env', 'obs', 'kv'].map((t) => (d.db.prepare(`select count(*) n from ${t}`).get() as any).n);

describe('pruning', () => {
  it('removes what is past its age from a file, one run at a time', async () => {
    const d = new Db(join(dir, 'a.db')); fill(d);
    const [first, second] = await Promise.all([d.prune(48, 30), d.prune(48, 30)]);
    expect(first?.removed).toBe(5); expect(second).toBeUndefined();
    expect(counts(d)).toEqual([1, 1, 1, 1, 2]);
    expect((await d.prune(48, 30))?.removed).toBe(0); d.close();
  });

  it('keeps a row that is renewed after it was found', () => {
    const d = new Db(':memory:'); d.kvSet('k', 1, -1000); d.db.prepare('insert into events(id, last_seen) values(?,?)').run('e', now - 40 * DAY);
    const run = pruning(d.db, 48, 30, now); expect(run.next().value).toBe(1); // the event; kv has not been looked at yet
    d.kvSet('k', 2, DAY); expect([...run]).toEqual([]); expect(d.kvGet('k')).toBe(2);
  });

  it('reports a failure instead of throwing past the caller', async () => {
    const d = new Db(join(dir, 'b.db')); d.db.exec('drop table obs'); await expect(d.prune(48, 30)).rejects.toThrow(/obs/); d.close();
  });
});

it('the watchdog says why it stops a stuck server', async () => {
  const file = join(dir, 'stuck.mjs'); // a file: threads inherit the flags of a script given with -e
  writeFileSync(file, `const { startWatchdog } = await import(${JSON.stringify(new URL('../server/src/core/watchdog.ts', import.meta.url).href)}); startWatchdog(1000); await new Promise((r) => setTimeout(r, 1000)); const end = Date.now() + 15000; while (Date.now() < end);`);
  const p = spawn(process.execPath, ['--import', 'tsx', file]);
  let err = ''; p.stderr.on('data', (b) => { err += b; }); const signal = await new Promise((r) => p.on('exit', (_c, s) => r(s)));
  expect(signal).toBe('SIGKILL'); expect(err).toContain('event loop stalled');
}, 30000);
