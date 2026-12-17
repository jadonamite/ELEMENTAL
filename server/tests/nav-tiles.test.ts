import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '@elements/shared/fight-sim';
import { NavTiles } from '../src/net/nav-tiles.js';
import { WADE } from '../src/net/nav-build.js';
import { sindrWaterAt } from '../src/generated/world-shape.js';
import { NAV_TILE, PREBUILT, RECAST_VERSION, tileAt } from '../src/net/nav-config.js';
import { roomScene, RoomShape } from '../src/net/world-shape.js';
import { LEGACY_SINDR_ORIGIN, regionFor, toGlobal } from '@elements/shared';

/** A spot in Sindr's street (as in world-shape.test.ts): a wall 5 m south, another 35 m north. */
const SPOT = { x: 120.6, z: 0 };

const length = (from: Vec3, route: readonly Vec3[]): number => {
  let n = 0, p = from;
  for (const q of route) { n += Math.hypot(q.x - p.x, q.z - p.z); p = q; }
  return n;
};

test('the walk map is built with the Recast the server pins', () => {
  const server = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(server.dependencies['recast-navigation'], RECAST_VERSION);
});

test('a zone with no solid world has no walk map', async () => {
  assert.equal(await NavTiles.forZone('ashfield', { dir: null }), null);
});

test("online, Sindr's region room walks the same map: the same tiles, its routes moved to the region's metres", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nav-'));
  const region = regionFor(toGlobal({ x: SPOT.x, y: 0, z: SPOT.z }, LEGACY_SINDR_ORIGIN)).id;
  const place = roomScene(region)!.place;
  const sindr = await NavTiles.forZone('sindr', { dir });
  const online = await NavTiles.forZone(region, { dir });
  assert.ok(sindr && online);
  try {
    await sindr.settle([SPOT]);
    const at = { x: SPOT.x + place.x, z: SPOT.z + place.z };
    await online.settle([at]);
    assert.equal(online.stats.loaded, 9, 'the same 3x3 tiles, from the store');
    assert.equal(online.building, false, 'none built again');
    const from = { x: SPOT.x, y: 0.2, z: SPOT.z }, to = { x: SPOT.x - 15, y: 0.2, z: SPOT.z + 17.5 };
    const there = sindr.routes.route(from, to);
    const move = (p: Vec3): Vec3 => ({ x: p.x + place.x, y: p.y + place.y, z: p.z + place.z });
    const here = online.routes.route(move(from), move(to));
    assert.ok(there.length >= 3, `a route with corners (${there.length})`);
    assert.equal(here.length, there.length);
    here.forEach((p, i) => {
      const q = move(there[i]!);
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-3, `corner ${i} is the same place on the nation's ground`);
    });
  } finally { sindr.dispose(); online.dispose(); rmSync(dir, { recursive: true, force: true }); }
});

test("Keld's room walks Keld's own map: a route out of the town goes through the Harbor Gate, kept in Keld's folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nav-'));
  const nav = await NavTiles.forZone('keld', { dir });
  assert.ok(nav);
  try {
    // Inside by the east wall and outside it, north of the gate (the wall runs x 92 to 95; the gate at z 0, 9 m wide).
    const from = { x: 80, y: 0.2, z: 30 }, to = { x: 100, y: 0.2, z: 30 };
    await nav.settle([from, to]);
    const route = nav.routes.route(from, to);
    assert.ok(route.length >= 3, `a route with corners (${route.length})`);
    const end = route.at(-1)!;
    assert.ok(Math.hypot(end.x - to.x, end.z - to.z) < 1, `it reaches the player (${end.x.toFixed(1)}, ${end.z.toFixed(1)})`);
    assert.ok(length(from, route) > 2 * 20, `round by the gate, not through the wall (${length(from, route).toFixed(1)} m)`);
    let prev: Vec3 = from;
    for (const q of route) {
      // Where a leg crosses the wall's line, it does so in the gate.
      for (const x of [92, 95]) {
        if ((prev.x - x) * (q.x - x) >= 0) continue;
        const z = prev.z + (q.z - prev.z) * (x - prev.x) / (q.x - prev.x);
        assert.ok(Math.abs(z) < 4.5, `crosses the wall's line at z ${z.toFixed(2)}, in the gate`);
      }
      prev = q;
    }
    const key = readdirSync(dir)[0]!;
    assert.ok(readdirSync(join(dir, key, 'keld')).some(f => f.endsWith('.tile')), "Keld's tiles kept in a folder of their own");
    assert.equal(readdirSync(join(dir, key)).some(f => f.endsWith('.tile')), false, "none among Sindr's");
  } finally { nav.dispose(); rmSync(dir, { recursive: true, force: true }); }
});

