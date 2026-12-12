import { AQUES_LAND } from './aques-land.js';
import { TERRA_LAND } from './terra-land.js';
import { AURA_LAND } from './aura-land.js';
import type { HomeZone } from './hometowns.js';
import { landGround, landHeight, standHeight, type NationLand, type WildZone } from './nation-lands.js';

/**
 * What lives in the lands of AQUES, TERRA and AURA beyond their streets: the wild places where hounds stalk and
 * robbers wait, each nation's Vakna shrine, and the squares where a surveyor's map may mark a cache. All in the home
 * town's own metres, keyed by its zone.
 */

export const NATION_LANDS: Readonly<Record<HomeZone, NationLand>> = { varda: AQUES_LAND, halda: TERRA_LAND, naust: AURA_LAND };

export function nationLandOf(zone: string | null | undefined): NationLand | null {
  return zone && Object.hasOwn(NATION_LANDS, zone) ? NATION_LANDS[zone as HomeZone] : null;
}

// --- Encounters ------------------------------------------------------------------------------------------------

export interface NationEncounter {
  id: string;
  x: number;
  z: number;
  heading: number;
  kind: 'hounds' | 'serpent' | 'robber' | 'deserter';
  wild: WildZone;
  /** A serpent's lair: the deep water off the bank where it rises. */
  lair?: { x: number; z: number };
}

/** How deep a serpent's water must be under the surface. */
export const SERPENT_DEPTH = 1;

/** The nearest water at least SERPENT_DEPTH deep within `reach` of (x, z), or null. */
export function deepWaterNear(land: NationLand, x: number, z: number, reach: number): { x: number; z: number } | null {
  if (land.water === null) return null;
  let best: { x: number; z: number } | null = null, near = Infinity;
  for (let r = 3; r <= reach; r += 3) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (landHeight(land, px, pz) > land.water - SERPENT_DEPTH) continue;
      if (r < near) { near = r; best = { x: px, z: pz }; }
    }
    if (best) return best;
  }
  return null;
}

/**
 * Where the land's foes are met: a pack of hounds at three places across each hunting ground, a river serpent at up to
 * three banks where a road runs beside deep water, a band of robbers or deserters at each camp. Hounds and serpents
 * come out more at night.
 */
export function nationEncounters(land: NationLand): NationEncounter[] {
  const out: NationEncounter[] = [];
  for (const w of land.wilds) {
    if (w.creature === 'hounds') {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.6, r = w.radius * 0.45;
        out.push({ id: `${land.zone}:${w.id}:${i}`, x: w.x + Math.cos(a) * r, z: w.z + Math.sin(a) * r, heading: a + Math.PI / 2, kind: 'hounds', wild: w });
      }
    } else if (w.creature === 'serpent') {
      const banks: Array<{ x: number; z: number; lair: { x: number; z: number } }> = [];
      for (const line of landGround(land).profiles.values()) {
        for (const p of line) {
          if (p.bridge || Math.hypot(p.x - w.x, p.z - w.z) > w.radius) continue;
          if (banks.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < 60)) continue;
          const lair = deepWaterNear(land, p.x, p.z, 22);
          if (lair && Math.hypot(lair.x - p.x, lair.z - p.z) >= 6) banks.push({ x: p.x, z: p.z, lair });
          if (banks.length === 3) break;
        }
        if (banks.length === 3) break;
      }
      banks.forEach((b, i) => out.push({
        id: `${land.zone}:${w.id}:${i}`, x: b.x, z: b.z, heading: Math.atan2(b.lair.x - b.x, b.lair.z - b.z), kind: 'serpent', wild: w, lair: b.lair,
      }));
    } else {
      out.push({ id: `${land.zone}:${w.id}`, x: w.x, z: w.z, heading: 0, kind: w.creature, wild: w });
    }
  }
  return out;
}

type NationSpawn = { id: string; kind: 'hound' | 'serpent' | 'robber' | 'deserter'; x: number; y: number; z: number };

/**
 * The foes' places round an encounter, town metres: three on ground a body can stand on (no deep water), or for a
 * serpent one, at the water's surface over its lair.
 */
