import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { Worker } from 'node:worker_threads';
import { recastRoutes, type Routes } from '@elements/shared/fight-sim';
import {
  NAV_MAX_POLYS, NAV_MAX_TILES, NAV_RECAST, RECAST_VERSION, NAV_TILE, tileKey, tilesOver, type NavReply, type NavSolid, type TileId,
} from './nav-config.js';
import { recast, type NavMesh, type RecastModule } from './recast-api.js';
import { roomScene } from './world-shape.js';
import type { SceneName } from '../generated/world-shape.js';

/**
 * The robbers' walk map on the game loop: a Recast navigation mesh made of 32 m tiles, loaded only near where robbers
 * fight. A tile comes from the tile store on disk (filled when the game is deployed, see scripts/prebuild-nav.ts) or,
 * when it is not there, from the tile builder thread, which saves it for next time. Either way the loop never builds:
 * it only adds finished tiles (well under a millisecond each). Until a robber's tiles are in, it has no route and
 * walks straight, sliding along whatever is in the way, as before.
 */

type Recast = RecastModule;
let recastReady: Promise<Recast> | null = null;
/** Loads Recast with its code compiled up front, off the loop (see loadRapier in world-shape.ts for why). */
function loadRecast(): Promise<Recast> {
  return recastReady ??= (async () => {
    const hold = setInterval(() => {}, 1000);
    setFlagsFromString('--no-wasm-lazy-compilation');
    try {
      const R = await recast();
      await R.init();
      return R;
    } finally { setFlagsFromString('--wasm-lazy-compilation'); clearInterval(hold); }
  })();
}

/** The store that ships with the server: server/nav-cache (the same folder from src/ and dist/), filled at deploy. */
export const NAV_BUILT_IN = fileURLToPath(new URL('../../nav-cache/', import.meta.url));
/**
 * Where tiles are kept: ELEMENTS_NAV_CACHE, or the built-in store. On the live server it points at the persistent
 * volume, so tiles built on demand (anywhere past the town) survive deploys; the town's tiles still come from the
 * built-in store until it is built again there.
 */
export const NAV_STORE = process.env.ELEMENTS_NAV_CACHE ?? NAV_BUILT_IN;

/**
 * The store's folder for this world, this builder and these settings: tiles built from another version of the world's
 * shape, by another tile builder (which decides what is floor, such as what lies under water) or with other settings
 * are never loaded, since they would not match the walls robbers bump into.
 */
export async function navStoreKey(): Promise<string> {
  const hash = createHash('sha256');
  for (const file of ['world-shape.js', 'nav-tiles-worker.js']) hash.update(await readFile(fileURLToPath(new URL(`../generated/${file}`, import.meta.url))));
  return hash.update(JSON.stringify({ NAV_RECAST, NAV_TILE, RECAST_VERSION })).digest('hex').slice(0, 16);
}

/** Tiles kept loaded round each point, in tiles each way: 1 is the 3x3 square, every point at least 32 m inside. */
const REACH = 1;
/** Seconds a tile stays loaded after nothing wants it. */
const KEEP_SECONDS = 60;

interface Loaded { ref: number; lastWanted: number }
type Place = { x: number; y: number; z: number };

export class NavTiles {
  readonly routes: Routes;
  private readonly navMesh: NavMesh;
  private readonly loaded = new Map<string, Loaded>();
  /** Tiles asked for and not in yet, by key, with the asking's number: an answer to an older asking is dropped. */
  private readonly pending = new Map<string, number>();
  private readonly lastWanted = new Map<string, number>();
  /** Tiles that must come from the builder, not the store, because runtime solids stand in them. */
  private readonly fromBuilder = new Set<string>();
  private asking = 0;
  private failures = 0;
  private worker: Worker | null = null;
  private workerReady: Promise<void> | null = null;
  private disposed = false;

