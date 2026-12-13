import { worldLand } from './world.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamlets, offRoad, steadings } from './country.js';
import { wildEncounters } from './wild-encounters.js';
import { onRuin } from './ruins.js';
import { onWayside } from './wayside.js';
import { onWindTower } from './wind-towers.js';
import { onMill } from './mills.js';
import { type Leap } from './leaps.js';
import { WORLD_PLACES } from './places.js';

/**
 * Works out where AURA's glider leaps stand (see atlas/leaps.ts): on a brink of its heights, where a level shelf
 * behind the brink holds the hut and the rack and the ground ahead falls sheer away, off the roads, clear of the
 * hamlets, farms, gale towers, mills and everything else, spread apart. Slow, since it needs the hamlets and farms:
 * scripts/leaps.ts writes the result to atlas/leap-plan.ts.
 */

const STEP = 150, APART = 1000, MAX = 20, LOW = 300, HIGH = 1250, DROP = 12;

/** The leaps are named for the birds the gliders' folk learn the gale from. */
const BIRDS = ['Kestrel', 'Plover', 'Merlin', 'Harrier', 'Falcon', 'Osprey', 'Curlew', 'Skylark', 'Tern', 'Gannet', 'Fulmar', 'Petrel', 'Swallow',
  'Martin', 'Wren', 'Linnet', 'Dunlin', 'Godwit', 'Whimbrel', 'Kite', 'Buzzard', 'Shrike', 'Pipit', 'Wheatear', 'Sparrowhawk', 'Goshawk'];

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** The ground's height at (x, z) if it is AURA's dry open ground. */
function open(x: number, z: number): number | null {
  const g = worldGround(x, z);
  if (g.water !== null || g.kind !== 'land' || g.nation !== 'AURA' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') return null;
  return g.y;
}

/** The shelf a leap's root, hut and rack stand on, behind the brink: open and within 2.5 m of the root's height. */
export function leapShelf(x: number, z: number, yaw: number): boolean {
  const y = open(x, z);
  if (y === null) return false;
  const s = Math.sin(yaw), c = Math.cos(yaw);
  for (const back of [0, -5, -10]) for (const side of [-6, 0, 6]) {
    const py = open(x + side * c + back * s, z - side * s + back * c);
    if (py === null || Math.abs(py - y) > 2.5) return false;
  }
  return true;
}

/** How far the ground falls away ahead of (x, z) along `yaw`, at its least of 25 and 45 m out (only the first if under `need`). */
export function leapDrop(x: number, z: number, yaw: number, y: number, need = -Infinity): number {
  const near = y - worldGround(x + Math.sin(yaw) * 25, z + Math.cos(yaw) * 25).y;
  if (near < need) return near;
  return Math.min(near, y - worldGround(x + Math.sin(yaw) * 45, z + Math.cos(yaw) * 45).y);
}

/** Every leap. */
export function planLeaps(): Leap[] {
  const out: Leap[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -240; ix <= 240; ix++) for (let iz = -240; iz <= 240; iz++) {
    const x = ix * STEP + (hash(ix + 419, iz - 71) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 61, ix + 907) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'AURA' || land.inland < 100) continue;
    spots.push({ x, z, key: hash(ix * 29 + 3, iz * 37 + 11), turn: hash(ix - 173, iz + 83) });
  }
  spots.sort((a, b) => a.key - b.key);
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('leap:')).map(p => p.name.split(' ')[0]));
  const names = BIRDS.filter(b => !taken.has(b));
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    const g = worldGround(s.x, s.z);
    if (g.y < LOW || g.y > HIGH) continue;
    if (!offRoad(s.x, s.z, 30) || onWindTower(s.x, s.z, 300) || onMill(s.x, s.z, 300)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 300) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 250)) continue;
    if (onWayside(s.x, s.z, 120) || onRuin(s.x, s.z, 120)) continue;
    // Only where the ground falls steeply somewhere near: a quick look first.
    let steep = 0;
    for (let d = 0; d < 12; d++) for (const r of [50]) {
      const a = (d / 12) * Math.PI * 2;
      steep = Math.max(steep, g.y - worldGround(s.x + Math.sin(a) * r, s.z + Math.cos(a) * r).y);
    }
    if (steep < 15) continue;
    // A brink within 24 m: the best of the shelves there with the deepest drop ahead.
    let found: { x: number; z: number; y: number; yaw: number; drop: number } | null = null;
    for (let r = 0; r <= 24; r += 24) for (let a = 0; a < (r ? 6 : 1); a++) {
      const t = (a / 6) * Math.PI * 2, x = s.x + Math.sin(t) * r, z = s.z + Math.cos(t) * r;
      const y = open(x, z);
      if (y === null || y < LOW || y > HIGH || !offRoad(x, z, 30)) continue;
      for (let d = 0; d < 12; d++) {
        const yaw = (d / 12) * Math.PI * 2, drop = leapDrop(x, z, yaw, y, DROP);
        if (drop < DROP || (found && drop <= found.drop)) continue;
        if (!leapShelf(x, z, yaw)) continue;
        found = { x, z, y, yaw, drop };
      }
    }
    if (!found) continue;
    const n = out.length, name = names[n];
    if (!name) break;
    out.push({ id: `leap:aura:${n}`, name: `${name} Leap`, x: round(found.x, 2), y: round(found.y, 2), z: round(found.z, 2), yaw: round(found.yaw, 4), seed: Math.floor(s.turn * 1e9) });
  }
  return out;
}
