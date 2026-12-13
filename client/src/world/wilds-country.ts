import RAPIER from '@dimforge/rapier3d-compat';
import {
  BufferAttribute, Color, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion,
  Vector3, type BufferGeometry, type Material, type Scene,
} from 'three';
import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { offRoad, type CountryPlantKind, type CountryRock, type CountryStand, type Hamlet, type Waystone } from '../../../shared/src/world/atlas/country.js';
import { WorldBuilder, type Bucket, type Collider, type Emitter, type Part, type PlantKind, type Post, type Shell } from './builder.js';
import { createFires, createSmoke, STEAM } from './effects.js';
import type { PlaceProps } from './zone.js';
import { KITS, type Kit } from './nation-land-build.js';
import { farCard, farSheet, needleMaterial, pineKit, snagKit } from './national-forest.js';
import { lampPost, paperLantern, parkedCart, sack, timberStack } from './street.js';
import { noticeBoard, townHouse, well, withHouseForm } from './style-kit.js';
import { leafMaterial, plantShape } from './trees.js';
import { buildIsleSite } from './isle-build.js';
import { buildField } from './field-build.js';
import { buildLanding } from './landing-build.js';
import { buildWayside } from './wayside-build.js';
import { buildRuin } from './ruin-build.js';
import { buildWindTower } from './wind-tower-build.js';
import { buildCliffHouses } from './cliff-house-build.js';
import { buildBloomery } from './bloomery-build.js';
import { buildHerbGarden } from './herb-garden-build.js';
import { buildQuarry } from './quarry-build.js';
import { buildMill } from './mill-build.js';
import { buildFlock } from './flock-build.js';
import { buildWeir } from './weir-build.js';
import { buildLeap } from './leap-build.js';
import { buildTerraces } from './terrace-build.js';
import { buildClamp } from './charcoal-build.js';
import { buildRefuge } from './refuge-build.js';
import { buildDrillYard } from './drill-yard-build.js';
import { buildHarp } from './harp-build.js';
import { buildBleachGreen } from './bleach-green-build.js';
import { buildOchreWorks } from './ochre-build.js';
import { buildSpring } from './spring-build.js';
import { buildSeep } from './seep-build.js';
import { buildBellStair } from './bell-stair-build.js';
import { buildBrickyard } from './brickyard-build.js';
import { buildReeds } from './reeds-build.js';
import { buildCairn } from './cairn-build.js';
import { beast, LAND_STOCK, STOCK_SPACING } from './livestock.js';
import { COUNTRY_CELL, COUNTRY_FAR_CELL, countryResult, type CountryJob, type CountryNearResult, type CountryResult } from './wilds-country-job.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/**
 * The open world's country round the walker, dressed to the finish of the towns: each land's woods, brush and
 * boulders (shared/src/world/atlas/country.ts) near at hand, the same woods as painted stands out to the haze,
 * and the waystones, lanterns and hamlets along the roads, built from the towns' own kit and lived in. The
 * working-out runs in the open world's worker; the walker only ever waits for one hamlet to be built a frame.
 */

/** Rings of near cells (128 m) round the walker's cell: growth drawn out to GROW, brush and solid trunks to BRUSH, buildings to BUILT. */
const GROW = 3, BRUSH = 1, BUILT = 2;
/** Far cells (512 m) of painted stands round the walker's far cell. */
const FAR = 4;
const IN_FLIGHT = 3;
const REFILL_MS = 180;

const IGNIS_KIT: Kit = {
  wall: 'basalt_rock_face', band: 'terracotta', timber: 'charred_timber_beams', cloth: 'indigo_cloth', stone: 'worn_flagstones',
  tile: 'roof_tile_red', ranks: ['common', 'common', 'merchant'],
};
const WILD_STONE: Bucket = 'basalt_rock_face';
const kitOf = (land: Hamlet['land']): Kit => land === 'IGNIS' ? IGNIS_KIT : KITS[land];

/** Each land's boulders: the basalt's own grey multiplied toward its rock (ochre canyons, pale heights, mossy delta, ash). */
const ROCK_TINT: Record<string, number> = { TERRA: 0xd2a476, AURA: 0xe2e0dc, AQUES: 0x9eab8e, IGNIS: 0x8e8884, WILD: 0xb0a898 };

interface Placed { x: number; y: number; z: number; yaw: number; scale: number; sy?: number; color?: number }

const m4 = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scl = new Vector3();

/** One drawn shape (its parts sharing one transform per instance), grown as more instances are asked for. */
class Instances {
  private meshes: InstancedMesh[] = [];
  private cap = 0;
  constructor(private readonly parts: readonly Part[], private readonly group: Group) {}
  fill(list: readonly Placed[]): void {
    if (list.length > this.cap) this.grow(Math.ceil(list.length * 1.5) + 32);
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      m4.compose(pos.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), scl.set(p.scale, p.scale * (p.sy ?? 1), p.scale));
      for (const m of this.meshes) {
        m.setMatrixAt(i, m4);
        if (p.color !== undefined) m.setColorAt(i, colour(p.color));
      }
    }
    for (const m of this.meshes) {
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  private grow(cap: number): void {
    for (const m of this.meshes) { m.removeFromParent(); m.dispose(); }
    this.meshes = this.parts.map(part => {
      const m = new InstancedMesh(part.geometry, part.material, cap);
      m.name = part.name; m.count = 0; m.frustumCulled = false;
      m.castShadow = part.castShadow; m.receiveShadow = true;
      this.group.add(m);
      return m;
    });
    this.cap = cap;
  }
  dispose(): void {
    for (const m of this.meshes) { m.removeFromParent(); m.dispose(); }
    for (const p of this.parts) p.geometry.dispose();
    this.meshes = [];
  }
}

