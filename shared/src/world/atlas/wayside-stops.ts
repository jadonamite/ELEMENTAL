import { CHROMARA_CITY, worldLand } from './world.js';
import { gradedRoads, walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamlets, offRoad } from './country.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { isleSitesNear } from './isle-sites.js';
import { WAYSIDE_CLEAR, type WaysideStop } from './wayside.js';

/**
 * Works out the wayside stops along the open roads (see atlas/wayside.ts); slow, since it needs the hamlets, so the
 * result is written down in atlas/wayside-plan.ts by scripts/wayside-stops.ts.
 */

const EVERY = 900, SET_BACK = 20, CLEAR = WAYSIDE_CLEAR;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

/** Whether a stop's ground is firm, level and clear round a point. */
function standing(x: number, z: number): number | null {
  const y = worldGround(x, z).y;
  for (const [u, v] of [[0, 0], [CLEAR, 0], [-CLEAR, 0], [0, CLEAR], [0, -CLEAR], [7, 7], [-7, -7], [7, -7], [-7, 7]] as const) {
    const px = x + u, pz = z + v, g = worldGround(px, pz);
    if (g.water !== null && g.water > g.y - 0.2) return null;
    if (g.nation === null || g.kind !== 'land' && g.kind !== 'inland_water') return null;
    if (Math.abs(g.y - y) > 1.6) return null;
    if (!offRoad(px, pz, 2) || zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds' || fieldAt(px, pz, 4) || onLanding(px, pz, 6)) return null;
    if (isleSitesNear(px, pz, 10).length) return null;
  }
  return y;
}

/** Every wayside stop along the open roads. */
export function planWayside(): WaysideStop[] {
  const out: WaysideStop[] = [];
  const towns = hamlets(), foes = wildEncounters();
  for (const g of gradedRoads()) {
    let next = EVERY * 0.5, n = 0;
    for (let i = 1; i < g.samples.length - 1; i++) {
      const s = g.samples[i]!;
      if (s.s < next || s.bridge) continue;
      if (Math.hypot(s.x, s.z) < CHROMARA_CITY.moat + 500 || walkSceneAt(s.x, s.z) !== 'wilds' || zoneOwned(s.x, s.z)) continue;
      if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 450)) continue;
      if (foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 200)) continue;
      const a = g.samples[i - 1]!, c = g.samples[i + 1]!, heading = Math.atan2(c.x - a.x, c.z - a.z);
      const r = hash(Math.round(s.x), Math.round(s.z));
      let placed = false;
      for (const side of r < 0.5 ? [1, -1] : [-1, 1]) {
        const off = g.width / 2 + SET_BACK;
        const x = s.x + Math.cos(heading) * off * side, z = s.z - Math.sin(heading) * off * side;
        if (out.some(o => Math.hypot(o.x - x, o.z - z) < EVERY * 0.6)) break;
        const y = standing(x, z);
        if (y === null) continue;
        const land = worldLand(x, z).nation;
        out.push({
          id: `wayside:${g.road.id}:${n++}`, kind: hash(n, Math.round(s.s)) < 0.55 ? 'shelter' : 'camp', x: round(x, 2), y: round(y, 2), z: round(z, 2),
          yaw: round(Math.atan2(s.x - x, s.z - z), 4), land: land === 'IGNIS' || land === 'AQUES' || land === 'TERRA' || land === 'AURA' ? land : 'WILD',
          seed: Math.floor(r * 1e9),
        });
        placed = true;
        break;
      }
      // Try again a little further on if this stretch had no room.
      next = placed ? s.s + EVERY : s.s + 64;
    }
  }
  // The nations' border watches take the place of any stop near them.
  const watches = planWatches(towns, foes);
  return [...out.filter(o => watches.every(w => Math.hypot(w.x - o.x, w.z - o.z) > EVERY * 0.6)), ...watches];
}

