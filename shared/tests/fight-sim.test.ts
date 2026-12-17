import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import balance from '../balance.json' with { type: 'json' };
import { createCombatRules } from '../src/combat/index.js';
import type { CombatBalance } from '../src/combat/types.js';
import { ROBBER_TIMINGS } from '../src/combat/robber-clips.js';
import {
  answerBlow, DEFAULT_TIMINGS, FightSim, fillTimings, judgeHit, PoseHistory, recastCells, recastRoutes,
  type Fighter, type PathQuery, type Quarry, type RobberEvent, type RobberSpawn,
} from '../src/fight-sim/index.js';

await RAPIER.init();
const DT = 1 / 60;
const tuning = balance.enemy;

/** A small flat yard, with optional walls (centre and half sizes). */
function yard(walls: Array<{ x: number; z: number; hx: number; hz: number }> = []): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0));
  for (const w of walls) world.createCollider(RAPIER.ColliderDesc.cuboid(w.hx, 1.5, w.hz).setTranslation(w.x, 1.5, w.z));
  world.step();
  return world;
}

/** Same numbers every run. */
function seeded(seed = 7): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function fight(world = yard()): FightSim {
  return new FightSim({ rapier: RAPIER, world, rand: seeded() });
}

const player = (x = 0, z = 0): Quarry => ({ id: 'p1', position: { x, y: 0, z }, alive: true });

/** Runs the fight for `seconds`, collecting every event. */
function run(sim: FightSim, seconds: number, quarries: Quarry[], each?: (t: number, events: RobberEvent[]) => void): RobberEvent[] {
  const all: RobberEvent[] = [];
  for (let t = DT; t <= seconds + 1e-9; t += DT) {
    sim.step(DT, sim.time + DT, quarries);
    const events = sim.takeEvents();
    all.push(...events);
    each?.(t, events);
  }
  return all;
}

const spawn = (id: string, x: number, z: number, extra: Partial<RobberSpawn> = {}): RobberSpawn => ({ id, kind: 'brawler', x, y: 0, z, ...extra });

test('timings: the fight times people from the stage 2 table and fills husks in', () => {
  const armed = DEFAULT_TIMINGS.kinds.armed!;
  const light = armed.swings.find(s => s.clip === 'light_1')!;
  // Stage 2's table, read from the model files.
  assert.equal(DEFAULT_TIMINGS.kinds.armed, ROBBER_TIMINGS.armed);
  assert.deepEqual(light, { clip: 'light_1', speed: 1.05, seconds: 0.3492, trackUntil: 0.1048, glowUntil: 0.1921, landsAt: 0.1572, recoveredAt: 0.3492 });
  assert.ok(DEFAULT_TIMINGS.kinds.bender!.cast, 'benders have a cast');
  // A table that leaves husks out has them filled in.
  const given = fillTimings({ clips: { light_1: { seconds: 0.5 } }, kinds: { armed } });
  assert.equal(given.kinds.armed, armed);
  assert.ok(given.kinds.husk!.swings.length > 0);
  assert.equal(given.clips.light_1!.seconds, 0.5);
  assert.equal(given.clips.husk_attack!.seconds, DEFAULT_TIMINGS.clips.husk_attack!.seconds);
});

test('taking a blow: the reaction follows the weight and where it landed', () => {
  const has = (c: string): boolean => DEFAULT_TIMINGS.clips[c] !== undefined;
  const light = answerBlow('light_1', false, false, { side: 'left', height: 'body' }, has, 0.5);
  assert.equal(light.weight, 'light');
  assert.equal(light.clip, 'react_body_l');
  assert.equal(light.reaction, true);
  assert.equal(answerBlow('light_1', false, false, { side: 'front', height: 'legs' }, has, 0.5).clip, 'react_legs');
  const last = answerBlow('heavy_4', false, false, { side: 'front', height: 'body' }, has, 0.5);
  assert.equal(last.weight, 'heavy');
  assert.equal(last.knockdown, true);
  assert.equal(last.clip, 'react_knockdown');
  const up = answerBlow('uppercut', false, false, { side: 'front', height: 'body' }, has, 0.5);
  assert.equal(up.weight, 'launch');
  assert.equal(up.flying, true);
  assert.ok(up.up > 0);
  assert.equal(answerBlow('light_1', false, true, { side: 'front', height: 'body' }, has, 0.9).clip, 'death');
});

