import assert from 'node:assert/strict';
import test from 'node:test';
import { anvilCloses, feelStrike, forgeHere, STRIKE_LINE, TRACK_AHEAD, trackBeats } from '../src/economy/forge-beat.ts';
import { itemName, rememberPieceName } from '../src/economy/items.ts';
import { FORGE_PLACES, beatPlan } from '../../shared/src/economy/forge.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSindr } from '../src/world/sindr.ts';

test('beats run in from the right and meet the strike line on time', () => {
  const beats = [1.6, 2.6, 3.1];
  const at0 = trackBeats(beats, 0, new Set());
  assert.deepEqual(at0.map((b) => b.index), [0], 'only beats within reach of the track are drawn');
  assert.ok(at0[0].x > STRIKE_LINE && at0[0].x <= 1);
  const onTime = trackBeats(beats, 1.6, new Set());
  assert.ok(Math.abs(onTime.find((b) => b.index === 0).x - STRIKE_LINE) < 1e-9);
  const passed = trackBeats(beats, 2.0, new Set());
  assert.equal(passed.find((b) => b.index === 0).state, 'missed');
  assert.equal(trackBeats(beats, 2.0, new Set([0])).find((b) => b.index === 0).state, 'struck');
  assert.equal(trackBeats(beats, 1.6 - TRACK_AHEAD - 0.01, new Set()).length, 0);
});

test('a strike feels on the beat, close, early, late or wild, and each beat is struck once', () => {
  const beats = [1.6, 2.4, 3.1];
  const struck = new Set();
  assert.equal(feelStrike(beats, 1.62, struck).word, 'On the beat');
  assert.equal(feelStrike(beats, 1.62, struck).word, 'Wild', 'the first beat is spent; the next is too far off');
  assert.equal(feelStrike(beats, 2.3, struck).word, 'Close');
  assert.equal(feelStrike(beats, 2.9, struck).word, 'Early');
  assert.deepEqual([...struck].sort(), [0, 1, 2]);
  assert.equal(feelStrike([1], 1.2, new Set()).word, 'Late');
  assert.ok(anvilCloses(beats) > 3.1);
});

test('the client’s beat track draws the server’s plans', () => {
  const plan = beatPlan(4, () => 0.5, true);
  const seen = new Set();
  for (let t = 0; t < anvilCloses(plan); t += 0.05) for (const b of trackBeats(plan, t, new Set())) seen.add(b.index);
  assert.equal(seen.size, plan.length, 'every beat crosses the track');
});

test('forged pieces read by the name the forge gave them', () => {
  assert.equal(itemName('forged_abc'), 'Forged piece');
  rememberPieceName('forged_abc', 'Fine Ember knife +1');
  assert.equal(itemName('forged_abc'), 'Fine Ember knife +1');
});

test('the Great Forge is offered among its anvils, on its terrace, and nowhere else', () => {
  const forge = FORGE_PLACES[0];
  const b = new WorldBuilder({ low: false });
  buildSindr(b);
  const anvils = b.props.filter((p) => p.id === 'anvil' && Math.hypot(p.x - forge.x, p.z - forge.z) < 12);
  assert.ok(anvils.length >= 4, 'the hall has its anvils');
  // Beside each anvil, on the terrace, the forge is offered.
  for (const a of anvils) assert.equal(forgeHere('sindr', { x: a.x, y: forge.y, z: a.z + 1.6 })?.id, 'great_forge');
  assert.equal(forgeHere('sindr', { x: forge.x + 20, y: 0, z: forge.z }), null);
  assert.equal(forgeHere('chromara', { x: forge.x, y: forge.y, z: forge.z }), null);
});
