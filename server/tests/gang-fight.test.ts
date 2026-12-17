import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { balance as shared } from '../src/net/balance.js';
import { SPAWN_REGION } from '../src/net/coordinates.js';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import type { Person } from '../src/net/people.js';
import { ZoneWorld } from '../src/net/world.js';

const tuning = shared.enemy;
const DT = 1 / 20;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A street with one hero and `n` robbers set on him, bunched on one side. */
function gang(n: number) {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const world = new ZoneWorld(SPAWN_REGION, () => 0.5);
  world.enemies.clear();
  createOrGetAccount('dev_hero');
  const hero = world.join('hero', { accountId: 'dev_hero', role: 'Shaper', element: 'IGNIS' }, 0);
  hero.x = -25; hero.z = 0;
  // An invulnerable hero, so the fight runs the whole test.
  hero.takeStrike = () => 0;
  const robbers: Person[] = [];
  for (let i = 0; i < n; i++) {
    const r = world.person({ id: `robber_${i}`, kind: 'robber', x: hero.x + 6 + i * 0.4, z: hero.z + (i - n / 2) * 0.5 });
    r.target = hero.id;
    robbers.push(r);
  }
  return { world, hero, robbers };
}

test('gang fight: six robbers spread into a ring round the hero instead of bunching on one side', () => {
  const { world, hero, robbers } = gang(6);
  for (let t = 0; t < 12; t += DT) world.step(DT, t);
  const waiting = robbers.filter(r => r.state === 'circle');
  assert.ok(waiting.length >= 3, `waiting on the ring: ${waiting.length}`);
  const bearings = robbers.map(r => Math.atan2(r.x - hero.x, r.z - hero.z)).sort((a, b) => a - b);
  let widest = 0;
  bearings.forEach((b, i) => { widest = Math.max(widest, wrap((bearings[(i + 1) % bearings.length]! - b + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI); });
  // Bunched on one side, the empty arc would be most of the circle; on a ring of six it is near a sixth.
  assert.ok(widest < Math.PI, `largest empty arc round the hero: ${widest.toFixed(2)} rad`);
});

test('gang fight: at most two hold a turn at once, from clearly different sides, and the waiting ones fake swings', () => {
  // A light swing lasts a third of a second, so two swings seldom overlap; two turns (closing in and swinging) do.
  const { world, hero, robbers } = gang(6);
  let most = 0, pairs = 0, feints = 0;
  const seen = new Set<string>();
  for (let t = 0; t < 30; t += DT) {
    world.step(DT, t);
    most = Math.max(most, robbers.filter(r => r.state === 'attack').length);
    const turns = robbers.filter(r => r.robber.mayAttack);
    assert.ok(turns.length <= tuning.groupMaxAttackers, `${turns.length} turns at once`);
    if (turns.length === 2) {
      pairs++;
      const [a, b] = turns.map(r => Math.atan2(r.x - hero.x, r.z - hero.z)) as [number, number];
      assert.ok(Math.abs(wrap(a - b)) >= tuning.groupPairAngle - 0.35, `two turns from ${Math.abs(wrap(a - b)).toFixed(2)} rad apart`);
    }
    for (const r of robbers) if (r.state === 'feint' && !seen.has(`${r.id}@${Math.floor(t)}`)) { seen.add(`${r.id}@${Math.floor(t)}`); feints++; }
  }
  assert.ok(most <= 2, `most swinging at once: ${most}`);
  assert.ok(pairs > 0, 'two robbers sometimes hold turns together');
  assert.ok(feints > 0, 'waiting robbers fake swings');
});

test('gang fight: a robber brought in by an encounter stays down; only the zone\'s own residents stand up again', () => {
  const { world, robbers } = gang(1);
  const robber = robbers[0]!;
  robber.wound(1000, 'hero');
  assert.equal(robber.alive, false);
  const back = tuning.corpseSeconds + tuning.sinkSeconds + tuning.respawnSeconds + 10;
  let t = 0;
  for (; t < back + 5; t += DT) world.step(DT, t);
  assert.equal(robber.alive, false, 'the street gang does not come back');
  const resident = world.person({ id: 'resident', kind: 'robber', x: 0, z: 0, revives: true });
  world.step(DT, t);
  resident.wound(1000, 'hero');
  const fell = t;
  for (; t < fell + back + 1; t += DT) world.step(DT, t);
  assert.equal(resident.alive, true, 'a resident stands up again at home');
});
