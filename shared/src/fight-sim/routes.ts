import balance from '../../balance.json' with { type: 'json' };
import type { Vec3 } from './vec.js';

/**
 * A way round what stands between a robber and the player it fights: the corners to walk through, in order. An empty
 * list means no way was found, and the robber walks straight at the player (sliding along whatever is in the way).
 *
 * WHERE THE WALK MAP PLUGS IN: the walk map choice (claude/combos-walkmap, docs/walk-map-choice.md) is Recast at
 * 0.15 m cells. Once its navigation mesh is built, `recastRoutes(new NavMeshQuery(navMesh))` is the slot filled:
 * `new FightSim({ ..., routes: recastRoutes(query) })`. `RECAST_BODY` and `recastCells` give the mesh the robbers'
 * body in Recast's units. Today's walk map (client/src/life/walk-map.ts) also fits, through `walkMapRoutes` in
 * client/src/sim-plugs.ts.
 */
export interface Routes {
  route(from: Vec3, to: Vec3): Vec3[];
}

/**
 * The one call of recast-navigation's NavMeshQuery the fight uses (0.44.0), written out so shared needs no Recast
 * package: the room that builds the mesh hands its query in.
 */
export interface PathQuery {
  computePath(start: Vec3, end: Vec3, options?: {
    halfExtents?: Vec3; maxPathPolys?: number; maxStraightPathPoints?: number;
  }): { success: boolean; path: readonly Vec3[] };
}

export interface RecastRouteOptions {
  /** How far from a point to look for the mesh's floor, metres each way. */
  halfExtents?: Vec3;
  /** Floor shapes a route may cross. Recast stops at 256 unless told; long town routes need far more. */
  maxPathPolys?: number;
  /** Corners a route may have. */
  maxStraightPathPoints?: number;
}

/** The settings measured in docs/walk-map-choice.md. */
export const RECAST_ROUTE: Required<RecastRouteOptions> = {
  halfExtents: { x: 1, y: 2, z: 1 }, maxPathPolys: 4096, maxStraightPathPoints: 2048,
};

/** Routes from a Recast navigation mesh. A route that cannot start or end on the mesh is no route. */
export function recastRoutes(query: PathQuery, options: RecastRouteOptions = {}): Routes {
  const settings = { ...RECAST_ROUTE, ...options };
  return {
    route(from, to) {
      const found = query.computePath(from, to, settings);
      // A route Recast cut short still leads the right way; the fight asks again every few seconds.
      return found.success ? found.path.map(p => ({ x: p.x, y: p.y, z: p.z })) : [];
    },
  };
}

/**
 * The body the mesh is shrunk for, metres and degrees: the robbers' controller step and slope, and a width a little
 * over the capsule's 0.3 m so routes keep clear of walls (the width measured in docs/walk-map-choice.md).
 */
export const RECAST_BODY = {
  radius: 0.35,
  height: balance.controller.height,
  step: balance.world.walk.autostepHeight,
  slopeDeg: balance.world.walk.maxSlopeClimbDeg,
} as const;

/** The chosen cell size and the floor's layer height, metres. */
export const RECAST_CELL = 0.15;
export const RECAST_LAYER = 0.05;

/**
 * Recast takes the body in cells, not metres (given metres, a 0.35 m width becomes nothing and routes hug the walls).
 * The rest of the build settings (tiles, regions, detail) stay with whoever builds the mesh.
 */
export function recastCells(cell = RECAST_CELL, layer = RECAST_LAYER): {
  cs: number; ch: number; walkableRadius: number; walkableHeight: number; walkableClimb: number; walkableSlopeAngle: number;
} {
  return {
    cs: cell, ch: layer,
    walkableRadius: Math.ceil(RECAST_BODY.radius / cell),
    walkableHeight: Math.ceil(RECAST_BODY.height / layer),
    walkableClimb: Math.floor(RECAST_BODY.step / layer),
    walkableSlopeAngle: RECAST_BODY.slopeDeg,
  };
}
