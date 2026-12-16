/**
 * Where today's browser pieces plug into the shared fight simulation (`@elements/shared/fight-sim`). Nothing calls
 * this yet: stages 4 and 5 wire the simulation in. It is kept here so the compiler checks that the pieces still fit.
 */
import { Vector3 } from 'three';
import type { Routes, Vec3 } from '@elements/shared/fight-sim';
import type { WalkMap } from './life/walk-map.js';

/** The walk map as the simulation asks for it: corners round buildings from one point to another. */
export function walkMapRoutes(map: WalkMap): Routes {
  const v = (p: Vec3): Vector3 => new Vector3(p.x, p.y, p.z);
  return { route: (from, to) => map.route(v(from), v(to)).map(c => ({ x: c.x, y: c.y, z: c.z })) };
}