  /**
   * `place` is where the scene's origin lies in the room's metres (see roomScene): the walk map is built in the
   * scene's metres, so the points a room asks about are moved into them, and its routes moved back.
   */
  private constructor(private readonly R: Recast, readonly dir: string | null, private readonly key: string,
    private readonly log: (message: string) => void, readonly seed: string | null = null,
    private readonly place: Place = { x: 0, y: 0, z: 0 }, readonly scene: SceneName = 'sindr') {
    const { NavMesh, NavMeshParams, NavMeshQuery } = R;
    this.navMesh = new NavMesh();
    const params = NavMeshParams.create({ orig: { x: 0, y: 0, z: 0 }, tileWidth: NAV_TILE, tileHeight: NAV_TILE, maxTiles: NAV_MAX_TILES, maxPolys: NAV_MAX_POLYS });
    if (!this.navMesh.initTiled(params)) throw new Error('walk map: tiled navigation mesh not made');
    const inScene = recastRoutes(new NavMeshQuery(this.navMesh)), o = place;
    this.routes = o.x === 0 && o.y === 0 && o.z === 0 ? inScene : {
      route: (from, to) => inScene.route({ x: from.x - o.x, y: from.y - o.y, z: from.z - o.z }, { x: to.x - o.x, y: to.y - o.y, z: to.z - o.z })
        .map(p => ({ x: p.x + o.x, y: p.y + o.y, z: p.z + o.z })),
    };
  }

  /**
   * The walk map for a zone, or null for a zone with no solid world (see roomScene). `dir` is the tile store
   * (null keeps nothing on disk); `seed` is a store only read, for tiles not in `dir` yet (by default the built-in one,
   * when `dir` is elsewhere).
   */
  static async forZone(zone: string, options: { dir?: string | null; seed?: string | null; log?: (message: string) => void } = {}): Promise<NavTiles | null> {
    const scene = roomScene(zone);
    if (!scene) return null;
    const R = await loadRecast();
    const key = await navStoreKey();
    const store = options.dir === undefined ? NAV_STORE : options.dir;
    const seed = options.seed === undefined ? (store !== null && resolve(store) !== resolve(NAV_BUILT_IN) ? NAV_BUILT_IN : null) : options.seed;
    // Sindr's tiles keep the store's top folder; every other scene's have a folder of their own in it.
    const folder = (root: string): string => scene.scene === 'sindr' ? join(root, key) : join(root, key, scene.scene);
    return new NavTiles(R, store === null ? null : folder(store), key, options.log ?? console.error, seed === null ? null : folder(seed), scene.place, scene.scene);
  }

  /** Like forZone, but never fails: without a walk map robbers walk straight, as they did before. */
  static async load(zone: string, log: (message: string) => void = console.error): Promise<NavTiles | null> {
    try { return await NavTiles.forZone(zone, { log }); }
    catch (err) { log(`walk map for ${zone} not loaded, robbers walk straight: ${err instanceof Error ? err.message : String(err)}`); return null; }
  }

  /** Done once at server start: loads Recast off the loop, so no room waits on it. */
  static async warm(log: (message: string) => void = console.error): Promise<void> {
    try { await loadRecast(); } catch (err) { log(`walk map not warmed: ${err instanceof Error ? err.message : String(err)}`); }
  }

  /** Keeps the tiles near these points loaded and asks for the missing ones; lets go of tiles nobody wanted lately. */
  want(points: readonly { x: number; z: number }[], now = Date.now()): void {
    for (const { x, z } of points) {
      const p = { x: x - this.place.x, z: z - this.place.z };
      for (const t of tilesOver({ x0: p.x - REACH * NAV_TILE, z0: p.z - REACH * NAV_TILE, x1: p.x + REACH * NAV_TILE, z1: p.z + REACH * NAV_TILE })) {
        const k = tileKey(t);
        this.lastWanted.set(k, now);
        if (!this.loaded.has(k) && !this.pending.has(k)) this.ask(t);
      }
    }
    for (const [k, tile] of this.loaded) {
      if (now - (this.lastWanted.get(k) ?? 0) <= KEEP_SECONDS * 1000) continue;
      this.unload(k, tile);
    }
  }

  /**
   * Solid things changed over this square (a wall raised or gone): the builder takes the runtime solids, and the tiles
   * over the square are built again on its thread. Robbers keep the old tiles until the new ones arrive.
   */
  invalidate(square: { x0: number; z0: number; x1: number; z1: number }, changes: readonly NavSolid[] = []): void {
    if (changes.length) this.post({ kind: 'solids', changes: [...changes] });
    const o = this.place;
    for (const t of tilesOver({ x0: square.x0 - o.x, z0: square.z0 - o.z, x1: square.x1 - o.x, z1: square.z1 - o.z })) {
      const k = tileKey(t);
      this.fromBuilder.add(k);
      if (this.loaded.has(k) || this.pending.has(k)) this.ask(t);
    }
  }

