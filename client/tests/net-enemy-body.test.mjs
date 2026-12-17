import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { Group, Scene } from 'three';
import { HeroController } from '../src/controller.ts';

/** Just enough page for an enemy's health bar. */
function page() {
  const el = () => ({ className: '', innerHTML: '', dataset: {}, style: {}, firstChild: { style: {} }, remove() {} });
  globalThis.document ??= { createElement: el };
  return { appendChild() {} };
}

const person = (state = 'chase') => ({
  id: 'r1', kind: 'robber', x: 0, z: 0, y: 0, vx: 0, vz: 0, facing: 0, state, hp: 90, maxHp: 90,
});

async function ground() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.5, 50).setTranslation(0, -0.5, 0));
  return world;
}

test('a robber the server runs has a body the hero walks into, and none once dead', async () => {
  const { NetEnemy } = await import('../src/net/puppets.ts');
  const world = await ground();
  const enemy = new NetEnemy(person(), { model: new Group(), clips: [], scale: 1, barHeight: 2 }, new Scene(), page(), 0);
  enemy.push(person(), 0, 0);
  enemy.update(0, 1 / 60, world);
  world.step();
  const bodies = () => { let n = 0; world.forEachRigidBody(b => { if (b.isKinematic()) n++; }); return n; };
  assert.equal(bodies(), 1, 'one body while it stands');

  // The hero walks straight at it from 3 m away and stops against it.
  const hero = new HeroController(world, { x: 0, z: -3 });
  hero.facing = 0;
  for (let i = 0; i < 240; i++) { hero.step({ forward: 1, right: 0, running: false }, Math.PI); world.step(); }
  const gap = Math.hypot(hero.position.x, hero.position.z);
  assert.ok(gap > 0.6 && gap < 1.2, `the hero walks up and stops short of the robber (${gap.toFixed(2)} m)`);

  enemy.push(person('dead'), 1, 1);
  enemy.update(1, 1 / 60, world);
  assert.equal(bodies() , 1, 'only the hero is left');
  enemy.dispose();
  world.free();
});

test('the boss the room runs stands a body as wide as the server\'s while awake, and none while it sleeps', async () => {
  const { NetBoss } = await import('../src/net/boss-puppet.ts');
  const { BOSS_RADIUS } = await import('../../shared/src/economy/world-boss.ts');
  const world = await ground();
  const view = (state) => ({ id: 'world_boss', kind: 'boss', x: 0, z: 0, vx: 0, vz: 0, facing: 0, state, hp: 900, maxHp: 900 });
  const boss = new NetBoss(view('idle'), new Scene(), page());
  boss.push(view('idle'), 0, 0);
  boss.update(0, 1 / 60, world);
  world.step();
  const bodies = () => { let n = 0; world.forEachRigidBody(b => { if (b.isKinematic()) n++; }); return n; };
  assert.equal(bodies(), 1, 'one body while it is awake');

  const hero = new HeroController(world, { x: 0.3, z: -9 });
  const walk = () => { for (let i = 0; i < 400; i++) { boss.update(0, 1 / 60, world); hero.step({ forward: 1, right: 0, running: false }, Math.PI); world.step(); } };
  walk();
  const gap = Math.hypot(hero.position.x, hero.position.z);
  assert.ok(gap > BOSS_RADIUS && gap < BOSS_RADIUS + 0.7, `the hero walks up to the boss and stops at its body (${gap.toFixed(2)} m)`);

  // Asleep (sunk back into the dark) it has no body, as on the server, and the hero walks on across the dais.
  boss.push(view('dead'), 1, 1);
  walk();
  assert.equal(bodies(), 1, 'only the hero is left');
  assert.ok(hero.position.z > 2, `with the boss asleep the hero walks across where it stood (z ${hero.position.z.toFixed(2)})`);
  boss.dispose();
  world.free();
});
