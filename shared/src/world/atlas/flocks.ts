import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onWindTower } from './wind-towers.js';
import { onCliffHouses } from './cliff-houses.js';
import { onBloomery } from './bloomeries.js';
import { onHerbGarden } from './herb-gardens.js';
import { onQuarry } from './quarries.js';
import { onMill } from './mills.js';
import { onWeir } from './weirs.js';
import { onLeap } from './leaps.js';
import { onTerraces } from './terraces.js';
import { onClamp } from './charcoal.js';
import { onRefuge } from './refuges.js';
import { onDrillYard } from './drill-yards.js';
import { onHarp } from './harps.js';
import { onBleachGreen } from './bleach-greens.js';
import { onOchreWorks } from './ochre-works.js';
import { onSpring } from './springs.js';
import { onSeep } from './seeps.js';
import { onBellStair } from './bell-stairs.js';
import { onBrickyard } from './brickyards.js';
import { onReeds } from './reeds.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * Stock out at grass in the open country, a herder with each flock: AURA's sheep on its leas, TERRA's goats on the
 * canyon floors, IGNIS's goats on its slopes and the delta's water buffalo by the paddies (the same stock the farms
 * keep, LORE.md's nations at their work). A flock grazes on level, dry, open ground, off the roads and clear of the
 * farms, the places and the wild beasts' haunts, below the snow. One chance of a flock in each 512 m square, worked
 * out the first time its square is wanted, so it needs no plan.
 */
export interface Flock { x: number; y: number; z: number; land: 'AURA' | 'TERRA' | 'IGNIS' | 'AQUES'; seed: number }

/** The square a flock may be in, how likely one is in each, and how far round its middle the flock and herder reach. */
const SQUARE = 512, CHANCE = 0.35;
export const FLOCK_RADIUS = 11;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2246822519);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Flock | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** The flock in one square, if it has one. */
function flockIn(ix: number, iz: number): Flock | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Flock | null = null;
  if (hash(ix, iz, 1) < CHANCE) {
    const x = (ix + 0.15 + hash(ix, iz, 2) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 3) * 0.7) * SQUARE;
    const g = worldGround(x, z);
    const land = g.nation;
    if ((land === 'AURA' || land === 'TERRA' || land === 'IGNIS' || land === 'AQUES') && g.water === null && g.kind === 'land' && !zoneOwned(x, z) && walkSceneAt(x, z) === 'wilds'
      && g.y < (land === 'AURA' ? 900 : 1200) && level(x, z, g.y) && clear(x, z)) {
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, land, seed: Math.floor(hash(ix, iz, 4) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** Whether the ground round (x, z) is dry and within 2 m of level out to the flock's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, g = worldGround(x + Math.sin(a) * FLOCK_RADIUS, z + Math.cos(a) * FLOCK_RADIUS);
    if (g.water !== null || Math.abs(g.y - y) > 2) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, FLOCK_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = FLOCK_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onWindTower(x, z, m) || onCliffHouses(x, z, m)
    || onBloomery(x, z, m) || onHerbGarden(x, z, m) || onQuarry(x, z, m) || onMill(x, z, m) || onWeir(x, z, m) || onLeap(x, z, m) || onTerraces(x, z, m) || onClamp(x, z, m) || onRefuge(x, z, m) || onDrillYard(x, z, m) || onHarp(x, z, m) || onBleachGreen(x, z, m) || onOchreWorks(x, z, m) || onSpring(x, z, m) || onSeep(x, z, m) || onBellStair(x, z, m) || onBrickyard(x, z, m) || onReeds(x, z, m)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

/** The flocks whose middle is in a box. */
export function flocksIn(x0: number, z0: number, x1: number, z1: number): Flock[] {
  const out: Flock[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const f = flockIn(ix, iz);
    if (f && f.x >= x0 && f.x < x1 && f.z >= z0 && f.z < z1) out.push(f);
  }
  return out;
}
