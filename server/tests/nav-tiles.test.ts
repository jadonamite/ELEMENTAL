import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3 } from '@elements/shared/fight-sim';
import { NavTiles } from '../src/net/nav-tiles.js';
import { NAV_TILE, PREBUILT, RECAST_VERSION, tileAt } from '../src/net/nav-config.js';
import { RoomShape } from '../src/net/world-shape.js';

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
  assert.equal(await NavTiles.forZone('arena', { dir: null }), null);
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

test('tiles are 32 m squares starting at the origin', () => {
  assert.ok(Math.abs(NAV_TILE - 32) < 0.1);
  assert.deepEqual(tileAt(0.1, -0.1), { tx: 0, tz: -1 });
});

test('the deploy builds the town the townsfolk walk, and a tile round it', async () => {
  const { SINDR_WALK } = await import('../../client/src/life/town-manager.js');
  const b = SINDR_WALK.bounds;
  assert.deepEqual(PREBUILT, { x0: b.x0 - 32, x1: b.x1 + 32, z0: b.z0 - 32, z1: b.z1 + 32 });
});
