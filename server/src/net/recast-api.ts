/**
 * The parts of recast-navigation 0.44.0 the server uses, written out. The package's own type files re-export their
 * parts without file extensions, which TypeScript cannot follow under the server's module settings (NodeNext), so it
 * would see no exports at all. The shapes here are copied from those type files; `recast()` and `generators()` hand
 * the real modules over under these shapes.
 */

export interface Vec3 { x: number; y: number; z: number }
export type Vec3Tuple = [number, number, number];

interface WasmArray<T> {
  copy(data: T | number[]): void;
  toTypedArray(): T;
  destroy(): void;
}
export type UnsignedCharArray = WasmArray<Uint8Array>;
export type VerticesArray = WasmArray<Float32Array>;
export type TrianglesArray = WasmArray<Int32Array>;

export interface NavMesh {
  initTiled(params: unknown): boolean;
  addTile(data: UnsignedCharArray, flags: number, lastRef: number): { status: number; tileRef: number };
  removeTile(ref: number): { raw: unknown };
  destroy(): void;
}

export interface NavMeshQuery {
  computePath(start: Vec3, end: Vec3, options?: { halfExtents?: Vec3; maxPathPolys?: number; maxStraightPathPoints?: number }):
    { success: boolean; path: Vec3[]; error?: { name?: string } };
  destroy(): void;
}

export interface RecastChunkyTriMesh {
  init(verts: VerticesArray, tris: TrianglesArray, ntris: number, trisPerChunk: number): boolean;
  destroy(): void;
}

export interface RecastModule {
  init(): Promise<void>;
  NavMesh: new () => NavMesh;
  NavMeshParams: { create(p: { orig: Vec3; tileWidth: number; tileHeight: number; maxTiles: number; maxPolys: number }): unknown };
  NavMeshQuery: new (navMesh: NavMesh) => NavMeshQuery;
  UnsignedCharArray: new () => UnsignedCharArray;
  VerticesArray: new () => VerticesArray;
  TrianglesArray: new () => TrianglesArray;
  RecastChunkyTriMesh: new () => RecastChunkyTriMesh;
  Detour: { DT_TILE_FREE_DATA: number };
  statusFailed(status: number): boolean;
}

/** Recast's build settings as raw config (an opaque object Recast reads). */
export type RcConfig = { borderSize: number; cs: number };

export interface GeneratorsModule {
  buildTiledNavMeshRcConfig(o: { recastConfig: Record<string, number>; navMeshBounds: [Vec3Tuple, Vec3Tuple] }): { config: RcConfig };
  generateTileNavMeshData(positions: VerticesArray, indices: TrianglesArray, rcConfig: RcConfig, chunky: RecastChunkyTriMesh,
    tile: { x: number; y: number; bmin: Vec3Tuple; bmax: Vec3Tuple }, options?: { buildBvTree?: boolean }):
    { success: true; data?: UnsignedCharArray } | { success: false; error: string };
}

export const recast = async (): Promise<RecastModule> => (await import('recast-navigation')) as unknown as RecastModule;
export const generators = async (): Promise<GeneratorsModule> =>
  (await import('recast-navigation/generators')) as unknown as GeneratorsModule;
