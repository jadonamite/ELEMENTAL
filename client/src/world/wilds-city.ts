import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material, type Scene } from 'three';
import { CITY_Y } from '../../../shared/src/world/atlas/ground.js';
import { housesIn, type CityHouse } from '../../../shared/src/world/atlas/city-plan.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';
import { WorldBuilder, type Bucket, type Collider, type Shell, type Post } from './builder.js';
import { buildChromara } from './chromara-city.js';
import { townHouse } from './style-kit.js';
import { createCityWall } from './wilds-wall.js';

/**
 * Chromara round the walker in the open world: its houses in full near at hand, as plain blocks and roofs out to the
 * haze, its outer wall and gates, and the Edict Quarter itself raised on the city rock when the walker comes near it.
 */

const NEAR_CELL = 128;
const NEAR_REACH = 2;
const MID_CELL = 512;
const MID_REACH = 3;
const MAX_MID = 24000;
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
export interface CityStreamOptions { lift?: number; quarter?: boolean }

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
    const built = b.build(material);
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
  const blocks = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), material('ash_plaster'), MAX_MID);
  const roofs = new InstancedMesh(roofGeometry(), material('roof_tile_charcoal'), MAX_MID);
  for (const m of [blocks, roofs]) { m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; group.add(m); }
  const midCache = new Map<string, CityHouse[]>();
  const midOf = (mx: number, mz: number): CityHouse[] => {
    const key = `${mx}:${mz}`;
    let list = midCache.get(key);
    if (!list) {
      // Cells off the city are empty; a city cell's houses are worked out once.
      const cx = (mx + 0.5) * MID_CELL, cz = (mz + 0.5) * MID_CELL;
      list = Math.hypot(cx, cz) - MID_CELL > CHROMARA_CITY.radius ? [] : housesIn(mx * MID_CELL, mz * MID_CELL, (mx + 1) * MID_CELL, (mz + 1) * MID_CELL);
      midCache.set(key, list);
      if (midCache.size > 120) midCache.delete(midCache.keys().next().value!);
    }
    return list;
  };
  const m4 = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), pos = new Vector3(), scale = new Vector3(), tint = new Color();
  const fillMid = (mx: number, mz: number, hole: { x0: number; z0: number; x1: number; z1: number }): void => {
    let n = 0;
    for (let a = -MID_REACH; a <= MID_REACH && n < MAX_MID; a++) for (let b = -MID_REACH; b <= MID_REACH && n < MAX_MID; b++) {
      for (const h of midOf(mx + a, mz + b)) {
        if (h.x > hole.x0 && h.x < hole.x1 && h.z > hole.z0 && h.z < hole.z1) continue;
        if (n >= MAX_MID) break;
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
    blocks.instanceMatrix.needsUpdate = roofs.instanceMatrix.needsUpdate = true;
    if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
  };

  // --- The outer wall and its gates -------------------------------------------------------------------------------------
  const wall = withQuarter ? createCityWall(world, material('ashlar_stone_blocks'), material('roof_tile_red')) : null;
  if (wall) group.add(wall.group);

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
      wall?.update(x, z);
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
