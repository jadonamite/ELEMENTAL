import { worldLand } from './world.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamletName, hamlets, offRoad, steadings } from './country.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { isleSitesNear } from './isle-sites.js';
import { onWindTower } from './wind-towers.js';
import { type Mill } from './mills.js';
import { WORLD_PLACES } from './places.js';

/**
 * Works out where AURA's mills stand (see atlas/mills.ts): on a low rise of its open leas, below the heights, where
 * the ground is level enough for the mill, the house and the fold, off the roads, clear of the hamlets, farms, gale
 * towers and everything else, spread apart. Slow, since it needs the hamlets and farms: scripts/mills.ts writes the
 * result to atlas/mill-plan.ts.
 */

const STEP = 160, APART = 1200, MAX = 24, BELOW = 700;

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

/** The floor height at (x, z) if the ground for 16 m round is open and within 2 m of level, and falls away beyond. */
function riseAt(x: number, z: number): number | null {
  const y = open(x, z);
  if (y === null || y > BELOW) return null;
  let lo = y, hi = y;
  for (let k = 0; k < 12; k++) for (const r of [8, 16]) {
    const a = (k / 12) * Math.PI * 2, py = open(x + Math.sin(a) * r, z + Math.cos(a) * r);
    if (py === null) return null;
    lo = Math.min(lo, py); hi = Math.max(hi, py);
  }
  if (hi - lo > 2) return null;
  // A rise: the ground 70 m out lies lower all round, on the whole.
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, py = worldGround(x + Math.sin(a) * 70, z + Math.cos(a) * 70).y;
    sum += py;
  }
  return y - sum / 8 >= 1 ? y : null;
}

/** Every mill. */
export function planMills(): Mill[] {
  const out: Mill[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -220; ix <= 220; ix++) for (let iz = -220; iz <= 220; iz++) {
    const x = ix * STEP + (hash(ix + 613, iz - 29) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 97, ix + 853) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'AURA' || land.inland < 100) continue;
    spots.push({ x, z, key: hash(ix * 23 + 5, iz * 41 + 9), turn: hash(ix - 211, iz + 59) });
  }
  spots.sort((a, b) => a.key - b.key);
  // Names already given to another place are not given again.
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('mill:')).map(p => p.name.split(' ')[0]));
  let k = 240;
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    if (!offRoad(s.x, s.z, 40) || onWindTower(s.x, s.z, 500)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 350) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 200)) continue;
    if (fieldAt(s.x, s.z, 60) || onWayside(s.x, s.z, 120) || onRuin(s.x, s.z, 120) || onLanding(s.x, s.z, 120) || isleSitesNear(s.x, s.z, 100).length) continue;
    // The rise near the spot: its crest within 40 m.
    let found: { x: number; z: number; y: number } | null = null;
    for (let r = 0; r <= 40 && !found; r += 10) for (let a = 0; a < (r ? 8 : 1) && !found; a++) {
      const t = (a / 8) * Math.PI * 2, x = s.x + Math.sin(t) * r, z = s.z + Math.cos(t) * r;
      const y = riseAt(x, z);
      if (y !== null) found = { x, z, y };
    }
    if (!found) continue;
    const n = out.length;
    while (taken.has(hamletName('AURA', k))) k++;
    const name = hamletName('AURA', k++);
    taken.add(name);
    out.push({ id: `mill:aura:${n}`, name: `${name} Mill`, x: round(found.x, 2), y: round(found.y, 2), z: round(found.z, 2), yaw: round(s.turn * Math.PI * 2, 4), seed: Math.floor(s.turn * 1e9) });
  }
  return out;
}
