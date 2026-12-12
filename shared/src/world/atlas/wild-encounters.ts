import type { RoadEncounter, RoadEncounterSpawn } from '../ignis/encounters.js';
import { gradedRoads, walkSceneAt, worldGround, WORLD_RIVERS } from './ground.js';
import { CHROMARA_CITY, isleDistance, WILD_ISLES, worldLand } from './world.js';

/**
 * The foes of the open world. The lore puts the most monsters in the wild lands, where nobody speaks the names:
 * beasts of each nation's element along the march roads and far ways through its country (ember hounds on IGNIS's
 * heights, dust hounds in TERRA, gale hounds in AURA, river serpents in AQUES's waters), robbers and deserters on the
 * long roads, and hounds thick on the wild isles between the straits.
 */

export type WildLook = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA';

export interface WildEncounter extends RoadEncounter {
  /** Whose element the beasts carry. */
  look: WildLook;
  /** The land or road it is met on, for the notice. */
  where: string;
  /** A serpent's lair, at the water's surface. */
  lair?: { x: number; y: number; z: number };
}

const SPACING = 900;
const HOUND_NAMES: Record<WildLook, string> = { IGNIS: 'Ember hounds', AQUES: 'Tide hounds', TERRA: 'Dust hounds', AURA: 'Gale hounds' };
const STRAIT_LOOK: Record<string, WildLook> = { NE: 'IGNIS', SE: 'AQUES', SW: 'TERRA', NW: 'AURA' };

/** Deep water near a bank, for a serpent to rise from. */
function lairNear(x: number, z: number): { x: number; y: number; z: number } | null {
  for (let r = 8; r <= 48; r += 8) for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    const g = worldGround(px, pz);
    if (g.water !== null && g.water - g.y > 1.5) return { x: px, y: g.water, z: pz };
  }
  return null;
}

let cached: WildEncounter[] | null = null;

/** Every place in the open world where foes may be met. */
export function wildEncounters(): readonly WildEncounter[] {
  if (cached) return cached;
  const out: WildEncounter[] = [];
  for (const g of gradedRoads()) {
    let next = SPACING / 2, n = 0;
    for (let i = 1; i < g.samples.length; i++) {
      const s = g.samples[i]!;
      if (s.s < next || s.bridge) continue;
      if (Math.hypot(s.x, s.z) < CHROMARA_CITY.moat + 300 || walkSceneAt(s.x, s.z) !== 'wilds') continue;
      const ground = worldGround(s.x, s.z);
      if (ground.water !== null && ground.water > ground.y) continue;
      next = s.s + SPACING;
      const prev = g.samples[i - 1]!, heading = Math.atan2(s.x - prev.x, s.z - prev.z);
      const land = worldLand(s.x, s.z).nation;
      const look: WildLook = land === 'AQUES' || land === 'TERRA' || land === 'AURA' || land === 'IGNIS' ? land : 'IGNIS';
      const id = `wild:${g.road.id}:${n++}`, where = g.road.name;
      const lair = land === 'AQUES' ? lairNear(s.x, s.z) : null;
      const kind = lair ? 'serpent' : n % 3 === 0 ? (n % 2 === 0 ? 'robber' : 'deserter') : 'hounds';
      out.push({ id, x: s.x, z: s.z, heading, kind, look, where, ...(lair ? { lair } : {}) });
    }
  }
  // River serpents along the Azure and the Tilt, at banks over deep water.
  for (const river of WORLD_RIVERS) {
    let n = 0;
    for (let i = 1; i < river.points.length; i++) {
      const [ax, az] = river.points[i - 1]!, [bx, bz] = river.points[i]!;
      const len = Math.hypot(bx - ax, bz - az), heading = Math.atan2(bx - ax, bz - az);
      for (let d = 400; d < len; d += 1400) {
        const cx = ax + ((bx - ax) * d) / len, cz = az + ((bz - az) * d) / len;
        // The bank: out from the river's middle until the ground is dry.
        const sx = Math.cos(heading), sz = -Math.sin(heading);
        let bank: { x: number; z: number } | null = null;
        for (let o = 10; o < river.width * 3 && !bank; o += 6) {
          const g = worldGround(cx + sx * o, cz + sz * o);
          if (g.water === null || g.water < g.y) bank = { x: cx + sx * o, z: cz + sz * o };
        }
        const lair = bank && lairNear(bank.x, bank.z);
        if (!bank || !lair || walkSceneAt(bank.x, bank.z) !== 'wilds') continue;
        out.push({ id: `wild:${river.id}:${n++}`, x: bank.x, z: bank.z, heading: Math.atan2(lair.x - bank.x, lair.z - bank.z), kind: 'serpent', look: 'AQUES', where: river.name, lair });
      }
    }
  }
  for (const isle of WILD_ISLES) {
    const look = STRAIT_LOOK[isle.strait] ?? 'IGNIS';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + isle.seed, r = Math.min(isle.rx, isle.rz) * 0.45;
      const x = isle.x + Math.cos(a) * r, z = isle.z + Math.sin(a) * r;
      if (isleDistance(isle, x, z) < 120) continue;
      out.push({ id: `wild:${isle.id}:${i}`, x, z, heading: a + Math.PI / 2, kind: i === 4 ? 'robber' : 'hounds', look, where: isle.name });
    }
  }
  cached = out;
  return out;
}

/** The foes' places round an encounter: three on dry ground, or a serpent at its lair. */
export function wildEncounterSpawns(spot: WildEncounter): RoadEncounterSpawn[] {
  if (spot.kind === 'serpent') return spot.lair ? [{ id: `${spot.id}:0`, kind: 'serpent', x: spot.lair.x, y: spot.lair.y, z: spot.lair.z }] : [];
  const kind = spot.kind === 'hounds' ? 'hound' : spot.kind;
  const out: RoadEncounterSpawn[] = [];
  for (let i = 0; i < 3; i++) {
    const along = 8 + i * 2, side = i % 2 === 0 ? 3 : -3;
    const x = spot.x + Math.sin(spot.heading) * along + Math.cos(spot.heading) * side;
    const z = spot.z + Math.cos(spot.heading) * along - Math.sin(spot.heading) * side;
    const g = worldGround(x, z);
    if (g.water !== null && g.water > g.y + 0.3) continue;
    out.push({ id: `${spot.id}:${i}`, kind, x, y: g.y, z });
  }
  return out;
}

export function wildEncounterNotice(spot: WildEncounter): string {
  const where = spot.where.replace(/^The /, 'the ');
  if (spot.kind === 'hounds') return `${HOUND_NAMES[spot.look]} are stalking ${where}.`;
  if (spot.kind === 'serpent') return `A river serpent stirs off ${where}.`;
  return spot.kind === 'robber' ? `Robbers block ${where}.` : `Deserters break cover on ${where}.`;
}
