import { COUNTRY_CELL, COUNTRY_FAR_CELL, countryCell, countryStands, hamlets, steadings, waystonesIn,
  type CountryCell, type CountryPlant, type CountryStand, type Hamlet, type Waystone } from '../../../shared/src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../../../shared/src/world/atlas/ground.js';
import { isleSites, type IsleSite } from '../../../shared/src/world/atlas/isle-sites.js';
import { fieldsIn, type HamletField } from '../../../shared/src/world/atlas/fields.js';
import { landingsIn, type ShoreLanding } from '../../../shared/src/world/atlas/landings.js';
import { waysideIn, type WaysideStop } from '../../../shared/src/world/atlas/wayside.js';
import { ruinsIn, type OldRuin } from '../../../shared/src/world/atlas/ruins.js';
import { windTowersIn, type WindTower } from '../../../shared/src/world/atlas/wind-towers.js';
import { cliffHousesIn, type CliffHouses } from '../../../shared/src/world/atlas/cliff-houses.js';
import { bloomeriesIn, type Bloomery } from '../../../shared/src/world/atlas/bloomeries.js';
import { herbGardensIn, type HerbGarden } from '../../../shared/src/world/atlas/herb-gardens.js';
import { quarriesIn, type Quarry } from '../../../shared/src/world/atlas/quarries.js';
import { millsIn, type Mill } from '../../../shared/src/world/atlas/mills.js';
import { flocksIn, type Flock } from '../../../shared/src/world/atlas/flocks.js';
import { weirsIn, type Weir } from '../../../shared/src/world/atlas/weirs.js';
import { leapsIn, type Leap } from '../../../shared/src/world/atlas/leaps.js';
import { terracesIn, type Terraces } from '../../../shared/src/world/atlas/terraces.js';
import { clampsIn, type Clamp } from '../../../shared/src/world/atlas/charcoal.js';
import { refugesIn, type Refuge } from '../../../shared/src/world/atlas/refuges.js';
import { drillYardsIn, type DrillYard } from '../../../shared/src/world/atlas/drill-yards.js';
import { harpsIn, type Harp } from '../../../shared/src/world/atlas/harps.js';
import { bleachGreensIn, type BleachGreen } from '../../../shared/src/world/atlas/bleach-greens.js';
import { ochreWorksIn, type OchreWorks } from '../../../shared/src/world/atlas/ochre-works.js';
import { springsIn, type Spring } from '../../../shared/src/world/atlas/springs.js';
import { seepsIn, type Seep } from '../../../shared/src/world/atlas/seeps.js';
import { bellStairsIn, type BellStair } from '../../../shared/src/world/atlas/bell-stairs.js';
import { brickyardsIn, type Brickyard } from '../../../shared/src/world/atlas/brickyards.js';
import { reedGroundsIn, type ReedGround } from '../../../shared/src/world/atlas/reeds.js';
import { cairnsIn, type Cairn } from '../../../shared/src/world/atlas/cairns.js';
import { IGNIS_OFFSET } from '../../../shared/src/world/atlas/world.js';
import { IGNIS } from '../../../shared/src/world/ignis/coordinates.js';
import { nationalForestCell, type ForestSpot } from './national-forest.js';

/** A near cell of the open country: its growth and boulders, the waystones in it, and the hamlets, isle sites, fields, landings, wayside stops, ruins, gale towers, cliff houses, bloomeries, herb gardens, quarries, mills, flocks at grass, fish weirs, glider leaps, vine terraces, charcoal burners' camps, high refuges, drill yards, wind harps, bleaching greens, ochre works, healing springs, lava seeps, bell stairs, brickyards, reed cutters' grounds and waymark cairns whose middle is in it. */
export interface CountryNearJob { kind: 'country'; ix: number; iz: number }
export interface CountryNearResult extends CountryCell { kind: 'country'; ix: number; iz: number; waystones: Waystone[]; hamlets: Hamlet[]; isleSites: IsleSite[]; fields: HamletField[]; landings: ShoreLanding[]; wayside: WaysideStop[]; ruins: OldRuin[]; towers: WindTower[]; cliffHouses: CliffHouses[]; bloomeries: Bloomery[]; herbGardens: HerbGarden[]; quarries: Quarry[]; mills: Mill[]; flocks: Flock[]; weirs: Weir[]; leaps: Leap[]; terraces: Terraces[]; clamps: Clamp[]; refuges: Refuge[]; drillYards: DrillYard[]; harps: Harp[]; bleachGreens: BleachGreen[]; ochreWorks: OchreWorks[]; springs: Spring[]; seeps: Seep[]; bellStairs: BellStair[]; brickyards: Brickyard[]; reeds: ReedGround[]; cairns: Cairn[] }
/** A far cell: its woods as stands. */
export interface CountryFarJob { kind: 'country-far'; mx: number; mz: number }
export interface CountryFarResult { kind: 'country-far'; mx: number; mz: number; stands: CountryStand[] }
export type CountryJob = CountryNearJob | CountryFarJob;
export type CountryResult = CountryNearResult | CountryFarResult;