test("robbers' routes go round Sindr's walls, built off the loop and kept on disk", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nav-'));
  const nav = await NavTiles.forZone('sindr', { dir });
  const shape = await RoomShape.forZone('sindr');
  assert.ok(nav && shape);
  try {
    await nav.settle([SPOT]);
    await shape.settle([SPOT]);
    assert.equal(nav.stats.loaded, 9, 'the 3x3 tiles round the spot');
    assert.ok(nav.has(tileAt(SPOT.x, SPOT.z)));

    const floor = (x: number, z: number): number => 30 - shape.world.castRay(new RAPIER.Ray({ x, y: 30, z }, { x: 0, y: -1, z: 0 }), 60, true)!.timeOfImpact;
    /** True when a chest-high ray from a to b hits nothing. */
    const clear = (a: Vec3, b: Vec3): boolean => {
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 1e-6) return true;
      const y = Math.max(a.y, b.y) + 1.2;
      return shape.world.castRay(new RAPIER.Ray({ x: a.x, y, z: a.z }, { x: (b.x - a.x) / d, y: 0, z: (b.z - a.z) / d }), d, true) === null;
    };
    const from = { x: SPOT.x, y: floor(SPOT.x, SPOT.z), z: SPOT.z };
    // Behind the building north-west of the spot: a wall stands across the straight line.
    const to = { x: SPOT.x - 15, y: floor(SPOT.x - 15, SPOT.z + 17.5), z: SPOT.z + 17.5 };
    assert.equal(clear(from, to), false, 'a wall stands between them');
    const route = nav.routes.route(from, to);
    assert.ok(route.length >= 3, `a route with corners (${route.length})`);
    const end = route.at(-1)!;
    assert.ok(Math.hypot(end.x - to.x, end.z - to.z) < 0.5, 'it reaches the far side');
    assert.ok(length(from, route) > Math.hypot(to.x - from.x, to.z - from.z) * 1.2, 'it goes round, not through');
    let prev: Vec3 = from;
    for (const corner of route) { assert.ok(clear(prev, corner), `leg to ${corner.x.toFixed(1)},${corner.z.toFixed(1)} is clear`); prev = corner; }

    // Every tile was saved; a second walk map loads them from disk, without building anything.
    assert.equal(readdirSync(nav.dir!).filter(f => f.endsWith('.tile')).length, 9);
    const again = await NavTiles.forZone('sindr', { dir });
    assert.ok(again);
    try {
      const t = performance.now();
      await again.settle([SPOT]);
      assert.equal(again.stats.loaded, 9);
      assert.equal(again.building, false, 'no tile was built');
      assert.ok(performance.now() - t < 2000, 'loaded quickly');
      assert.deepEqual(again.routes.route(from, to), route);
    } finally { again.dispose(); }

    // A wall raised across the open street east of the spot: the tiles under it are built again, and routes go round.
    const east = { x: SPOT.x + 20, y: floor(SPOT.x + 20, SPOT.z), z: SPOT.z };
    assert.ok(Math.abs(length(from, nav.routes.route(from, east)) - 20) < 0.5, 'straight along the street before');
    const wall = { x: SPOT.x + 10, y: from.y + 1.5, z: SPOT.z, hx: 0.4, hy: 1.5, hz: 3, q: { x: 0, y: 0, z: 0, w: 1 } };
    nav.invalidate({ x0: wall.x - 1, z0: wall.z - 4, x1: wall.x + 1, z1: wall.z + 4 },
      [{ id: 'wall', solids: { boxes: [wall], shells: [], fields: [], cylinders: [] } }]);
    await nav.settle([SPOT]);
    const round = nav.routes.route(from, east);
    const crosses = round.some((q, k) => {
      const p = k ? round[k - 1]! : from;
      if ((p.x - wall.x) * (q.x - wall.x) > 0) return false;
      const z = p.z + (q.z - p.z) * ((wall.x - p.x) / ((q.x - p.x) || 1e-9));
      return Math.abs(z - wall.z) < wall.hz;
    });
    assert.equal(crosses, false, 'no leg passes through the wall');
    // The store keeps the fixed world only: the tiles built with the wall in them are not saved over it.
    assert.equal(readdirSync(nav.dir!).filter(f => f.endsWith('.tile')).length, 9);
  } finally {
    shape?.dispose(); nav?.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('robbers do not wade across the river: the route goes round by the bridge', async () => {
  // Two dry banks of the river south-east of the town, 28 m apart; the water between is 1.5 m deep.
  const A = { x: 212, z: 72 }, B = { x: 188, z: 88 };
  assert.equal(sindrWaterAt(A.x, A.z), null);
  assert.equal(sindrWaterAt(B.x, B.z), null);
  const nav = await NavTiles.forZone('sindr', { dir: null });
  const shape = await RoomShape.forZone('sindr');
  assert.ok(nav && shape);
  try {
    await nav.settle([A, B]);
    await shape.settle([A, B]);
    const floor = (x: number, z: number, top = 40): number =>
      top - shape.world.castRay(new RAPIER.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), 80, true)!.timeOfImpact;
    const from = { x: A.x, y: floor(A.x, A.z), z: A.z }, to = { x: B.x, y: floor(B.x, B.z), z: B.z };
    const route = nav.routes.route(from, to);
    const end = route.at(-1)!;
    assert.ok(Math.hypot(end.x - to.x, end.z - to.z) < 0.5, 'it reaches the far bank');
    assert.ok(length(from, route) > 2 * Math.hypot(to.x - from.x, to.z - from.z), 'it goes round, not across');
    // Every half metre of the route stands on dry ground or wet stone at the edge, never on the river bed.
    let prev: Vec3 = from, over = 0;
    for (const q of route) {
      const d = Math.hypot(q.x - prev.x, q.z - prev.z);
      for (let s = 0; s <= d; s += 0.5) {
        const t = d ? s / d : 0, x = prev.x + (q.x - prev.x) * t, z = prev.z + (q.z - prev.z) * t, y = prev.y + (q.y - prev.y) * t;
        const surface = sindrWaterAt(x, z);
        if (surface === null) continue;
        over++;
        assert.ok(floor(x, z, y + 1) >= surface - WADE - 0.05, `dry at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
      prev = q;
    }
    assert.ok(over > 0, 'the route crosses the water somewhere (by the bridge)');
  } finally { shape?.dispose(); nav?.dispose(); }
});

test('tiles not in the store yet come from the built-in one, and new ones are kept in the store', async () => {
  const seed = mkdtempSync(join(tmpdir(), 'nav-seed-')), store = mkdtempSync(join(tmpdir(), 'nav-store-'));
  try {
    const first = await NavTiles.forZone('sindr', { dir: seed, seed: null });
    assert.ok(first);
    try { await first.settle([SPOT]); } finally { first.dispose(); }
    const nav = await NavTiles.forZone('sindr', { dir: store, seed });
    assert.ok(nav);
    try {
      await nav.settle([SPOT]);
      assert.equal(nav.stats.loaded, 9);
      assert.equal(nav.building, false, 'all nine came from the built-in store');
      // A tile the built-in store has not got is built and kept in the store, not the built-in one.
      const far = { x: SPOT.x + 2 * NAV_TILE, z: SPOT.z };
      await nav.settle([far]);
      assert.equal(nav.building, true);
      assert.equal(readdirSync(nav.dir!).filter(f => f.endsWith('.tile')).length, 6, 'the three new columns of tiles');
      assert.equal(readdirSync(nav.seed!).filter(f => f.endsWith('.tile')).length, 9);
    } finally { nav.dispose(); }
  } finally {
    rmSync(seed, { recursive: true, force: true });
    rmSync(store, { recursive: true, force: true });
  }
});

test('tiles are 32 m squares starting at the origin', () => {
  assert.ok(Math.abs(NAV_TILE - 32) < 0.1);
  assert.deepEqual(tileAt(0.1, -0.1), { tx: 0, tz: -1 });
});

test('the deploy builds the town the townsfolk walk, and a tile round it', async () => {
  const { SINDR_WALK } = await import('../../client/src/life/town-manager.js');
  const b = SINDR_WALK.bounds;
  assert.deepEqual(PREBUILT, { x0: b.x0 - 32, x1: b.x1 + 32, z0: b.z0 - 32, z1: b.z1 + 32 });
});
