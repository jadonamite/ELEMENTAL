import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material, type Scene } from 'three';
import { CANAL_Y, CITY_Y } from '../../../shared/src/world/atlas/ground.js';
import { housesIn, type CityHouse } from '../../../shared/src/world/atlas/city-plan.js';
import { cityPropsIn, QUAY_TOP, QUAY_WATER, type CityProp } from '../../../shared/src/world/atlas/city-props.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';
import { WorldBuilder, type Bucket, type Collider, type Shell, type Post } from './builder.js';
import { buildChromara } from './chromara-city.js';
import { stall, townHouse, well } from './style-kit.js';
import { lampPost, parkedCart } from './street.js';
import { createPlants } from './trees.js';
import { bench, firewood, planter, washingLine } from './walls.js';
import { createCityWall } from './wilds-wall.js';
import { cellSource } from './shape/sources.js';
import type { ShapeStream } from './shape/stream.js';

/**
 * Chromara round the walker in the open world: its houses in full near at hand, as plain blocks and roofs out to the
 * haze, its outer wall and gates, and the Edict Quarter itself raised on the city rock when the walker comes near it.
 */

const NEAR_CELL = 128;
const NEAR_REACH = 2;
const MID_CELL = 512;
const MID_REACH = 3;
const MAX_MID = 44000;
const MAX_MID_LOW = 24000;
const MAX_TREES = 16000;
/** How far the Quarter's own paving stands above the open world's ground at its feet. */
const QUARTER_RAISE = 0.04;

export interface CityStream {
  group: Group;
  /** Households and keepers in the houses built near the walker, for the street life. */
  posts(): readonly Post[];
  update(x: number, z: number): void;
  dispose(): void;
}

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

/** A gable roof prism one metre each way, ridge along local x, from y 0 to 1. */
function roofGeometry(): BufferGeometry {
  const p = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, 0, -0.5, 1, 0, -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 1, 0, -0.5, 1, 0,
    -0.5, 0, -0.5, -0.5, 1, 0, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 1, 0];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setIndex([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 8, 10, 9, 11, 13, 12]);
  g.computeVertexNormals();
  return g;
}

/** Multiplies the plaster's own colour: grey stone for commoners, pale plaster for the rich. */
const WALL_TINT: Record<CityHouse['rank'], number> = { common: 0xa8a4a0, merchant: 0xf0e8dc, guild: 0xf0e8dc, noble: 0xffffff };

/**
 * Options for a scene that is not the open world: `lift` is added to every height (Chromara's own scene stands its
 * streets at 0, the open world at CITY_Y), and `quarter: false` leaves out the Edict Quarter and the outer wall, which
 * that scene builds or never reaches.
 */
