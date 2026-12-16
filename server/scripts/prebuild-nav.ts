/**
 * Fills the walk map's tile store for Sindr when the game is deployed, so rooms load town tiles from disk instead of
 * building them while robbers wait (about half a second a tile). Tiles elsewhere are still built on demand and kept.
 * Tiles already in the store for this world and these settings are skipped.
 *
 *   node server/scripts/bundle-world-shape.mjs     (the server's pretest/prebuild does this)
 *   npx tsx server/scripts/prebuild-nav.ts [threads]
 *
 * Writes to ELEMENTS_NAV_CACHE or server/nav-cache.
 */
import { existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { PREBUILT, tileKey, tilesOver, type NavReply, type TileId } from '../src/net/nav-config.js';
import { NAV_STORE, navStoreKey } from '../src/net/nav-tiles.js';

const threads = Number(process.argv[2] ?? Math.max(1, Math.min(4, availableParallelism() - 1)));
const key = await navStoreKey();
const dir = join(NAV_STORE, key);
const todo: TileId[] = tilesOver(PREBUILT)
  .filter(t => !existsSync(join(dir, `${tileKey(t)}.tile`)));
const total = todo.length;
console.log(`walk map: ${total} tiles to build into ${dir} on ${threads} threads`);

const started = performance.now();
let done = 0, failed = 0;
await Promise.all(Array.from({ length: Math.min(threads, total) }, () => new Promise<void>((resolve, reject) => {
  const w = new Worker(new URL('../src/generated/nav-tiles-worker.js', import.meta.url), { workerData: { dir, key } });
  const next = (): void => {
    const t = todo.pop();
    if (!t) { void w.terminate().then(() => resolve()); return; }
    w.postMessage({ kind: 'build', tx: t.tx, tz: t.tz });
  };
  w.on('message', (reply: NavReply) => {
    if (reply.kind === 'failed') { failed++; console.error(`tile ${tileKey(reply)}: ${reply.reason}`); }
    if (reply.kind !== 'ready') {
      done++;
      if (done % 10 === 0 || done === total) console.log(`  ${done}/${total} (${((performance.now() - started) / 1000).toFixed(0)} s)`);
    }
    next();
  });
  w.on('error', reject);
})));
console.log(`walk map: ${done - failed} tiles built in ${((performance.now() - started) / 1000).toFixed(0)} s${failed ? `, ${failed} failed` : ''}`);
if (failed) process.exitCode = 1;
