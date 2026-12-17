import assert from 'node:assert/strict';
import test from 'node:test';
import { FightPlayback } from '../src/net/fight-playback.ts';
import { DEFAULT_TIMINGS } from '../../shared/src/fight-sim/timings.ts';

const seconds = (clip) => DEFAULT_TIMINGS.clips[clip]?.seconds ?? 0;
const swingRow = DEFAULT_TIMINGS.kinds.robber.swings[0];
const swing = (t) => ({
  t,
  ev: {
    type: 'swing', robber: 'r1', clip: swingRow.clip, speed: swingRow.speed, length: swingRow.seconds,
    glowUntil: swingRow.glowUntil, landsAt: swingRow.landsAt, target: 'p1',
  },
});

test('a swing plays the table\'s clip at its speed, glows until the table\'s glowUntil and holds for its length', () => {
  const shown = new FightPlayback();
  shown.add(swing(10));
  assert.deepEqual(shown.due(9.99, seconds), [], 'nothing before the moment it began');
  const [order] = shown.due(10, seconds);
  assert.equal(order.clip, swingRow.clip);
  assert.equal(order.speed, swingRow.speed);
  assert.equal(order.from, 0, 'shown on time, from its first frame');
  assert.ok(shown.glow(10 + swingRow.glowUntil - 0.001) > 0, 'the warning shows while a guard can still parry');
  assert.equal(shown.glow(10 + swingRow.glowUntil + 0.001), 0, 'and ends with the server\'s window');
  assert.ok(shown.holding(10 + swingRow.seconds - 0.001), 'walking waits while the swing runs');
  assert.equal(shown.holding(10 + swingRow.seconds + 0.001), false, 'and takes over when it ends');
});

test('a swing heard late starts as far in as the server has run it', () => {
  const shown = new FightPlayback();
  shown.add(swing(10));
  const [order] = shown.due(10.1, seconds);
  assert.ok(Math.abs(order.from - 0.1 * swingRow.speed) < 1e-9, `${order.from} clip seconds in`);
  assert.equal(shown.holding(10 + swingRow.seconds + 0.001), false, 'it still ends when the server\'s swing ends');
});

test('a fake swing gives no warning; a stagger cuts a swing\'s glow short', () => {
  const shown = new FightPlayback();
  shown.add({ t: 1, ev: { type: 'feint', robber: 'r1', clip: swingRow.clip, speed: swingRow.speed, length: 0.4 } });
  shown.due(1, seconds);
  assert.equal(shown.glow(1.01), 0);
  shown.add(swing(2));
  shown.add({ t: 2.05, ev: { type: 'stagger', robber: 'r1', clip: 'hit_react', speed: 1, length: 0.8, parried: true } });
  const orders = shown.due(2.05, seconds);
  assert.deepEqual(orders.map(o => o.clip), [swingRow.clip, 'hit_react'], 'both clips, in order');
  assert.equal(shown.glow(2.06), 0, 'a parried swing stops warning');
  assert.ok(shown.holding(2.84) && !shown.holding(2.86), 'the reel runs its own length');
});

test('knocked down it stays down until the server stands it up; dead it stays down until revived', () => {
  const shown = new FightPlayback();
  shown.add({ t: 1, ev: {
    type: 'blow', robber: 'r1', move: 'heavy_1', by: 'p1', damage: 20, hp: 40, fatal: false,
    side: 'front', height: 'mid', weight: 'heavy', clip: 'knockdown', speed: 1, fade: 0.1, knockdown: true, launch: false,
  } });
  shown.due(1, seconds);
  assert.ok(shown.holding(100), 'lying down until it gets up');
  shown.add({ t: 3, ev: { type: 'getup', robber: 'r1', clip: 'react_getup', speed: 1.5, length: 1 } });
  shown.due(3, seconds);
  assert.ok(shown.holding(3.99) && !shown.holding(4.01));
  shown.add({ t: 5, ev: { type: 'death', robber: 'r1', clip: 'death', speed: 1, by: 'p1' } });
  shown.due(5, seconds);
  assert.ok(shown.dead && shown.holding(1000));
  shown.add({ t: 20, ev: { type: 'revive', robber: 'r1' } });
  shown.due(20, seconds);
  assert.ok(!shown.dead && !shown.holding(20.01));
});

test('a killing blow is drawn by the death that follows it, not by a reel', () => {
  const shown = new FightPlayback();
  shown.add({ t: 1, ev: {
    type: 'blow', robber: 'r1', move: 'light_1', by: 'p1', damage: 9, hp: 0, fatal: true,
    side: 'front', height: 'mid', weight: 'light', clip: 'death', speed: 1, fade: 0.1, knockdown: false, launch: false,
  } });
  shown.add({ t: 1, ev: { type: 'death', robber: 'r1', clip: 'death', speed: 1, by: 'p1' } });
  assert.deepEqual(shown.due(1, seconds).map(o => o.clip), ['death']);
});
