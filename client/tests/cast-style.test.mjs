import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { CAST_STYLE, castPress, fanYaws } from '../src/cast-style.ts';
import { afflictionFor } from '../src/element-moves.ts';
import { launch } from '../src/attacks/projectile.ts';

test('each element casts in its own style', () => {
  assert.equal(CAST_STYLE.IGNIS.kind, 'pour');
  assert.equal(CAST_STYLE.AQUES.kind, 'pour');
  assert.equal(CAST_STYLE.TERRA.kind, 'bolt');
  assert.equal(CAST_STYLE.AURA.kind, 'bolt');
  assert.ok(CAST_STYLE.AURA.speed > 2 * CAST_STYLE.TERRA.speed, 'AURA is fast, TERRA slow');
  assert.ok(castPress(CAST_STYLE.TERRA, 4).area > castPress(CAST_STYLE.TERRA, 1).area, 'TERRA breaks wider as the chain builds');
  assert.equal(castPress(CAST_STYLE.AURA, 4).count, 5);
  assert.equal(castPress(CAST_STYLE.AURA, 9).count, 1, 'an unknown press falls back to the first');
});

test('a fan spreads evenly about the aim', () => {
  assert.deepEqual(fanYaws(1, 14), [0]);
  const three = fanYaws(3, 14);
  assert.equal(three.length, 3);
  assert.ok(Math.abs(three[1]) < 1e-9);
  assert.ok(Math.abs(three[0] + three[2]) < 1e-9);
  assert.ok(Math.abs(three[2] - (7 * Math.PI) / 180) < 1e-9);
});

test('later presses carry each element\'s effect', () => {
  const hero = new Vector3(0, 0, 0), foe = new Vector3(0, 0, 3);
  assert.ok(afflictionFor('AQUES', 'bend_palm_2', hero, foe).slowSeconds > 0, 'water slows');
  assert.ok(afflictionFor('AQUES', 'bend_palm_4', hero, foe).shove.z > 3, 'the wave shoves away');
  assert.ok(afflictionFor('TERRA', 'bend_palm_4', hero, foe).launch, 'the last stone throws up');
  assert.ok(afflictionFor('AURA', 'bend_palm_3', hero, foe).shove.z > 0, 'wind pushes back');
});

test('bolts thrown together share who they struck', () => {
  const make = (struck) => launch({ side: 'hero', element: 'AURA', move: 'bend_palm_3', damage: 0, origin: new Vector3(),
    direction: new Vector3(0, 0, 1), speed: 32, radius: 0.3, range: 10, area: 2 }, struck);
  const a = make(), b = make(a.struck);
  a.struck.add('foe');
  assert.ok(b.struck.has('foe'));
  assert.equal(a.area, 2);
});
