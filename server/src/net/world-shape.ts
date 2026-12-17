import RAPIER from '@dimforge/rapier3d-compat';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { LEGACY_SINDR_ORIGIN } from '@elements/shared';
import { balance } from './balance.js';
import { nationalRegion } from './coordinates.js';
import type { Frame, ShapePiece, ShapeSource, ShapeStream, Solids } from '../generated/world-shape.js';
import type { BuilderReply } from './world-shape-protocol.js';

/**
 * The game loop's part of the world shape: the shape stream alone (server/scripts/bundle-world-shape.mjs). The rest
 * of the world's code stays on the builder thread; loading all of it here held the loop up about 290 ms.
 */
export type ShapeModule = typeof import('../generated/world-stream.js');
const loadBundle = (): Promise<ShapeModule> => import('../generated/world-stream.js');

/**
 * Time the game loop may spend per update making delivered pieces solid, a few solids at a time (at least one per
 * update). Pass mark for the whole update, step included, with a player running across Sindr
 * (scripts/measure-world-shape.ts): no update over 4 ms, and the loop never held up 16 ms or more.
 */
export const INSTALL_BUDGET_MS = 1;

let rapierReady: Promise<void> | null = null;
/**
 * Loads Rapier with all of its code compiled up front, off the game loop. Node compiles WebAssembly lazily, one
 * function on its first call, on the calling thread: the first world.step() alone took about 70 ms that way. Eager
 * compiling runs on Node's background threads while init() is awaited; laziness is restored afterwards, so other
 * WebAssembly (the Zama tools) is compiled as before. A timer holds the process open meanwhile, since background
 * compiling alone does not.
 */
export function loadRapier(): Promise<void> {
  return rapierReady ??= (async () => {
    const hold = setInterval(() => {}, 1000);
    setFlagsFromString('--no-wasm-lazy-compilation');
    try { await RAPIER.init(); } finally { setFlagsFromString('--wasm-lazy-compilation'); clearInterval(hold); }
  })();
}

/**
 * Builds the world's pieces on a thread of its own, so the game loop never waits on it. One per process, shared by
 * every room on the same zone: the Sindr sources (about 1.6 s) and each piece (a ground cell is about 100 ms) are
 * built there once, and the game loop only receives the finished solids.
 */
/** Per source, in the builder's order: per cell, the pieces standing there. One object per piece, shared by its cells. */
type PieceIndex = Map<string, Map<string, ShapePiece[]>>;

class ShapeBuilder {
  private readonly pending = new Map<string, { resolve(s: Solids): void; reject(e: Error): void }[]>();
  readonly ready: Promise<{ index: PieceIndex; frame: Frame }>;
  private readonly worker: Worker;
  private indexed = false;

  /** The builder keeps the process alive only while it owes an answer, so a test or a stopping server can exit. */
  private idle(): void { if (this.indexed && !this.pending.size) this.worker.unref(); }

