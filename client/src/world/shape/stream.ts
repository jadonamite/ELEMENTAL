import RAPIER from '@dimforge/rapier3d-compat';
import { cellKey, CELL, type Frame, type Solids } from './solids.js';

/**
 * One piece of the world's shape: a building, a settlement, a cell of ground or trunks. It is made solid while any
 * cell in `cells` is wanted. `build` makes its solids; a piece without one waits until its solids are offered (the
 * browser's drawing code builds them anyway, and hands them over instead of building them twice).
 */
export interface ShapePiece { id: string; cells: readonly string[]; build?: (() => Solids) | undefined }
/** A kind of piece (ground, settlements, trunks...), asked for the pieces that stand in one cell. */
export interface ShapeSource { name: string; at(cell: string): readonly ShapePiece[] }

export interface ShapeStreamOptions {
  /** Where the scene's origin stands in nation metres. */
  frame?: Frame;
  /** Cells kept round each point: 1 is the 3x3 square, every point at least 256 m inside it. */
  reach?: number;
  /** Pieces kept as plain data after they stop being wanted, so walking back needs no rebuild. */
  cache?: number;
  /** Building time allowed per update, in milliseconds; at least one piece is built each update. `settle` builds all. */
  budgetMs?: number;
  /**
   * Time allowed per update for making pieces solid, in milliseconds; at least one solid goes in each update, and a
   * piece counts as solid once all of its solids are in. Unset, each piece goes in whole as it arrives (the browser).
   * A game server sets it: one town cell is hundreds of solids, too many to add between two ticks.
   */
  installMs?: number;
  /**
   * Where the scene's origin stands in the physics world, when the world is kept in other metres (a game server's
   * region room keeps the region's): every solid is moved by it, and the points given to `update` are world points.
   */
  place?: { x: number; y: number; z: number };
}

interface Live { colliders: RAPIER.Collider[]; solids: Solids }
/** A piece whose solids are going in a few at a time: `next` counts the ones made so far. */
interface Installing extends Live { next: number }

/**
 * The only thing that puts the world's fixed shape into a physics world. Each update it works out the cells round
 * the given points, makes the pieces standing in them solid, and takes away the ones nobody is near. Runtime shapes
 * (a bending wall, a stall raised on a plot) are added and removed by id and stay until removed.
 */
export class ShapeStream {
  readonly frame: Frame;
  private readonly reach: number;
  private readonly cacheLimit: number;
  private readonly budgetMs: number;
  private readonly installMs: number | undefined;
  private readonly place: { x: number; y: number; z: number };
  private readonly sources: ShapeSource[] = [];
  private readonly live = new Map<string, Live>();
  private readonly runtime = new Map<string, Live>();
  /** Built or offered solids by piece id, most recently used last. */
  private readonly cache = new Map<string, Solids>();
  /** Wanted pieces not yet solid: waiting for a build within budget, or for their solids to be offered. */
  private readonly waiting = new Map<string, ShapePiece>();
  /** Pieces with solids in hand, going in a few at a time (with `installMs` only). A live id here is being replaced. */
  private readonly installing = new Map<string, Installing>();
  private wanted = new Map<string, ShapePiece>();
  private cellsAt = '';

  constructor(readonly world: RAPIER.World, options: ShapeStreamOptions = {}) {
    this.frame = options.frame ?? { x: 0, z: 0 };
    this.reach = options.reach ?? 1;
    this.cacheLimit = options.cache ?? 96;
    this.budgetMs = options.budgetMs ?? 4;
    this.installMs = options.installMs;
    this.place = options.place ?? { x: 0, y: 0, z: 0 };
  }

  addSource(source: ShapeSource): void { this.sources.push(source); this.cellsAt = ''; }

  /** Keeps the pieces near these points (in the physics world's metres) solid and drops the rest. Cheap when no point has changed cell. */
  update(points: readonly { x: number; z: number }[]): void {
    const cells = new Set<string>();
    for (const p of points) {
      const ix = Math.floor((p.x - this.place.x + this.frame.x) / CELL), iz = Math.floor((p.z - this.place.z + this.frame.z) / CELL);
      for (let dx = -this.reach; dx <= this.reach; dx++) for (let dz = -this.reach; dz <= this.reach; dz++) cells.add(cellKey(ix + dx, iz + dz));
    }
    const signature = [...cells].sort().join(' ');
    if (signature !== this.cellsAt) {
      this.cellsAt = signature;
      const wanted = new Map<string, ShapePiece>();
      for (const cell of cells) for (const source of this.sources) for (const piece of source.at(cell)) wanted.set(piece.id, piece);
      for (const id of [...this.live.keys()]) if (!wanted.has(id)) this.drop(id);
      for (const id of [...this.waiting.keys()]) if (!wanted.has(id)) this.waiting.delete(id);
      for (const id of [...this.installing.keys()]) if (!wanted.has(id)) this.cancel(id);
      for (const [id, piece] of wanted) if (!this.live.has(id)) this.waiting.set(id, piece);
      this.wanted = wanted;
    }
    this.fill(this.budgetMs);
    this.pace(this.installMs ?? Infinity);
  }

  /** Builds every wanted piece now. True when nothing is left waiting for offered solids. */
  settle(): boolean { this.fill(Infinity); this.pace(Infinity); return this.waiting.size === 0; }

  /** Solids a drawing stream already built for a piece: kept, and made solid if the piece is wanted. */
  offer(id: string, solids: Solids): void {
    this.remember(id, solids);
    if (this.live.has(id) || this.waiting.has(id)) this.install(id, solids);
  }

