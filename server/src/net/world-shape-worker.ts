// The world shape's builder thread. It builds the Sindr sources once, sends the game loop an index of every piece
// (its id and cells, no solids) in small parts, then builds single pieces on request. Nothing here runs on the game loop.
import { parentPort } from 'node:worker_threads';
import { CELL_RANGE, INDEX_PART, type BuilderReply, type BuilderRequest, type IndexEntry } from './world-shape-protocol.js';

const port = parentPort;
if (!port) throw new Error('world-shape-worker runs only as a worker thread');

const shape = await import('../generated/world-shape.js');
const sources = shape.sindrShapeSources();
const pieces = new Map<string, () => unknown>();
for (const source of sources) {
  let entries: IndexEntry[] = [];
  const send = () => { port.postMessage({ kind: 'index-part', source: source.name, entries } satisfies BuilderReply); entries = []; };
  for (let ix = CELL_RANGE.x0; ix <= CELL_RANGE.x1; ix++) for (let iz = CELL_RANGE.z0; iz <= CELL_RANGE.z1; iz++) {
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
port.postMessage({ kind: 'index', frame: shape.SINDR_FRAME } satisfies BuilderReply);

port.on('message', (request: BuilderRequest) => {
  const build = pieces.get(request.id);
  try {
    if (!build) throw new Error(`no piece ${request.id}`);
    port.postMessage({ kind: 'solids', id: request.id, solids: build() } as BuilderReply);
  } catch (err) {
    port.postMessage({ kind: 'failed', id: request.id, reason: err instanceof Error ? err.message : String(err) } satisfies BuilderReply);
  }
});
