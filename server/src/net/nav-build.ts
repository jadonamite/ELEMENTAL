import RAPIER from '@dimforge/rapier3d-compat';
import { ShapeStream, worldScene, type SceneName, type Solids } from '../generated/world-shape.js';
import { generators, recast, type GeneratorsModule, type RecastModule } from './recast-api.js';
import { NAV_RECAST, NAV_TILE, NAV_Y_MARGIN, tileSquare, type NavSolid, type TileId } from './nav-config.js';

/**
 * Builds the robbers' walk map one 32 m tile at a time, from the same walls, ground and trunks the game's rooms stand
 * on (the world shape, built from the browser's town files). Slow (about half a second a tile), so it runs on the
 * tile builder thread (nav-tiles-worker.ts) or in the prebuild script, never on the game loop.
 */

/** The bytes Detour keeps for one tile, and how many floor shapes it holds (read from the tile's own header). */
export interface BuiltTile { data: Uint8Array | null; polys: number }

/** dtMeshHeader: magic, version, x, y, layer, userId, then polyCount, each a 32-bit integer. */
export const tilePolys = (data: Uint8Array): number => new DataView(data.buffer, data.byteOffset, data.byteLength).getInt32(24, true);

export class TileBuilder {
  private readonly world: RAPIER.World;
  private readonly shapes: ShapeStream;
  private readonly runtime = new Set<string>();
  private readonly rc: ReturnType<GeneratorsModule['buildTiledNavMeshRcConfig']>;
  /** Metres of neighbouring ground each tile is built with, so tiles meet and walls near an edge still push routes away. */
  private readonly border: number;

  /** The water's surface at a point of the scene, or null on dry land: floors deep under it are left out. */
  private readonly waterAt: (x: number, z: number) => number | null;

  private constructor(private readonly R: RecastModule, private readonly G: GeneratorsModule, name: SceneName) {
    this.rc = G.buildTiledNavMeshRcConfig({ recastConfig: { ...NAV_RECAST }, navMeshBounds: [[0, 0, 0], [NAV_TILE, 1, NAV_TILE]] });
    this.border = this.rc.config.borderSize * this.rc.config.cs;
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    // Keep only the cells a tile needs (reach 0); pieces once built stay as plain data, so the next tile reuses them.
    const scene = worldScene(name);
    this.waterAt = scene.waterAt;
    this.shapes = new ShapeStream(this.world, { frame: scene.frame, reach: 0, cache: 4096 });
    for (const source of scene.sources()) this.shapes.addSource(source);
  }

  /** Loads Rapier and Recast on this thread and builds the scene's sources (Sindr's about 2 s). */
  static async create(scene: SceneName = 'sindr'): Promise<TileBuilder> {
    await RAPIER.init();
    const R = await recast(), G = await generators();
    await R.init();
    return new TileBuilder(R, G, scene);
  }

  /** Adds or takes away runtime solids (walls raised in a fight, stalls on plots); tiles built afterwards see them. */
  solids(changes: readonly NavSolid[]): void {
    for (const c of changes) {
      this.shapes.remove(c.id);
      this.runtime.delete(c.id);
      if (c.solids) { this.shapes.add(c.id, c.solids as Solids); this.runtime.add(c.id); }
    }
  }

  /** True while any runtime solid stands in the builder's world. */
  get hasRuntimeSolids(): boolean { return this.runtime.size > 0; }

  build(t: TileId): BuiltTile {
    const sq = tileSquare(t);
    const b = { x0: sq.x0 - this.border, z0: sq.z0 - this.border, x1: sq.x1 + this.border, z1: sq.z1 + this.border };
    this.shapes.update([{ x: b.x0, z: b.z0 }, { x: b.x1, z: b.z0 }, { x: b.x0, z: b.z1 }, { x: b.x1, z: b.z1 }]);
    this.shapes.settle();
    this.world.step();
    const mesh = triangles(this.world, b, this.waterAt);
    if (!mesh.count) return { data: null, polys: 0 };
    const verts = new this.R.VerticesArray(), tris = new this.R.TrianglesArray(), chunky = new this.R.RecastChunkyTriMesh();
    try {
      verts.copy(mesh.positions);
      tris.copy(mesh.indices);
      if (!chunky.init(verts, tris, mesh.count, 256)) throw new Error('triangles not indexed');
      const built = this.G.generateTileNavMeshData(verts, tris, this.rc.config, chunky, {
        x: t.tx, y: t.tz,
        bmin: [sq.x0, mesh.y0 - NAV_Y_MARGIN, sq.z0], bmax: [sq.x1, mesh.y1 + NAV_Y_MARGIN, sq.z1],
      }, { buildBvTree: true });
      if (!built.success) throw new Error(built.error);
      if (!built.data) return { data: null, polys: 0 };
      const data = built.data.toTypedArray().slice();
      built.data.destroy();
      return { data, polys: tilePolys(data) };
    } finally {
      chunky.destroy(); verts.destroy(); tris.destroy();
    }
  }