/** One of the wards' props, built in full at its foot on the city's ground. */
export function cityProp(b: WorldBuilder, p: CityProp): void {
  const rand = rng(p.seed), y = CITY_Y;
  switch (p.kind) {
    case 'tree': b.plant(p.tree ?? 'maple', p.x, p.z, p.scale ?? 1, y, p.yaw); break;
    case 'lamp': lampPost(b, p.x, p.z, y + (p.lift ?? 0), p.yaw); break;
    case 'well': well(b, p.x, p.z, y); break;
    case 'bench': bench(b, p.x, y, p.z, p.yaw); break;
    case 'planter': planter(b, p.x, y, p.z, 0.55 + rand() * 0.25, rand); break;
    case 'stall': stall(b, p.x, p.z, y, p.yaw, rand); break;
    case 'washing': washingLine(b, p.x, y, p.z, p.yaw, rand); break;
    case 'firewood': firewood(b, p.x, y, p.z, p.yaw, rand); break;
    case 'cart': parkedCart(b, p.x, p.z, y, p.yaw, rand); break;
    case 'shed': {
      const w = p.w ?? 4, d = p.d ?? 3;
      b.at(p.x, p.z, p.yaw, y);
      b.box('raw_timber', 0, 1.1, 0, w, 2.2, d);
      b.box('charred_timber_beams', 0, 0.95, d / 2 + 0.01, 1, 1.9, 0.04);
      b.box('roof_tile_charcoal', 0, 2.35, 0, w + 0.6, 0.18, d + 0.7, { x: 0.12 });
      b.ao([-w / 2 - 0.4, 0.01, -d / 2 - 0.4], [w / 2 + 0.4, 0.01, -d / 2 - 0.4], [0, 0, d + 0.8], 0.4);
      b.solid(0, 1.1, 0, w, 2.2, d);
      b.at(0, 0, 0);
      break;
    }
    case 'quay': {
      // Local +z looks out over the water; the bank line is z = 0. The paving covers the ground's fall to the water,
      // the face drops below the water line, the parapet stands at the edge.
      const w = p.w ?? 6, out = QUAY_WATER, top = QUAY_TOP, drop = CITY_Y - CANAL_Y + 1.5;
      b.at(p.x, p.z, p.yaw, y);
      b.box('worn_flagstones', 0, top / 2, (out - 1 - 4) / 2, w, top, out - 1 + 4);
      b.box('ashlar_stone_blocks', 0, top - drop / 2, out - 0.5, w, drop, 1);
      b.box('ashlar_stone_blocks', 0, top - drop / 2 - 0.2, out - 0.04, w, 0.4, 1.1);
      b.box('pale_stone', 0, top + 0.45, out - 0.7, w, 0.7, 0.45);
      b.box('pale_stone', 0, top + 0.84, out - 0.7, w, 0.08, 0.6);
      b.solid(0, top - 3, (out - 4) / 2, w, 6, out + 4);
      b.solid(0, top + 0.55, out - 0.7, w, 1.1, 0.5);
      if (rand() < 0.18) b.cylinder('blackened_rusted_iron', 0, top + 0.3, out - 1.6, 0.16, 0.2, 0.6, 10);
      b.at(0, 0, 0);
      break;
    }
    case 'boat': {
      // A canal boat tied up along the bank: a punt, or now and then a barge with its cargo under a cloth.
      boat(b, p.x, p.z, p.yaw, CANAL_Y, p.w ?? 6, rand);
      break;
    }
    case 'plot': {
      const w = p.w ?? 12, d = p.d ?? 9;
      b.at(p.x, p.z, p.yaw, y);
      // A low timber kerb round tilled rows, a crop along each ridge.
      for (const side of [-1, 1]) {
        b.box('raw_timber', side * w / 2, 0.12, 0, 0.18, 0.24, d);
        b.box('raw_timber', 0, 0.12, side * d / 2, w, 0.24, 0.18);
      }
      const crop = rand() < 0.5 ? 'fern' : 'weed';
      for (let rz = -d / 2 + 1; rz <= d / 2 - 1; rz += 1.5) {
        b.box('dirt_verge', 0, 0.06, rz, w - 0.8, 0.12, 0.6);
        for (let rx = -w / 2 + 1; rx <= w / 2 - 1; rx += 2 + rand()) if (rand() < 0.7) b.plant(crop, rx, rz, 0.7 + rand() * 0.5, 0.1, rand() * 6);
      }
      b.at(0, 0, 0);
      break;
    }
  }
}

/**
 * A working boat afloat at `water` (or drawn up on the shore at the ground's height): a punt, or past 8 m a barge
 * with its cargo under a cloth; a sea boat (`sail`) has a mast with its sail furled on the yard.
 */