  /** Waits (off the loop) until every tile near the points is in. For tests and tools, not the game loop. */
  async settle(points: readonly { x: number; z: number }[], timeoutMs = 120_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      this.want(points);
      if (!this.pending.size) return;
      if (Date.now() > end) throw new Error(`walk map not settled: ${this.pending.size} tiles waiting`);
      await new Promise(r => setTimeout(r, 20));
    }
  }

  get stats(): { loaded: number; pending: number } { return { loaded: this.loaded.size, pending: this.pending.size }; }
  /** True once the builder thread has been started (a tile was missing from the store, or solids changed). */
  get building(): boolean { return this.worker !== null; }
  has(t: TileId): boolean { return this.loaded.has(tileKey(t)); }

  dispose(): void {
    this.disposed = true;
    void this.worker?.terminate();
    this.navMesh.destroy();
  }

  private ask(t: TileId): void {
    const k = tileKey(t), n = ++this.asking;
    this.pending.set(k, n);
    const build = (): void => { this.post({ kind: 'build', tx: t.tx, tz: t.tz }); };
    if (this.fromBuilder.has(k)) { build(); return; }
    const stores = [this.dir, this.seed].filter((d): d is string => d !== null);
    const read = (i: number): void => {
      if (this.pending.get(k) !== n) return;
      if (i >= stores.length) { build(); return; }
      readFile(join(stores[i]!, `${k}.tile`)).then(
        bytes => this.arrive(k, n, bytes.length ? new Uint8Array(bytes) : null),
        () => read(i + 1));
    };
    read(0);
  }

  private post(message: import('./nav-config.js').NavRequest): void {
    const w = this.startWorker();
    void this.workerReady!.then(() => w.postMessage(message), () => {});
  }

  private startWorker(): Worker {
    if (this.worker) return this.worker;
    // Bundled by scripts/bundle-world-shape.mjs into generated/, in src/ and dist/ alike.
    const w = new Worker(new URL('../generated/nav-tiles-worker.js', import.meta.url), { workerData: { dir: this.dir, key: this.key, scene: this.scene } });
    this.worker = w;
    this.workerReady = new Promise<void>((resolve, reject) => {
      w.on('message', (reply: NavReply) => {
        if (reply.kind === 'ready') { resolve(); return; }
        const k = tileKey(reply), n = this.pending.get(k);
        if (n === undefined) return;
        if (reply.kind === 'failed') {
          this.pending.delete(k);
          if (this.failures++ < 5) this.log(`walk map tile ${k} not built: ${reply.reason}`);
          return;
        }
        if (reply.polys > NAV_MAX_POLYS) this.log(`walk map tile ${k} has ${reply.polys} floor shapes, over ${NAV_MAX_POLYS}`);
        this.arrive(k, n, reply.data);
      });
      w.on('error', (err: Error) => { reject(err); this.log(`walk map builder stopped: ${err.message}`); this.pending.clear(); });
      w.on('exit', () => { if (this.worker === w) { this.worker = null; this.workerReady = null; } });
    });
    void this.workerReady.catch(() => {});
    // The builder keeps the process alive only while it owes tiles.
    w.unref();
    return w;
  }

  private arrive(k: string, n: number, data: Uint8Array | null): void {
    if (this.disposed || this.pending.get(k) !== n) return;
    this.pending.delete(k);
    const old = this.loaded.get(k);
    if (old) this.unload(k, old);
    if (!data) { this.loaded.set(k, { ref: 0, lastWanted: Date.now() }); return; }
    const bytes = new this.R.UnsignedCharArray();
    bytes.copy(data);
    const added = this.navMesh.addTile(bytes, this.R.Detour.DT_TILE_FREE_DATA, 0);
    if (this.R.statusFailed(added.status)) {
      bytes.destroy();
      if (this.failures++ < 5) this.log(`walk map tile ${k} not added (status ${added.status})`);
      return;
    }
    this.loaded.set(k, { ref: added.tileRef, lastWanted: Date.now() });
  }

  private unload(k: string, tile: Loaded): void {
    this.loaded.delete(k);
    if (!tile.ref) return;
    const removed = this.navMesh.removeTile(tile.ref);
    (removed.raw as unknown as { delete?(): void }).delete?.();
  }
}