  dispose(): void { this.shapes.dispose(); this.world.free(); }
}

/** Rotates (x, y, z) by q and moves it by p. */
function moved(q: RAPIER.Rotation, p: RAPIER.Vector, x: number, y: number, z: number): [number, number, number] {
  // v' = v + 2w(u x v) + 2u x (u x v), u = (qx, qy, qz)
  const cx = q.y * z - q.z * y, cy = q.z * x - q.x * z, cz = q.x * y - q.y * x;
  const dx = q.y * cz - q.z * cy, dy = q.z * cx - q.x * cz, dz = q.x * cy - q.y * cx;
  return [x + 2 * (q.w * cx + dx) + p.x, y + 2 * (q.w * cy + dy) + p.y, z + 2 * (q.w * cz + dz) + p.z];
}

/**
 * How far under the water a floor may lie and still be walked: wet stone at the water's edge, as for the townsfolk's
 * walk map. Deeper floors (a canal's bed, a river's) are left out, so a robber never wades across.
 */
export const WADE = 0.3;

/** True for a triangle no steeper than a ramp (45 degrees), either facing: a floor, not a wall. */
function flat(xs: number[], ys: number[], zs: number[]): boolean {
  const ux = xs[1]! - xs[0]!, uy = ys[1]! - ys[0]!, uz = zs[1]! - zs[0]!;
  const vx = xs[2]! - xs[0]!, vy = ys[2]! - ys[0]!, vz = zs[2]! - zs[0]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  return Math.abs(ny) >= Math.SQRT1_2 * Math.hypot(nx, ny, nz);
}

/**
 * Every solid over the square as triangles, leaving out floors that lie under water (`water` gives its surface, or
 * null on dry land), so no route crosses a river bed or a canal floor; a bridge's deck stands above and stays, and walls
 * stay whatever their depth. Recast walks only on triangles whose face points up (clockwise seen from above), so boxes
 * and drums are given that way, and mesh shells, drawn with either facing, are given both ways.
 */
