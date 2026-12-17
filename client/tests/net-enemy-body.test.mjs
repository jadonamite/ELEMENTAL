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
