/**
 * Measures the two ways robbers could find their way round Sindr on the game server, on the server's own solid world:
 *   - today's walk map (client/src/life/walk-map.ts): 1.5 m cells spread out from the street, joined where a body fits;
 *   - Recast (npm recast-navigation): a navigation mesh, a set of flat floor shapes built from the world's triangles.
 *
 * Both are given the same start and end points: 200 in town, 200 on open land. For each it reports how long it takes to
 * build, how many routes it finds, how many of those the robbers' body can walk, and the time per route. "Clear" means
 * the route, walked in 0.5 m steps by the open-zone character controller's body (0.25 m step, 40 degree slope, drops up
 * to 1.2 m), never has three stacked balls of radius 0.35 m, from just above a step to head height, touch anything.
 *
 * Run from the repo root (Recast is not a dependency of the game; install it for the run only):
 *   node server/scripts/bundle-world-shape.mjs
 *   npm i --no-save recast-navigation@0.44.0
 *   npx tsx server/scripts/walk-map-vs-recast.ts [routes=200]
 *
 * Set WHY=1 to print why each route failed; CELLS=0.15 and AREA=town to run one cell size or one area.
 *
 * Result and choice: see docs/walk-map-choice.md.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { ShapeStream, sindrShapeSources, SINDR_FRAME } from '../src/generated/world-shape.js';
import { CombatSpace } from '../../client/src/attacks/space.js';
import { WalkMap, type WalkBounds, type WaterQuery } from '../../client/src/life/walk-map.js';
import { SINDR_WALK } from '../../client/src/life/town-manager.js';
import { nationalWater } from '../../client/src/world/landscape.js';

const ROUTES = Number(process.argv[2] ?? 200);
/** The walk map's own body and steps (walk-map.ts). */
const BODY_RADIUS = 0.35, BODY_HEIGHT = 1.0, CELL = 1.5;
const STEP_UP = Math.tan(40 * Math.PI / 180) * CELL, DROP = 1.2;

interface Area { name: string; seeds: Vector3[]; bounds: WalkBounds; water: WaterQuery | null }
const TOWN: Area = { name: 'town', seeds: [...SINDR_WALK.seeds], bounds: SINDR_WALK.bounds, water: SINDR_WALK.water };
/** Open land west of the town walls: fields, slopes, trees, no buildings to speak of. */
const OPEN: Area = { name: 'open land', seeds: [new Vector3(-150, 0, -60)], bounds: { x0: -280, x1: -20, z0: -200, z1: 60 }, water: null };

// A small fixed-seed random, so every run picks the same routes.
let seed = 12345;
const random = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

// ---------- the server's world ----------
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const shapes = new ShapeStream(world, { frame: SINDR_FRAME });
let t = performance.now();
for (const source of sindrShapeSources()) shapes.addSource(source);
const sourcesMs = performance.now() - t;

function solidOver(b: WalkBounds): number {
  const points: { x: number; z: number }[] = [];
  for (let x = b.x0; x <= b.x1 + 64; x += 64) for (let z = b.z0; z <= b.z1 + 64; z += 64) points.push({ x, z });
  t = performance.now();
  shapes.update(points);
  shapes.settle();
  world.step();
  return performance.now() - t;
}
const space = new CombatSpace(world);