export function triangles(world: RAPIER.World, b: { x0: number; z0: number; x1: number; z1: number },
  water: (x: number, z: number) => number | null = () => null): {
  positions: Float32Array; indices: Int32Array; count: number; y0: number; y1: number;
} {
  const pos: number[] = [], idx: number[] = [];
  let y0 = Infinity, y1 = -Infinity;
  const add = (v: [number, number, number]): number => { pos.push(v[0], v[1], v[2]); return pos.length / 3 - 1; };
  const over = (xs: number[], zs: number[]): boolean =>
    !(Math.max(...xs) < b.x0 || Math.min(...xs) > b.x1 || Math.max(...zs) < b.z0 || Math.min(...zs) > b.z1);
  const tri = (a: number, c: number, d: number): void => {
    const xs = [pos[a * 3]!, pos[c * 3]!, pos[d * 3]!], zs = [pos[a * 3 + 2]!, pos[c * 3 + 2]!, pos[d * 3 + 2]!];
    if (!over(xs, zs)) return;
    const ys = [pos[a * 3 + 1]!, pos[c * 3 + 1]!, pos[d * 3 + 1]!];
    const surface = water((xs[0]! + xs[1]! + xs[2]!) / 3, (zs[0]! + zs[1]! + zs[2]!) / 3);
    if (surface !== null && (ys[0]! + ys[1]! + ys[2]!) / 3 < surface - WADE && flat(xs, ys, zs)) return;
    idx.push(a, c, d);
    for (const v of [a, c, d]) { const y = pos[v * 3 + 1]!; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  };
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  world.collidersWithAabbIntersectingAabb({ x: cx, y: 0, z: cz }, { x: (b.x1 - b.x0) / 2, y: 1e5, z: (b.z1 - b.z0) / 2 }, col => {
    const shape = col.shape, p = col.translation(), q = col.rotation();
    const at = (x: number, y: number, z: number): number => add(moved(q, p, x, y, z));
    switch (shape.type) {
      case RAPIER.ShapeType.HeightField: {
        const { nrows, ncols, heights, scale } = shape as RAPIER.Heightfield;
        const sx = scale.x / ncols, sz = scale.z / nrows;
        // Only the quads over the square, each corner made once.
        const i0 = Math.max(0, Math.floor((b.z0 - p.z + scale.z / 2) / sz) - 1), i1 = Math.min(nrows - 1, Math.ceil((b.z1 - p.z + scale.z / 2) / sz));
        const j0 = Math.max(0, Math.floor((b.x0 - p.x + scale.x / 2) / sx) - 1), j1 = Math.min(ncols - 1, Math.ceil((b.x1 - p.x + scale.x / 2) / sx));
        const made = new Map<number, number>();
        const corner = (i: number, j: number): number => {
          const k = i + j * (nrows + 1);
          let v = made.get(k);
          if (v === undefined) made.set(k, v = add([p.x - scale.x / 2 + j * sx, p.y + heights[k]! * scale.y, p.z - scale.z / 2 + i * sz]));
          return v;
        };
        // Quad (i,j) (i+1,j) (i+1,j+1) (i,j+1): +i is +z, +j is +x.
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          tri(corner(i, j), corner(i + 1, j), corner(i + 1, j + 1));
          tri(corner(i, j), corner(i + 1, j + 1), corner(i, j + 1));
        }
        break;
      }
      case RAPIER.ShapeType.Cuboid: {
        const { x: hx, y: hy, z: hz } = (shape as RAPIER.Cuboid).halfExtents;
        const c: number[] = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) c.push(at(sx * hx, sy * hy, sz * hz));
        // corner index = (sx>0)*4 + (sy>0)*2 + (sz>0)
        for (const [a, e, f, d] of [[2, 3, 7, 6], [0, 4, 5, 1], [4, 6, 7, 5], [0, 1, 3, 2], [1, 5, 7, 3], [0, 2, 6, 4]]) {
          tri(c[a!]!, c[e!]!, c[f!]!); tri(c[a!]!, c[f!]!, c[d!]!);
        }
        break;
      }
      case RAPIER.ShapeType.Cylinder: {
        const { halfHeight, radius } = shape as RAPIER.Cylinder;
        const n = 12, top: number[] = [], bottom: number[] = [];
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          top.push(at(Math.cos(a) * radius, halfHeight, Math.sin(a) * radius));
          bottom.push(at(Math.cos(a) * radius, -halfHeight, Math.sin(a) * radius));
        }
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n;
          tri(bottom[k]!, top[k]!, top[k2]!); tri(bottom[k]!, top[k2]!, bottom[k2]!);
          tri(bottom[k]!, top[k2]!, top[k]!); tri(bottom[k]!, bottom[k2]!, top[k2]!);
        }
        for (let k = 1; k < n - 1; k++) { tri(top[0]!, top[k + 1]!, top[k]!); tri(top[0]!, top[k]!, top[k + 1]!); }
        break;
      }
      case RAPIER.ShapeType.TriMesh: {
        const m = shape as RAPIER.TriMesh;
        const map: number[] = [];
        for (let k = 0; k < m.vertices.length; k += 3) map.push(at(m.vertices[k]!, m.vertices[k + 1]!, m.vertices[k + 2]!));
        for (let k = 0; k < m.indices.length; k += 3) {
          const a = map[m.indices[k]!]!, e = map[m.indices[k + 1]!]!, f = map[m.indices[k + 2]!]!;
          tri(a, e, f); tri(a, f, e);
        }
        break;
      }
      default:
        throw new Error(`walk map: no triangles for shape type ${shape.type}`);
    }
    return true;
  });
  return { positions: new Float32Array(pos), indices: new Int32Array(idx), count: idx.length / 3, y0, y1 };
}