type Nation = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA';
const NATIONS: readonly string[] = ['IGNIS', 'AQUES', 'TERRA', 'AURA'];
/** Each nation's watch, by its colour (docs/LORE.md: crimson, azure, ochre, pale white). */
const WATCH_WORD: Record<Nation, string> = { IGNIS: 'Crimson', AQUES: 'Azure', TERRA: 'Ochre', AURA: 'White' };
/** How far in from the shore a watch may stand, and how close to the road. */
const WATCH_IN = 70, WATCH_REACH = 900, WATCH_SET_BACK = 16;
/** How much the ground may rise across a watch's footing. */
export const WATCH_RISE = 5;

/** A watch's ground: firm and dry round its tower, off the road, and no steeper than its plinth can take up. */
function watchGround(x: number, z: number): number | null {
  const y = worldGround(x, z).y;
  for (const [u, v] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [6, 6], [-6, -6], [6, -6], [-6, 6], [0, 6.5]] as const) {
    const px = x + u, pz = z + v, g = worldGround(px, pz);
    if (g.water !== null && g.water > g.y - 0.2) return null;
    if (g.nation === null || g.kind !== 'land') return null;
    if (Math.abs(g.y - y) > WATCH_RISE) return null;
    if (!offRoad(px, pz, 1) || zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds' || fieldAt(px, pz, 4) || onLanding(px, pz, 6)) return null;
    if (isleSitesNear(px, pz, 10).length) return null;
  }
  return y;
}

/**
 * A nation's border watch wherever an open road comes ashore into it, or leaves it for the straits and the wild isles:
 * on its own side, a little in from the bridgehead, set back beside the road on firm, level ground.
 */
function planWatches(towns: readonly { x: number; z: number }[], foes: readonly { x: number; z: number }[]): WaysideStop[] {
  const out: WaysideStop[] = [];
  for (const g of gradedRoads()) {
    const lands = g.samples.map(s => worldLand(s.x, s.z).nation ?? 'SEA');
    for (let i = 1; i < g.samples.length; i++) {
      if (lands[i] === lands[i - 1]) continue;
      // Coming ashore at i, or leaving at i - 1: walk into the nation from the crossing.
      for (const [from, step] of [[i, 1], [i - 1, -1]] as const) {
        const land = lands[from]!;
        // One watch for each nation on each road, where it first comes ashore.
        if (!NATIONS.includes(land) || out.some(o => o.id === `watch:${g.road.id}:${land.toLowerCase()}`)) continue;
        const edge = g.samples[from]!.s;
        let placed = false;
        for (let j = from; j > 0 && j < g.samples.length - 1 && !placed; j += step) {
          const s = g.samples[j]!;
          if (lands[j] !== land) break;
          const into = Math.abs(s.s - edge);
          if (into > WATCH_REACH) break;
          if (into < WATCH_IN || s.bridge) continue;
          if (Math.hypot(s.x, s.z) < CHROMARA_CITY.moat + 500 || walkSceneAt(s.x, s.z) !== 'wilds' || zoneOwned(s.x, s.z)) continue;
          const a = g.samples[j - 1]!, c = g.samples[j + 1]!, heading = Math.atan2(c.x - a.x, c.z - a.z);
          for (const side of [1, -1]) {
            const off = g.width / 2 + WATCH_SET_BACK;
            const x = s.x + Math.cos(heading) * off * side, z = s.z - Math.sin(heading) * off * side;
            if (towns.some(h => Math.hypot(h.x - x, h.z - z) < 120)) continue;
            if (foes.some(f => Math.hypot(f.x - x, f.z - z) < 160)) continue;
            if (out.some(o => Math.hypot(o.x - x, o.z - z) < EVERY * 0.6)) continue;
            const y = watchGround(x, z);
            if (y === null || worldLand(x, z).nation !== land) continue;
            const road = g.road.name.replace(/^The /, '');
            out.push({
              id: `watch:${g.road.id}:${land.toLowerCase()}`, kind: 'watch', x: round(x, 2), y: round(y, 2), z: round(z, 2),
              yaw: round(Math.atan2(s.x - x, s.z - z), 4), land: land as Nation, seed: Math.floor(hash(Math.round(x), Math.round(z)) * 1e9),
              name: `The ${WATCH_WORD[land as Nation]} Watch, ${road}`,
            });
            placed = true;
            break;
          }
        }
      }
    }
  }
  return out;
}