export function boat(b: WorldBuilder, x: number, z: number, yaw: number, water: number, L: number, rand: () => number, sail = false): void {
  const W = L > 8 ? 3 : 1.7;
  b.at(x, z, yaw, water);
  b.box('raw_timber', 0, -0.15, 0, W - 0.3, 0.2, L - 1);
  for (const side of [-1, 1]) b.box('charred_timber_beams', side * (W / 2 - 0.08), 0.15, 0, 0.12, 0.7, L - 0.8);
  for (const end of [-1, 1]) {
    b.box('charred_timber_beams', 0, 0.2, end * (L / 2 - 0.3), W - 0.6, 0.6, 0.12, { y: 0 });
    b.box('raw_timber', 0, 0.12, end * (L / 2 - 0.9), W - 0.4, 0.06, 1.2);
  }
  for (let k = -L / 2 + 1.5; k < L / 2 - 1; k += 1.6) b.box('raw_timber', 0, 0.3, k, W - 0.3, 0.06, 0.25);
  if (sail) {
    b.cylinder('charred_timber_beams', 0, 2.6, L * 0.12, 0.07, 0.1, 5.4, 6);
    b.box('charred_timber_beams', 0, 4.9, L * 0.12, 0.08, 0.08, 3.4, { x: 0.12 });
    b.box('lime_plaster', 0, 4.72, L * 0.12, 0.34, 0.34, 3.1, { x: 0.12 });
    b.box('indigo_cloth', 0, 0.5, -L * 0.25, W - 0.6, 0.35, 1.4);
  } else if (L > 8) {
    for (let k = -2; k <= 2; k++) b.box('raw_timber', (rand() - 0.5) * 0.6, 0.65, k * 1.5, 1.1, 0.8, 1.1);
    b.box('indigo_cloth', 0, 1.15, 0, W - 0.5, 0.05, 7.6, { z: 0.02 });
  } else if (rand() < 0.6) b.box('charred_timber_beams', 0.3, 0.45, 0, 0.06, 0.06, L + 1.2, { x: 0.08 });
  b.ao([-W / 2 - 0.3, 0.02, -L / 2], [W / 2 + 0.3, 0.02, -L / 2], [0, 0, L], 0.3);
  b.at(0, 0, 0);
}

/** `shapes` takes the outer wall's solids (the wall is built with the quarter). */
export interface CityStreamOptions { lift?: number; quarter?: boolean; shapes?: ShapeStream }