const tintColour = new Color();
const colour = (hex: number): Color => tintColour.setHex(hex);

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const spin = (x: number, z: number): number => (((Math.imul(Math.round(x * 3), 73856093) ^ Math.imul(Math.round(z * 3), 19349663)) >>> 0) % 6283) / 1000;

/** A lumpy boulder a metre round, its faces broken so no two sides match. */
export function boulderGeometry(): BufferGeometry {
  const g = new IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Moved by where the vertex is, so the copies of one corner on its faces stay joined.
    const k = 0.78 + (((Math.imul(Math.round(x * 97), 92837111) ^ Math.imul(Math.round(y * 97), 689287499) ^ Math.imul(Math.round(z * 97), 283923481)) >>> 0) % 1000) / 2300;
    p.setXYZ(i, x * k, Math.max(y * k, -0.35), z * k);
  }
  g.computeVertexNormals();
  g.setAttribute('uv1', g.getAttribute('uv'));
  return g;
}

// --- Buildings along the roads ---------------------------------------------------------------------------------------

/** A waystone at the road's edge in its land's stone, a lantern beside it on the march roads, now and then a carter resting. */
export function buildWaystone(b: WorldBuilder, w: Waystone, n: number): void {
  const stone: Bucket = w.land === 'WILD' ? WILD_STONE : kitOf(w.land as Hamlet['land']).stone;
  const timber: Bucket = w.land === 'WILD' ? 'charred_timber_beams' : kitOf(w.land as Hamlet['land']).timber;
  const rand = rng(Math.round(w.x * 7 + w.z * 13));
  b.at(w.x, w.z, w.yaw, w.y);
  b.box(stone, 0, 0.7, 0, 0.5, 1.6, 0.3);
  b.box('basalt_rock_face', 0, -0.1, 0, 0.9, 0.4, 0.6);
  b.box(stone, 0, 1.56, 0, 0.6, 0.12, 0.4);
  b.solid(0, 0.7, 0, 0.5, 1.6, 0.3);
  if (w.lantern) { b.cylinder(timber, 0.9, 1.3, 0, 0.06, 0.08, 2.6, 6); paperLantern(b, 0.9, 2.4, 0.4, 0.22); }
  b.plant('weed', -0.6, 0.4, 0.9 + rand() * 0.4);
  b.plant('weed', 0.5, -0.5, 0.8 + rand() * 0.4);
  b.at(0, 0, 0);
  if (w.land !== 'WILD' && n % 3 === 0) {
    const side = n % 2 ? 1 : -1;
    b.post('porter', w.x + Math.sin(w.yaw) * 1.2, w.z + Math.cos(w.yaw) * 1.2, w.yaw + Math.PI / 2 * side, w.y);
    if (w.lantern && rand() < 0.6) { parkedCart(b, w.x + Math.sin(w.yaw) * 4, w.z + Math.cos(w.yaw) * 4, w.y, w.yaw, rand); b.at(0, 0, 0); }
  }
}

/** A hamlet: houses of its nation's kit round a green, a well or AURA's wind tower, a notice board and lamp at the road, people at home. */
export function buildHamlet(b: WorldBuilder, h: Hamlet): void {
  const swap = nationSwap(h.land);
  withHouseForm(nationHouseForm(h.land), () => { if (swap) b.restyled(swap, () => hamlet(b, h)); else hamlet(b, h); });
}

