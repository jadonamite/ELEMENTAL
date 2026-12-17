// The walk map's tile builder thread: builds 32 m tiles of the robbers' navigation mesh on request and saves each to
// the tile store on disk, so the game loop only ever loads finished tiles. Nothing here runs on the game loop.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { TileBuilder } from './nav-build.js';
import { tileKey, type NavReply, type NavRequest } from './nav-config.js';
import type { SceneName } from '../generated/world-shape.js';

const port = parentPort;
if (!port) throw new Error('nav-tiles-worker runs only as a worker thread');
const { dir, key, scene } = workerData as { dir: string | null; key: string; scene?: SceneName };

const builder = await TileBuilder.create(scene ?? 'sindr');
port.postMessage({ kind: 'ready', key } satisfies NavReply);

port.on('message', (request: NavRequest) => {
  if (request.kind === 'solids') { builder.solids(request.changes); return; }
  const { tx, tz } = request;
  try {
    const t = performance.now();
    const built = builder.build({ tx, tz });
    const ms = performance.now() - t;
    // Tiles built with runtime solids in them are not saved: the store holds the fixed world only.
    if (dir && !builder.hasRuntimeSolids) save(dir, tileKey({ tx, tz }), built.data);
    const reply: NavReply = { kind: 'tile', tx, tz, data: built.data, polys: built.polys, ms };
    port.postMessage(reply, built.data ? [built.data.buffer as ArrayBuffer] : []);
  } catch (err) {
    port.postMessage({ kind: 'failed', tx, tz, reason: err instanceof Error ? err.message : String(err) } satisfies NavReply);
  }
});

/** Written whole under another name, then renamed, so a reader never sees half a tile. An empty tile is an empty file. */
function save(folder: string, name: string, data: Uint8Array | null): void {
  try {
    mkdirSync(folder, { recursive: true });
    const tmp = join(folder, `${name}.${process.pid}.tmp`);
    writeFileSync(tmp, data ?? new Uint8Array(0));
    renameSync(tmp, join(folder, `${name}.tile`));
  } catch (err) {
    console.error(`walk map tile ${name} not saved: ${err instanceof Error ? err.message : String(err)}`);
  }
}
