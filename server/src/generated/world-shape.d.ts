// Types for world-shape.js, which scripts/bundle-world-shape.mjs builds from client/src/world/shape/server.ts.
import type RAPIER from '@dimforge/rapier3d-compat';

export interface Frame { x: number; z: number }
export interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: { x: number; y: number; z: number; w: number } }
export interface Cylinder { x: number; y: number; z: number; halfHeight: number; radius: number }
export interface HeightField { cx: number; cz: number; width: number; depth: number; nx: number; nz: number; heights: Float32Array }
export interface Shell { vertices: Float32Array; indices: Uint32Array }
export interface Solids { boxes: Box[]; shells: Shell[]; fields: HeightField[]; cylinders: Cylinder[] }

export interface ShapePiece { id: string; cells: readonly string[]; build?: (() => Solids) | undefined }
export interface ShapeSource { name: string; at(cell: string): readonly ShapePiece[] }
export interface ShapeStreamOptions {
  frame?: Frame; reach?: number; cache?: number; budgetMs?: number; installMs?: number;
  place?: { x: number; y: number; z: number };
}

export declare class ShapeStream {
  readonly world: RAPIER.World;
  readonly frame: Frame;
  constructor(world: RAPIER.World, options?: ShapeStreamOptions);
  addSource(source: ShapeSource): void;
  update(points: readonly { x: number; z: number }[]): void;
  settle(): boolean;
  offer(id: string, solids: Solids): void;
  add(id: string, solids: Solids): void;
  remove(id: string): void;
  get stats(): { pieces: number; waiting: number; runtime: number; colliders: number; cached: number };
  isLive(id: string): boolean;
  get liveIds(): string[];
  get waitingPieces(): ShapePiece[];
  dispose(): void;
}

export interface SindrTrials { legacyEast?: boolean; roofTest?: boolean; terraceTest?: boolean; style?: 'hill' | 'warren' | 'cliff' | null }
export interface SindrShapeOptions { trials?: SindrTrials; town?: Solids; height?: (x: number, z: number) => number; offered?: boolean }
export declare const SINDR_FRAME: Frame;
/** The water's surface at a point of the Sindr scene (scene metres), or null on dry land. */
export declare function sindrWaterAt(x: number, z: number): number | null;
export declare function sindrShapeSources(options?: SindrShapeOptions): ShapeSource[];

export type HomeZone = 'keld' | 'rauk' | 'hjall';
export declare const HOME_FRAME: Frame;
export declare function homeTownShapeSources(zone: HomeZone, options?: { town?: Solids }): ShapeSource[];
export declare function homeWaterAt(zone: HomeZone): (x: number, z: number) => number | null;

/** The Hollow, the world boss's arena, in its own metres. */
export declare const HOLLOW_FRAME: Frame;
export declare function hollowShapeSources(): ShapeSource[];

/** The scenes a room can stand in. */
export type SceneName = 'sindr' | HomeZone | 'hollow';
export declare const SCENE_NAMES: readonly SceneName[];
export declare function isSceneName(name: string): name is SceneName;
export interface CellRange { x0: number; x1: number; z0: number; z1: number }
export interface WorldScene {
  name: SceneName; frame: Frame; cells: CellRange;
  sources(): ShapeSource[];
  waterAt(x: number, z: number): number | null;
}
export declare function worldScene(name: SceneName): WorldScene;
