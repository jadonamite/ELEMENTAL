import { worldGround, zoneOwned } from './ground.js';
import { CLIFF_HOUSE_PLAN } from './cliff-house-plan.js';
import { WIND_TOWER_PLAN } from './wind-tower-plan.js';
import { BLOOMERY_PLAN } from './bloomery-plan.js';
import { HERB_GARDEN_PLAN } from './herb-garden-plan.js';
import { QUARRY_PLAN } from './quarry-plan.js';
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
import { onBloomery } from './bloomeries.js';
import { onHerbGarden } from './herb-gardens.js';
import { onCliffHouses } from './cliff-houses.js';
import { onWindTower } from './wind-towers.js';
import { offRoad } from './off-road.js';

/**
 * Waymarks across the roadless country: AURA's northern fells and TERRA's western canyon country have no roads, so
 * their people have marked the ways between their gale towers and between their cliff houses and quarries with stacked stones, one
 * every 150 m or so; IGNIS's burners have done the same between their bloomeries, and AQUES's healers have set marker
 * posts between their herb gardens, since the delta has no stone to spare. Each place is linked to its two nearest neighbours of the same kind, if within 4.5 km; a cairn
 * stands only on its own land's dry open ground, off the roads and off the places themselves, where the ground is
 * not too steep to stack on. Worked out from the baked tower and cliff house plans, so needs no plan of its own.
 */
export interface Cairn { x: number; y: number; z: number; land: 'AURA' | 'TERRA' | 'IGNIS' | 'AQUES'; seed: number }

const SPACING = 150, REACH = 4500, END = 45;

function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** The ways the cairns mark: each place to its two nearest of the same kind, each pair once. */
export function cairnTrails(): Array<{ land: 'AURA' | 'TERRA' | 'IGNIS' | 'AQUES'; a: { x: number; z: number }; b: { x: number; z: number } }> {
  const out: Array<{ land: 'AURA' | 'TERRA' | 'IGNIS' | 'AQUES'; a: { x: number; z: number }; b: { x: number; z: number } }> = [];
  for (const [land, set] of [['AURA', WIND_TOWER_PLAN], ['TERRA', [...CLIFF_HOUSE_PLAN, ...QUARRY_PLAN]], ['IGNIS', BLOOMERY_PLAN], ['AQUES', HERB_GARDEN_PLAN]] as const) {
    const seen = new Set<string>();
    set.forEach((p, i) => {
      const near = set.map((q, j) => ({ j, d: Math.hypot(q.x - p.x, q.z - p.z) })).filter(o => o.j !== i && o.d <= REACH).sort((u, v) => u.d - v.d).slice(0, 2);
      for (const { j } of near) {
        const key = i < j ? `${i}:${j}` : `${j}:${i}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ land, a: { x: p.x, z: p.z }, b: { x: set[j]!.x, z: set[j]!.z } });
      }
    });
  }
  return out;
}

let trails: ReturnType<typeof cairnTrails> | null = null;
const byTrail = new Map<number, Cairn[]>();

/** The cairns along one trail, worked out the first time they are wanted. */
function trailCairns(ti: number): Cairn[] {
  const done = byTrail.get(ti);
  if (done) return done;
  const t = trails![ti]!, out: Cairn[] = [];
  const len = Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z), n = Math.floor((len - 2 * END) / SPACING);
  const ux = (t.b.x - t.a.x) / len, uz = (t.b.z - t.a.z) / len;
  for (let k = 0; k <= n; k++) {
    const along = END + (len - 2 * END) * (n ? k / n : 0.5), side = (hash(ti, k) - 0.5) * 16;
    const x = t.a.x + ux * along - uz * side, z = t.a.z + uz * along + ux * side;
    const g = worldGround(x, z);
    if (g.water !== null || g.kind !== 'land' || g.nation !== t.land || zoneOwned(x, z)) continue;
    if (!offRoad(x, z, 6) || onWindTower(x, z, 4) || onCliffHouses(x, z, 4) || onBloomery(x, z, 4) || onHerbGarden(x, z, 4) || onQuarry(x, z, 4) || onMill(x, z, 4) || onWeir(x, z, 4) || onLeap(x, z, 4) || onTerraces(x, z, 4) || onClamp(x, z, 4) || onRefuge(x, z, 4) || onDrillYard(x, z, 4) || onHarp(x, z, 4) || onBleachGreen(x, z, 4) || onOchreWorks(x, z, 4) || onSpring(x, z, 4) || onSeep(x, z, 4) || onBellStair(x, z, 4) || onBrickyard(x, z, 4) || onReeds(x, z, 4)) continue;
    if (Math.abs(worldGround(x + 1.5, z).y - g.y) > 1 || Math.abs(worldGround(x, z + 1.5).y - g.y) > 1) continue;
    out.push({ x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, land: t.land, seed: Math.floor(hash(ti + 911, k + 3) * 1e9) });
  }
  byTrail.set(ti, out);
  return out;
}

/** The cairns in a square, worked out only for the trails that cross it. */
export function cairnsIn(x0: number, z0: number, x1: number, z1: number): Cairn[] {
  trails ??= cairnTrails();
  const out: Cairn[] = [];
  trails.forEach((t, ti) => {
    if (Math.max(t.a.x, t.b.x) + 20 < x0 || Math.min(t.a.x, t.b.x) - 20 >= x1 || Math.max(t.a.z, t.b.z) + 20 < z0 || Math.min(t.a.z, t.b.z) - 20 >= z1) return;
    for (const c of trailCairns(ti)) if (c.x >= x0 && c.x < x1 && c.z >= z0 && c.z < z1) out.push(c);
  });
  return out;
}

/** Every cairn. */
export function cairns(): Cairn[] {
  return cairnsIn(-Infinity, -Infinity, Infinity, Infinity);
}

/** Whether a point lies on a cairn's ground. */
export function onCairn(x: number, z: number, margin = 0): boolean {
  return cairns().some(c => Math.hypot(c.x - x, c.z - z) < 1.2 + margin);
}