function hamlet(b: WorldBuilder, h: Hamlet): void {
  const kit = kitOf(h.land);
  const rand = rng(h.houses[0]?.seed ?? 1);
  const centre = worldGround(h.x, h.z);
  const wet = h.y > centre.y + 0.3;
  b.at(h.x, h.z, h.facing, h.y);
  if (wet) {
    // The delta's greens are boardwalks on piles over the reeds.
    b.cylinder(kit.timber, 0, -0.1, 0, 9, 9, 0.2, 24);
    b.solid(0, -0.1, 0, 17, 0.2, 17);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, deep = h.y - centre.y + 0.8;
      b.cylinder(kit.timber, Math.sin(a) * 8, -deep / 2, Math.cos(a) * 8, 0.16, 0.2, deep, 8);
    }
  } else if (h.lone) {
    // A steading's yard is beaten earth, not a paved green.
    b.cylinder('packed_dirt_road', 0, 0.02, 0, 7, 7.4, 0.08, 24);
  } else {
    b.cylinder(kit.stone, 0, 0.02, 0, 8, 8.4, 0.1, 28);
  }
  b.at(0, 0, 0);
  if (h.tower) {
    // AURA's wind tower: a pale drum with its sails turned to the gale.
    b.at(h.x, h.z, h.facing + 0.6, h.y);
    b.cylinder(kit.wall, 0, 4.5, 0, 1.6, 2.4, 9, 12);
    b.cylinder('roof_tile_charcoal', 0, 10, 0, 0.25, 2.2, 2, 12);
    b.solid(0, 4.5, 0, 4, 9, 4);
    for (let v = 0; v < 4; v++) b.box('lime_plaster', 0, 8, 2.6, 1, 9, 0.08, { z: (v * Math.PI) / 2 + rand() * 0.3 });
    b.at(0, 0, 0);
  } else if (!h.lone) {
    well(b, h.x, h.z, h.y);
  }
  const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
  if (h.lone) {
    steadingYard(b, h, kit, rand, wet);
    return;
  }
  // At the road side of the green: the notice board and a lamp.
  noticeBoard(b, h.x + fx * 7 - fz * 3, h.z + fz * 7 + fx * 3, h.y, h.facing + Math.PI, rand);
  lampPost(b, h.x + fx * 8 + fz * 3, h.z + fz * 8 - fx * 3, h.y, h.facing);
  b.at(0, 0, 0);
  b.post('household', h.x + 2.4, h.z + 1.5, -2.2, h.y);
  b.post('porter', h.x - fz * 2.2, h.z + fx * 2.2, h.facing, h.y);
  for (let k = 0; k < 3; k++) sack(b, h.x + fz * (3.5 + k * 0.7), h.z - fx * (3.5 + k * 0.7), h.y, rand);
  b.at(0, 0, 0);
  h.houses.forEach((house, i) => {
    const r = rng(house.seed);
    townHouse(b, {
      x: house.x, z: house.z, y: house.y, yaw: house.yaw, w: house.w, d: house.d, floors: house.floors,
      rank: kit.ranks[i % kit.ranks.length]!, shop: i === 0, awning: i === 0, lantern: r() < 0.6,
      footing: house.stilts ? 0.25 : 3.8, balcony: house.floors === 2 && r() < 0.4, weeds: r() < 0.5, wares: i > 0 && r() < 0.25,
    }, r);
    b.at(0, 0, 0);
    const c = Math.cos(house.yaw), s = Math.sin(house.yaw);
    if (house.stilts) {
      // Piles at the corners and mid-sides down into the mud, and a plank stair from the door to the ground.
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]] as const) {
        const px = house.x + (u * house.w / 2) * c + (v * house.d / 2) * s, pz = house.z - (u * house.w / 2) * s + (v * house.d / 2) * c;
        const g = worldGround(px, pz).y, tall = house.y - g + 0.6;
        b.cylinder(kit.timber, px, g - 0.6 + tall / 2, pz, 0.17, 0.22, tall, 8);
      }
      const drop = house.y - worldGround(house.x + s * (house.d / 2 + 1.5), house.z + c * (house.d / 2 + 1.5)).y;
      const run = Math.max(1.5, drop * 1.4);
      b.at(house.x, house.z, house.yaw, house.y);
      b.box(kit.timber, 0, -drop / 2, house.d / 2 + run / 2, 1.1, 0.12, Math.hypot(run, drop), { x: Math.atan2(drop, run) });
      b.at(0, 0, 0);
    }
    // Someone at home out front, on the ground before the door (the shop's keeper is the house's own).
    const px = house.x + s * (house.d / 2 + 1.6), pz = house.z + c * (house.d / 2 + 1.6);
    b.post('household', px, pz, house.yaw, worldGround(px, pz).y);
  });
  // A few trees of the land's own kind behind the houses, weeds at the green's edge.
  for (let k = 0; k < 5; k++) {
    const a = h.facing + Math.PI + (k - 2) * 0.55, d = 38 + rand() * 8;
    const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d, g = worldGround(x, z);
    if (g.water !== null && g.water > g.y - 0.1) continue;
    b.plant(rand() < 0.6 ? 'maple' : 'ginkgo', x, z, 0.85 + rand() * 0.35, g.y - 0.05);
  }
  for (let k = 0; k < 10; k++) {
    const a = rand() * Math.PI * 2, x = h.x + Math.sin(a) * (8.6 + rand()), z = h.z + Math.cos(a) * (8.6 + rand());
    b.plant(rand() < 0.7 ? 'weed' : 'fern', x, z, 0.8 + rand() * 0.5, wet ? h.y : worldGround(x, z).y);
  }
  hamletStock(b, h);
}

/** A few of the land's beasts loose behind a hamlet's houses, off the road and the houses, on ground they can stand on. */
function hamletStock(b: WorldBuilder, h: Hamlet): void {
  const rand = rng((h.houses[0]?.seed ?? 1) ^ 0x3b0c);
  const kind = LAND_STOCK[h.land];
  const want = kind === 'buffalo' ? 1 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 3);
  const side = rand() < 0.5 ? -1 : 1;
  const placed: Array<[number, number]> = [];
  for (let k = 0; k < want * 8 && placed.length < want; k++) {
    const a = h.facing + Math.PI + side * (0.5 + rand() * 0.9), d = 27 + rand() * 6;
    const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d;
    const g = worldGround(x, z);
    const wet = g.water !== null && g.water > g.y - 0.05;
    if (g.kind === 'sea' || (wet && kind !== 'buffalo') || (wet && g.water! - g.y > 0.9)) continue;
    if (h.houses.some(o => Math.hypot(o.x - x, o.z - z) < Math.max(o.w, o.d) / 2 + 3)) continue;
    if (!offRoad(x, z, 4)) continue;
    if (Math.abs(worldGround(x + 1, z).y - g.y) > 0.8 || Math.abs(worldGround(x, z + 1).y - g.y) > 0.8) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING[kind] + 0.5)) continue;
    placed.push([x, z]);
    beast(b, kind, x, z, rand() * Math.PI * 2, g.y, rand);
  }
}