  constructor() {
    // Bundled by scripts/bundle-world-shape.mjs into generated/, beside the shape, in src/ and dist/ alike.
    this.worker = new Worker(new URL('../generated/world-shape-worker.js', import.meta.url));
    const index: PieceIndex = new Map(), byId = new Map<string, ShapePiece>();
    this.ready = new Promise((resolve, reject) => {
      this.worker.on('message', (reply: BuilderReply) => {
        if (reply.kind === 'index-part') {
          let byCell = index.get(reply.source);
          if (!byCell) index.set(reply.source, byCell = new Map());
          for (const [cell, id, cells] of reply.entries) {
            let piece = byId.get(id);
            if (!piece) byId.set(id, piece = { id, cells: cells ?? [cell] });
            const here = byCell.get(cell);
            if (here) here.push(piece); else byCell.set(cell, [piece]);
          }
          return;
        }
        if (reply.kind === 'index') { resolve({ index, frame: reply.frame }); this.idle(); return; }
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
const startBuilder = (): ShapeBuilder => builder ??= new ShapeBuilder();

/** A source answering from the builder's index: the same pieces, with no build of their own (they are offered). */
function indexedSource(name: string, byCell: Map<string, ShapePiece[]>): ShapeSource {
  return { name, at: cell => byCell.get(cell) ?? [] };
}

/**
 * The scene a room stands in and where the scene's origin lies in the room's own metres. Sindr's room keeps Sindr's
 * metres; each IGNIS region room (where players walk the nation online) keeps its region's, so Sindr's scene is moved
 * by the difference: a wall stands at the same place on the nation's ground in both.
 */
export function roomScene(zone: string): { scene: 'sindr'; place: { x: number; y: number; z: number } } | null {
  if (zone === 'sindr') return { scene: 'sindr', place: { x: 0, y: 0, z: 0 } };
  const region = nationalRegion(zone);
  if (!region) return null;
  const o = LEGACY_SINDR_ORIGIN, r = region.origin;
  return { scene: 'sindr', place: { x: o.x - r.x, y: o.y - r.y, z: o.z - r.z } };
}

/**
 * A room's solid world: the same walls, roofs, ground and trunks the browser stands on, built from the same code,
 * kept only in the cells near the given points. Sindr's room and IGNIS's region rooms have one.
 * Pieces are built on the builder thread; each update the game loop asks for the ones now wanted and makes the
 * delivered ones solid a few solids at a time, never spending more than INSTALL_BUDGET_MS on it after the first.
 */
export class RoomShape {
  private readonly asked = new Set<string>();
  private readonly arrived: { id: string; solids: Solids }[] = [];
  private failures = 0;
  private disposed = false;

  private constructor(readonly world: RAPIER.World, readonly shapes: ShapeStream, private readonly builder: ShapeBuilder,
    private readonly ownsWorld: boolean) {}

  /** True for a zone with a solid world. */
  static covers(zone: string): boolean { return roomScene(zone) !== null; }

  /**
   * The zone's solid world, or null for a zone that has none yet. Resolves once the builder has its index. Given a
   * world (the room's fight), the solids are made in it and it stays the giver's to free; otherwise one is made.
   */
  static async forZone(zone: string, load: () => Promise<ShapeModule> = loadBundle, into?: RAPIER.World): Promise<RoomShape | null> {
    const scene = roomScene(zone);
    if (!scene) return null;
    const shape = await load();
    await loadRapier();
    const b = startBuilder();
    const { index, frame } = await b.ready;
    const world = into ?? new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
    if (!into) world.timestep = balance.controller.fixedStep;
    const shapes = new shape.ShapeStream(world, { frame, installMs: INSTALL_BUDGET_MS, place: scene.place });
    for (const [name, byCell] of index) shapes.addSource(indexedSource(name, byCell));
    return new RoomShape(world, shapes, b, !into);
  }

  /**
   * Like forZone, but never fails: if the bundle is missing or Rapier will not load, the reason is logged and the
   * room runs without a shape (as every room did before), instead of the failure stopping the whole server.
   */
  static async load(zone: string, log: (message: string) => void = console.error,
    load: () => Promise<ShapeModule> = loadBundle, into?: RAPIER.World): Promise<RoomShape | null> {
    try {
      return await RoomShape.forZone(zone, load, into);
    } catch (err) {
      log(`world shape for ${zone} not built, room runs without walls: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /**
   * Done once when the server starts, before any room runs: loads the stream and Rapier (about 80 ms the loop cannot
   * avoid: Rapier decodes its own code) and starts the builder thread, so Sindr's index is ready before the first
   * player and no running room waits on any of it. Never fails; a room that then cannot load logs why (see load).
   */
  static async warm(log: (message: string) => void = console.error): Promise<void> {
    try { await loadBundle(); await loadRapier(); startBuilder(); }
    catch (err) { log(`world shape not warmed: ${err instanceof Error ? err.message : String(err)}`); }
  }

  /**
   * Keeps the cells near these points solid; queries see the change after the world's next step. `step` false leaves
   * stepping the world to its owner (the room's fight steps it every fixed step).
   */
  update(points: readonly { x: number; z: number }[], step = true): void {
    // Delivered solids are only queued here; the stream adds them within its budget.
    for (const { id, solids } of this.arrived.splice(0)) { this.asked.delete(id); this.shapes.offer(id, solids); }
    this.shapes.update(points);
    for (const piece of this.shapes.waitingPieces) {
      if (this.asked.has(piece.id)) continue;
      this.asked.add(piece.id);
      this.builder.build(piece.id).then(
        solids => { if (!this.disposed) this.arrived.push({ id: piece.id, solids }); },
        err => { this.asked.delete(piece.id); if (this.failures++ < 5) console.error(`world shape piece ${piece.id}: ${err.message}`); });
    }
    if (step) this.world.step();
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

  dispose(): void {
    this.disposed = true;
    this.arrived.length = 0;
    this.shapes.dispose();
    if (this.ownsWorld) this.world.free();
  }
}
