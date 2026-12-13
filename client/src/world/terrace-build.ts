import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { TERRACE_ACROSS, TERRACE_ALONG, type Terraces } from '../../../shared/src/world/atlas/terraces.js';
import { seeded, type WorldBuilder } from './builder.js';
import { basket, parkedCart } from './street.js';

/** The beds, each this deep along the slope; the vine rows' reach across a bed; the stairs' width. */
const BED = 8, ROWS = TERRACE_ACROSS - 2.5, STAIR = 1.4;

/** Each bed's level floor and the lowest ground under it, from the foot of the slope up. Shared with the tests. */
export function terraceBeds(t: Terraces): Array<{ v0: number; v1: number; floor: number; base: number }> {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (u: number, v: number): number => worldGround(t.x + u * c + v * s, t.z - u * s + v * c).y;
  const beds: Array<{ v0: number; v1: number; floor: number; base: number }> = [];
  for (let v0 = -TERRACE_ALONG; v0 < TERRACE_ALONG - 0.01; v0 += BED) {
    const v1 = v0 + BED;
    let hi = -Infinity, lo = Infinity;
    for (const u of [-TERRACE_ACROSS, -TERRACE_ACROSS / 2, 0, TERRACE_ACROSS / 2, TERRACE_ACROSS]) for (const v of [v0, v0 + BED / 2, v1]) {
      const y = ground(u, v);
      hi = Math.max(hi, y); lo = Math.min(lo, y);
    }
    const below = beds[beds.length - 1];
    const floor = Math.max(hi + 0.15, below ? below.floor + 0.8 : -Infinity);
    beds.push({ v0, v1, floor, base: lo - 0.4 });
  }
  return beds;
}

/**
 * One of TERRA's vine terraces (shared/src/world/atlas/terraces.ts): level beds of soil held up the slope by walls
 * of ochre stone, each planted in rows of vines on posts and wires with the fruit hanging, ramps climbing from bed
 * to bed at alternate ends, a ramp up from the foot, the pickers at work among the rows, baskets of the crop and a
 * cart waiting at the foot. In the set's frame the beds climb along +z.
 */
export function buildTerraces(b: WorldBuilder, t: Terraces): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const beds = terraceBeds(t);
  const W = TERRACE_ACROSS * 2;
  b.at(t.x, t.z, t.yaw, 0);

  beds.forEach((bed, i) => {
    const { v0, v1, floor, base } = bed, mid = (v0 + v1) / 2, h = floor - base;
    // The bed of soil, its front wall and parapet, its side walls.
    b.box('dirt_verge', 0, base + h / 2, mid, W - 0.6, h, BED);
    b.solid(0, base + h / 2, mid, W, h, BED);
    b.box('ochre_stone', 0, base + (h + 0.45) / 2, v0 + 0.3, W + 0.6, h + 0.45, 0.6);
    b.box('ochre_stone', 0, floor + 0.47, v0 + 0.3, W + 0.6, 0.06, 0.7);
    b.solid(0, floor + 0.22, v0 + 0.3, W, 0.45, 0.6);
    for (const side of [-1, 1]) b.box('ochre_stone', side * (TERRACE_ACROSS + 0.15), base + (h + 0.2) / 2, mid, 0.6, h + 0.2, BED);
    // Rows of vines on posts and a wire, leaves heavy along them, the fruit hanging under.
    for (let v = v0 + 1.7; v < v1 - 1; v += 2.1) {
      for (let u = -ROWS; u <= ROWS + 0.01; u += (2 * ROWS) / 8) b.cylinder('raw_timber', u, floor + 0.75, v, 0.04, 0.05, 1.5, 5);
      b.box('charred_timber_beams', 0, floor + 1.35, v, ROWS * 2, 0.02, 0.02);
      for (let u = -ROWS + 1.25; u < ROWS; u += 2.5) {
        const lh = 0.7 + rand() * 0.3;
        b.box('moss', u + (rand() - 0.5) * 0.3, floor + 1.4 - lh / 2, v, 2.1 + rand() * 0.3, lh, 0.55 + rand() * 0.2);
        for (let k = 0; k < 3; k++) b.box('indigo_cloth', u + (rand() - 0.5) * 1.6, floor + 0.78 + rand() * 0.15, v + (rand() < 0.5 ? -0.32 : 0.32), 0.12, 0.2, 0.1);
      }
      b.solid(0, floor + 0.75, v, ROWS * 2 + 0.2, 1.5, 0.6);
    }
    // A ramp up to the next bed, at alternate ends.
    const up = beds[i + 1];
    if (up) {
      const u = (i % 2 === 0 ? -1 : 1) * (TERRACE_ACROSS - 1.1), run = 3.6, rise = up.floor - floor;
      const len = Math.hypot(run, rise), pitch = -Math.atan2(rise, run), y = (floor + up.floor) / 2, z = v1 - run / 2 + 0.6;
      b.box('raw_timber', u, y, z, STAIR, 0.2, len, { x: pitch });
      // Cleats across the ramp for the feet.
      for (let d = 0.4 - len / 2; d < len / 2 - 0.2; d += 0.45) {
        b.box('charred_timber_beams', u, y + 0.12 + d * Math.sin(-pitch), z + d * Math.cos(pitch), STAIR, 0.05, 0.07, { x: pitch });
      }
      b.solidTilted(u, y, z, STAIR, 0.2, len, pitch);
    }
  });

  // A ramp up from the foot of the slope to the lowest bed.
  const low = beds[0]!, fu = TERRACE_ACROSS - 1.1, fv = low.v0 - 1.8, fy = ground(fu, fv - 1.8);
  const run = 3.9, rise = low.floor - fy, len = Math.hypot(run, rise), pitch = -Math.atan2(rise, run);
  b.box('raw_timber', fu, (fy + low.floor) / 2, low.v0 - run / 2 + 0.3, STAIR, 0.2, len, { x: pitch });
  b.solidTilted(fu, (fy + low.floor) / 2, low.v0 - run / 2 + 0.3, STAIR, 0.2, len, pitch);

  // The crop: baskets at the foot, a cart waiting for it.
  for (let k = 0; k < 4; k++) { const u = 1.5 + k * 0.7, v = low.v0 - 2.2 - (k % 2) * 0.6; basket(b, u, v, ground(u, v), rand); }
  b.at(0, 0, 0);
  const [cx, cz] = world(-5, low.v0 - 3.5);
  parkedCart(b, cx, cz, worldGround(cx, cz).y, t.yaw + Math.PI / 2, rand);

  // The pickers among the rows, a carter at the foot.
  b.at(t.x, t.z, t.yaw, 0);
  for (const i of [1, 2]) {
    const bed = beds[i];
    if (!bed) continue;
    const u = (rand() - 0.5) * ROWS, v = bed.v0 + 2.75;
    b.post('crew', u, v, rand() < 0.5 ? Math.PI / 2 : -Math.PI / 2, bed.floor);
  }
  b.post('porter', -2.6, low.v0 - 3.5, Math.PI / 2, ground(-2.6, low.v0 - 3.5));
  b.at(0, 0, 0);
}