/**
 * A lone steading: its houses (as a hamlet's, the first without a shop), then the farm round the yard: a kitchen
 * garden behind a low fence, a woodpile, a haystack or two, a cart, a trough, and the people at home.
 */
function steadingYard(b: WorldBuilder, h: Hamlet, kit: Kit, rand: () => number, wet: boolean): void {
  const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
  // Across the yard from the houses (the houses stand behind the yard, against `facing`).
  const at = (along: number, out: number): [number, number] => [h.x + fz * along + fx * out, h.z - fx * along + fz * out];
  const groundY = (x: number, z: number): number => (wet ? h.y : worldGround(x, z).y);
  h.houses.forEach((house) => {
    const r = rng(house.seed);
    townHouse(b, {
      x: house.x, z: house.z, y: house.y, yaw: house.yaw, w: house.w, d: house.d, floors: house.floors,
      rank: kit.ranks[0]!, shop: false, awning: false, lantern: r() < 0.5,
      footing: house.stilts ? 0.25 : 3.8, balcony: false, weeds: true, wares: false,
    }, r);
    b.at(0, 0, 0);
    if (house.stilts) {
      const c = Math.cos(house.yaw), s = Math.sin(house.yaw);
      for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const px = house.x + (u * house.w / 2) * c + (v * house.d / 2) * s, pz = house.z - (u * house.w / 2) * s + (v * house.d / 2) * c;
        const g = worldGround(px, pz).y, tall = house.y - g + 0.6;
        b.cylinder(kit.timber, px, g - 0.6 + tall / 2, pz, 0.17, 0.22, tall, 8);
      }
    }
    const c = Math.cos(house.yaw), s = Math.sin(house.yaw);
    const px = house.x + s * (house.d / 2 + 1.6), pz = house.z + c * (house.d / 2 + 1.6);
    b.post('household', px, pz, house.yaw, worldGround(px, pz).y);
  });
  stockPen(b, h, kit, at, groundY, wet);
  if (wet) return;
  // The kitchen garden: rows of dug earth behind a low post-and-rail fence, on the yard's open side.
  const [gx, gz] = at(-9, 9);
  const gy = groundY(gx, gz);
  const corners = [[-5, -4], [5, -4], [-5, 4], [5, 4]].map(([u, v]) => { const [x, z] = at(-9 + u!, 9 + v!); return groundY(x, z); });
  const flatGarden = Math.max(...corners) - Math.min(...corners) < 0.7;
  if (flatGarden) gardenPlot(b, h, kit, rand, gx, gz, gy);
  yardThings(b, h, kit, rand, at, groundY);
}

function gardenPlot(b: WorldBuilder, h: Hamlet, kit: Kit, rand: () => number, gx: number, gz: number, gy: number): void {
  b.at(gx, gz, h.facing, gy);
  b.box('packed_dirt_road', 0, 0.03, 0, 9, 0.06, 7);
  for (let k = 0; k < 5; k++) b.box('dirt_verge', -3.6 + k * 1.8, 0.1, 0, 0.9, 0.16, 6.2);
  for (const [u, v, len, along] of [[0, -3.7, 9.4, true], [0, 3.7, 9.4, true], [-4.7, 0, 7.4, false], [4.7, 0, 7.4, false]] as const) {
    b.box(kit.timber, u, 0.75, v, along ? len : 0.08, 0.07, along ? 0.08 : len);
    b.box(kit.timber, u, 0.4, v, along ? len : 0.08, 0.07, along ? 0.08 : len);
    const posts = Math.round(len / 1.9);
    for (let q = 0; q <= posts; q++) {
      const t = -len / 2 + (q / posts) * len;
      b.box(kit.timber, along ? u + t : u, 0.5, along ? v : v + t, 0.12, 1, 0.12);
    }
  }
  b.solid(0, 0.5, 0, 9.4, 1, 7.4);
  b.at(0, 0, 0);
  for (let k = 0; k < 8; k++) {
    const x = gx + (rand() - 0.5) * 8, z = gz + (rand() - 0.5) * 6;
    b.plant('weed', x, z, 0.6 + rand() * 0.3, gy + 0.08);
  }
}

function yardThings(b: WorldBuilder, h: Hamlet, kit: Kit, rand: () => number,
  at: (along: number, out: number) => [number, number], groundY: (x: number, z: number) => number): void {
  const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
  // A woodpile and a cart at the yard's edge, a haystack or two past the garden, and a trough.
  const [wx, wz] = at(8, 3);
  b.at(0, 0, 0, groundY(wx, wz));
  timberStack(b, wx, wz, h.facing + Math.PI / 2, rand);
  b.at(0, 0, 0);
  const [cx, cz] = at(5, 8);
  parkedCart(b, cx, cz, groundY(cx, cz), h.facing + 0.6, rand);
  for (let k = 0; k < 1 + Math.floor(rand() * 2); k++) {
    const [sx, sz] = at(-17 - k * 4.5, 12 + rand() * 3);
    const sy = groundY(sx, sz);
    b.cylinder('ochre_cloth', sx, sy + 1.1, sz, 1.6, 1.7, 2.2, 12);
    b.cylinder('ochre_cloth', sx, sy + 2.8, sz, 0.15, 1.65, 1.3, 12);
    b.solid(sx, sy + 1.6, sz, 3, 3.2, 3);
  }
  const [tx, tz] = at(3, -2);
  const ty = groundY(tx, tz);
  b.at(tx, tz, h.facing + Math.PI / 2, ty);
  b.box(kit.stone, 0, 0.35, 0, 2.2, 0.7, 0.8);
  b.box('fresh_water', 0, 0.62, 0, 1.9, 0.04, 0.55);
  b.solid(0, 0.35, 0, 2.2, 0.7, 0.8);
  b.at(0, 0, 0);
  b.post('household', h.x - fz * 2, h.z + fx * 2, h.facing, h.y);
}

