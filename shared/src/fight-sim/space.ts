import type RAPIER from '@dimforge/rapier3d-compat';
import type { Rapier } from './mover.js';
import type { Vec3 } from './vec.js';

const identity = { x: 0, y: 0, z: 0, w: 1 };
const down = { x: 0, y: -1, z: 0 };
const FLOOR_PROBE = 0.02;

/**
 * The one place the fight asks the world what is in its way: walls, roofs, ground, trunks and any standing TERRA wall.
 * Only fixed solids count, so bodies never block blows or sight. The browser's CombatSpace (client/src/attacks/space.ts)
 * without three.js.
 */
export class FightSpace {
  private readonly probes = new Map<number, RAPIER.Ball>();

  constructor(private readonly rapier: Rapier, private readonly world: RAPIER.World) {}

  /** Distance along from→to at which a ball of `radius` first touches the world, or null if the way is clear. */
  obstruction(from: Vec3, to: Vec3, radius = 0.1): number | null {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-4) return null;
    const dir = { x: dx / length, y: dy / length, z: dz / length };
    const hit = this.world.castShape(from, identity, dir, this.probe(radius), 0, length, true,
      this.rapier.QueryFilterFlags.ONLY_FIXED);
    return hit ? hit.time_of_impact : null;
  }

  /** True when nothing fixed stands between the two points. */
  clear(from: Vec3, to: Vec3, radius = 0.1): boolean {
    return this.obstruction(from, to, radius) === null;
  }

  /** Height of the first fixed surface below (x, from, z), at most `depth` down; null when there is none. */
  floor(x: number, from: number, z: number, depth: number): number | null {
    const hit = this.world.castShape({ x, y: from + FLOOR_PROBE, z }, identity, down, this.probe(FLOOR_PROBE), 0, depth, true,
      this.rapier.QueryFilterFlags.ONLY_FIXED);
    return hit ? Math.min(from, from - hit.time_of_impact) : null;
  }

  private probe(radius: number): RAPIER.Ball {
    let ball = this.probes.get(radius);
    if (!ball) { ball = new this.rapier.Ball(radius); this.probes.set(radius, ball); }
    return ball;
  }
}
