import { Color, Mesh, PlaneGeometry, Vector3, type MeshStandardMaterial } from 'three';
import { CITY_Y, openRoadAt, worldGround } from '../../../shared/src/world/atlas/ground.js';
import { CHROMARA_CITY, worldLand } from '../../../shared/src/world/atlas/world.js';
import type { StreetArea } from '../life/town-manager.js';
import type { CrowdNation } from '../life/crowd.js';
import { createWaterMaterial } from './effects.js';
import { createWalledTown } from './walled-town.js';
import { bridgeSolids, createBridges } from './wilds-bridges.js';
import { cellSource } from './shape/sources.js';
import { createCityStream } from './wilds-city.js';
import { createCountryStream } from './wilds-country.js';
import { createSeaTraffic } from './sea-traffic.js';
import { createRoadTraffic } from './road-traffic.js';
import { WorldBuilder } from './builder.js';
import { buildFarWindTowers } from './wind-tower-build.js';
import { windTowers } from '../../../shared/src/world/atlas/wind-towers.js';
import { buildFarCliffHouses } from './cliff-house-build.js';
import { cliffHouses } from '../../../shared/src/world/atlas/cliff-houses.js';
import { buildFarBloomeries } from './bloomery-build.js';
import { bloomeries } from '../../../shared/src/world/atlas/bloomeries.js';
import { buildFarHerbGardens } from './herb-garden-build.js';
import { herbGardens } from '../../../shared/src/world/atlas/herb-gardens.js';
import { buildFarQuarries } from './quarry-build.js';
import { quarries } from '../../../shared/src/world/atlas/quarries.js';
import { buildFarMills } from './mill-build.js';
import { mills } from '../../../shared/src/world/atlas/mills.js';
import { createMillSails } from './mill-sails.js';
import { createHomeProxies } from './wilds-homes.js';
import { WildsTerrain } from './wilds-terrain.js';
import type { Zone } from './zone.js';

/** Where a walker stands in the open world, in world metres, and which way they face. */
export interface WildsSpawn { x: number; y: number; z: number; facing: number }

/** A walker set down at a world point: on the ground there, or on the deck of the bridge they were crossing. */
export function wildsSpawn(x: number, z: number, facing = 0, y?: number): WildsSpawn {
  const road = openRoadAt(x, z);
  const ground = road?.bridge ? road.y : worldGround(x, z).y;
  return { x, z, facing, y: Math.max(ground, y ?? -Infinity) + 0.2 };
}

/**
 * The open world between the zones, walked in world metres: the four nations' islands beyond their towns, the wild
 * isles, the straits, Chromara's wards round the Edict Quarter, and the march roads and bridges that join them. The
 * zones themselves (Sindr, the Edict Quarter, the home towns) are their own scenes; a walker reaching one is handed
 * to it, and leaving it is handed back here (see travel/walk.ts).
 */