// ---------- the world as triangles, for Recast ----------
function triangles(b: WalkBounds, margin = 8) {
  const pos: number[] = [], idx: number[] = [];
  const x0 = b.x0 - margin, x1 = b.x1 + margin, z0 = b.z0 - margin, z1 = b.z1 + margin;
  const v = new Vector3();
  const add = (x: number, y: number, z: number): number => { pos.push(x, y, z); return pos.length / 3 - 1; };
  /** Recast walks on triangles whose face points up: (a, b, c) turning clockwise seen from above. */
  const tri = (a: number, b2: number, c: number) => idx.push(a, b2, c);
  world.forEachCollider(col => {
    const shape = col.shape;
    const p = col.translation(), q = col.rotation();
    const place = (x: number, y: number, z: number): number => {
      v.set(x, y, z).applyQuaternion({ x: q.x, y: q.y, z: q.z, w: q.w } as never).add(p as Vector3);
      return add(v.x, v.y, v.z);
    };
    switch (shape.type) {
      case RAPIER.ShapeType.HeightField: {
        const h = shape as RAPIER.Heightfield;
        const { nrows, ncols, heights, scale } = h;
        const start = pos.length / 3;
        for (let j = 0; j <= ncols; j++) for (let i = 0; i <= nrows; i++) {
          const x = p.x - scale.x / 2 + (j * scale.x) / ncols, z = p.z - scale.z / 2 + (i * scale.z) / nrows;
          add(x, p.y + heights[i + j * (nrows + 1)]! * scale.y, z);
        }
        const at = (i: number, j: number) => start + i + j * (nrows + 1);
        for (let j = 0; j < ncols; j++) for (let i = 0; i < nrows; i++) {
          const x = p.x - scale.x / 2 + (j * scale.x) / ncols, z = p.z - scale.z / 2 + (i * scale.z) / nrows;
          if (x > x1 || x + scale.x / ncols < x0 || z > z1 || z + scale.z / nrows < z0) continue;
          // Quad (i,j) (i+1,j) (i+1,j+1) (i,j+1): +i is +z, +j is +x.
          tri(at(i, j), at(i + 1, j), at(i + 1, j + 1));
          tri(at(i, j), at(i + 1, j + 1), at(i, j + 1));
        }
        break;
      }
      case RAPIER.ShapeType.Cuboid: {
        const { x: hx, y: hy, z: hz } = (shape as RAPIER.Cuboid).halfExtents;
        const c: number[] = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) c.push(place(sx * hx, sy * hy, sz * hz));
        // corner index = (sx>0)*4 + (sy>0)*2 + (sz>0)
        const faces = [[2, 3, 7, 6], [0, 4, 5, 1], [4, 6, 7, 5], [0, 1, 3, 2], [1, 5, 7, 3], [0, 2, 6, 4]];
        for (const [a, b2, c2, d] of faces) { tri(c[a!]!, c[b2!]!, c[c2!]!); tri(c[a!]!, c[c2!]!, c[d!]!); }
        break;
      }
      case RAPIER.ShapeType.Cylinder: {
        const { halfHeight, radius } = shape as RAPIER.Cylinder;
        const n = 12, top: number[] = [], bottom: number[] = [];
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          top.push(place(Math.cos(a) * radius, halfHeight, Math.sin(a) * radius));
          bottom.push(place(Math.cos(a) * radius, -halfHeight, Math.sin(a) * radius));
        }
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n;
          tri(bottom[k]!, top[k]!, top[k2]!); tri(bottom[k]!, top[k2]!, bottom[k2]!);
          tri(bottom[k]!, top[k2]!, top[k]!); tri(bottom[k]!, bottom[k2]!, top[k2]!);
        }
        for (let k = 1; k < n - 1; k++) { tri(top[0]!, top[k + 1]!, top[k]!); tri(top[0]!, top[k]!, top[k + 1]!); }
        break;
      }
      case RAPIER.ShapeType.TriMesh: {
        const m = shape as RAPIER.TriMesh;
        const map: number[] = [];
        for (let k = 0; k < m.vertices.length; k += 3) map.push(place(m.vertices[k]!, m.vertices[k + 1]!, m.vertices[k + 2]!));
        // Shells are drawn with either facing; give both, and the one that faces up is walked.
        for (let k = 0; k < m.indices.length; k += 3) {
          const a = map[m.indices[k]!]!, b2 = map[m.indices[k + 1]!]!, c = map[m.indices[k + 2]!]!;
          tri(a, b2, c); tri(a, c, b2);
        }
        break;
      }
      default:
        console.warn(`shape type ${shape.type} left out of the triangles`);
    }
  });
  // Keep only triangles over the area; Recast is told the area's box, so nothing outside is built.
  const kept: number[] = [];
  let y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < idx.length; k += 3) {
    const xs = [0, 1, 2].map(n => pos[idx[k + n]! * 3]!), zs = [0, 1, 2].map(n => pos[idx[k + n]! * 3 + 2]!);
    if (Math.max(...xs) < x0 || Math.min(...xs) > x1 || Math.max(...zs) < z0 || Math.min(...zs) > z1) continue;
    kept.push(idx[k]!, idx[k + 1]!, idx[k + 2]!);
    for (let n = 0; n < 3; n++) { const y = pos[idx[k + n]! * 3 + 1]!; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(kept), count: kept.length / 3,
    bounds: [[x0, y0 - 1, z0], [x1, y1 + 1, z1]] as [[number, number, number], [number, number, number]] };
}

// ---------- the clear-of-walls check ----------
/**
 * The real body robbers will walk with: the character controller in open zones (client/src/controller.ts,
 * balance.world.walk) climbs a step of 0.25 m and a slope of 40 degrees and stays on the ground over a 0.5 m drop.
 */
