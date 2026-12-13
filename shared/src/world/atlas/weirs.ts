import { walkSceneAt, worldGround, zoneOwned, WORLD_RIVERS } from './ground.js';
import { offRoad } from './off-road.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onHerbGarden } from './herb-gardens.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * The delta's fish weirs (LORE.md: AQUES "a river delta: stilt houses and canals"): along the Azure and the Tilt, the
 * delta folk have staked fences of wattle out from the bank into the shallows to turn the fish into their traps, a
 * punt moored by each, fish drying on a rack on the bank and the fisher at work. Each stands at (x, z) on the bank, the
 * water's level `y`, its fence running out into the river along `yaw`. Worked out from the rivers the first time
 * they are wanted, so they need no plan.
 */
export interface Weir {
  x: number; y: number; z: number; yaw: number;
  /** How far out along `yaw` the water's edge lies, and how far past it the fence runs. */
  shore: number; reach: number; seed: number;
}

/** How far apart along a river, and how far round its bank point a weir's rack, punt and fence reach. */
const EVERY = 600;
export const WEIR_RADIUS = 18;

function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

let cached: Weir[] | null = null;

/** Every weir. */
export function weirs(): readonly Weir[] {
  if (cached) return cached;
  const out: Weir[] = [];
  const foes = wildEncounters();
  WORLD_RIVERS.forEach((river, ri) => {
    let n = 0;
    for (let i = 1; i < river.points.length; i++) {
      const [ax, az] = river.points[i - 1]!, [bx, bz] = river.points[i]!;
      const len = Math.hypot(bx - ax, bz - az), heading = Math.atan2(bx - ax, bz - az);
      const sx = Math.cos(heading), sz = -Math.sin(heading);
      for (let d = 300; d < len; d += EVERY) {
        const k = n++, cx = ax + ((bx - ax) * d) / len, cz = az + ((bz - az) * d) / len;
        // The water across the line here: its widest run, read out to either side of the line.
        let best: { a: number; b: number } | null = null, run: number | null = null;
        for (let o = -600; o <= 600; o += 3) {
          const g = worldGround(cx + sx * o, cz + sz * o), wet = g.water !== null && g.water > g.y + 0.3;
          if (wet && run === null) run = o;
          if ((!wet || o === 600) && run !== null) {
            if (!best || o - run > best.b - best.a) best = { a: run, b: o };
            run = null;
          }
        }
        if (!best || best.b - best.a < river.width * 0.4 || best.b - best.a > river.width * 2.5) continue;
        // One bank or the other, turn about; the fence runs from it out toward the middle.
        const side = (k + ri) % 2 === 0 ? 1 : -1;
        // Out past the shallows to the first dry ground of that bank.
        let o = side > 0 ? best.b : best.a;
        const mid = (best.a + best.b) / 2;
        for (let s = 0; s < 30 && worldGround(cx + sx * o, cz + sz * o).kind !== 'land'; s++) o += side * 2;
        o += side * 2;
        const x = cx + sx * o, z = cz + sz * o, g = worldGround(x, z);
        if (g.nation !== 'AQUES' || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') continue;
        const wi = side > 0 ? best.b - 6 : best.a + 6, water = worldGround(cx + sx * wi, cz + sz * wi).water;
        // The bank stands low by the water, not a bluff over it.
        if (water === null || g.y - water > 2.5 || g.y < water) continue;
        if (!offRoad(x, z, 40) || onLanding(x, z, 40) || onWayside(x, z, 40) || onRuin(x, z, 40) || onHerbGarden(x, z, 40)) continue;
        if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 140) || foes.some(f => Math.hypot(f.x - x, f.z - z) < 200)) continue;
        const ix = mid - o, yaw = Math.round(Math.atan2(sx * ix, sz * ix) * 1e4) / 1e4;
        // Where the water's edge lies out along the fence, and the fence out from it into water deep enough to fish.
        const along = (d: number) => worldGround(x + Math.sin(yaw) * d, z + Math.cos(yaw) * d);
        let shore = 0;
        while (shore < 24 && !(along(shore).water !== null && along(shore).water! > along(shore).y)) shore++;
        const reach = Math.min(14, Math.round(Math.abs(ix) * 0.5));
        if (shore >= 24 || reach < 8) continue;
        let deep = true;
        for (let d = shore + 3; d <= shore + reach; d += 2) { const a = along(d); if (a.water === null || a.water < a.y + 0.4) deep = false; }
        if (!deep) continue;
        out.push({ x: Math.round(x * 100) / 100, y: Math.round(water * 100) / 100, z: Math.round(z * 100) / 100, yaw,
          shore, reach, seed: Math.floor(hash(ri * 101 + 7, k) * 1e9) });
      }
    }
  });
  return (cached = out);
}

export function weirsIn(x0: number, z0: number, x1: number, z1: number): Weir[] {
  return weirs().filter(w => w.x >= x0 && w.x < x1 && w.z >= z0 && w.z < z1);
}

/** Whether a point lies on a weir's ground or along its fence out over the water, `margin` metres round it counted in. */
export function onWeir(x: number, z: number, margin = 0): boolean {
  return weirs().some(w => {
    const dx = x - w.x, dz = z - w.z;
    if (Math.hypot(dx, dz) < WEIR_RADIUS + margin) return true;
    const ux = Math.sin(w.yaw), uz = Math.cos(w.yaw), t = dx * ux + dz * uz;
    return t > 0 && t < w.shore + w.reach + 4 && Math.abs(dx * uz - dz * ux) < 4 + margin;
  });
}
