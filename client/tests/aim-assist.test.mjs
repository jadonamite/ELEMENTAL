import assert from 'node:assert/strict';
import test from 'node:test';
import { pickTarget, turnAt, closeStep } from '../src/aim-assist.ts';

const foe = (name, x, z) => ({ name, position: { x, z } });
const at = { x: 0, z: 0 };

test('aim assist prefers the foe on the aim line over a nearer one at the edge', () => {
  const ahead = foe('ahead', 0, 3.5), edge = foe('edge', 1.6, 1.6);
  assert.equal(pickTarget(at, 0, [edge, ahead], 4.5, 1)?.name, 'ahead');
});

test('aim assist follows the stick: aiming right picks the foe on the right', () => {
  const left = foe('left', -2.5, 0.5), right = foe('right', 2.5, 0.5);
  assert.equal(pickTarget(at, Math.PI / 2, [left, right], 4.5, 1)?.name, 'right');
  assert.equal(pickTarget(at, -Math.PI / 2, [left, right], 4.5, 1)?.name, 'left');
});

test('aim assist keeps the foe of the combo while it stays roughly ahead', () => {
  const fought = foe('fought', 1.8, 2.2), other = foe('other', 0, 2);
  assert.equal(pickTarget(at, 0, [fought, other], 4.5, 1, fought)?.name, 'fought');
  const behind = foe('behind', 0, -2);
  assert.equal(pickTarget(at, 0, [behind, other], 4.5, 1, behind)?.name, 'other');
});

test('aim assist ignores foes out of range or behind', () => {
  assert.equal(pickTarget(at, 0, [foe('far', 0, 9), foe('back', 0, -2)], 4.5, 1), null);
});

test('the turn is capped per step and lands exactly on the target', () => {
  assert.ok(Math.abs(turnAt(0, 1, 9, 1 / 60) - 0.15) < 1e-9);
  assert.equal(turnAt(0, 0.1, 9, 1 / 60), 0.1);
  // The short way round, across the wrap.
  assert.ok(turnAt(3, -3, 9, 1 / 60) > 3);
});

test('closing on a foe spreads the gap over the windup and never overshoots', () => {
  const step = closeStep(3, 1, 0.4, 1 / 60);
  assert.ok(Math.abs(step - 2 / 0.4 / 60) < 1e-9, `step ${step}`);
  assert.equal(closeStep(1.02, 1, 0.4, 1 / 60), 0);
  assert.equal(closeStep(5, 1, 0.4, 1 / 60), 0);
  assert.ok(closeStep(1.5, 1, 0, 1 / 60) <= 0.5);
});