const AUTOSTEP = 0.25, MAX_SLOPE = 40, SNAP = 0.5;
/** Step up the body can make over one 0.5 m stretch: a 0.25 m step, or the rise of a 40 degree slope. */
const RISE = Math.max(AUTOSTEP, Math.tan(MAX_SLOPE * Math.PI / 180) * 0.5) + 0.05;
/** Three balls of radius 0.35 m stacked over the floor cover the body from just over a step to the top of the head. */
const BALLS = [AUTOSTEP + BODY_RADIUS + 0.02, BODY_HEIGHT, 1.8 - BODY_RADIUS];
const pa = new Vector3(), pb = new Vector3();
let why = '';
/**
 * True when a body walks the route: legs walked in 0.5 m stretches over the floor found under each point; no stretch
 * climbs more than the body can, drops further than it stays on its feet for, or has the body touch anything solid.
 */
function clearRoute(from: Vector3, route: readonly Vector3[]): boolean {
  let prev = from.clone();
  let prevFloor = space.floor(prev.x, prev.y + 0.5, prev.z, 2) ?? prev.y;
  for (const to of route) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - prev.x, to.z - prev.z) / 0.5));
    for (let n = 1; n <= steps; n++) {
      const f = n / steps;
      const x = prev.x + (to.x - prev.x) * f, y = prev.y + (to.y - prev.y) * f, z = prev.z + (to.z - prev.z) * f;
      const floor = space.floor(x, Math.max(y, prevFloor) + RISE + 0.5, z, RISE + 0.5 + SNAP + 3);
      if (floor === null) { why = `no floor at ${x.toFixed(1)},${z.toFixed(1)}`; return false; }
      if (floor - prevFloor > RISE) { why = `climb ${prevFloor.toFixed(2)}->${floor.toFixed(2)} at ${x.toFixed(1)},${z.toFixed(1)}`; return false; }
      if (prevFloor - floor > Math.max(SNAP, DROP)) { why = `drop ${prevFloor.toFixed(2)}->${floor.toFixed(2)} at ${x.toFixed(1)},${z.toFixed(1)}`; return false; }
      const lastX = prev.x + (to.x - prev.x) * ((n - 1) / steps), lastZ = prev.z + (to.z - prev.z) * ((n - 1) / steps);
      // The body moves level over the higher floor, so the step it climbs or drops is not counted as a wall.
      const base = Math.max(prevFloor, floor);
      for (const h of BALLS) {
        if (space.clear(pa.set(lastX, base + h, lastZ), pb.set(x, base + h, z), BODY_RADIUS)) continue;
        why = `touch at ${x.toFixed(1)},${z.toFixed(1)} ${h.toFixed(2)} m up, floor ${prevFloor.toFixed(2)}->${floor.toFixed(2)}`;
        return false;
      }
      prevFloor = floor;
    }
    prev = to;
  }
  return true;
}

interface Row { method: string; area: string; buildMs: number; found: number; clear: number; msPerRoute: number; note: string }
const rows: Row[] = [];
const close = (a: Vector3, b: Vector3, d = 1.2) => Math.hypot(a.x - b.x, a.z - b.z) <= d && Math.abs(a.y - b.y) < 2;

let recast: typeof import('recast-navigation') | null = null;
let generators: typeof import('recast-navigation/generators') | null = null;
try {
  recast = await import('recast-navigation');
  generators = await import('recast-navigation/generators');
  await recast.init();
} catch { console.warn('recast-navigation not installed: measuring the walk map only'); }

