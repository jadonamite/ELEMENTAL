import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { FLOCK_RADIUS, type Flock } from '../../../shared/src/world/atlas/flocks.js';
import { seeded, WorldBuilder } from './builder.js';
import { beast, LAND_STOCK, STOCK_SPACING } from './livestock.js';

/** How many head graze together, by kind: a flock of sheep, a band of goats, a few buffalo. */
const HEAD = { sheep: [8, 6], goat: [6, 5], buffalo: [3, 3] } as const;

/**
 * One flock at grass out in the open country (shared/src/world/atlas/flocks.ts): the land's own stock strung out as
 * they graze, drifting one way, their herder at the flock's back leaning on a staff.
 */
export function buildFlock(b: WorldBuilder, f: Flock): void {
  const rand = seeded(f.seed);
  const kind = LAND_STOCK[f.land];
  const [least, more] = HEAD[kind];
  const want = least + Math.floor(rand() * more);
  // They drift along `way`, strung out more along it than across.
  const way = rand() * Math.PI * 2, along = [Math.sin(way), Math.cos(way)] as const, across = [along[1], -along[0]] as const;
  const reach = FLOCK_RADIUS - 2;
  const placed: Array<[number, number]> = [];
  for (let tries = 0; placed.length < want && tries < want * 25; tries++) {
    const u = (rand() * 2 - 1) * reach, v = (rand() * 2 - 1) * reach * 0.55;
    if ((u / reach) ** 2 + (v / (reach * 0.55)) ** 2 > 1) continue;
    const x = f.x + along[0] * u + across[0] * v, z = f.z + along[1] * u + across[1] * v;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING[kind] + 0.5)) continue;
    placed.push([x, z]);
    // Most face the way they drift, a few turned aside.
    const yaw = way + (rand() < 0.7 ? (rand() - 0.5) * 0.9 : rand() * Math.PI * 2);
    beast(b, kind, x, z, yaw, worldGround(x, z).y, rand);
  }
  // The herder behind them, a staff in hand.
  const hx = f.x - along[0] * (reach + 1.2), hz = f.z - along[1] * (reach + 1.2), hy = worldGround(hx, hz).y;
  b.at(hx, hz, way, hy);
  b.box('raw_timber', 0.42, 0.85, 0.2, 0.06, 1.75, 0.06, { x: 0.12, z: -0.08 });
  b.post('porter', 0, 0, 0, 0);
  b.at(0, 0, 0);
}
