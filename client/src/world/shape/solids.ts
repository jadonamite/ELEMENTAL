import { IGNIS } from '../../../../shared/src/world/ignis/coordinates.js';
import type { Collider, Shell } from '../builder.js';

/**
 * What bodies stop at, as plain data: no drawing, no physics library. The browser and the game server both turn
 * these into physics solids through one ShapeStream (stream.ts), so both stand on the same world.
 */
export interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: { x: number; y: number; z: number; w: number } }
/** An upright cylinder: a tree trunk. */
export interface Cylinder { x: number; y: number; z: number; halfHeight: number; radius: number }
/** Ground heights on a grid centred at (cx, cz); `heights[iz + ix * (nz + 1)]`. */
export interface HeightField { cx: number; cz: number; width: number; depth: number; nx: number; nz: number; heights: Float32Array }
export interface Solids { boxes: Box[]; shells: Shell[]; fields: HeightField[]; cylinders: Cylinder[] }
export type { Shell };

/** Where a scene's origin stands in nation metres; cells are counted on the nation's own 256 m grid. */
export interface Frame { x: number; z: number }
export const CELL = IGNIS.cellSize;

export function noSolids(): Solids { return { boxes: [], shells: [], fields: [], cylinders: [] }; }

/** A builder's colliders as boxes: a yaw-only collider turns about the vertical. */
export function box(c: Collider): Box {
  return { x: c.x, y: c.y, z: c.z, hx: c.hx, hy: c.hy, hz: c.hz,
    q: c.q ? { ...c.q } : { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) } };
}

/** The solids a builder collected (its colliders and shells). */
export function solidsOf(b: { colliders: readonly Collider[]; shells: readonly Shell[] }): Solids {
  return { boxes: b.colliders.map(box), shells: [...b.shells], fields: [], cylinders: [] };
}

export function cellKey(ix: number, iz: number): string { return `${ix}:${iz}`; }
/** The nation cell holding a scene point. */
export function cellAt(frame: Frame, x: number, z: number): string {
  return cellKey(Math.floor((x + frame.x) / CELL), Math.floor((z + frame.z) / CELL));
}
/** Every nation cell a scene rectangle touches. */
export function cellsOver(frame: Frame, x0: number, z0: number, x1: number, z1: number): string[] {
  const out: string[] = [];
  for (let ix = Math.floor((x0 + frame.x) / CELL); ix <= Math.floor((x1 + frame.x) / CELL); ix++)
    for (let iz = Math.floor((z0 + frame.z) / CELL); iz <= Math.floor((z1 + frame.z) / CELL); iz++) out.push(cellKey(ix, iz));
  return out;
}

/** The ground plan of one solid: x0, z0, x1, z1 in scene metres. */
type Plan = [number, number, number, number];
function boxPlan(b: Box): Plan {
  // The box's corners turned by its rotation, flattened: a loose square is enough to choose cells.
  const r = Math.hypot(b.hx, b.hy, b.hz);
  return [b.x - r, b.z - r, b.x + r, b.z + r];
}
function shellPlan(s: Shell): Plan {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < s.vertices.length; i += 3) {
    const x = s.vertices[i]!, z = s.vertices[i + 2]!;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
}

/**
 * Splits a fixed set of solids into one bundle per cell, each solid going to the cell under its middle. A bundle
 * also lists every cell its solids reach, so a long wall or roof is made solid as soon as anyone is near any of it.
 */
export function splitByCell(frame: Frame, solids: Solids): Map<string, { solids: Solids; cells: Set<string> }> {
  const out = new Map<string, { solids: Solids; cells: Set<string> }>();
  const into = (plan: Plan): { solids: Solids; cells: Set<string> } => {
    const key = cellAt(frame, (plan[0] + plan[2]) / 2, (plan[1] + plan[3]) / 2);
    let entry = out.get(key);
    if (!entry) out.set(key, entry = { solids: noSolids(), cells: new Set([key]) });
    for (const c of cellsOver(frame, ...plan)) entry.cells.add(c);
    return entry;
  };
  for (const b of solids.boxes) into(boxPlan(b)).solids.boxes.push(b);
  for (const s of solids.shells) into(shellPlan(s)).solids.shells.push(s);
  for (const c of solids.cylinders) into([c.x - c.radius, c.z - c.radius, c.x + c.radius, c.z + c.radius]).solids.cylinders.push(c);
  for (const f of solids.fields) into([f.cx - f.width / 2, f.cz - f.depth / 2, f.cx + f.width / 2, f.cz + f.depth / 2]).solids.fields.push(f);
  return out;
}