/** Works one job out; run in the open world's worker so the walker never waits on it. */
export function countryResult(job: CountryJob): CountryResult {
  if (job.kind === 'country-far') {
    const x0 = job.mx * COUNTRY_FAR_CELL, z0 = job.mz * COUNTRY_FAR_CELL;
    // IGNIS's woods from afar: one stand for every few of its trees, a little larger for the ones it stands for.
    const woods = ignisWoods(x0, z0, x0 + COUNTRY_FAR_CELL, z0 + COUNTRY_FAR_CELL)
      .filter((_, i) => i % 5 === 0).map(p => ({ kind: p.kind, x: p.x, y: p.y, z: p.z, scale: p.scale * 1.3 }));
    return { kind: 'country-far', mx: job.mx, mz: job.mz, stands: [...countryStands(job.mx, job.mz), ...woods] };
  }
  const x0 = job.ix * COUNTRY_CELL, z0 = job.iz * COUNTRY_CELL, x1 = x0 + COUNTRY_CELL, z1 = z0 + COUNTRY_CELL;
  const cell = countryCell(job.ix, job.iz);
  cell.plants.push(...ignisWoods(x0, z0, x1, z1));
  return {
    kind: 'country', ix: job.ix, iz: job.iz, ...cell,
    waystones: waystonesIn(x0, z0, x1, z1),
    hamlets: [...hamlets(), ...steadings()].filter(h => h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1),
    isleSites: isleSites().filter(h => h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1),
    fields: fieldsIn(x0, z0, x1, z1),
    landings: landingsIn(x0, z0, x1, z1),
    wayside: waysideIn(x0, z0, x1, z1),
    ruins: ruinsIn(x0, z0, x1, z1),
    towers: windTowersIn(x0, z0, x1, z1),
    cliffHouses: cliffHousesIn(x0, z0, x1, z1),
    bloomeries: bloomeriesIn(x0, z0, x1, z1),
    herbGardens: herbGardensIn(x0, z0, x1, z1),
    quarries: quarriesIn(x0, z0, x1, z1),
    mills: millsIn(x0, z0, x1, z1),
    flocks: flocksIn(x0, z0, x1, z1),
    weirs: weirsIn(x0, z0, x1, z1),
    leaps: leapsIn(x0, z0, x1, z1),
    terraces: terracesIn(x0, z0, x1, z1),
    clamps: clampsIn(x0, z0, x1, z1),
    refuges: refugesIn(x0, z0, x1, z1),
    drillYards: drillYardsIn(x0, z0, x1, z1),
    harps: harpsIn(x0, z0, x1, z1),
    bleachGreens: bleachGreensIn(x0, z0, x1, z1),
    ochreWorks: ochreWorksIn(x0, z0, x1, z1),
    springs: springsIn(x0, z0, x1, z1),
    seeps: seepsIn(x0, z0, x1, z1),
    bellStairs: bellStairsIn(x0, z0, x1, z1),
    brickyards: brickyardsIn(x0, z0, x1, z1),
    reeds: reedGroundsIn(x0, z0, x1, z1),
    cairns: cairnsIn(x0, z0, x1, z1),
  };
}

const forest = new Map<string, readonly ForestSpot[]>();
/** One IGNIS forest cell, kept a while: four open-world cells share each. */
function forestOf(ix: number, iz: number): readonly ForestSpot[] {
  const key = `${ix}:${iz}`;
  let spots = forest.get(key);
  if (!spots) {
    spots = nationalForestCell(ix, iz);
    forest.set(key, spots);
    if (forest.size > 96) forest.delete(forest.keys().next().value!);
  }
  return spots;
}

/**
 * IGNIS's own woods inside its ground, seen from the open world: the very trees its own scene plants
 * (national-forest.ts), so the land looks the same from the road outside as from within.
 */
export function ignisWoods(x0: number, z0: number, x1: number, z1: number): CountryPlant[] {
  const lx0 = x0 - IGNIS_OFFSET.x, lz0 = z0 - IGNIS_OFFSET.z, lx1 = x1 - IGNIS_OFFSET.x, lz1 = z1 - IGNIS_OFFSET.z;
  if (lx1 <= 0 || lz1 <= 0 || lx0 >= IGNIS.width || lz0 >= IGNIS.depth) return [];
  const out: CountryPlant[] = [];
  const s = IGNIS.cellSize;
  for (let ix = Math.floor(lx0 / s); ix * s < lx1; ix++) for (let iz = Math.floor(lz0 / s); iz * s < lz1; iz++) {
    for (const spot of forestOf(ix, iz)) {
      if (spot.x < lx0 || spot.x >= lx1 || spot.z < lz0 || spot.z >= lz1 || spot.kind === 'stump') continue;
      const x = spot.x + IGNIS_OFFSET.x, z = spot.z + IGNIS_OFFSET.z;
      // Outside IGNIS's own ground the open country grows its own.
      if (!zoneOwned(x, z)) continue;
      const kind = spot.kind === 'sapling' ? 'pine' : spot.kind;
      out.push({ kind, x, y: worldGround(x, z).y - 0.05, z, yaw: spot.yaw, scale: spot.kind === 'sapling' ? spot.scale * 0.5 : spot.scale });
    }
  }
  return out;
}

export { COUNTRY_CELL, COUNTRY_FAR_CELL };
