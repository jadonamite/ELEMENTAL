import { CHROMARA_CITY, chromaraWard, worldLand } from './world.js';
import { WORLD_PLACES, type WorldPlace } from './places.js';
import { openRoadAt } from './ground.js';
import { STEADING_PLACES } from './steading-places.js';
import { WAYSIDE_PLAN } from './wayside-plan.js';

/**
 * Where a walker is, by name: the most particular named place their point lies in (a nation's border watch, a lone
 * farm's yard, a hamlet, a landing, a camp on an isle, a town's walls, a ward of the city), else the road they are on, else the country, isle or sea around them.
 * The game shows it as the walker crosses from one to the next.
 */
export interface Whereabouts {
  /** Changes when the walker crosses into somewhere else. */
  id: string;
  name: string;
  /** The land it belongs to, as the banner's second line. */
  region: string;
}

const REGION: Record<string, string> = { IGNIS: 'IGNIS', AQUES: 'AQUES', TERRA: 'TERRA', AURA: 'AURA', CHROMARA: 'Chromara', WILD: 'The wild isles' };

/** The places a walker can be "in": big enough to cross, and not the city's rings or a dig's square. */
const ROOMY: readonly WorldPlace[] = WORLD_PLACES.filter(p => p.radius >= 20 && !['capital', 'ward', 'dig', 'shrine'].includes(p.kind));

const inside = (p: WorldPlace, x: number, z: number): boolean =>
  p.rect ? x >= p.rect.x0 && x <= p.rect.x1 && z >= p.rect.z0 && z <= p.rect.z1 : Math.hypot(p.x - x, p.z - z) <= p.radius;

/** How far from its yard's middle a lone farm counts as the place a walker is in. */
const STEADING_REACH = 26;
/** The border watches on the open roads, and how far round one counts as being at it. */
const WATCHES = WAYSIDE_PLAN.filter(w => w.kind === 'watch' && w.name);
const WATCH_REACH = 24;

export function whereabouts(x: number, z: number): Whereabouts {
  for (const w of WATCHES) {
    if (Math.abs(w.x - x) <= WATCH_REACH && Math.abs(w.z - z) <= WATCH_REACH && Math.hypot(w.x - x, w.z - z) <= WATCH_REACH) {
      return { id: w.id, name: w.name!, region: REGION[w.land] ?? w.land };
    }
  }
  for (const f of STEADING_PLACES) {
    if (Math.abs(f.x - x) <= STEADING_REACH && Math.abs(f.z - z) <= STEADING_REACH && Math.hypot(f.x - x, f.z - z) <= STEADING_REACH) {
      return { id: f.id, name: f.name, region: REGION[f.land] ?? f.land };
    }
  }
  let best: WorldPlace | null = null;
  for (const p of ROOMY) if (inside(p, x, z) && (!best || p.radius < best.radius)) best = p;
  if (best) return { id: best.id, name: best.name, region: REGION[best.nation] ?? best.nation };
  const r = Math.hypot(x, z);
  if (r <= CHROMARA_CITY.radius) {
    const ward = chromaraWard(x, z)!;
    return { id: `ward:${ward}`, name: ward, region: 'Chromara' };
  }
  if (r <= CHROMARA_CITY.moat) return { id: 'moat', name: 'The Moat', region: 'Chromara' };
  const road = openRoadAt(x, z);
  const land = worldLand(x, z).nation;
  if (road && road.distance <= road.road.width / 2 + 30) return { id: `road:${road.road.road.id}`, name: road.road.road.name, region: REGION[land ?? ''] ?? 'The open road' };
  if (land === null) return { id: 'sea', name: 'The open sea', region: 'Between the lands' };
  if (land === 'WILD') return { id: 'isles', name: 'The wild isles', region: 'Beyond the nations' };
  return { id: `country:${land}`, name: 'The open country', region: REGION[land] ?? land };
}
