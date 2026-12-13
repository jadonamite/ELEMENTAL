import { gradedRoads, type GradedRoad, type RoadSample } from './ground.js';

/**
 * Ox-carts hauling goods along the open roads between the nations and the capital. Where each cart is follows from
 * the clock alone, as the ships do (atlas/sea-traffic.ts), so every player sees the same cart in the same place. A
 * cart runs the length of its road and back, keeping to its own side of the road each way, and turns at the ends.
 */

/** An ox's walking pace, metres a second. */
export const CART_SPEED = 1.3;
/** About how far apart carts run on a road, metres, each way. */
export const CART_EVERY = 1600;

export interface CartAt {
  road: string;
  n: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Metres walked, for the wheels and the ox's stride. */
  walked: number;
  /** On a zone's own ground, where the zone draws the road itself and no cart is shown. */
  owned: boolean;
}

function hash(a: number, b: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How many carts a road carries. */
export const cartsOn = (road: GradedRoad): number => Math.max(1, Math.round(roadLength(road) / CART_EVERY));

const roadLength = (road: GradedRoad): number => road.samples[road.samples.length - 1]!.s;

/** The sample pair round `s` metres along a road. */
function sampleAt(samples: readonly RoadSample[], s: number): { a: RoadSample; b: RoadSample; t: number } {
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.s <= s) lo = mid; else hi = mid;
  }
  const a = samples[lo]!, b = samples[hi]!;
  const t = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
  return { a, b, t };
}

/** A cart's place on a road, `s` metres along, heading out (+1) or back (−1), on its own side of the road. */
export function cartOnRoad(road: GradedRoad, s: number, way: 1 | -1): { x: number; y: number; z: number; yaw: number; owned: boolean } {
  const { a, b, t } = sampleAt(road.samples, s);
  const dx = (b.x - a.x) * way, dz = (b.z - a.z) * way, len = Math.hypot(dx, dz) || 1;
  // Keep right: a hand's width in from the road's edge.
  const off = road.width / 2 - 1.6;
  const rx = -dz / len, rz = dx / len;
  return {
    x: a.x + (b.x - a.x) * t + rx * off,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t + rz * off,
    yaw: Math.atan2(dx, dz),
    owned: !!(a.owned || b.owned),
  };
}

/** Every cart's place at a time, in seconds (the same clock for everyone). */
export function cartsAt(seconds: number): CartAt[] {
  const out: CartAt[] = [];
  gradedRoads().forEach((road, r) => {
    const L = roadLength(road), count = cartsOn(road);
    for (let n = 0; n < count; n++) {
      // There and back is one round of 2L; carts start spread round it, a little off even.
      const start = ((n + hash(r, n) * 0.6) / count) * 2 * L;
      const walked = seconds * CART_SPEED + start;
      const u = ((walked % (2 * L)) + 2 * L) % (2 * L);
      const way: 1 | -1 = u < L ? 1 : -1;
      const at = cartOnRoad(road, way === 1 ? u : 2 * L - u, way);
      out.push({ road: road.road.id, n, ...at, walked });
    }
  });
  return out;
}
