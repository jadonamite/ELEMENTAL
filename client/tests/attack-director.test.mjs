import assert from 'node:assert/strict';
import test from 'node:test';
import { AttackDirector, ringSlots } from '../src/attack-director.ts';
import { gangEntryBearing, STREET_CHALLENGE } from '../../shared/src/net/places.ts';
import balance from '../../shared/balance.json' with { type: 'json' };

const tuning = balance.enemy;
const DT = 1 / 60;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Foes standing evenly round the hero, all ready, none attacking. */
function ring(n, from = 0) {
  return new Map(Array.from({ length: n }, (_, i) => [`foe${i}`, { bearing: wrap(from + (2 * Math.PI * i) / n), attacking: false, ready: true }]));
}

/** Runs the director for `seconds`; a foe holding a turn starts its swing at once and swings for `swing` seconds. */
function run(director, foes, seconds, swing = 0.9, onStep = () => {}) {
  const swungFor = new Map();
  for (let t = 0; t < seconds; t += DT) {
    for (const [name, foe] of foes) {
      const holding = director.may(name);
      const s = holding ? (swungFor.get(name) ?? 0) + DT : 0;
      swungFor.set(name, s);
      foes.set(name, { ...foe, attacking: holding && s > 0 && s < swing, ready: !holding });
    }
    director.step(DT, foes);
    onStep(t, director.attackers);
  }
}

test('director: one turn at a time while fewer than groupPairFrom foes fight', () => {
  const director = new AttackDirector(tuning);
  let most = 0;
  run(director, ring(tuning.groupPairFrom - 1), 12, 0.9, (_, a) => { most = Math.max(most, a.length); });
  assert.equal(most, 1);
});

test('director: six foes never get more than groupMaxAttackers turns, and do get two at once', () => {
  const director = new AttackDirector(tuning);
  let most = 0, pairs = 0;
  run(director, ring(6), 20, 0.9, (_, a) => { most = Math.max(most, a.length); if (a.length === 2) pairs++; });
  assert.equal(most, tuning.groupMaxAttackers);
  assert.ok(pairs > 0, 'two foes attack together some of the time');
});

test('director: a second turn only goes to a foe on a clearly different side', () => {
  const director = new AttackDirector(tuning);
  const foes = ring(6);
  run(director, foes, 20, 0.9, (_, a) => {
    if (a.length < 2) return;
    const apart = Math.abs(wrap(foes.get(a[0]).bearing - foes.get(a[1]).bearing));
    assert.ok(apart >= tuning.groupPairAngle, `two attackers ${apart.toFixed(2)} rad apart`);
  });
  // Six foes bunched on one side: never two at once.
  const bunched = new Map([...ring(6)].map(([name, foe], i) => [name, { ...foe, bearing: 0.15 * i }]));
  const alone = new AttackDirector(tuning);
  run(alone, bunched, 12, 0.9, (_, a) => assert.ok(a.length <= 1));
});

test('director: turns are handed out at least groupAttackGap apart', () => {
  const director = new AttackDirector(tuning);
  const given = [];
  let before = new Set();
  run(director, ring(6), 20, 0.9, (t, a) => {
    for (const name of a) if (!before.has(name)) given.push(t);
    before = new Set(a);
  });
  assert.ok(given.length > 10);
  for (let i = 1; i < given.length; i++) assert.ok(given[i] - given[i - 1] >= tuning.groupAttackGap - 1e-9, `turns ${given[i] - given[i - 1]} s apart`);
});

test('director: every foe gets a turn; the longest waiting goes next', () => {
  const director = new AttackDirector(tuning);
  const turns = new Map();
  let before = new Set();
  run(director, ring(6), 20, 0.9, (_, a) => {
    for (const name of a) if (!before.has(name)) turns.set(name, (turns.get(name) ?? 0) + 1);
    before = new Set(a);
  });
  assert.equal(turns.size, 6);
  const counts = [...turns.values()];
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `turns spread evenly: ${counts}`);
});

