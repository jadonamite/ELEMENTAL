import assert from 'node:assert/strict';
import test from 'node:test';
import { landHeight, NATION_LANDS, nationEncounters, SERPENT_DEPTH } from '@elements/shared';
import { ServerRoadEncounters } from '../src/net/road-encounters.js';
import { ServerSerpent } from '../src/net/serpent.js';
import { isPersonKind } from '../src/net/people.js';
import { ZoneWorld } from '../src/net/world.js';

/** A traveller walks onto an encounter spot of a home land at night: what the room raises there. */
function meet(zone: 'keld' | 'rauk' | 'hjall', id: string) {
  const land = NATION_LANDS[zone];
  const spot = nationEncounters(land).find((s) => s.id === id)!;
  assert.ok(spot, `${id} is one of ${zone}'s encounters`);
  const world = new ZoneWorld(zone);
  const player = world.join('sess_walker', { accountId: 'walker_1', role: 'Shaper', element: 'IGNIS' }, 0);
  player.x = spot.x;
  player.z = spot.z;
  const roads = new ServerRoadEncounters(land);
  const notices = roads.update(1, 1, world, 18, undefined, () => 0.1);
  return { land, spot, world, player, roads, notices };
}

test("Keld's land: robbers break from the Thickets into the room's fight, on the land's ground in town metres", () => {
  const { spot, world, player, roads, notices } = meet('keld', 'keld:thickets');
  assert.deepEqual(notices, [`Robbers break from ${spot.wild.name.replace(/^The /, 'the ')}.`]);
  assert.equal(world.enemies.size, 3);
  for (const e of world.enemies.values()) {
    assert.ok(isPersonKind(e.kind), `${e.id} is a person`);
    assert.equal(e.target, player.id);
    assert.ok(Math.hypot(e.x - spot.x, e.z - spot.z) < 16, `${e.id} stands by the camp`);
    assert.ok(world.fight.people.has(e.id), `${e.id} fights in the room's fight`);
  }
  assert.ok(roads.lastAt && Math.hypot(roads.lastAt.x - spot.x, roads.lastAt.z - spot.z) < 1, 'heard near where it broke');
});

test("Keld's land: a river serpent rises at its lair in the Tilt's deep water and keeps to it", () => {
  const { land, world, player } = meet('keld', 'keld:tilt_reach:0');
  assert.equal(world.enemies.size, 1);
  const serpent = [...world.enemies.values()][0]!;
  assert.ok(serpent instanceof ServerSerpent);
  assert.equal(serpent.waterY, land.water);
  assert.equal(serpent.target, player.id);
  for (let t = 1; t < 20; t += 0.1) world.step(0.1, t);
  assert.ok(landHeight(land, serpent.x, serpent.z) <= land.water! - SERPENT_DEPTH, `the serpent stays in deep water at ${serpent.x.toFixed(1)}, ${serpent.z.toFixed(1)}`);
});

test("Rauk's land: a pack of hounds stalks the Wastes; Hjall's land sends deserters down the Broken Stair", () => {
  const rauk = meet('rauk', 'rauk:wastes:0');
  assert.equal(rauk.world.enemies.size, 3);
  for (const e of rauk.world.enemies.values()) assert.equal(e.kind, 'hound');
  const hjall = meet('hjall', 'hjall:broken_stair');
  assert.equal(hjall.world.enemies.size, 3);
  for (const e of hjall.world.enemies.values()) assert.equal(e.kind, 'deserter');
});
