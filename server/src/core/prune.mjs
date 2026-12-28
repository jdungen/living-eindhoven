import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';

/**
 * Removes history past its age. Finding old rows means reading env, obs and kv from end to end, which on a busy disk takes
 * a minute or more, so on a file this runs in a thread of its own (Db.prune). It looks first, without a lock, and then
 * deletes by key, a few rows at a time, so the server never waits long for its turn to write. Plain JavaScript, because
 * a thread starts without the TypeScript loader of its parent.
 */
export function* pruning(db, frameHours, eventDays, now = Date.now()) {
  const old = now - eventDays * 86400e3;
  // every delete repeats the age: a row can be renewed between the look and the delete
  for (const [find, drop, limit] of [
    ['select t from frames where t < ?', 'delete from frames where t = @t and t < @limit', Math.floor((now - frameHours * 3600e3) / 1000)],
    ['select id from events where last_seen < ?', 'delete from events where id = @id and last_seen < @limit', old],
    ['select key, t from env where t < ?', 'delete from env where key = @key and t = @t and t < @limit', old],
    ['select id, t from obs where t < ?', 'delete from obs where id = @id and t = @t and t < @limit', old],
    ['select k from kv where exp is not null and exp < ?', 'delete from kv where k = @k and exp is not null and exp < @limit', now],
  ]) {
    const rows = db.prepare(find).all(limit), del = db.prepare(drop);
    for (let i = 0; i < rows.length; i += 20) yield db.transaction((l) => l.reduce((n, r) => n + del.run({ ...r, limit }).changes, 0))(rows.slice(i, i + 20));
  }
}

if (!isMainThread && workerData?.prune) {
  const { path, frameHours, eventDays } = workerData.prune, db = new Database(path, { fileMustExist: true }), t0 = Date.now(); let removed = 0;
  // a database error loses its text on the way to another thread, so the text itself is sent
  let error;
  try { for (const n of pruning(db, frameHours, eventDays)) { removed += n; await new Promise((r) => setTimeout(r, 20)); } } catch (e) { error = String(e?.message ?? e); } finally { db.close(); }
  parentPort.postMessage({ removed, ms: Date.now() - t0, error });
}