  /** A runtime shape, solid until removed. Adding an id again replaces it. */
  add(id: string, solids: Solids): void {
    this.remove(id);
    this.runtime.set(id, { solids, colliders: this.colliders(solids) });
  }
  remove(id: string): void {
    const entry = this.runtime.get(id);
    if (!entry) return;
    for (const c of entry.colliders) this.world.removeCollider(c, false);
    this.runtime.delete(id);
  }

  /** Pieces solid now, pieces wanted but not yet solid, and colliders in the world from this stream. */
  get stats(): { pieces: number; waiting: number; runtime: number; colliders: number; cached: number } {
    let colliders = 0;
    for (const entry of this.live.values()) colliders += entry.colliders.length;
    for (const entry of this.runtime.values()) colliders += entry.colliders.length;
    for (const entry of this.installing.values()) colliders += entry.colliders.length;
    return { pieces: this.live.size, waiting: this.waiting.size, runtime: this.runtime.size, colliders, cached: this.cache.size };
  }
  isLive(id: string): boolean { return this.live.has(id); }
  /** Wanted pieces not yet solid, with the cells they stand in: what a builder elsewhere should offer next. */
  get waitingPieces(): ShapePiece[] { return [...this.waiting.values()].filter(p => !this.installing.has(p.id)); }
  get liveIds(): string[] { return [...this.live.keys()]; }

  dispose(): void {
    for (const id of [...this.live.keys()]) this.drop(id);
    for (const id of [...this.installing.keys()]) this.cancel(id);
    for (const id of [...this.runtime.keys()]) this.remove(id);
    this.waiting.clear(); this.cache.clear(); this.wanted.clear(); this.cellsAt = '';
  }

  private fill(budget: number): void {
    const start = performance.now();
    let built = 0;
    for (const [id, piece] of this.waiting) {
      if (this.installing.has(id)) continue;
      const cached = this.cache.get(id);
      if (cached) { this.remember(id, cached); this.install(id, cached); continue; }
      if (!piece.build) continue;
      if (built++ > 0 && performance.now() - start >= budget) continue;
      const solids = piece.build();
      this.remember(id, solids);
      this.install(id, solids);
    }
  }

  /** Makes a wanted piece solid: at once, or (with `installMs`) queued for `pace`. A live piece stays until replaced. */
  private install(id: string, solids: Solids): void {
    if (this.installMs === undefined) {
      this.drop(id);
      this.waiting.delete(id);
      this.live.set(id, { solids, colliders: this.colliders(solids) });
      return;
    }
    this.cancel(id);
    this.installing.set(id, { solids, colliders: [], next: 0 });
  }

  /** Adds queued solids until `budget` ms have passed (at least one); a piece goes live once all of it is in. */
  private pace(budget: number): void {
    const start = performance.now();
    let made = 0;
    for (const [id, entry] of this.installing) {
      const { fields, boxes, shells, cylinders } = entry.solids;
      const total = fields.length + boxes.length + shells.length + cylinders.length;
      while (entry.next < total) {
        if (made++ > 0 && performance.now() - start >= budget) return;
        entry.colliders.push(this.collider(entry.solids, entry.next++));
      }
      this.installing.delete(id);
      this.drop(id);
      this.waiting.delete(id);
      this.live.set(id, { solids: entry.solids, colliders: entry.colliders });
    }
  }

  /** Takes away a piece's solids that were still going in. */
  private cancel(id: string): void {
    const entry = this.installing.get(id);
    if (!entry) return;
    for (const c of entry.colliders) this.world.removeCollider(c, false);
    this.installing.delete(id);
  }

  private drop(id: string): void {
    const entry = this.live.get(id);
    if (!entry) return;
    for (const c of entry.colliders) this.world.removeCollider(c, false);
    this.live.delete(id);
  }

  private remember(id: string, solids: Solids): void {
    this.cache.delete(id); this.cache.set(id, solids);
    for (const key of this.cache.keys()) {
      if (this.cache.size <= this.cacheLimit) break;
      if (!this.live.has(key) && !this.wanted.has(key)) this.cache.delete(key);
    }
  }

  private colliders(s: Solids): RAPIER.Collider[] {
    const out: RAPIER.Collider[] = [];
    const total = s.fields.length + s.boxes.length + s.shells.length + s.cylinders.length;
    for (let k = 0; k < total; k++) out.push(this.collider(s, k));
    return out;
  }

  /** The k-th solid of a piece, counting its height fields, then boxes, shells and cylinders, moved to the scene's place. */
  private collider(s: Solids, k: number): RAPIER.Collider {
    const o = this.place;
    if (k < s.fields.length) {
      const f = s.fields[k]!;
      return this.world.createCollider(RAPIER.ColliderDesc.heightfield(f.nz, f.nx, f.heights, { x: f.width, y: 1, z: f.depth })
        .setTranslation(f.cx + o.x, o.y, f.cz + o.z));
    }
    k -= s.fields.length;
    if (k < s.boxes.length) {
      const b = s.boxes[k]!;
      return this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x + o.x, b.y + o.y, b.z + o.z).setRotation(b.q));
    }
    k -= s.boxes.length;
    if (k < s.shells.length) {
      const shell = s.shells[k]!;
      return this.world.createCollider(RAPIER.ColliderDesc.trimesh(shell.vertices, shell.indices).setTranslation(o.x, o.y, o.z));
    }
    const c = s.cylinders[k - s.shells.length]!;
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(c.halfHeight, c.radius).setTranslation(c.x + o.x, c.y + o.y, c.z + o.z));
  }
}