test('states: a robber notices a player in range, chases, and closes in', () => {
  const sim = fight();
  const robber = sim.add(spawn('r1', 0, 8));
  const quarries = [player()];
  run(sim, 0.6, quarries);
  assert.ok(['chase', 'circle', 'attack'].includes(robber.state), robber.state);
  run(sim, 4, quarries);
  const d = Math.hypot(robber.position.x, robber.position.z);
  assert.ok(d < tuning.circleRadius + 1.5, `still ${d.toFixed(2)} m away`);
});

test('states: one that notices nobody stays idle; one led past its leash walks home', () => {
  const sim = fight();
  const blind = sim.add(spawn('r1', 0, 8, { notice: 0 }));
  const far = sim.add(spawn('r2', 40, 0, { home: { x: 0, y: 0, z: 0 }, leash: 30 }));
  far.setOn('p1');
  const events = run(sim, 1, [player(60, 0)]);
  assert.equal(blind.state, 'idle');
  assert.equal(far.state, 'return');
  assert.ok(far.position.x < 40, 'walking back toward home');
  assert.equal(events.filter(e => e.type === 'swing').length, 0);
});

test('states: a challenger walks up and waits without swinging until engaged; a fleeing one runs off', () => {
  const sim = fight();
  const robber = sim.add(spawn('r1', 0, 8));
  robber.challenge('p1');
  const quarries = [player()];
  const events = run(sim, 4, quarries);
  assert.equal(robber.state, 'challenge');
  assert.equal(events.filter(e => e.type === 'swing' || e.type === 'hit').length, 0);
  assert.ok(Math.hypot(robber.position.x, robber.position.z) < 3.5);
  robber.engage();
  assert.equal(robber.state, 'chase');
  const before = Math.hypot(robber.position.x, robber.position.z);
  robber.flee();
  run(sim, 1.5, quarries);
  assert.ok(Math.hypot(robber.position.x, robber.position.z) > before + 2, 'ran away from the player');
});

test('director and ring: a group spreads round the player and takes turns, never all at once', () => {
  const sim = fight();
  const foes = [sim.add(spawn('a', 0, 6)), sim.add(spawn('b', 5, -3)), sim.add(spawn('c', -5, -3)), sim.add(spawn('d', 3, 5))];
  const quarries = [player()];
  let most = 0;
  const events = run(sim, 12, quarries, () => {
    most = Math.max(most, foes.filter(f => f.attacking).length);
  });
  const swings = events.filter(e => e.type === 'swing');
  assert.ok(swings.length >= 2, `only ${swings.length} swings`);
  assert.ok(new Set(swings.map(e => e.robber)).size >= 2, 'more than one robber got a turn');
  assert.ok(most <= tuning.groupMaxAttackers, `${most} attacking at once`);
  const slots = foes.map(f => f.ringSlot).filter((s): s is number => s !== null);
  assert.equal(new Set(slots.map(s => s.toFixed(3))).size, slots.length, 'every robber has its own place');
  // Each swing reports when its blow lands and how long its warning glow shows, from the timing table.
  for (const s of swings) if (s.type === 'swing') assert.ok(s.landsAt > 0 && s.glowUntil > 0 && s.landsAt <= s.length);
});

test('pace: six robbers on a hero who never defends take about 80 of 120 health in the first 10 s', () => {
  // Swings last their real clip length; the pause between attack turns keeps six from shredding the hero in seconds.
  assert.equal(tuning.groupAttackGap, 0.8);
  let total = 0;
  const seeds = [7, 11, 23, 41];
  for (const seed of seeds) {
    const sim = new FightSim({ rapier: RAPIER, world: yard(), rand: seeded(seed) });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      sim.add(spawn(`r${i}`, Math.sin(a) * 6, Math.cos(a) * 6, { kind: 'robber' }));
    }
    total += run(sim, 10, [player()]).filter(e => e.type === 'hit').reduce((n, e) => n + (e as { damage: number }).damage, 0);
  }
  const mean = total / seeds.length;
  assert.ok(mean >= 65 && mean <= 100, `${mean.toFixed(0)} damage in 10 s`);
  assert.ok(mean < balance.hero.maxHealth, 'the hero is still standing');
});

