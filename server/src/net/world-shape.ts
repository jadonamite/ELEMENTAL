import RAPIER from '@dimforge/rapier3d-compat';
import { Worker } from 'node:worker_threads';
import { balance } from './balance.js';
import type { ShapePiece, ShapeSource, ShapeStream, Solids } from '../generated/world-shape.js';
import type { BuilderReply, PieceIndex } from './world-shape-protocol.js';

/** The bundled world shape (server/scripts/bundle-world-shape.mjs), loaded when a room first needs it. */
export type ShapeModule = typeof import('../generated/world-shape.js');
const loadBundle = (): Promise<ShapeModule> => import('../generated/world-shape.js');

/** Time the game loop may spend per update making delivered pieces solid; at least one piece goes in each update. */
export const INSTALL_BUDGET_MS = 3;

/**
 * Builds the world's pieces on a thread of its own, so the game loop never waits on it. One per process, shared by
 * every room on the same zone: the Sindr sources (about 1.6 s) and each piece (a ground cell is about 100 ms) are
 * built there once, and the game loop only receives the finished solids.
 */
class ShapeBuilder {
  private readonly pending = new Map<string, { resolve(s: Solids): void; reject(e: Error): void }[]>();
  readonly ready: Promise<{ index: PieceIndex; frame: { x: number; z: number } }>;
  private readonly worker: Worker;
  private indexed = false;

  /** The builder keeps the process alive only while it owes an answer, so a test or a stopping server can exit. */
  private idle(): void { if (this.indexed && !this.pending.size) this.worker.unref(); }

  constructor() {
    // Bundled by scripts/bundle-world-shape.mjs into generated/, beside the shape, in src/ and dist/ alike.
    this.worker = new Worker(new URL('../generated/world-shape-worker.js', import.meta.url));
    this.ready = new Promise((resolve, reject) => {
      this.worker.on('message', (reply: BuilderReply) => {
        if (reply.kind === 'index') { resolve(reply); this.idle(); return; }
        const waiters = this.pending.get(reply.id) ?? [];
        this.pending.delete(reply.id);
        this.idle();
        for (const w of waiters) reply.kind === 'solids' ? w.resolve(reply.solids) : w.reject(new Error(reply.reason));
      });
      const fail = (err: Error) => {
        reject(err);
        for (const waiters of this.pending.values()) for (const w of waiters) w.reject(err);
        this.pending.clear();
        if (builder === this) builder = null;
      };
      this.worker.on('error', fail);
      this.worker.on('exit', code => fail(new Error(`world shape builder stopped (exit ${code})`)));
    });
    void this.ready.then(() => { this.indexed = true; this.idle(); }, () => {});
  }

  build(id: string): Promise<Solids> {
    return new Promise((resolve, reject) => {
      const waiters = this.pending.get(id);
      if (waiters) { waiters.push({ resolve, reject }); return; }
      this.pending.set(id, [{ resolve, reject }]);
      this.worker.ref();
      this.worker.postMessage({ id });
    });
  }
}
let builder: ShapeBuilder | null = null;

/** A source answering from the builder's index: the same pieces, with no build of their own (they are offered). */
function indexedSource(name: string, byCell: PieceIndex[string]): ShapeSource {
  const pieces = new Map<string, ShapePiece[]>();
  for (const [cell, list] of Object.entries(byCell)) pieces.set(cell, list.map(p => ({ id: p.id, cells: p.cells })));
  return { name, at: cell => pieces.get(cell) ?? [] };
}

/**
 * A room's solid world: the same walls, roofs, ground and trunks the browser stands on, built from the same code,
 * kept only in the cells near the given points. Sindr has one so far; the other zones follow.
 * Pieces are built on the builder thread; each update the game loop asks for the ones now wanted and makes the
 * delivered ones solid, never spending more than INSTALL_BUDGET_MS on it after the first.
 */
export class RoomShape {
  private readonly asked = new Set<string>();
  private readonly arrived: { id: string; solids: Solids }[] = [];
  private failures = 0;
  private disposed = false;

  private constructor(readonly world: RAPIER.World, readonly shapes: ShapeStream, private readonly builder: ShapeBuilder) {}

  /** The zone's solid world, or null for a zone that has none yet. Resolves once the builder has its index. */
  static async forZone(zone: string, load: () => Promise<ShapeModule> = loadBundle): Promise<RoomShape | null> {
    if (zone !== 'sindr') return null;
    const shape = await load();
    await RAPIER.init();
    const b = builder ??= new ShapeBuilder();
    const { index, frame } = await b.ready;
    const world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
    world.timestep = balance.controller.fixedStep;
    const shapes = new shape.ShapeStream(world, { frame });
    for (const [name, byCell] of Object.entries(index)) shapes.addSource(indexedSource(name, byCell));
    return new RoomShape(world, shapes, b);
  }

  /**
   * Like forZone, but never fails: if the bundle is missing or Rapier will not load, the reason is logged and the
   * room runs without a shape (as every room did before), instead of the failure stopping the whole server.
   */
  static async load(zone: string, log: (message: string) => void = console.error,
    load: () => Promise<ShapeModule> = loadBundle): Promise<RoomShape | null> {
    try {
      return await RoomShape.forZone(zone, load);
    } catch (err) {
      log(`world shape for ${zone} not built, room runs without walls: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /** Keeps the cells near these points solid; queries see the change after the world's next step. */
  update(points: readonly { x: number; z: number }[]): void {
    this.shapes.update(points);
    for (const piece of this.shapes.waitingPieces) {
      if (this.asked.has(piece.id)) continue;
      this.asked.add(piece.id);
      this.builder.build(piece.id).then(
        solids => { if (!this.disposed) this.arrived.push({ id: piece.id, solids }); },
        err => { this.asked.delete(piece.id); if (this.failures++ < 5) console.error(`world shape piece ${piece.id}: ${err.message}`); });
    }
    const start = performance.now();
    while (this.arrived.length) {
      const { id, solids } = this.arrived.shift()!;
      this.asked.delete(id);
      this.shapes.offer(id, solids);
      if (performance.now() - start >= INSTALL_BUDGET_MS) break;
    }
    this.world.step();
  }

  /** Waits (off the loop) until every wanted piece is solid. For tests and tools, not the game loop. */
  async settle(points: readonly { x: number; z: number }[], timeoutMs = 60_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      this.update(points);
      if (!this.shapes.stats.waiting && !this.arrived.length) return;
      if (Date.now() > end) throw new Error(`world shape not settled: ${this.shapes.stats.waiting} pieces waiting`);
      await new Promise(r => setTimeout(r, 5));
    }
  }

  dispose(): void { this.disposed = true; this.arrived.length = 0; this.shapes.dispose(); this.world.free(); }
}
