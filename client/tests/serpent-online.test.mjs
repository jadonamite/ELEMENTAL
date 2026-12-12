import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { RiverSerpent, serpentDamage } from '../src/monsters/river-serpent.ts';
import { serpentStateOf } from '../src/net/serpent-puppet.ts';

test('the server\'s shown state reads into the serpent\'s own phases', () => {
  assert.equal(serpentStateOf('rise'), 'rise');
  assert.equal(serpentStateOf('lash-windup'), 'lash-windup');
  assert.equal(serpentStateOf('dead'), 'death');
  assert.equal(serpentStateOf('chase'), 'lurk');
});

test('drawn as the server plays it: the head goes where the server has it, the body follows, a strike rears out', () => {
  const s = new RiverSerpent({ x: 0, y: 2, z: 0 }, 2, () => true);
  for (let i = 0; i < 40; i++) s.follow(0.05, 0, i * 0.1, 0, 'lurk', 380, null);
  assert.ok(Math.abs(s.head.z - 4) < 2, 'the head is near where the server has it');
  assert.ok(s.position.z < s.head.z, 'the body trails behind the head');
  for (let i = 0; i < 20; i++) s.follow(0.05, 0, 4, 0, 'rise', 380, new Vector3(0, 2.5, 9));
  assert.ok(s.height > 2, 'it rears out of the water');
  s.follow(0.05, 0, 4, 0, 'strike', 300, new Vector3(0, 2.5, 9));
  assert.equal(s.state, 'strike');
  assert.equal(s.health, 300);
  s.dispose();
});

test('a blade under the water barely scratches it; its open gills take the most', () => {
  assert.ok(serpentDamage(100, { state: 'recover', nearGills: true }).damage > serpentDamage(100, { state: 'lurk', nearGills: true }).damage * 5);
});