test('taking a blow: flinch, knockdown and get-up, launch and stand, death', () => {
  const sim = fight();
  const r = sim.add(spawn('r1', 0, 3, { notice: 0 }));
  run(sim, 0.6, []);
  assert.equal(r.takeBlow({ move: 'light_1', hp: 90, by: 'p1', from: { x: 0, y: 0, z: 0 } }), false);
  assert.equal(r.state, 'stagger');
  assert.equal(r.target, 'p1', 'turns on whoever struck it');
  assert.ok(r.position.z > 3 - 1e-6);
  let events = run(sim, 0.4, []);
  assert.ok(r.position.z > 3.2, 'knocked away from the attacker');

  r.takeBlow({ move: 'heavy_4', hp: 70, by: 'p1', from: { x: 0, y: 0, z: 0 } });
  events = run(sim, 4, []);
  assert.ok(events.some(e => e.type === 'getup' && e.clip === 'react_getup'), 'gets up after a knockdown');

  r.takeBlow({ move: 'uppercut', hp: 50, by: 'p1', from: { x: r.position.x, y: 0, z: r.position.z - 1 } });
  let highest = r.position.y;
  events = run(sim, 4, [], () => { highest = Math.max(highest, r.position.y); });
  // 4.5 m/s up against 2.4 times gravity, as the browser throws it: about 0.4 m.
  assert.ok(highest > 0.3, `thrown only ${highest.toFixed(2)} m up`);
  assert.ok(events.some(e => e.type === 'getup' && e.clip === 'standing'), 'stands up after landing');
  assert.ok(Math.abs(r.position.y) < 0.1, 'back on the ground');

  // A move's own push and stun survive the flinch (the browser overwrote them).
  const z = r.position.z;
  r.takeBlow({ move: 'light_1', hp: 40, by: 'p1', from: { x: r.position.x, y: 0, z: z - 1 }, effect: { shove: { x: 0, y: 0, z: 9 }, stunSeconds: 2.5 } });
  assert.ok(r.span >= 2.5, 'the stun holds the stagger');
  run(sim, 0.3, []);
  assert.ok(r.position.z > z + 0.5, 'the push carried it');

  r.takeBlow({ move: 'light_1', hp: 0, by: 'p1' });
  assert.equal(r.alive, false);
  assert.equal(r.mover.collider.isEnabled(), false, 'a fallen body stops blocking');
});

test('taking a blow: a launch finisher throws; a parry cancels a swing before it lands', () => {
  const sim = fight();
  const r = sim.add(spawn('r1', 0, 3, { notice: 0 }));
  run(sim, 0.6, []);
  r.takeBlow({ move: 'light_3', hp: 80, by: 'p1', from: { x: 0, y: 0, z: 0 }, effect: { shove: { x: 0, y: 6, z: 3 }, launch: true }, finish: 'launch' });
  const events = sim.takeEvents();
  const blow = events.find(e => e.type === 'blow');
  assert.ok(blow && blow.type === 'blow' && blow.launch && blow.weight === 'launch');

  const sim2 = fight();
  const foe = sim2.add(spawn('r2', 0, 2));
  let parriedAt = -1;
  const after: RobberEvent[] = [];
  run(sim2, 6, [player()], (t, evs) => {
    if (parriedAt >= 0 && t - parriedAt < 0.5) after.push(...evs);
    if (parriedAt < 0 && evs.some(e => e.type === 'swing')) {
      sim2.parried('r2');
      parriedAt = t;
      after.push(...sim2.takeEvents());
    }
  });
  assert.ok(parriedAt >= 0, 'the robber swung');
  assert.ok(after.some(e => e.type === 'stagger' && e.parried), 'it reels from the parry');
  assert.equal(after.filter(e => e.type === 'hit').length, 0, 'the parried swing never lands');
  assert.ok(foe.alive);
});