test('director: a turn ends when its foe leaves the fight or never starts its attack', () => {
  const director = new AttackDirector(tuning);
  const foes = ring(1);
  director.step(DT, foes);
  assert.deepEqual(director.attackers, ['foe0']);
  // Never starts swinging: the turn passes after groupClaimSeconds.
  for (let t = 0; t < tuning.groupClaimSeconds + 0.1; t += DT) director.step(DT, foes);
  assert.deepEqual(director.attackers, []);
  // Killed while holding a turn.
  for (let t = 0; t < 1; t += DT) director.step(DT, foes);
  assert.deepEqual(director.attackers, ['foe0']);
  director.step(DT, new Map());
  assert.deepEqual(director.attackers, []);
});

test('director: a foe that is not ready (staggered, on cooldown, too far) gets no turn', () => {
  const director = new AttackDirector(tuning);
  const foes = new Map([['a', { bearing: 0, attacking: false, ready: false }]]);
  for (let t = 0; t < 3; t += DT) director.step(DT, foes);
  assert.deepEqual(director.attackers, []);
});

test('ring: bunched foes are spread evenly all the way round, in the order they stand', () => {
  const bearings = [0.3, -0.2, 0.1, 0.5, -0.4, 0];
  const slots = ringSlots(bearings);
  const sorted = [...slots].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    const next = sorted[(i + 1) % sorted.length] + (i === sorted.length - 1 ? 2 * Math.PI : 0);
    assert.ok(Math.abs(next - sorted[i] - (2 * Math.PI) / 6) < 1e-9);
  }
  // Order round the circle is kept, so nobody has to cross the ring.
  const byBearing = bearings.map((b, i) => i).sort((i, j) => bearings[i] - bearings[j]);
  const bySlot = slots.map((s, i) => i).sort((i, j) => slots[i] - slots[j]);
  const shift = bySlot.indexOf(byBearing[0]);
  assert.deepEqual(byBearing, byBearing.map((_, k) => bySlot[(shift + k) % 6]));
});

test('ring: foes already evenly spread keep their places, across the wrap at pi', () => {
  const even = [Math.PI - 0.1, -Math.PI / 3 - 0.1, Math.PI / 3 - 0.1];
  ringSlots(even).forEach((s, i) => assert.ok(Math.abs(wrap(s - even[i])) < 1e-9));
  assert.deepEqual(ringSlots([1.2]), [1.2]);
  assert.deepEqual(ringSlots([]), []);
});

test('gang entry: the challenger comes from ahead, the mates from both ends of the street in separate lanes', () => {
  const facing = 0.7;
  const all = Array.from({ length: STREET_CHALLENGE.gangMatesCount + 1 }, (_, i) => gangEntryBearing(facing, i));
  assert.ok(Math.abs(wrap(all[0] - facing)) < 1e-9, 'challenger straight ahead');
  const ahead = all.filter(b => Math.abs(wrap(b - facing)) < Math.PI / 2).length;
  assert.equal(ahead, Math.ceil(all.length / 2));
  assert.equal(all.length - ahead, Math.floor(all.length / 2));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    assert.ok(Math.abs(wrap(all[i] - all[j])) > 0.1, `gang members ${i} and ${j} share a lane`);
  }
});

test('director: a second turn not yet started is taken back when its foe comes round to the first one\'s side', () => {
  const director = new AttackDirector(tuning);
  const foes = new Map([...ring(6)]);
  // First turn goes to someone and they swing; the second goes to a foe across the ring.
  director.step(DT, foes);
  const [first] = director.attackers;
  foes.set(first, { ...foes.get(first), attacking: true, ready: false });
  for (let t = 0; t < tuning.groupAttackGap + 0.05; t += DT) director.step(DT, foes);
  const second = director.attackers.find(a => a !== first);
  assert.ok(second, 'a second turn was given');
  // The second foe walks round next to the first before it swings: its turn ends, the first keeps its own.
  foes.set(second, { ...foes.get(second), bearing: foes.get(first).bearing + 0.2 });
  director.step(DT, foes);
  assert.deepEqual(director.attackers, [first]);
});
