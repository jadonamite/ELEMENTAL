// The world shape's builder thread. Asked for a scene, it builds the scene's sources once and sends the game loop an
// index of every piece (its id and cells, no solids) in small parts; then it builds single pieces on request. Nothing
// here runs on the game loop.
import { parentPort } from 'node:worker_threads';
import { INDEX_PART, type BuilderReply, type BuilderRequest, type IndexEntry } from './world-shape-protocol.js';
import type { SceneName } from '../generated/world-shape.js';

const port = parentPort;
if (!port) throw new Error('world-shape-worker runs only as a worker thread');

const shape = await import('../generated/world-shape.js');
const pieces = new Map<string, () => unknown>();
const indexed = new Set<SceneName>();

function index(name: SceneName): void {
  if (indexed.has(name)) return;
  indexed.add(name);
  const scene = shape.worldScene(name), { cells } = scene;
  for (const source of scene.sources()) {
    let entries: IndexEntry[] = [];
    const send = () => { port!.postMessage({ kind: 'index-part', scene: name, source: source.name, entries } satisfies BuilderReply); entries = []; };
    for (let ix = cells.x0; ix <= cells.x1; ix++) for (let iz = cells.z0; iz <= cells.z1; iz++) {
      const cell = `${ix}:${iz}`;
      for (const p of source.at(cell)) {
        const first = !pieces.has(p.id);
        if (first) pieces.set(p.id, p.build ?? (() => { throw new Error(`piece ${p.id} has no build`); }));
        entries.push(first && !(p.cells.length === 1 && p.cells[0] === cell) ? [cell, p.id, [...p.cells]] : [cell, p.id]);
        if (entries.length >= INDEX_PART) send();
      }
    }
    if (entries.length) send();
  }
  port!.postMessage({ kind: 'index', scene: name, frame: scene.frame } satisfies BuilderReply);
}

port.on('message', (request: BuilderRequest) => {
  if (request.kind === 'scene') {
    try { index(request.scene); }
    catch (err) { port.postMessage({ kind: 'index-failed', scene: request.scene, reason: err instanceof Error ? err.message : String(err) } satisfies BuilderReply); }
    return;
  }
  const build = pieces.get(request.id);
  try {
    if (!build) throw new Error(`no piece ${request.id}`);
    port.postMessage({ kind: 'solids', id: request.id, solids: build() } as BuilderReply);
  } catch (err) {
    port.postMessage({ kind: 'failed', id: request.id, reason: err instanceof Error ? err.message : String(err) } satisfies BuilderReply);
  }
});