test('wall: a robber running at a player behind a wall stops at the wall', () => {
  // A wall 0.4 m thick across the way, the player on one side, the robber on the other.
  const world = yard([{ x: 0, z: 3, hx: 8, hz: 0.2 }]);
  const sim = fight(world);
  const r = sim.add(spawn('r1', 0, 8));
  r.setOn('p1');
  const events = run(sim, 5, [player(0, 0)]);
  assert.ok(r.position.z >= 3.2 + 0.3, `went through to z=${r.position.z.toFixed(2)}`);
  assert.ok(r.position.z < 4.2, `never reached the wall: z=${r.position.z.toFixed(2)}`);
  assert.equal(events.filter(e => e.type === 'hit').length, 0);
});

test('wall: a swing that would reach is stopped by a wall between, and so is a player blow', () => {
  // A thin pane between two bodies standing within reach of each other.
  const world = yard([{ x: 0, z: 0.75, hx: 3, hz: 0.05 }]);
  const sim = fight(world);
  const r = sim.add(spawn('r1', 0, 1.5));
  r.setOn('p1');
  const events = run(sim, 6, [player(0, 0)]);
  assert.equal(events.filter(e => e.type === 'hit').length, 0, 'no blow through the pane');
  assert.ok(events.some(e => e.type === 'blocked'), 'the swing is reported as stopped');

  const rules = createCombatRules(balance.combat as unknown as CombatBalance);
  const history = new PoseHistory(1);
  const target = new PoseHistory(1);
  for (const t of [0, 0.5, 1]) { history.push(t, 0, 0, 0); target.push(t, 0, 1.4, Math.PI); }
  const attacker = (): Fighter => ({
    id: 'p1', element: 'IGNIS', weapon: 'sword', hush: false, tier: 9, alive: true, history,
    action: rules.createActionState(), swings: new Map(), lastSwing: -1,
  });
  const claim = { e: 'r1', m: 'light_1', sw: 1, t: 0.9, v: 0.95, lit: false };
  const body = { id: 'r1', alive: true, hp: 100, maxHp: 100, radius: 0.43, element: 'IGNIS', history: target };
  const open = judgeHit(rules, attacker(), body, claim, 1, {});
  assert.equal(open.ok, true, open.ok ? '' : open.reason);
  const walled = judgeHit(rules, attacker(), body, claim, 1, { space: sim.space });
  assert.deepEqual(walled, { ok: false, reason: 'wall' });
});

test('walk map: a robber cut off by a wall follows the Recast route round it', () => {
  // A wall 8 m wide across the way; Recast's answer (faked here) goes round its east end, from wherever it is asked.
  const world = yard([{ x: 0, z: 3, hx: 4, hz: 0.2 }]);
  const asked: unknown[] = [];
  const query: PathQuery = {
    computePath(start, end, options) {
      asked.push(options);
      const corners = [{ x: 5.2, y: 0, z: 4.6 }, { x: 5.2, y: 0, z: 1.4 }].filter(c => c.z < start.z - 0.3);
      return { success: true, path: [start, ...corners, end] };
    },
  };
  const sim = new FightSim({ rapier: RAPIER, world, rand: seeded(), routes: recastRoutes(query) });
  const r = sim.add(spawn('r1', 0, 8));
  r.setOn('p1');
  run(sim, 10, [player(0, 0)]);
  assert.ok(r.position.z < 2.5, `still behind the wall at z=${r.position.z.toFixed(2)}`);
  assert.ok(Math.hypot(r.position.x, r.position.z) < tuning.circleRadius + 1.5, 'reached the player');
  assert.deepEqual(asked[0], { halfExtents: { x: 1, y: 2, z: 1 }, maxPathPolys: 4096, maxStraightPathPoints: 2048 });

  // No route from Recast: no corners, the robber walks straight.
  assert.deepEqual(recastRoutes({ computePath: () => ({ success: false, path: [] }) }).route({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 1 }), []);
  // The body in Recast's cells, as measured for the walk map choice.
  assert.deepEqual(recastCells(), { cs: 0.15, ch: 0.05, walkableRadius: 3, walkableHeight: 36, walkableClimb: 5, walkableSlopeAngle: 40 });
});
