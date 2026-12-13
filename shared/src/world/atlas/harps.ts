import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onWindTower } from './wind-towers.js';
import { onMill } from './mills.js';
import { onLeap } from './leaps.js';
import { onRefuge } from './refuges.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * AURA's wind harps (LORE.md: AURA, "high cliffs: wind towers and rope bridges", the wind nation, "there, but not
 * there"): on its steep lower slopes, a timber deck run out from the hillside on stilts, and at its far end a tall
 * frame strung with wires that the wind plays, so the slopes hum when a gale comes down off the heights; pale
 * streamers on its posts, a bench at the deck's root, the keeper who tunes it. Each is rooted at (x, z) on the slope,
 * the ground there at `y`, the deck running out downhill along `yaw`. One chance of a harp in each 550 m square,
 * worked out the first time its square is wanted, so it needs no plan.
 */
export interface Harp { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 550, CHANCE = 0.5, LOW = 20, HIGH = 900;
/** The deck: how far it runs out downhill from its root and how wide it is. */
export const HARP_DECK = { out: 6.5, wide: 5 };
/** The tallest stilt the deck may stand on. */
const STILT = 7;
/** How far round its root the deck, its stilts and the landing behind it reach: the country grows nothing there. */
export const HARP_RADIUS = 9;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Harp | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Which way the ground round (x, z) falls most steeply, read 8 m out. */
export function harpFacing(x: number, z: number, y: number): number {
  let best = 0, drop = -Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, d = y - worldGround(x + Math.sin(a) * 8, z + Math.cos(a) * 8).y;
    if (d > drop) { drop = d; best = a; }
  }
  return best;
}

/** Whether AURA's dry ground runs from a landing behind (x, z) down a steep fall under a deck run out along `yaw`. */
function fits(x: number, z: number, y: number, yaw: number): boolean {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const at = (u: number, v: number) => { const px = x + u * c + v * s, pz = z - u * s + v * c; return { g: worldGround(px, pz), owned: zoneOwned(px, pz) }; };
  for (const u of [-HARP_DECK.wide / 2, 0, HARP_DECK.wide / 2]) {
    // The landing behind the root: walkable, near the root's height.
    for (const v of [-1.5, -3]) { const { g, owned } = at(u, v); if (g.nation !== 'AURA' || g.water !== null || g.kind !== 'land' || owned || Math.abs(g.y - y) > 1.6) return false; }
    // Under the deck: the ground falls away, but no further than the stilts reach.
    for (const v of [2, 4, HARP_DECK.out]) {
      const { g, owned } = at(u, v);
      if (g.nation !== 'AURA' || g.water !== null || g.kind !== 'land' || owned || g.y > y - 0.4 - v * 0.15 || g.y < y - STILT) return false;
    }
  }
  return y - at(0, HARP_DECK.out).g.y >= 2.5;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, HARP_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = HARP_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onWindTower(x, z, m + 100) || onMill(x, z, m) || onLeap(x, z, m + 60) || onRefuge(x, z, m)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function harpAt(ix: number, iz: number): Harp | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Harp | null = null;
  if (hash(ix, iz, 171) < CHANCE) {
    for (let k = 0; k < 12 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 172 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 190 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'AURA') continue;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y < LOW || g.y > HIGH) continue;
      const yaw = harpFacing(x, z, g.y);
      if (!fits(x, z, g.y, yaw) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw,
        seed: Math.floor(hash(ix, iz, 211) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The wind harps whose root is in a box. */
export function harpsIn(x0: number, z0: number, x1: number, z1: number): Harp[] {
  const out: Harp[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = harpAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a wind harp's ground, `margin` metres round it counted in. */
export function onHarp(x: number, z: number, margin = 0): boolean {
  const r = HARP_RADIUS + margin;
  return harpsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
