import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onHerbGarden } from './herb-gardens.js';
import { onWeir } from './weirs.js';
import { onSpring } from './springs.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * AQUES's reed cutters (LORE.md: AQUES, "a river delta", its houses on stilts): on the flat low ground of the delta,
 * where the reeds grow tall, a cutters' ground: standing reed beds round its edge, the cut reed stood up in stooks to
 * dry, bundles tied with blue cord laid on a rack, a frame where the reed is woven into mats for walls and roofs, a
 * flat-bottomed punt pulled up on a wet patch with its pole, and the cutters at work. Each lies at (x, z), the ground
 * there at `y`, looking along `yaw`. One chance in each 700 m square, worked out the first time its square is wanted,
 * so it needs no plan.
 */
export interface ReedGround { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 700, CHANCE = 0.15;
/** How far round its middle a cutters' ground, its reed beds, stooks and rack reach: the country grows nothing there. */
export const REED_RADIUS = 13;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, ReedGround | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is AQUES's dry open country within 1.2 m of level out to the ground's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [7, REED_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'AQUES' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 1.2) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, REED_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = REED_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onHerbGarden(x, z, m + 40) || onWeir(x, z, m + 40) || onSpring(x, z, m + 40)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function reedsAt(ix: number, iz: number): ReedGround | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: ReedGround | null = null;
  if (hash(ix, iz, 681) < CHANCE) {
    for (let k = 0; k < 8 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 682 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 700 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'AQUES') continue;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y > 120) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 720) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 721) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The reed cutters' grounds whose middle is in a box. */
export function reedGroundsIn(x0: number, z0: number, x1: number, z1: number): ReedGround[] {
  const out: ReedGround[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = reedsAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a reed cutters' ground, `margin` metres round it counted in. */
export function onReeds(x: number, z: number, margin = 0): boolean {
  const r = REED_RADIUS + margin;
  return reedGroundsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
