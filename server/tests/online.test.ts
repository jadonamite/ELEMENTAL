import test from 'node:test';
import assert from 'node:assert/strict';
import { YARD, HOUND_YARD } from './yard.js';
import { ZoneWorld, MAX_PLAYER_SPEED } from '../src/net/world.js';
import { onKill, type KillReport } from '../src/net/kill-hook.js';
import { REWIND_LIMIT } from '../src/net/hit-check.js';
import { SNAPSHOT_RATE } from '../src/net/constants.js';
import { identify } from '../src/rooms/ZoneRoom.js';
import { SPAWN_REGION, lastNationalPosition, rememberNationalPosition } from '../src/net/coordinates.js';
import { setTokenVerifier } from '../src/auth.js';
import { RemoteTrack, ServerClock, SNAPSHOT_HZ } from '../../shared/src/net/index.js';
import { balance } from '../src/net/balance.js';

const shaper = { accountId: 'acct_a', role: 'Shaper' as const, element: 'IGNIS' as const };
const other = { accountId: 'acct_b', role: 'Shaper' as const, element: 'AQUES' as const };

/** A world with the arena hound held still at (0, 8), and a player standing in reach facing it. */
function arena(now = 10) {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const hound = world.enemies.get('hound_1')!;
  // Keep the hound idle and far from noticing: tests place it by hand.
  hound.history.push(now - 1, hound.x, hound.z, Math.PI);
  hound.history.push(now, hound.x, hound.z, Math.PI);
  hound.facing = Math.PI;
  const a = world.join('A', shaper, now);
  world.move('A', { t: now, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, now);
  return { world, hound, a };
}

const hit = (move: string, sw: number, t: number, extra: Record<string, unknown> = {}) =>
  ({ e: 'hound_1', m: move, sw, t, v: t, lit: false, ...extra });

test('Snapshot rate agrees between server and client', () => {
  assert.equal(SNAPSHOT_RATE, SNAPSHOT_HZ);
});

test('Hit: a fair sword swing in reach lands, and the damage comes from the rules, not the message', () => {
  const { world, hound } = arena();
  const events = world.hit('A', { ...hit('light_1', 1, 10), damage: 9999 }, 10.05);
  const result = events.find(e => e.type === 'hit_result')!;
  assert.equal(result.ok, true, JSON.stringify(result));
  const sword = balance.combat.weapons.sword.light_1.damage;
  // Struck from in front of the hound: no weak-spot bonus.
  assert.equal(hound.hp, hound.tune.maxHealth - sword);
  const shared = events.find(e => e.type === 'enemy_hit')!;
  assert.equal(shared.type === 'enemy_hit' && shared.hp, hound.hp);
});

test('Forged hit: out of reach is rejected and the hound is untouched', () => {
  const { world, hound } = arena();
  world.move('A', { t: 10.5, x: 0, y: 0, z: 0, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10.5);
  const events = world.hit('A', hit('light_1', 1, 10.5), 10.55);
  const result = events[0]!;
  assert.equal(result.type === 'hit_result' && result.ok, false);
  assert.equal(result.type === 'hit_result' && result.reason, 'out_of_reach');
  assert.equal(hound.hp, hound.tune.maxHealth);
});

test('Forged hit: a second heavy swing inside its cooldown is rejected', () => {
  const { world, hound } = arena();
  const first = world.hit('A', hit('heavy_1', 1, 10), 10.02)[0]!;
  assert.equal(first.type === 'hit_result' && first.ok, true);
  const afterFirst = hound.hp;
  // heavy_1 cools for 1.2 s; a new swing 0.3 s later is too soon.
  const second = world.hit('A', hit('heavy_1', 2, 10.3), 10.32)[0]!;
  assert.equal(second.type === 'hit_result' && second.reason, 'cooldown');
  assert.equal(hound.hp, afterFirst);
  // Once it has cooled, the next swing lands.
  const third = world.hit('A', hit('heavy_1', 3, 11.3), 11.32)[0]!;
  assert.equal(third.type === 'hit_result' && third.ok, true);
});

test('Forged hit: claiming an old swing time to dodge the cooldown does not work', () => {
  const { world } = arena();
  world.hit('A', hit('heavy_1', 1, 10), 10.02);
  // Swing 2 claims it started before swing 1: the gap is negative, so still inside the cooldown.
  const back = world.hit('A', hit('heavy_1', 2, 9.5, { v: 10.3 }), 10.32)[0]!;
  assert.equal(back.type === 'hit_result' && back.ok, false);
});

test('Forged hit: the same swing cannot strike the same hound twice', () => {
  const { world } = arena();
  world.hit('A', hit('light_1', 1, 10), 10.02);
  const again = world.hit('A', hit('light_1', 1, 10), 10.04)[0]!;
  assert.equal(again.type === 'hit_result' && again.reason, 'repeat');
});

test('Forged hit: facing away from the hound is out of line', () => {
  const { world } = arena();
  world.move('A', { t: 10.1, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: Math.PI, a: 'idle', r: 1 }, 10.1);
  const r = world.hit('A', hit('light_1', 1, 10.1), 10.12)[0]!;
  assert.equal(r.type === 'hit_result' && r.reason, 'out_of_line');
});

test('Forged hit: a view time older than the rewind limit, or in the future, is stale', () => {
  const { world } = arena(20);
  const old = world.hit('A', hit('light_1', 1, 20 - REWIND_LIMIT - 0.2), 20)[0]!;
  assert.equal(old.type === 'hit_result' && old.reason, 'stale');
  const future = world.hit('A', hit('light_1', 2, 21), 20)[0]!;
  assert.equal(future.type === 'hit_result' && future.reason, 'stale');
});

test('Forged hit: a Hush cannot bend, an unknown move and a malformed message are refused', () => {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const hound = world.enemies.get('hound_1')!;
  hound.history.push(10, 0, 8, Math.PI);
  world.join('H', { accountId: 'hush', role: 'Hush', element: 'TERRA' }, 10);
  world.move('H', { t: 10, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
  const bend = world.hit('H', { e: 'hound_1', m: 'bend_palm', sw: 1, t: 10, v: 10, lit: true }, 10.02)[0]!;
  assert.equal(bend.type === 'hit_result' && bend.reason, 'wrong_element');
  const unknown = world.hit('H', { e: 'hound_1', m: 'instant_kill', sw: 2, t: 10, v: 10 }, 10.02)[0]!;
  assert.equal(unknown.type === 'hit_result' && unknown.reason, 'unknown_move');
  const junk = world.hit('H', { e: 5, m: null }, 10.02)[0]!;
  assert.equal(junk.type === 'hit_result' && junk.reason, 'invalid_input');
  assert.equal(hound.hp, hound.tune.maxHealth);
});

test('Hit: the server judges against where the hound was when the attacker saw it', () => {
  const { world, hound } = arena(10);
  // The hound has since run 6 m away; the attacker saw it at 10.0, when it was in reach.
  hound.x = 0; hound.z = 14;
  hound.history.push(10.2, 0, 14, Math.PI);
  const r = world.hit('A', hit('light_1', 1, 10), 10.2)[0]!;
  assert.equal(r.type === 'hit_result' && r.ok, true, JSON.stringify(r));
});

test('Two players hit the same hound: one health, seen by both, and the kill goes to the hook once', () => {
  const kills: KillReport[] = [];
  const stop = onKill(k => kills.push(k));
  const { world, hound } = arena(10);
  world.join('B', other, 10);
  world.move('B', { t: 10, x: 1, y: 0, z: 6.5, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
  let t = 10;
  let sw = 0;
  const hp: number[] = [];
  while (hound.alive && t < 40) {
    for (const who of ['A', 'B']) {
      sw++;
      const ev = world.hit(who, hit('heavy_1', sw, t), t + 0.02);
      for (const e of ev) if (e.type === 'enemy_hit') hp.push(e.hp);
    }
    t += 1.3;
    hound.history.push(t, hound.x, hound.z, hound.facing);
    world.move('A', { t, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, t);
    world.move('B', { t, x: 1, y: 0, z: 6.5, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, t);
  }
  stop();
  assert.equal(hound.alive, false);
  // Every reported health is lower than the one before: one pool, never two.
  for (let i = 1; i < hp.length; i++) assert.ok(hp[i]! < hp[i - 1]!);
  assert.equal(hp[hp.length - 1], 0);
  assert.equal(kills.length, 1);
  const k = kills[0]!;
  assert.equal(k.kind, 'hound');
  assert.equal(k.zone, YARD);
  assert.ok(k.damageBy.acct_a! > 0 && k.damageBy.acct_b! > 0);
  assert.equal(k.damageBy.acct_a! + k.damageBy.acct_b!, hound.tune.maxHealth);
  // A dead hound takes no more hits.
  const late = world.hit('A', hit('light_1', ++sw, t), t + 0.02)[0]!;
  assert.equal(late.type === 'hit_result' && late.reason, 'target_dead');
});

test('Movement: a report farther than a body can run is refused and counted', () => {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const p = world.join('A', shaper, 0);
  assert.equal(world.move('A', { t: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 0), true);
  assert.equal(world.move('A', { t: 0.05, x: 0.3, y: 0, z: 0, vx: 6, vz: 0, f: 0, a: 'run', r: 1 }, 0.05), true);
  assert.equal(world.move('A', { t: 0.1, x: 40, y: 0, z: 0, vx: 0, vz: 0, f: 0, a: 'run', r: 1 }, 0.1), false);
  assert.equal(p.x, 0.3);
  assert.equal(p.refusedMoves, 1);
  assert.equal(world.move('A', { t: 0.15, x: Number.NaN, y: 0, z: 0, vx: 0, vz: 0, f: 0, a: 'run', r: 1 }, 0.15), false);
  // A reported velocity faster than a body is capped.
  world.move('A', { t: 0.2, x: 0.6, y: 0, z: 0, vx: 500, vz: 0, f: 0, a: 'run', r: 1 }, 0.2);
  assert.ok(Math.hypot(p.vx, p.vz) <= MAX_PLAYER_SPEED + 1e-9);
});

test('Enemies: the hound notices, closes in and bites a player standing near it', () => {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  world.join('A', shaper, 0);
  world.move('A', { t: 0, x: 0, y: 0, z: 2, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 0);
  let hurt = 0;
  for (let t = 0; t < 20; t += 0.05) {
    for (const e of world.step(0.05, t)) if (e.type === 'hurt') hurt += e.d;
  }
  assert.ok(hurt >= balance.monsters.emberHound.biteDamage, `bitten for ${hurt}`);
  assert.ok(world.players.get('A')!.hp < world.players.get('A')!.maxHp);
});

test('Enemies: a raised guard facing the hound takes the guard share of a bite', () => {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const p = world.join('A', shaper, 0);
  world.move('A', { t: 0, x: 0, y: 0, z: 2, vx: 0, vz: 0, f: 0, a: 'block', r: 1, g: true }, 0);
  const taken = p.takeStrike({ enemy: 'hound_1', target: 'A', damage: 18, fromX: 0, fromZ: 3 }, 1);
  assert.equal(taken, 18 * balance.hero.blockDamageScale);
  const behind = p.takeStrike({ enemy: 'hound_1', target: 'A', damage: 18, fromX: 0, fromZ: 0 }, 1);
  assert.equal(behind, 18);
});

test('Login: a token becomes the stored account and its rising; guests join in production unless switched off', async () => {
  setTokenVerifier(async () => { throw new Error('bad token'); });
  await assert.rejects(identify({}, 'forged'), /bad token/);
  setTokenVerifier(async () => ({ userId: `user_never_rose_${Date.now()}` }));
  await assert.rejects(identify({}, 'tok'), /has not risen/);
  setTokenVerifier(null);
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const live = await identify({ element: 'IGNIS', chroma: 500 }, null);
  assert.match(live.accountId, /^guest:/);
  assert.equal(live.forcedCarry, undefined, 'a guest cannot set carried chroma in production');
  rememberNationalPosition(live.accountId, SPAWN_REGION, { x: 0, y: 0, z: 0 });
  assert.equal(lastNationalPosition(live.accountId), undefined, 'a guest is not resumed');
  process.env.ELEMENTS_ALLOW_GUESTS = '0';
  await assert.rejects(identify({ element: 'AURA' }, null), /Login required/);
  delete process.env.ELEMENTS_ALLOW_GUESTS;
  process.env.NODE_ENV = before;
  const guest = await identify({ element: 'aura', role: 'Hush' }, null);
  assert.equal(guest.element, 'AURA');
  assert.equal(guest.role, 'Hush');
  assert.match(guest.accountId, /^guest:/);
});

/** A runner at 5.5 m/s going east for 2 s, then turning sharply north. */
function runner(t: number) {
  const speed = 5.5;
  if (t < 2) return { x: speed * t, z: 0, vx: speed, vz: 0 };
  return { x: speed * 2, z: speed * (t - 2), vx: 0, vz: speed };
}

test('Smoothing: a runner who turns is drawn on their real path, at the moment being drawn', () => {
  const track = new RemoteTrack();
  let worst = 0;
  // Samples arrive 0.2 s after they were taken, 20 a second, with 30 ms of jitter.
  const queue: Array<{ arrive: number; at: number }> = [];
  for (let k = 0; k * 0.05 < 5; k++) queue.push({ at: k * 0.05, arrive: k * 0.05 + 0.2 + ((k * 7) % 4) * 0.01 });
  for (let i = 0; i < 300; i++) {
    const now = i / 60;
    while (queue.length && queue[0]!.arrive <= now) {
      const s = queue.shift()!;
      const r = runner(s.at);
      track.push({ at: s.at, x: r.x, y: 0, z: r.z, vx: r.vx, vz: r.vz, facing: 0 }, now);
    }
    if (!track.ready) continue;
    const shown = track.update(now, 1 / 60);
    const truth = runner(now - track.behind());
    if (i > 40) worst = Math.max(worst, Math.hypot(shown.x - truth.x, shown.z - truth.z));
  }
  assert.ok(worst < 0.3, `worst ${worst}`);
});

test('Smoothing: the server clock estimate trusts the quickest round trip', () => {
  const clock = new ServerClock();
  clock.sample(100, 100.3, 50.2); // slow trip
  clock.sample(101, 101.1, 51.05); // quick trip: server was 50 s behind
  assert.ok(Math.abs(clock.now(102) - 52) < 0.01);
  assert.ok(Math.abs(clock.rtt - 0.1) < 1e-9);
});

test('Forged hit: a move above the player\'s tier is refused; a move within it lands', () => {
  const now = 10;
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const hound = world.enemies.get('hound_1')!;
  hound.history.push(now - 1, hound.x, hound.z, Math.PI);
  hound.history.push(now, hound.x, hound.z, Math.PI);
  hound.facing = Math.PI;
  world.join('T', { ...shaper, accountId: 'acct_tiro', tier: 1 }, now);
  world.move('T', { t: now, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, now);
  const heavy = world.hit('T', hit('heavy_1', 1, now), now + 0.05)[0]!;
  assert.equal(heavy.type === 'hit_result' && heavy.reason, 'tier');
  assert.equal(hound.hp, hound.tune.maxHealth);
  const light = world.hit('T', hit('light_1', 2, now + 0.1), now + 0.15)[0]!;
  assert.equal(light.type === 'hit_result' && light.ok, true, JSON.stringify(light));
});

test('Mark and burst: the server keeps the mark, and only a real mark makes Fire Slam a burst', () => {
  // Fire Slam alone, as a baseline.
  const plain = arena();
  const p1 = plain.world.hit('A', hit('ground_pound', 1, 10), 10.02)[0]!;
  assert.equal(p1.type === 'hit_result' && p1.ok, true, JSON.stringify(p1));
  const slam = plain.hound.tune.maxHealth - plain.hound.hp;

  // A claim cannot make itself a burst: extra fields are ignored.
  const forged = arena();
  const f1 = forged.world.hit('A', hit('ground_pound', 1, 10, { combo: 'burst', marked: true }), 10.02)[0]!;
  assert.equal(f1.type === 'hit_result' && f1.combo, undefined);
  assert.equal(forged.hound.tune.maxHealth - forged.hound.hp, slam);

  // Cinder marks; Fire Slam then sets the mark off for more.
  const { world, hound } = arena();
  const mark = world.hit('A', hit('bend_palm', 1, 10), 10.02)[0]!;
  assert.equal(mark.type === 'hit_result' && mark.combo, 'marked', JSON.stringify(mark));
  const before = hound.hp;
  const burst = world.hit('A', hit('ground_pound', 2, 10.5), 10.52)[0]!;
  assert.equal(burst.type === 'hit_result' && burst.combo, 'burst', JSON.stringify(burst));
  const dealt = before - hound.hp;
  assert.ok(dealt > slam, `burst ${dealt} beats plain ${slam}`);
  assert.ok(Math.abs(dealt - Math.round(slam * balance.combat.marks.burstScale)) <= 1);
});

test('Mark and burst: a mark runs out, and belongs to the player who left it', () => {
  const { world, hound } = arena();
  world.hit('A', hit('bend_palm', 1, 10), 10.02);
  world.join('B', other, 10);
  world.move('B', { t: 10, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
  const theirs = world.hit('B', hit('uppercut', 1, 10.3), 10.32)[0]!;
  assert.equal(theirs.type === 'hit_result' && theirs.combo, undefined, 'B cannot set off A\'s mark');
  const late = 10 + balance.combat.marks.seconds + 0.5;
  world.move('A', { t: late, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, late);
  hound.history.push(late, hound.x, hound.z, Math.PI);
  const r = world.hit('A', hit('ground_pound', 2, late), late + 0.02)[0]!;
  assert.equal(r.type === 'hit_result' && r.ok, true, JSON.stringify(r));
  assert.equal(r.type === 'hit_result' && r.combo, undefined, 'expired');
});

test('Chain blows: each press the server judges by its own numbers and cooldown', () => {
  const { world, hound } = arena();
  let hp = hound.hp;
  // A light chain, one press after another: each blow its own move, each judged on its own.
  ['light_1', 'light_2', 'light_3', 'light_4', 'light_5'].forEach((move, i) => {
    const r = world.hit('A', hit(move, i + 1, 10 + i * 0.5), 10.02 + i * 0.5)[0]!;
    assert.equal(r.type === 'hit_result' && r.ok, true, `${move} ${JSON.stringify(r)}`);
    const swords = balance.combat.weapons.sword as Record<string, { damage: number }>;
    assert.equal(hp - hound.hp, swords[move]!.damage, move);
    hp = hound.hp;
  });
  const fresh = arena().world;
  const first = fresh.hit('A', hit('heavy_4', 1, 10), 10.02)[0]!;
  assert.equal(first.type === 'hit_result' && first.ok, true, JSON.stringify(first));
  const again = fresh.hit('A', hit('heavy_4', 2, 10.4), 10.42)[0]!;
  assert.equal(again.type === 'hit_result' && again.reason, 'cooldown');
});

test('Bending chain online: a bending move chained inside the window skips its cooldown; unchained it is refused', () => {
  // A tier-5 bender with a full meter: a second Pyre 0.6 s after the first is a chain link the meter pays for.
  const chain = (meter: number) => {
    const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
    const hound = world.enemies.get('hound_1')!;
    hound.history.push(9, hound.x, hound.z, Math.PI);
    hound.history.push(10, hound.x, hound.z, Math.PI);
    const a = world.join('A', { ...shaper, tier: 5 }, 10);
    world.move('A', { t: 10, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
    a.bend.meter = meter;
    // The browser tells the room each bending move as it starts (as it does online), then claims its hit.
    const results = [10, 10.6].map((t, i) => {
      world.act('A', { k: 'move', m: 'uppercut', sw: i + 1, t }, t);
      return world.hit('A', hit('uppercut', i + 1, t), t + 0.02)[0]!;
    });
    return { results, meter: a.bend.meter };
  };
  const full = chain(100);
  assert.equal(full.results[0]!.type === 'hit_result' && full.results[0]!.ok, true, JSON.stringify(full.results[0]));
  assert.equal(full.results[1]!.type === 'hit_result' && full.results[1]!.ok, true, `chained: ${JSON.stringify(full.results[1])}`);
  const empty = chain(0);
  assert.equal(empty.results[1]!.type === 'hit_result' && empty.results[1]!.reason, 'cooldown', 'no meter, no chain');
});

test('Bending chain online: the server works the chain out itself when the browser never said the move started', () => {
  const world = new ZoneWorld(YARD, () => 0.5, HOUND_YARD);
  const hound = world.enemies.get('hound_1')!;
  hound.history.push(9, hound.x, hound.z, Math.PI);
  hound.history.push(10, hound.x, hound.z, Math.PI);
  const a = world.join('A', { ...shaper, tier: 5 }, 10);
  world.move('A', { t: 10, x: 0, y: 0, z: 6, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
  a.bend.meter = 100;
  const first = world.hit('A', hit('uppercut', 1, 10), 10.02)[0]!;
  const second = world.hit('A', hit('uppercut', 2, 10.6), 10.62)[0]!;
  assert.equal(first.type === 'hit_result' && first.ok, true);
  assert.equal(second.type === 'hit_result' && second.ok, true, JSON.stringify(second));
  // The meter paid for one link (the first Pyre spent its own cost from it).
  assert.ok(a.bend.meter < 100 - 25);
});