export function createCityStream(scene: Scene, world: RAPIER.World, material: (bucket: Bucket) => Material, low: boolean,
  options: CityStreamOptions = {}): CityStream {
  const lift = options.lift ?? 0, withQuarter = options.quarter ?? true;
  const group = new Group();
  group.position.y = lift;
  group.name = 'chromara-wards';
  scene.add(group);

  // --- The houses near at hand, in full --------------------------------------------------------------------------------
  const near = new Map<string, { group: Group; colliders: RAPIER.Collider[]; posts: Post[] }>();
  const solid = (c: Collider): RAPIER.Collider => world.createCollider(RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y + lift, c.z)
    .setRotation(c.q ?? { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }));
  const shells = (list: readonly Shell[]): RAPIER.Collider[] => list.map(s => world.createCollider(RAPIER.ColliderDesc.trimesh(s.vertices, s.indices)
    .setTranslation(0, lift, 0)));
  const buildNear = (ix: number, iz: number): void => {
    const key = `${ix}:${iz}`;
    const houses = housesIn(ix * NEAR_CELL, iz * NEAR_CELL, (ix + 1) * NEAR_CELL, (iz + 1) * NEAR_CELL);
    const b = new WorldBuilder({ low });
    for (const h of houses) {
      const rand = rng(h.seed);
      townHouse(b, { x: h.x, z: h.z, y: CITY_Y, yaw: h.yaw, w: h.w, d: h.d, floors: h.floors, rank: h.rank,
        shop: h.ward >= 2 && rand() < 0.22, lantern: rand() < 0.4, balcony: h.floors === 2 && rand() < 0.3, weeds: h.ward === 3 && rand() < 0.5 }, rand);
    }
    for (const p of cityPropsIn(ix * NEAR_CELL, iz * NEAR_CELL, (ix + 1) * NEAR_CELL, (iz + 1) * NEAR_CELL)) cityProp(b, p);
    const built = b.build(material);
    if (b.plants.length) built.add(createPlants(b.plants, material('charred_timber_beams'), low));
    group.add(built);
    near.set(key, { group: built, colliders: [...b.colliders.map(solid), ...shells(b.shells)], posts: [...b.posts] });
  };
  const dropNear = (key: string): void => {
    const cell = near.get(key);
    if (!cell) return;
    cell.group.removeFromParent();
    cell.group.traverse(o => { const m = o as Mesh; m.geometry?.dispose(); });
    for (const c of cell.colliders) world.removeCollider(c, false);
    near.delete(key);
  };

  // --- The houses further off, as blocks and roofs ----------------------------------------------------------------------
  const maxMid = low ? MAX_MID_LOW : MAX_MID, maxTrees = low ? MAX_TREES / 3 : MAX_TREES;
  const blocks = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), material('ash_plaster'), maxMid);
  const roofs = new InstancedMesh(roofGeometry(), material('roof_tile_charcoal'), maxMid);
  // Trees further off: a trunk and a rounded crown each, tinted a little apart.
  const crowns = new InstancedMesh(new IcosahedronGeometry(1, 1).scale(1, 0.8, 1), material('moss'), maxTrees);
  const trunks = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), material('charred_timber_beams'), maxTrees);
  for (const m of [blocks, roofs, crowns, trunks]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; group.add(m); }
  const midCache = new Map<string, { houses: CityHouse[]; trees: CityProp[] }>();
  const midOf = (mx: number, mz: number): { houses: CityHouse[]; trees: CityProp[] } => {
    const key = `${mx}:${mz}`;
    let cell = midCache.get(key);
    if (!cell) {
      // Cells off the city are empty; a city cell's houses and trees are worked out once.
      const cx = (mx + 0.5) * MID_CELL, cz = (mz + 0.5) * MID_CELL;
      const off = Math.hypot(cx, cz) - MID_CELL > CHROMARA_CITY.radius;
      const x0 = mx * MID_CELL, z0 = mz * MID_CELL, x1 = x0 + MID_CELL, z1 = z0 + MID_CELL;
      // The low setting leaves out the houses inside the blocks, which the street rows hide from below.
      cell = off ? { houses: [], trees: [] } : {
        houses: housesIn(x0, z0, x1, z1).filter(h => !low || !h.inner),
        trees: cityPropsIn(x0, z0, x1, z1).filter(p => p.kind === 'tree'),
      };
      midCache.set(key, cell);
      if (midCache.size > 120) midCache.delete(midCache.keys().next().value!);
    }
    return cell;
  };
  const m4 = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scale = new Vector3(), tint = new Color();
  const fillMid = (mx: number, mz: number, hole: { x0: number; z0: number; x1: number; z1: number }): void => {
    let n = 0, t = 0;
    // Nearest cells first, so if the cap is reached it is the far edge that goes.
    const order: Array<[number, number]> = [];
    for (let a = -MID_REACH; a <= MID_REACH; a++) for (let b = -MID_REACH; b <= MID_REACH; b++) order.push([a, b]);
    order.sort((p, r) => Math.hypot(p[0], p[1]) - Math.hypot(r[0], r[1]));
    for (const [a, b] of order) {
      const cell = midOf(mx + a, mz + b);
      for (const p of cell.trees) {
        if (t >= maxTrees) break;
        if (p.x > hole.x0 && p.x < hole.x1 && p.z > hole.z0 && p.z < hole.z1) continue;
        const k = p.scale ?? 1, ginkgo = p.tree === 'ginkgo';
        q.setFromAxisAngle(up, p.yaw);
        m4.compose(pos.set(p.x, CITY_Y, p.z), q, scale.set(0.45 * k, (ginkgo ? 4.2 : 2.8) * k, 0.45 * k));
        trunks.setMatrixAt(t, m4);
        m4.compose(pos.set(p.x, CITY_Y + (ginkgo ? 7.0 : 5.0) * k, p.z), q, scale.set((ginkgo ? 3.4 : 4.2) * k, (ginkgo ? 4.0 : 2.8) * k, (ginkgo ? 3.4 : 4.2) * k));
        crowns.setMatrixAt(t, m4);
        crowns.setColorAt(t, tint.setHex(ginkgo ? 0x9db070 : 0x7f9a5c).multiplyScalar(0.9 + (p.seed % 100) / 500));
        t++;
      }
      for (const h of cell.houses) {
        if (h.x > hole.x0 && h.x < hole.x1 && h.z > hole.z0 && h.z < hole.z1) continue;
        if (n >= maxMid) break;
        const tall = h.floors === 2 ? 6.0 : 3.6;
        q.setFromAxisAngle(up, h.yaw);
        m4.compose(pos.set(h.x, CITY_Y, h.z), q, scale.set(h.w, tall, h.d));
        blocks.setMatrixAt(n, m4); blocks.setColorAt(n, tint.setHex(WALL_TINT[h.rank]));
        // The ridge runs along the frontage; the roof overhangs a little.
        m4.compose(pos.set(h.x, CITY_Y + tall, h.z), q, scale.set(h.w + 0.6, 2.2, h.d + 0.8));
        roofs.setMatrixAt(n, m4);
        n++;
      }
    }
    blocks.count = roofs.count = n;
    crowns.count = trunks.count = t;
    for (const m of [blocks, roofs, crowns, trunks]) m.instanceMatrix.needsUpdate = true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  };

  // --- The outer wall and its gates -------------------------------------------------------------------------------------
  const wall = withQuarter ? createCityWall(material('ashlar_stone_blocks'), material('roof_tile_red')) : null;
  if (wall) { group.add(wall.group); options.shapes?.addSource(cellSource('city-wall', { x: 0, z: 0 }, wall.solids)); }

  // --- The Edict Quarter, raised on the rock when the walker comes near ----------------------------------------------
  let quarter: { group: Group; colliders: RAPIER.Collider[] } | null = null;
  const raiseQuarter = (): void => {
    const b = new WorldBuilder({ low });
    buildChromara(b);
    const g = b.build(material);
    // A few centimetres proud of the open ground under it, so the two pavings never flicker through each other.
    g.position.y = CITY_Y + QUARTER_RAISE;
    group.add(g);
    const raise = (c: Collider): Collider => ({ ...c, y: c.y + CITY_Y + QUARTER_RAISE });
    const liftShell = (s: Shell): Shell => {
      const v = new Float32Array(s.vertices);
      for (let i = 1; i < v.length; i += 3) v[i]! += CITY_Y + QUARTER_RAISE;
      return { vertices: v, indices: s.indices };
    };
    quarter = { group: g, colliders: [...b.colliders.map(c => solid(raise(c))), ...shells(b.shells.map(liftShell))] };
  };

  let atNear = '', atMid = '';
  const queue: Array<[number, number]> = [];
  return {
    group,
    posts: () => [...near.values()].flatMap(c => c.posts),
    update(x, z) {
      const inCity = Math.hypot(x, z) < CHROMARA_CITY.radius + 2500;
      if (withQuarter && !quarter && Math.hypot(x, z) < 1800) raiseQuarter();
      const ix = Math.floor(x / NEAR_CELL), iz = Math.floor(z / NEAR_CELL), nearKey = `${ix}:${iz}`;
      if (nearKey !== atNear) {
        atNear = nearKey;
        const want = new Set<string>();
        queue.length = 0;
        if (inCity) for (let a = -NEAR_REACH; a <= NEAR_REACH; a++) for (let b = -NEAR_REACH; b <= NEAR_REACH; b++) {
          const key = `${ix + a}:${iz + b}`; want.add(key);
          if (!near.has(key)) queue.push([ix + a, iz + b]);
        }
        queue.sort((p, r) => Math.hypot(p[0] - ix, p[1] - iz) - Math.hypot(r[0] - ix, r[1] - iz));
        for (const key of [...near.keys()]) if (!want.has(key)) dropNear(key);
        const mx = Math.floor(x / MID_CELL), mz = Math.floor(z / MID_CELL);
        const hole = { x0: (ix - NEAR_REACH) * NEAR_CELL, z0: (iz - NEAR_REACH) * NEAR_CELL, x1: (ix + NEAR_REACH + 1) * NEAR_CELL, z1: (iz + NEAR_REACH + 1) * NEAR_CELL };
        if (inCity || atMid) { fillMid(mx, mz, hole); atMid = inCity ? `${mx}:${mz}` : ''; }
      }
      // One cell of full houses a frame, nearest first, so walking never stalls.
      const next = queue.shift();
      if (next) buildNear(next[0], next[1]);
    },
    dispose() {
      for (const key of [...near.keys()]) dropNear(key);
      wall?.dispose();
      if (quarter) for (const c of quarter.colliders) world.removeCollider(c, false);
      group.removeFromParent();
      group.traverse(o => { const m = o as Mesh; m.geometry?.dispose(); });
    },
  };
}
