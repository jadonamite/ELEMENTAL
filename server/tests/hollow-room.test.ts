import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import RAPIER from '@dimforge/rapier3d-compat';
import { BOSS_EPOCH, BOSS_RADIUS, HOLLOW, PHASE_DAYS, TREASURY_ACCOUNT_ID } from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import { getAccountBalance, recordTransaction } from '../src/economy/index.js';
import { resetHollows, setBossClock } from '../src/net/boss-hub.js';
import { NavTiles } from '../src/net/nav-tiles.js';
import { RoomShape } from '../src/net/world-shape.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneBoss } from '../src/net/zone-boss.js';

/**
 * The Hollow's room stands on the arena the browser builds (client/src/world/hollow-ground.ts): its floor, ruins,
 * causeway and cliff. The rival guild walks it in bodies of their own, the boss's body stands on its dais, and the
 * earth phase's pillars are solid while they stand.
 */

const RISING = BOSS_EPOCH + 6.5 * 3600_000;
void PHASE_DAYS;

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  resetHollows();
  createOrGetAccount(TREASURY_ACCOUNT_ID, db);
  const held = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  if (held < 10_000) recordTransaction({ from: 'genesis', to: TREASURY_ACCOUNT_ID, amount: 10_000 - held, reason: 'genesis' }, db);
  return db;
}

const who = (accountId: string): Identity => ({ accountId, role: 'Shaper', element: 'IGNIS' });

/** A copy of the Hollow with its solid world built in, as its room loads it. */
async function hollowRoom(points: { x: number; z: number }[]) {
  const world = new ZoneWorld('hollow', () => 0.5);
  world.fight.expectShape();
  const shape = (await RoomShape.forZone('hollow', undefined, world.fight.world))!;
  assert.ok(shape, 'the Hollow has a solid world on the server');
  world.fight.attachShape(shape);
  await shape.settle(points);
  const down = (x: number, z: number, top = 10): number | null => {
    const hit = world.fight.world.castRay(new RAPIER.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), 60, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    return hit ? top - hit.timeOfImpact : null;
  };
  /** True when a body's middle at this point is inside something fixed. */
  const solid = (at: { x: number; y: number; z: number }): boolean => world.fight.world.intersectionWithShape(
    { x: at.x, y: at.y + 0.9, z: at.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(0.15), RAPIER.QueryFilterFlags.ONLY_FIXED) !== null;
  return { world, shape, down, solid };
}

test("the Hollow's room stands on the browser's arena: the fighting floor, the causeway between its parapets, the pit beyond", async () => {
  // Points kept off the floor's own triangle edges, where a straight-down ray can slip between two triangles.
  const { world, down } = await hollowRoom([{ x: 0, z: 0 }, { x: 22.3, z: 0.7 }, { x: 0.3, z: -44 }, { x: 0.3, z: 45 }]);
  try {
    assert.ok(Math.abs(down(22.3, 0.7)! - 0) < 0.05, `the floor stands at 0 (${down(22.3, 0.7)})`);
    assert.ok(Math.abs(down(0.3, -44)! - 0) < 0.05, `the causeway's deck too (${down(0.3, -44)})`);
    const pit = down(0.3, HOLLOW.floor + 10);
    assert.ok(pit !== null && pit < -15, `over the pit only the last floor far below (${pit})`);
    const across = world.fight.sim.space.clear({ x: 0, y: 0.6, z: -44 }, { x: 8, y: 0.6, z: -44 }, 0.1);
    assert.equal(across, false, "the causeway's parapet stands at its side");
  } finally { world.dispose(); }
});

test('the rival guild walk the Hollow in bodies: on its floor, never inside a ruin, at their posts; the boss stands solid on its dais', async () => {
  const db = freshDb();
  setBossClock(() => RISING);
  const ring = [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ x: Math.sin(i * Math.PI / 4) * 10, z: Math.cos(i * Math.PI / 4) * 10 }));
  const { world, down, solid } = await hollowRoom([{ x: 0, z: 0 }, ...ring]);
  const nav = await NavTiles.forZone('hollow', { dir: null });
  assert.ok(nav, 'the Hollow has a walk map');
  try {
    await nav.settle([{ x: 0, z: 0 }]);
    world.fight.attachRoutes(nav);
    const zone = new ZoneBoss(world, () => [], db, () => 0.5);
    world.join('A', who('acct_a'), 10);
    world.move('A', { t: 10, x: 0, y: 0, z: -30, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
    let inside = 0, worstFeet = 0;
    for (let i = 0; i < 400; i++) {
      const now = 10 + i * 0.05;
      zone.step(0.05, now);
      world.step(0.05, now);
      if (i < 40) continue;
      for (const r of zone.rivals) {
        if (!r.alive) continue;
        if (solid({ x: r.x, y: r.y, z: r.z })) inside++;
        const floor = down(r.x, r.z, r.y + 1.5);
        if (floor !== null) worstFeet = Math.max(worstFeet, Math.abs(r.y - floor));
      }
    }
    assert.equal(zone.rivals.length, 4);
    for (const r of zone.rivals) assert.ok(r.body, `${r.id} has a body`);
    assert.equal(inside, 0, 'no rival stood inside a ruin or a stone');
    assert.ok(worstFeet < 0.3, `their feet keep to the floor (worst ${worstFeet.toFixed(2)} m)`);
    for (const r of zone.rivals) {
      const d = Math.hypot(r.x - HOLLOW.boss.x, r.z - HOLLOW.boss.z);
      assert.ok(d > BOSS_RADIUS && d < 15, `${r.id} keeps to the ring round the boss (${d.toFixed(1)} m)`);
    }
    const boss = zone.boss;
    assert.ok(boss.body?.solid, "the boss's body stands solid while it is awake");
    const body = world.fight.world.intersectionWithShape({ x: boss.x, y: boss.y + 3.5, z: boss.z }, { x: 0, y: 0, z: 0, w: 1 },
      new RAPIER.Ball(0.5), RAPIER.QueryFilterFlags.EXCLUDE_FIXED);
    assert.ok(body, 'its body fills the dais, where nothing walks through it');
    const dais = down(boss.x + 0.3, boss.z + 0.7, 5)!;
    assert.ok(Math.abs(boss.y - dais) < 0.1, `it stands on the dais (feet ${boss.y.toFixed(2)}, dais ${dais.toFixed(2)})`);
    zone.dispose();
  } finally { world.dispose(); setBossClock(null); }
});

test("the earth phase's pillars stand solid in the room while they stand, and are gone after", async () => {
  const { world } = await hollowRoom([{ x: 0, z: -12 }]);
  try {
    const line = (): boolean => world.fight.sim.space.clear({ x: -5, y: 1.2, z: -12 }, { x: 5, y: 1.2, z: -12 }, 0.1);
    assert.equal(line(), true, 'open floor before');
    // The room's fight world takes in what changed on its next step, as it does every tick.
    world.fight.raisePillars([{ x: 0, z: -12, r: 1.2 }]);
    world.fight.world.step();
    assert.equal(line(), false, 'the pillar stands across the line');
    world.fight.raisePillars([]);
    world.fight.world.step();
    assert.equal(line(), true, 'and is gone when the phase ends');
  } finally { world.dispose(); }
});