for (const area of [TOWN, OPEN].filter(a => !process.env.AREA || a.name === process.env.AREA)) {
  const solidMs = solidOver(area.bounds);
  console.log(`\n== ${area.name}: solids built in ${solidMs.toFixed(0)} ms (sources ${sourcesMs.toFixed(0)} ms, once)`);

  // Today's walk map.
  t = performance.now();
  const map = WalkMap.now(space, area.seeds, area.bounds, area.water);
  const mapMs = performance.now() - t;
  console.log(`walk map: ${map.size} cells in ${mapMs.toFixed(0)} ms`);

  // Routes: pairs of spots where people stand (walk-map cell centres, where a body fits), at least 25 m apart.
  const pairs: [Vector3, Vector3][] = [];
  while (pairs.length < ROUTES) {
    const pick = () => {
      const i = Math.floor(random() * map.size);
      return new Vector3(map.x[i]!, map.y[i]!, map.z[i]!);
    };
    const a = pick(), b = pick();
    if (Math.hypot(a.x - b.x, a.z - b.z) >= 25) pairs.push([a, b]);
  }

  {
    let found = 0, clear = 0;
    t = performance.now();
    const routes = pairs.map(([a, b]) => map.route(a, b));
    const ms = (performance.now() - t) / pairs.length;
    routes.forEach((r, k) => { if (r.length && close(r[r.length - 1]!, pairs[k]![1])) { found++; if (clearRoute(pairs[k]![0], r)) clear++; else if (process.env.WHY) console.log('walk map', why); } });
    rows.push({ method: 'walk map', area: area.name, buildMs: mapMs, found, clear, msPerRoute: ms, note: `${map.size} cells` });
  }

  if (!recast || !generators) continue;
  t = performance.now();
  const mesh = triangles(area.bounds);
  const triMs = performance.now() - t;
  console.log(`triangles: ${mesh.count} in ${triMs.toFixed(0)} ms`);

  for (const cs of (process.env.CELLS ?? "0.1,0.15,0.25").split(",").map(Number)) {
    const ch = 0.05;
    const config = {
      cs, ch,
      walkableSlopeAngle: MAX_SLOPE,
      walkableRadius: Math.ceil(BODY_RADIUS / cs),
      walkableClimb: Math.floor(AUTOSTEP / ch),
      walkableHeight: Math.ceil(1.8 / ch),
      tileSize: Math.round(32 / cs),
      maxEdgeLen: Math.round(12 / cs),
      maxSimplificationError: 1.1,
      minRegionArea: 8,
      mergeRegionArea: 20,
      maxVertsPerPoly: 6,
      detailSampleDist: 2,
      detailSampleMaxError: 0.1,
      bounds: mesh.bounds,
    };
    t = performance.now();
    const built = generators.generateTiledNavMesh(mesh.positions, mesh.indices, config);
    const buildMs = performance.now() - t + triMs;
    if (!built.success) { rows.push({ method: `Recast ${cs} m`, area: area.name, buildMs, found: 0, clear: 0, msPerRoute: 0, note: `build failed: ${built.error}` }); continue; }
    const query = new recast.NavMeshQuery(built.navMesh);
    const half = { x: 1, y: 2, z: 1 };
    let found = 0, clear = 0, partial = 0, noStart = 0;
    const out: (Vector3[] | null)[] = [];
    t = performance.now();
    for (const [a, b] of pairs) {
      const r = query.computePath(a, b, { halfExtents: half, maxPathPolys: 4096, maxStraightPathPoints: 2048 });
      out.push(r.success ? r.path.map((p: { x: number; y: number; z: number }) => new Vector3(p.x, p.y, p.z)) : null);
      if (!r.success) { if (r.error?.name?.includes('start') || r.error?.name?.includes('Start')) noStart++; }
    }
    const ms = (performance.now() - t) / pairs.length;
    out.forEach((r, k) => {
      if (!r || !r.length) return;
      if (!close(r[r.length - 1]!, pairs[k]![1])) {
        partial++;
        if (process.env.WHY) { const e = r[r.length - 1]!, [a, b] = pairs[k]!; console.log(`recast ${cs} short: ${a.x.toFixed(0)},${a.y.toFixed(1)},${a.z.toFixed(0)} -> ${b.x.toFixed(0)},${b.y.toFixed(1)},${b.z.toFixed(0)} stopped ${e.x.toFixed(1)},${e.y.toFixed(1)},${e.z.toFixed(1)}`); }
        return;
      }
      found++;
      if (clearRoute(pairs[k]![0], r)) clear++; else if (process.env.WHY) console.log(`recast ${cs}`, why);
    });
    rows.push({ method: `Recast ${cs} m`, area: area.name, buildMs, found, clear, msPerRoute: ms,
      note: `${mesh.count} triangles; ${partial} stopped short, ${pairs.length - found - partial} no route${noStart ? ` (${noStart} no start)` : ''}` });
    query.destroy(); built.navMesh.destroy();
  }
}

console.log('\nmethod          | area      | build ms | routes found | clear of walls | ms per route | note');
for (const r of rows) {
  console.log(`${r.method.padEnd(15)} | ${r.area.padEnd(9)} | ${r.buildMs.toFixed(0).padStart(8)} | ${`${r.found}/${ROUTES}`.padStart(12)} | ${`${r.clear}/${ROUTES}`.padStart(14)} | ${r.msPerRoute.toFixed(2).padStart(12)} | ${r.note}`);
}
shapes.dispose(); world.free();
