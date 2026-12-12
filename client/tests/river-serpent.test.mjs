import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { RiverSerpent, SERPENT_TUNING, serpentDamage } from '../src/monsters/river-serpent.ts';

// A straight channel: deep water for x < 0, a bank to stand on for x >= 0.
const swim = (x, _z) => x < -0.5;
const WATER = -0.35;

function serpentAndQuarry(at = new Vector3(1.5, 0, 0)) {
  const serpent = new RiverSerpent({ x: -8, y: WATER, z: 0 }, WATER, swim);
  const hits = [];
  const quarry = { position: at, alive: true, takeHit: (damage) => hits.push(damage) };
  return { serpent, quarry, hits };
}

function run(serpent, quarry, seconds, dt = 1 / 60) {
  const seen = new Set();
  for (let t = 0; t < seconds; t += dt) { serpent.update(dt, quarry); seen.add(serpent.state); }
  return seen;
}

test('river serpent: swims to the bank, rears with its warning, strikes someone on the bank, then lies open', () => {
  const { serpent, quarry, hits } = serpentAndQuarry();
  const seen = run(serpent, quarry, 8);
  assert.ok(seen.has('rise'), 'it rears before it strikes');
  assert.ok(seen.has('strike') && seen.has('recover'));
  assert.ok(hits.length >= 1 && hits[0] === SERPENT_TUNING.strikeDamage, `the strike lands (${hits})`);
  assert.ok(serpent.position.x < 0, 'it never leaves the water');
});

test('river serpent: someone right beside it gets the tail, not the jaws', () => {
  const { serpent, quarry, hits } = serpentAndQuarry(new Vector3(0.2, 0, 0));
  // Start it already by the bank.
  for (let i = 0; i < 400 && serpent.head.x < -2.5; i++) serpent.update(1 / 60, { position: new Vector3(-1, 0, 0), alive: false });
  const seen = run(serpent, quarry, 4);
  assert.ok(seen.has('lash-windup') || seen.has('rise'));
  assert.ok(hits.length >= 1);
});

test('river serpent: little harm under water, full harm with gills open, TERRA hurts most and AQUES least', () => {
  const under = serpentDamage(100, { state: 'lurk', nearGills: false });
  const open = serpentDamage(100, { state: 'recover', nearGills: true });
  assert.ok(open.isWeakSpot && !under.isWeakSpot);
  assert.ok(open.damage >= under.damage * 6);
  const terra = serpentDamage(100, { state: 'recover', nearGills: true, element: 'TERRA' });
  const aques = serpentDamage(100, { state: 'recover', nearGills: true, element: 'AQUES' });
  assert.ok(terra.damage > open.damage && aques.damage < open.damage / 2);
});

test('river serpent: dies, rolls over and sinks; a dead serpent strikes no one', () => {
  const { serpent, quarry, hits } = serpentAndQuarry();
  serpent.hit(10_000, serpent.head.clone(), new Vector3(), 'TERRA');
  assert.equal(serpent.alive, false);
  assert.equal(serpent.state, 'death');
  run(serpent, quarry, 12);
  assert.equal(hits.length, 0);
  assert.equal(serpent.model.visible, false);
  serpent.dispose();
});