export function nationEncounterSpawns(land: NationLand, spot: NationEncounter): NationSpawn[] {
  if (spot.kind === 'serpent') {
    return spot.lair && land.water !== null ? [{ id: `${spot.id}:0`, kind: 'serpent', x: spot.lair.x, y: land.water, z: spot.lair.z }] : [];
  }
  const kind = spot.kind === 'hounds' ? 'hound' : spot.kind;
  const out: NationSpawn[] = [];
  for (let i = 0; i < 3; i++) {
    const along = 8 + i * 2, side = i % 2 === 0 ? 3 : -3;
    const x = spot.x + Math.sin(spot.heading) * along + Math.cos(spot.heading) * side;
    const z = spot.z + Math.cos(spot.heading) * along - Math.sin(spot.heading) * side;
    const y = standHeight(land, x, z);
    if (land.water !== null && y < land.water - 0.5) continue;
    out.push({ id: `${spot.id}:${i}`, kind, x, y, z });
  }
  return out;
}

export function nationEncounterNotice(spot: NationEncounter): string {
  const where = spot.wild.name.replace(/^The /, 'the ');
  if (spot.kind === 'hounds') return `${spot.wild.houndName ?? 'Hounds'} are stalking ${where}.`;
  if (spot.kind === 'serpent') return `A river serpent stirs in ${where}.`;
  return spot.kind === 'robber' ? `Robbers break from ${where}.` : `Deserters rise from ${where}.`;
}

// --- Shrines -----------------------------------------------------------------------------------------------------

export interface NationShrine {
  id: string;
  zone: HomeZone;
  name: string;
  x: number;
  z: number;
}

/** Each nation's Vakna shrine, at the heart of its shrine settlement. Its stone stands on the settlement's level ground. */
export const NATION_SHRINES: readonly NationShrine[] = Object.values(NATION_LANDS).map((land) => {
  const s = land.settlements.find((q) => q.kind === 'shrine')!;
  return { id: `shrine_${s.id.replace(/_shrine$/, '')}`, zone: land.zone, name: s.name, x: s.x, z: s.z };
});

/** The nation shrine within `reach` of (x, z) in `zone`, if any. */
export function nationShrineAt(zone: string, x: number, z: number, reach: number): NationShrine | null {
  let best: NationShrine | null = null, near = reach;
  for (const s of NATION_SHRINES) {
    if (s.zone !== zone) continue;
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= near) { near = d; best = s; }
  }
  return best;
}

// --- Dig squares -------------------------------------------------------------------------------------------------

/** Open, dry ground in each land where a cache may be buried: 128 metres a side, corners in town metres. */
export const NATION_DIG_SQUARES = [
  { id: 'varda_reed_meadows', zone: 'varda', name: 'The reed meadows south of Varda', near: 'Varda', cornerX: -420, cornerZ: 260, size: 128 },
  { id: 'varda_weir_fields', zone: 'varda', name: 'The fields below Weir Station', near: 'Weir Station', cornerX: 120, cornerZ: -470, size: 128 },
  { id: 'varda_infirmary_lawns', zone: 'varda', name: 'The lawns of Mereside Infirmary', near: 'Mereside Infirmary', cornerX: 1000, cornerZ: -80, size: 128 },
  { id: 'halda_serai_flats', zone: 'halda', name: 'The flats by the Saltroad Serai', near: 'Saltroad Serai', cornerX: -1100, cornerZ: 220, size: 128 },
  { id: 'halda_bastion_floor', zone: 'halda', name: "The canyon floor below the Lord's Bastion", near: "The Lord's Bastion", cornerX: 960, cornerZ: -300, size: 128 },
  { id: 'halda_granary_steps', zone: 'halda', name: 'The steps under the High Granary', near: 'High Granary', cornerX: 330, cornerZ: 570, size: 128 },
  { id: 'naust_gull_downs', zone: 'naust', name: 'The downs behind Gullwatch', near: 'Gullwatch', cornerX: -1020, cornerZ: -360, size: 128 },
  { id: 'naust_loom_leas', zone: 'naust', name: 'The leas below the Loom of Gales', near: 'Loom of Gales', cornerX: 300, cornerZ: -390, size: 128 },
  { id: 'naust_skyrest_pasture', zone: 'naust', name: 'The high pasture at Skyrest', near: 'Skyrest', cornerX: -370, cornerZ: -1060, size: 128 },
] as const;

/** Work out every land's ground now (a few hundred milliseconds each), rather than at the first dig or step. */
export function prepareNationLands(): void {
  for (const land of Object.values(NATION_LANDS)) landGround(land);
}