/**
 * The farm's stock in a fold on the yard's open side, past the cart: a post-and-rail pen with its gate toward the
 * yard where the ground is flat enough, the beasts loose on the slope where it isn't. The delta's stilt farms keep a
 * buffalo or two wallowing in the reeds below the boardwalk instead. Its own seed, so the yard is as before.
 */
function stockPen(b: WorldBuilder, h: Hamlet, kit: Kit, at: (along: number, out: number) => [number, number],
  groundY: (x: number, z: number) => number, wet: boolean): void {
  const rand = rng((h.houses[0]?.seed ?? 1) ^ 0x7a11);
  const kind = LAND_STOCK[h.land];
  if (wet) {
    for (let k = 0; k < 1 + Math.floor(rand() * 2); k++) {
      const [x, z] = at(8 + k * 4, 13 + rand() * 3);
      const g = worldGround(x, z);
      beast(b, kind, x, z, h.facing + rand() * Math.PI * 2, g.y, rand);
    }
    return;
  }
  const PU = 10, PV = 15.5, W = 9, D = 6.5;
  const [px, pz] = at(PU, PV);
  const py = groundY(px, pz);
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([u, v]) => { const [x, z] = at(PU + u! * W / 2, PV + v! * D / 2); return groundY(x, z); });
  const penned = Math.max(...corners) - Math.min(...corners) < 0.9;
  const want = kind === 'buffalo' ? 1 + Math.floor(rand() * 2) : 3 + Math.floor(rand() * 4);
  const spots: Array<[number, number]> = [];
  for (let k = 0; k < want * 8 && spots.length < want; k++) {
    const u = (rand() - 0.5) * (W - (kind === 'buffalo' ? 3 : 1.6)), v = (rand() - 0.5) * (D - (kind === 'buffalo' ? 3.2 : 1.8));
    if (spots.some(([su, sv]) => Math.hypot(su - u, sv - v) < STOCK_SPACING[kind])) continue;
    spots.push([u, v]);
  }
  if (penned) {
    b.at(px, pz, h.facing, py);
    for (const [u, v, len, along, gate] of [[0, -D / 2, W, true, true], [0, D / 2, W, true, false], [-W / 2, 0, D, false, false], [W / 2, 0, D, false, false]] as const) {
      // Two rails on posts; the side toward the yard leaves a gateway in its middle with the gate swung open.
      const parts: Array<[number, number]> = gate ? [[-len / 2, -1.1], [1.1, len / 2]] : [[-len / 2, len / 2]];
      for (const [t0, t1] of parts) {
        const mid = (t0 + t1) / 2, span = t1 - t0;
        for (const ry of [0.45, 0.95]) b.box(kit.timber, along ? u + mid : u, ry, along ? v : v + mid, along ? span : 0.09, 0.08, along ? 0.09 : span);
        const posts = Math.max(1, Math.round(span / 1.8));
        for (let q = 0; q <= posts; q++) {
          const t = t0 + (q / posts) * span;
          b.box(kit.timber, along ? u + t : u, 0.55, along ? v : v + t, 0.13, 1.2, 0.13);
        }
      }
      if (gate) b.box(kit.timber, u + 1.1 + 0.05, 0.7, v - 1.05, 0.08, 0.7, 2.1);
    }
    b.box('packed_dirt_road', 0, 0.02, 0, W - 0.3, 0.04, D - 0.3);
    b.box(kit.stone, W / 2 - 0.7, 0.3, 0, 0.7, 0.6, 1.8);
    b.box('fresh_water', W / 2 - 0.7, 0.57, 0, 0.5, 0.04, 1.6);
    b.solid(0, 0.6, -D / 2, W, 1.2, 0.2);
    b.solid(0, 0.6, D / 2, W, 1.2, 0.2);
    b.solid(-W / 2, 0.6, 0, 0.2, 1.2, D);
    b.solid(W / 2, 0.6, 0, 0.2, 1.2, D);
    b.at(0, 0, 0);
  }
  for (const [u, v] of spots) {
    const [x, z] = at(PU + u, PV + v);
    beast(b, kind, x, z, h.facing + rand() * Math.PI * 2, penned ? py + 0.04 : groundY(x, z), rand);
  }
}

// --- The stream ------------------------------------------------------------------------------------------------------

export interface CountryStream {
  group: Group;
  /** People at home in the hamlets and resting at the waystones built near the walker. */
  posts(): readonly Post[];
  update(x: number, z: number): void;
  dispose(): void;
}

interface NearCell { data: CountryNearResult | null; colliders: RAPIER.Collider[] | null; built: { group: Group; colliders: RAPIER.Collider[]; posts: Post[]; plants: Placed[]; kinds: PlantKind[]; props: Group; fx: Mesh[]; emitters: Emitter[] } | null }

