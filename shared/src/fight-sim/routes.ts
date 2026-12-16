import type { Vec3 } from './vec.js';

/**
 * A way round what stands between a robber and the player it fights: the corners to walk through, in order.
 *
 * WHERE THE WALK MAP PLUGS IN: today's walk map (client/src/life/walk-map.ts, `WalkMap.route`) fits this through
 * `walkMapRoutes` in client/src/sim-plugs.ts. If the walk map choice moves to Recast, the
 * Recast query only has to answer this one call.
 */
export interface Routes {
  route(from: Vec3, to: Vec3): Vec3[];
}