export function createWilds(canvas: HTMLCanvasElement, spawn: WildsSpawn): Promise<Zone> {
  return createWalledTown(canvas, {
    build: () => {},
    focus: spawn,
    far: 6500,
    fog: 0.00034,
    look: {
      daySky: new Color(0xc9d4dc), duskSky: new Color(0xe8b682), nightSky: new Color(0x8a9ac6),
      dayGround: new Color(0x8d826c), nightGround: new Color(0x22201a),
      dayFog: new Color(0xc4d0d8), duskFog: new Color(0xe3bf98), nightFog: new Color(0x161a24),
    },
    extras: ({ scene, world, shapes, surface, material, low, placeProps, lights }) => {
      const terrain = new WildsTerrain(scene, world, surface('dirt_verge') as MeshStandardMaterial,
        surface('basalt_rock_face') as MeshStandardMaterial, material('fresh_water'), low);
      terrain.prime(spawn.x, spawn.z);
      // The sea: one sheet at sea level, kept under the walker.
      const seaMaterial = createWaterMaterial('fresh');
      seaMaterial.color.setHex(0x0a4660); seaMaterial.emissive.setHex(0x05344a); seaMaterial.emissiveIntensity = 0.6;
      const sea = new Mesh(new PlaneGeometry(14000, 14000, 1, 1).rotateX(-Math.PI / 2), seaMaterial);
      sea.name = 'sea'; sea.receiveShadow = true; sea.position.set(spawn.x, 0, spawn.z);
      scene.add(sea);
      const bridges = createBridges(surface('worn_flagstones'), surface('ashlar_stone_blocks'));
      scene.add(bridges.group);
      shapes.addSource(cellSource('bridges', { x: 0, z: 0 }, bridgeSolids()));
      const city = createCityStream(scene, world, material, low, { shapes });
      shapes.update([spawn]); shapes.settle();
      city.update(spawn.x, spawn.z);
      // The country between: woods, brush and boulders of each land, waystones and hamlets along the roads.
      const country = createCountryStream(scene, world, material, low, { placeProps, lights });
      country.update(spawn.x, spawn.z);
      // The home towns and their lands, raised as the walker comes within sight of them.
      const homes = createHomeProxies(scene, material, low);
      homes.update(spawn.x, spawn.z);
      // Ships under sail round the straits and the outer sea.
      const ships = createSeaTraffic(scene, material, low);
      ships.update(spawn.x, spawn.z);
      // Ox-carts hauling goods along the open roads.
      const carts = createRoadTraffic(scene, material, low);
      carts.update(spawn.x, spawn.z);
      // AURA's mills' sails turning in the gale.
      const sails = createMillSails(scene, material, low);
      sails.update(spawn.x, spawn.z);
      // AURA's gale towers and mills, TERRA's cliff houses and quarries under the canyon walls, IGNIS's bloomeries and
      // AQUES's herb gardens, seen from afar before their near build is raised round the walker.
      const farTowerBuilder = new WorldBuilder({ low });
      buildFarWindTowers(farTowerBuilder, windTowers());
      buildFarCliffHouses(farTowerBuilder, cliffHouses());
      buildFarBloomeries(farTowerBuilder, bloomeries());
      buildFarHerbGardens(farTowerBuilder, herbGardens());
      buildFarQuarries(farTowerBuilder, quarries());
      buildFarMills(farTowerBuilder, mills());
      const farTowers = farTowerBuilder.build(material);
      farTowers.name = 'far-gale-towers';
      scene.add(farTowers);
      return {
        update(dt, focus) {
          terrain.update(focus.x, focus.z);
          shapes.update([focus]);
          city.update(focus.x, focus.z);
          country.update(focus.x, focus.z);
          homes.update(focus.x, focus.z);
          ships.update(focus.x, focus.z);
          carts.update(focus.x, focus.z);
          sails.update(focus.x, focus.z);
          sea.position.set(Math.round(focus.x / 64) * 64, 0, Math.round(focus.z / 64) * 64);
        },
        groundStep: (controller) => terrain.ready(controller.position.x, controller.position.z),
        surfaceAt(x, _y, z) {
          if (Math.hypot(x, z) < CHROMARA_CITY.radius) return 'worn_flagstones';
          const road = openRoadAt(x, z);
          if (road && road.distance < road.road.width / 2) return road.bridge ? 'worn_flagstones' : 'packed_dirt_road';
          return 'dirt_verge';
        },
        posts: () => [...city.posts(), ...country.posts()],
        dispose() { terrain.dispose(); bridges.dispose(); city.dispose(); country.dispose(); homes.dispose(); ships.dispose(); carts.dispose(); sails.dispose();
          farTowers.removeFromParent();
          farTowers.traverse(o => { if ('geometry' in o) (o as { geometry: { dispose(): void } }).geometry.dispose(); });
        },
      };
    },
  });
}

/** How far round the walker the open world's people walk. */
const PEOPLE_REACH = 200;

/**
 * The open world's people round a point: wanderers on any open ground within reach (travellers on the roads, people
 * of the wards in Chromara's streets, folk out on their own land), on the walk map read from the world's solids.
 */
export function wildsWalkAround(x: number, z: number, standing?: number): { streets: StreetArea[]; walk: { seeds: Vector3[]; bounds: { x0: number; x1: number; z0: number; z1: number }; water: (x: number, z: number) => number | null } } {
  const y = standing ?? worldGround(x, z).y;
  const r = PEOPLE_REACH;
  return {
    streets: [{ x0: x - r + 10, x1: x + r - 10, z0: z - r + 10, z1: z + r - 10, y }],
    walk: {
      seeds: [new Vector3(x, y, z)],
      bounds: { x0: x - r, x1: x + r, z0: z - r, z1: z + r },
      water: (px, pz) => { const g = worldGround(px, pz); return g.water !== null && g.water > g.y ? g.water : null; },
    },
  };
}

/**
 * How many people walk round a walker in the open world: a street crowd in Chromara's wards, a few travellers and
 * country folk anywhere else, where a crowd of townsfolk on a bridge or a bare isle would read as a press of people.
 */
export function wildsCrowdSize(at: { x: number; z: number }): number {
  if (Math.hypot(at.x, at.z) < CHROMARA_CITY.moat) return 40;
  return worldGround(at.x, at.z).kind === 'sea' || openRoadAt(at.x, at.z)?.bridge ? 6 : 14;
}

/** Whose looks the open world's people wear at a point: the nation whose land it is; none in the capital or the isles. */
export function wildsNation(x: number, z: number): CrowdNation | undefined {
  const n = worldLand(x, z).nation;
  return n === 'IGNIS' || n === 'AQUES' || n === 'TERRA' || n === 'AURA' ? n : undefined;
}

export { CITY_Y };
