import { SHRINES } from '../../../shared/src/index.js';
import { coachLines, WORLD_PLACES, WORLD_ROADS, type WorldPlace } from '../../../shared/src/world/atlas/places.js';
import {
  IGNIS_OFFSET, ignisToWorld, isWorldZone, NATION_LABELS, WORLD, zoneToWorld, type WorldNation,
} from '../../../shared/src/world/atlas/world.js';
import { IGNIS } from '../../../shared/src/world/ignis/coordinates.js';

/**
 * The whole world on one map: the painted ground (client/scripts/world-map.mjs paints it from the same ground every
 * zone is built from), the roads and coach lines over it, every place by name, the shrines, the player and their drop.
 * Positions are in world metres (shared/src/world/atlas/world.ts): x east, z south, the Edict stone at the centre.
 */

export const WORLD_SPAN = WORLD.x1 - WORLD.x0;
export const WORLD_MAP_IMAGE = '/assets/world/world-map.webp';

/** A world point as a percentage of the map, left and top. */
export const worldPercent = (x: number, z: number): { left: number; top: number } => ({
  left: ((x - WORLD.x0) / WORLD_SPAN) * 100,
  top: ((z - WORLD.z0) / WORLD_SPAN) * 100,
});

/** A position in a zone's own metres as a world point; Sindr's lands (the zone 'sindr') are the legacy town frame. */
export function zonePointToWorld(zone: string | undefined, x: number, z: number): { x: number; z: number } | null {
  if (!zone || !isWorldZone(zone)) return null;
  return zoneToWorld(zone, x, z);
}

/** The zoom a place's name appears at: the capital and the towns always, then forts and harbours, then the rest. */
export function placeMinZoom(place: WorldPlace): number {
  const home = place.nation !== 'IGNIS' && place.nation !== 'CHROMARA' && place.nation !== 'WILD';
  if (place.tier === 1) return 1;
  // The hamlets out by the roads come in once the map is close enough to follow a road by.
  if (place.id.startsWith('hamlet:')) return 3;
  if (place.kind === 'fort' || place.kind === 'harbour' || place.kind === 'quarter' || place.kind === 'peak') return home ? 3 : 2;
  if (place.kind === 'ward') return 2;
  if (place.tier === 2) return home ? 6 : 2.5;
  if (place.kind === 'isle') return 2;
  if (place.tier === 3) return home ? 8 : 4;
  return home ? 12 : 8;
}

/** Places that carry a name on the map: everything but the bridges and the IGNIS shrines (pinned on their own). */
const LABELLED = WORLD_PLACES.filter(p => p.kind !== 'bridge' && p.kind !== 'lake' && !(p.kind === 'shrine' && p.nation === 'IGNIS'));

/** Where each region's button flies the map: a centre and a zoom. */
export const REGION_FRAMES: Readonly<Record<WorldNation, { x: number; z: number; zoom: number }>> = {
  CHROMARA: { x: 0, z: 0, zoom: 2.2 },
  IGNIS: { x: IGNIS_OFFSET.x + IGNIS.width / 2, z: IGNIS_OFFSET.z + IGNIS.depth / 2, zoom: 2.8 },
  TERRA: { x: -22400, z: 0, zoom: 2.6 },
  AURA: { x: 0, z: -23000, zoom: 2.6 },
  AQUES: { x: 0, z: 21800, zoom: 2.6 },
};

const pathOf = (points: ReadonlyArray<readonly [number, number]>): string => {
  let d = '', last: readonly [number, number] | null = null;
  points.forEach((p, i) => {
    if (last && i < points.length - 1 && Math.hypot(p[0] - last[0], p[1] - last[1]) < 60) return;
    d += `${d ? 'L' : 'M'}${Math.round(p[0])} ${Math.round(p[1])}`;
    last = p;
  });
  return d;
};

const escape = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The map's markup, to scale: ground, roads, coach lines, names, shrine pins, the player and their drop. */
export function worldMapMarkup(): string {
  const view = `${WORLD.x0} ${WORLD.z0} ${WORLD_SPAN} ${WORLD_SPAN}`;
  // IGNIS's own live bake goes over the painted ground when the game has made it: finer, and the same colours.
  const ignis = worldPercent(IGNIS_OFFSET.x, IGNIS_OFFSET.z);
  return `
    <div class="world-map" style="aspect-ratio: 1 / 1">
      <img class="world-ground" src="${WORLD_MAP_IMAGE}" alt="" draggable="false" decoding="async" />
      <canvas class="world-ignis" aria-hidden="true" style="left:${ignis.left}%;top:${ignis.top}%;width:${(IGNIS.width / WORLD_SPAN) * 100}%;height:${(IGNIS.depth / WORLD_SPAN) * 100}%"></canvas>
      <svg class="world-roads" viewBox="${view}" preserveAspectRatio="none" aria-hidden="true">
        ${WORLD_ROADS.map(r => `<path class="world-road is-${r.kind}" d="${pathOf(r.points)}" />`).join('')}
        ${coachLines().map(l => `<path class="world-coach" d="${pathOf(l.road.points)}" />`).join('')}
      </svg>
      ${NATION_LABELS.map(n => {
        const at = worldPercent(n.x, n.z);
        return `<span class="world-nation" style="left:${at.left}%;top:${at.top}%"><b>${n.name}</b><i>${escape(n.subtitle)}</i></span>`;
      }).join('')}
      ${LABELLED.map(p => {
        const at = worldPercent(p.x, p.z);
        return `<span class="world-place is-${p.kind} tier-${p.tier}" data-place="${p.id}" data-min="${placeMinZoom(p)}" style="left:${at.left}%;top:${at.top}%">${escape(p.name)}</span>`;
      }).join('')}
      ${SHRINES.map(s => {
        const w = ignisToWorld(s.x, s.z), at = worldPercent(w.x, w.z);
        return `<button type="button" class="nation-shrine world-shrine" data-shrine="${s.id}" data-min="2.5" style="left:${at.left}%;top:${at.top}%" aria-label="${escape(s.name)}"><span aria-hidden="true"></span></button>`;
      }).join('')}
      <span class="nation-drop world-drop" hidden aria-hidden="true"></span>
      <span class="nation-you world-you" hidden role="img" aria-label="You are here"></span>
    </div>`;
}

/** The places of one nation worth listing beside the map, most important first. */
export function regionPlaces(nation: WorldNation): string[] {
  return WORLD_PLACES
    .filter(p => p.nation === nation && p.tier <= 2 && p.kind !== 'quarter' && p.kind !== 'capital')
    .sort((a, b) => a.tier - b.tier)
    .map(p => p.name);
}