const TREE_KINDS: CountryPlantKind[] = ['ginkgo', 'maple', 'pine', 'snag'];
/** The far sheet's cells: ginkgo, maple, pine, burnt trunk; and each card's size in metres. */
const STAND_CARD: Record<string, [number, number, number]> = { ginkgo: [0, 8, 11], maple: [1, 10, 8], pine: [2, 7, 16], snag: [3, 6, 11] };

/** What the open country's buildings light and furnish with: the scanned props and the scene's pool of lights. */
export interface CountryFx { placeProps?: PlaceProps; lights?(extra: readonly Emitter[]): void }

export function createCountryStream(scene: Scene, world: RAPIER.World, material: (bucket: Bucket) => Material, low: boolean, extra: CountryFx = {}): CountryStream {
  const group = new Group();
  group.name = 'open-country';
  scene.add(group);
  const bark = material('charred_timber_beams');
  const leaves = leafMaterial(), needles = needleMaterial();
  const owned: Material[] = [leaves, needles];

  // Shapes: full and thinned crowns, fine and coarse pines and snags, brush, boulders, far stands.
  const shapes = new Map<string, Instances>();
  const plantParts = (kind: PlantKind, share: number, shadow: boolean): Part[] => {
    const { wood, crown } = plantShape(kind, share);
    return [{ geometry: crown, material: leaves, castShadow: shadow, name: `country-${kind}-leaves` },
      ...(wood ? [{ geometry: wood, material: bark, castShadow: shadow, name: `country-${kind}-wood` }] : [])];
  };
  for (const kind of ['ginkgo', 'maple'] as const) {
    shapes.set(`${kind}:near`, new Instances(plantParts(kind, low ? 0.6 : 1, !low), group));
    shapes.set(`${kind}:mid`, new Instances(plantParts(kind, 0.33, false), group));
  }
  for (const kind of ['weed', 'fern'] as const) shapes.set(`${kind}:near`, new Instances(plantParts(kind, 1, false), group));
  shapes.set('pine:near', new Instances(pineKit(bark, needles, low).map(p => ({ ...p, castShadow: !low })), group));
  shapes.set('pine:mid', new Instances(pineKit(bark, needles, true), group));
  shapes.set('snag:near', new Instances(snagKit(bark, low).map(p => ({ ...p, castShadow: !low })), group));
  shapes.set('snag:mid', new Instances(snagKit(bark, true), group));
  shapes.set('rock', new Instances([{ geometry: boulderGeometry(), material: material('basalt_rock_face'), castShadow: !low, name: 'country-boulders' }], group));
  const standMap = farSheet();
  const standMaterial = new MeshStandardMaterial({ map: standMap, alphaTest: 0.5, side: DoubleSide, roughness: 0.95, metalness: 0 });
  owned.push(standMaterial);
  for (const [kind, [cell, w, h]] of Object.entries(STAND_CARD)) {
    shapes.set(`${kind}:far`, new Instances([{ geometry: farCard(cell, w, h), material: standMaterial, castShadow: false, name: `country-${kind}-stands` }], group));
  }

  // The worker works the cells out; without one (never in a browser) they are worked out here, one a frame.
  let worker: Worker | null = null;
  try { worker = new Worker(new URL('./wilds-worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
  const near = new Map<string, NearCell>();
  const far = new Map<string, CountryStand[] | null>();
  const asked = new Set<string>();
  let wants: CountryJob[] = [];
  let inFlight = 0, dirty = true, lastFill = 0;
  let cx = NaN, cz = NaN, fx = NaN, fz = NaN;
  const take = (r: CountryResult): void => {
    if (r.kind === 'country') {
      const key = `${r.ix}:${r.iz}`, cell = near.get(key);
      asked.delete(`n${key}`);
      if (cell) cell.data = r;
    } else {
      const key = `${r.mx}:${r.mz}`;
      asked.delete(`f${key}`);
      if (far.has(key)) far.set(key, r.stands);
    }
    dirty = true;
  };
  if (worker) worker.onmessage = (e: MessageEvent<CountryResult>) => { inFlight--; take(e.data); };

  const ringOf = (key: string): number => { const [a, b] = key.split(':').map(Number) as [number, number]; return Math.max(Math.abs(a - cx), Math.abs(b - cz)); };

  // --- Solids near the walker: trunks and big boulders ---
  const trunk = (x: number, y: number, z: number, r: number, h: number): RAPIER.Collider =>
    world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z));
  const addSolids = (cell: NearCell): void => {
    const d = cell.data!, list: RAPIER.Collider[] = [];
    for (const p of d.plants) if (TREE_KINDS.includes(p.kind)) list.push(trunk(p.x, p.y, p.z, (p.kind === 'pine' || p.kind === 'snag' ? 0.4 : 0.32) * p.scale, 4));
    for (const r of d.rocks) if (r.scale > 0.9) {
      const sy = r.tall ? 1.5 : 0.55;
      list.push(world.createCollider(RAPIER.ColliderDesc.cuboid(r.scale * 0.75, r.scale * sy * 0.7, r.scale * 0.75).setTranslation(r.x, r.y + r.scale * sy * 0.3 - 0.3 * r.scale, r.z)
        .setRotation({ x: 0, y: Math.sin(r.yaw / 2), z: 0, w: Math.cos(r.yaw / 2) })));
    }
    cell.colliders = list;
  };
  const dropSolids = (cell: NearCell): void => { for (const c of cell.colliders ?? []) world.removeCollider(c, false); cell.colliders = null; };

  // --- Buildings: built one cell a frame ---
  const solid = (c: Collider): RAPIER.Collider => world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z)
    .setRotation(c.q ?? { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }));
  const shell = (s: Shell): RAPIER.Collider => world.createCollider(RAPIER.ColliderDesc.trimesh(s.vertices, s.indices));
  let waystoneCount = 0;
  const build = (cell: NearCell): void => {
    const d = cell.data!;
    const b = new WorldBuilder({ low });
    for (const w of d.waystones) buildWaystone(b, w, waystoneCount++);
    for (const h of d.hamlets) buildHamlet(b, h);
    for (const site of d.isleSites) buildIsleSite(b, site);
    for (const f of d.fields) buildField(b, f);
    for (const l of d.landings) buildLanding(b, l);
    for (const w of d.wayside) buildWayside(b, w);
    for (const r of d.ruins) buildRuin(b, r);
    for (const t of d.towers) buildWindTower(b, t);
    for (const t of d.cliffHouses) buildCliffHouses(b, t);
    for (const t of d.bloomeries) buildBloomery(b, t);
    for (const t of d.herbGardens) buildHerbGarden(b, t);
    for (const t of d.quarries) buildQuarry(b, t);
    for (const t of d.mills) buildMill(b, t);
    for (const f of d.flocks) buildFlock(b, f);
    for (const w of d.weirs) buildWeir(b, w);
    for (const l of d.leaps) buildLeap(b, l);
    for (const t of d.terraces) buildTerraces(b, t);
    for (const t of d.clamps) buildClamp(b, t);
    for (const t of d.refuges) buildRefuge(b, t);
    for (const t of d.drillYards) buildDrillYard(b, t);
    for (const t of d.harps) buildHarp(b, t);
    for (const t of d.bleachGreens) buildBleachGreen(b, t);
    for (const t of d.ochreWorks) buildOchreWorks(b, t);
    for (const t of d.springs) buildSpring(b, t);
    for (const t of d.seeps) buildSeep(b, t);
    for (const t of d.bellStairs) buildBellStair(b, t);
    for (const t of d.brickyards) buildBrickyard(b, t);
    for (const t of d.reeds) buildReeds(b, t);
    for (const c of d.cairns) buildCairn(b, c);
    const g = b.build(material);
    group.add(g);
    // The scanned props (braziers, anvils, barrels) in a group of their own, as their geometry is shared and must
    // outlive the cell.
    // Flames, chimney and furnace smoke, steam: drawn with the cell and freed with it.
    const fx: Mesh[] = [];
    if (b.fires.length) fx.push(createFires(b.fires));
    if (b.chimneys.length) fx.push(createSmoke(b.chimneys, low ? 3 : 5));
    if (b.steam.length) fx.push(createSmoke(b.steam, low ? 3 : 5, STEAM));
    for (const m of fx) g.add(m);
    const props = new Group();
    props.name = 'country-props';
    if (b.props.length && extra.placeProps) { g.add(props); void extra.placeProps(b.props, props); }
    cell.built = {
      group: g, colliders: [...b.colliders.map(solid), ...b.shells.map(shell)], posts: [...b.posts],
      plants: b.plants.map(p => ({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, scale: p.scale })), kinds: b.plants.map(p => p.kind),
      props, fx, emitters: [...b.emitters],
    };
    relight();
    dirty = true;
  };
  /** Hands the light pool the lanterns, braziers and forge mouths of every cell built round the walker. */
  const relight = (): void => { extra.lights?.([...near.values()].flatMap(c => c.built?.emitters ?? [])); };
  const unbuild = (cell: NearCell): void => {
    if (!cell.built) return;
    cell.built.group.removeFromParent();
    cell.built.props.removeFromParent();
    for (const m of cell.built.fx) m.removeFromParent();
    cell.built.group.traverse(o => { const m = o as Mesh; m.geometry?.dispose(); });
    for (const m of cell.built.fx) { m.geometry.dispose(); (m.material as Material).dispose(); }
    for (const c of cell.built.colliders) world.removeCollider(c, false);
    cell.built = null;
    relight();
    dirty = true;
  };

  const plan = (): void => {
    for (const [key, cell] of near) if (ringOf(key) > GROW + 1) { dropSolids(cell); unbuild(cell); near.delete(key); asked.delete(`n${key}`); }
    const jobs: Array<[number, CountryJob]> = [];
    for (let a = -GROW; a <= GROW; a++) for (let b = -GROW; b <= GROW; b++) {
      const key = `${cx + a}:${cz + b}`;
      if (!near.has(key)) near.set(key, { data: null, colliders: null, built: null });
      if (!near.get(key)!.data && !asked.has(`n${key}`)) jobs.push([Math.max(Math.abs(a), Math.abs(b)), { kind: 'country', ix: cx + a, iz: cz + b }]);
    }
    for (const key of [...far.keys()]) {
      const [a, b] = key.split(':').map(Number) as [number, number];
      if (Math.max(Math.abs(a - fx), Math.abs(b - fz)) > FAR + 1) { far.delete(key); asked.delete(`f${key}`); }
    }
    for (let a = -FAR; a <= FAR; a++) for (let b = -FAR; b <= FAR; b++) {
      const key = `${fx + a}:${fz + b}`;
      if (!far.has(key)) far.set(key, null);
      if (!far.get(key) && !asked.has(`f${key}`)) jobs.push([2 + Math.max(Math.abs(a), Math.abs(b)) * 2, { kind: 'country-far', mx: fx + a, mz: fz + b }]);
    }
    jobs.sort((p, r) => p[0] - r[0]);
    wants = jobs.map(j => j[1]);
    dirty = true;
  };

  const ask = (): void => {
    while (wants.length && (worker ? inFlight < IN_FLIGHT : true)) {
      const job = wants.shift()!;
      const key = job.kind === 'country' ? `n${job.ix}:${job.iz}` : `f${job.mx}:${job.mz}`;
      if (asked.has(key)) continue;
      asked.add(key);
      if (worker) { inFlight++; worker.postMessage(job); } else { take(countryResult(job)); break; }
    }
  };

  const refill = (): void => {
    const lists = new Map<string, Placed[]>();
    for (const key of shapes.keys()) lists.set(key, []);
    const push = (key: string, p: Placed): void => { lists.get(key)?.push(p); };
    const drawn = new Set<string>();
    for (const [key, cell] of near) {
      if (!cell.data) continue;
      const ring = ringOf(key);
      if (ring > GROW) continue;
      drawn.add(key);
      const tier = ring <= BRUSH ? 'near' : 'mid';
      for (const p of cell.data.plants) {
        if ((p.kind === 'weed' || p.kind === 'fern') && tier !== 'near') continue;
        push(`${p.kind}:${tier}`, p);
      }
      for (const r of cell.data.rocks) push('rock', rockPlaced(r));
      if (cell.built) cell.built.plants.forEach((p, i) => {
        const kind = cell.built!.kinds[i]!;
        if ((kind === 'weed' || kind === 'fern') && tier !== 'near') return;
        push(`${kind}:${tier}`, p);
      });
    }
    for (const stands of far.values()) {
      if (!stands) continue;
      for (const s of stands) {
        if (drawn.has(`${Math.floor(s.x / COUNTRY_CELL)}:${Math.floor(s.z / COUNTRY_CELL)}`)) continue;
        push(`${s.kind}:far`, { x: s.x, y: s.y - 0.4, z: s.z, yaw: spin(s.x, s.z), scale: s.scale });
      }
    }
    for (const [key, shape] of shapes) shape.fill(lists.get(key)!);
  };
  const rockPlaced = (r: CountryRock): Placed => ({
    x: r.x, y: r.y - 0.25 * r.scale, z: r.z, yaw: r.yaw, scale: r.scale, sy: r.tall ? 1.5 : 0.55,
    color: ROCK_TINT[r.land] ?? ROCK_TINT.WILD!,
  });

  return {
    group,
    posts: () => [...near.values()].flatMap(c => c.built?.posts ?? []),
    update(x, z) {
      const ix = Math.floor(x / COUNTRY_CELL), iz = Math.floor(z / COUNTRY_CELL);
      const mx = Math.floor(x / COUNTRY_FAR_CELL), mz = Math.floor(z / COUNTRY_FAR_CELL);
      if (ix !== cx || iz !== cz || mx !== fx || mz !== fz) { cx = ix; cz = iz; fx = mx; fz = mz; plan(); }
      ask();
      // Solids and buildings follow the rings; at most one cell of buildings a frame, nearest first.
      let toBuild: NearCell | null = null, best = Infinity;
      for (const [key, cell] of near) {
        if (!cell.data) continue;
        const ring = ringOf(key);
        if (ring <= BRUSH && !cell.colliders) addSolids(cell);
        else if (ring > BRUSH + 1 && cell.colliders) dropSolids(cell);
        if (ring <= BUILT && !cell.built && (cell.data.hamlets.length || cell.data.waystones.length || cell.data.isleSites.length || cell.data.fields.length || cell.data.landings.length || cell.data.wayside.length || cell.data.ruins.length || cell.data.towers.length || cell.data.cliffHouses.length || cell.data.bloomeries.length || cell.data.herbGardens.length || cell.data.quarries.length || cell.data.mills.length || cell.data.flocks.length || cell.data.weirs.length || cell.data.leaps.length || cell.data.terraces.length || cell.data.clamps.length || cell.data.refuges.length || cell.data.drillYards.length || cell.data.harps.length || cell.data.bleachGreens.length || cell.data.ochreWorks.length || cell.data.springs.length || cell.data.seeps.length || cell.data.bellStairs.length || cell.data.brickyards.length || cell.data.reeds.length || cell.data.cairns.length) && ring < best) { best = ring; toBuild = cell; }
        else if (ring > BUILT + 1 && cell.built) unbuild(cell);
      }
      if (toBuild) build(toBuild);
      const now = performance.now();
      if (dirty && now - lastFill > REFILL_MS) { dirty = false; lastFill = now; refill(); }
    },
    dispose() {
      worker?.terminate();
      for (const cell of near.values()) { dropSolids(cell); unbuild(cell); }
      near.clear();
      for (const shape of shapes.values()) shape.dispose();
      for (const m of owned) { (m as MeshStandardMaterial).map?.dispose(); m.dispose(); }
      group.removeFromParent();
    },
  };
}
