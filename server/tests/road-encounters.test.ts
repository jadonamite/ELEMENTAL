import assert from 'node:assert/strict';
import test from 'node:test';
import { NATIONAL_ENCOUNTERS, encounterSpawns, groundHeight, regionFor } from '@elements/shared';
import { layoutFor } from '../src/net/zones.js';
import { KINDS } from '@elements/shared/fight-sim';
import { personMaxHealth } from '../src/net/people.js';
import { killerFor } from '../src/net/money.js';
import { ServerRoadEncounters } from '../src/net/road-encounters.js';
import { SPAWN_REGION } from '../src/net/coordinates.js';
import { ZoneWorld } from '../src/net/world.js';

test('Step 1: deserter kind exists in the fight\'s KINDS with balance.json tuning', () => {
  assert.ok('deserter' in KINDS, 'deserter kind exists in KINDS');
  const d = KINDS.deserter;
  assert.ok(d, 'deserter tuning exists');
  assert.equal(personMaxHealth('deserter'), 140, 'deserter has baseHealth 140 from balance.json');
  assert.equal(d.attackDamage, 16, 'deserter has attackDamage 16 from balance.json');
  assert.ok(d.attacks.includes('heavy_1'), 'deserter has heavy_1 attack');
});

test('Step 1: national region layout starts without standing garrisons', () => {
  const layout = layoutFor('ignis:region:1:4:0');
  assert.equal(layout.enemies.length, 0, 'region room has no standing garrisons at start');
});

test('Step 1: road encounter triggers dynamically when traveller approaches spot in region room', () => {
  const encounters = new ServerRoadEncounters();
  // A deserter spot on the fort road inside the spawn region, wherever the road's survey puts it.
  const spot = NATIONAL_ENCOUNTERS.find(s => s.id.startsWith('fort:') && s.kind === 'deserter'
    && regionFor({ x: s.x, y: groundHeight(s.x, s.z), z: s.z }).id === SPAWN_REGION)!;
  const region = regionFor({ x: spot.x, y: groundHeight(spot.x, spot.z), z: spot.z });
  const world = new ZoneWorld(region.id);

  // Before player joins: no enemies
  assert.equal(world.enemies.size, 0);

  const player = world.join('sess_traveller', { accountId: 'traveller_1', role: 'Shaper', element: 'IGNIS' }, 0);
  player.x = spot.x - region.origin.x;
  player.z = spot.z - region.origin.z;

  // Approach spot at night: encounter triggers, spawns 3 enemies, outputs notice
  const notices = encounters.update(1.0, 1.0, world, 18, undefined, () => 0.1);
  assert.ok(notices.some((n: string) => n.includes('Deserters break cover')));
  assert.equal(world.enemies.size, 3, 'spawns 3 enemies in room coordinates');

  for (const enemy of world.enemies.values()) {
    assert.equal(enemy.target, player.id);
    assert.ok(enemy.hp > 0);
  }
  // A moment later the deserters have walked in and come for the traveller.
  for (let t = 1; t < 1.7; t += 0.05) world.step(0.05, t);
  for (const enemy of world.enemies.values()) {
    assert.ok(['chase', 'circle', 'attack', 'feint'].includes(enemy.state), `${enemy.id} engaged: ${enemy.state}`);
  }

  // Defeating all enemies clears active encounter
  for (const enemy of world.enemies.values()) enemy.wound(999, player.id);
  encounters.update(0.1, 1.1, world, 18);
  // Enemies marked with dead timer, cleaned up after corpse expiry
  encounters.update(13.0, 15.0, world, 18);
  assert.equal(world.enemies.size, 0, 'enemies cleared after fight ends');
});

test('Step 1: a deserter killing a player holds the drop under an outlaw key', () => {
  const killer = killerFor('ignis:region:1:4:0', { id: 'fort:1:0', kind: 'deserter' });
  assert.equal(killer.kind, 'outlaw');
  assert.equal((killer as { kind: 'outlaw'; id: string }).id, 'ignis:region:1:4:0/fort:1:0');
});

test('a beast killing a player holds nothing: hounds and river serpents leave the drop on the ground', () => {
  assert.deepEqual(killerFor('world', { id: 'wild:aques:delta:0', kind: 'serpent' }), { kind: 'none' });
  assert.deepEqual(killerFor('world', { id: 'wild:terra:canyon:1', kind: 'hound' }), { kind: 'none' });
});
