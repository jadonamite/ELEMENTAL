// The world shape's builder thread. It builds the Sindr sources once, sends the game loop an index of every piece
// (its id and cells, no solids), then builds single pieces on request. Nothing here runs on the game loop.
import { parentPort } from 'node:worker_threads';
import { CELL_RANGE, type BuilderReply, type BuilderRequest, type PieceIndex } from './world-shape-protocol.js';

const port = parentPort;
if (!port) throw new Error('world-shape-worker runs only as a worker thread');

const shape = await import('../generated/world-shape.js');
const sources = shape.sindrShapeSources();
const pieces = new Map<string, () => unknown>();
const index: PieceIndex = {};
for (const source of sources) {
  const byCell: Record<string, { id: string; cells: string[] }[]> = {};
  for (let ix = CELL_RANGE.x0; ix <= CELL_RANGE.x1; ix++) for (let iz = CELL_RANGE.z0; iz <= CELL_RANGE.z1; iz++) {
    const cell = `${ix}:${iz}`, here = source.at(cell);
    if (!here.length) continue;
    byCell[cell] = here.map(p => {
      if (p.build) pieces.set(p.id, p.build);
      return { id: p.id, cells: [...p.cells] };
    });
  }
  index[source.name] = byCell;
}
port.postMessage({ kind: 'index', index, frame: shape.SINDR_FRAME } satisfies BuilderReply);

port.on('message', (request: BuilderRequest) => {
  const build = pieces.get(request.id);
  try {
    if (!build) throw new Error(`no piece ${request.id}`);
    port.postMessage({ kind: 'solids', id: request.id, solids: build() } as BuilderReply);
  } catch (err) {
    port.postMessage({ kind: 'failed', id: request.id, reason: err instanceof Error ? err.message : String(err) } satisfies BuilderReply);
  }
});
