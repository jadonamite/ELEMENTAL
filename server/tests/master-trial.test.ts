import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CLIMB, NATION_INTROS } from '@elements/shared';
import { createOrGetRising, getRising, migrateDatabase, setDatabase } from '../src/db.js';
import { grantPlayerStartingPurse } from '../src/economy/ledgerService.js';
import { climbTerms, enrol, recordWin } from '../src/economy/climbService.js';
import { ZoneWorld } from '../src/net/world.js';
import { ZoneEconomy } from '../src/net/zone-economy.js';
import { masterPostIn } from '../src/story/masterTrial.js';

const POST = NATION_INTROS.IGNIS.master.post!;

function setup(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  for (const id of ['climber', 'other']) {
    createOrGetRising(id, () => 0, db);
    db.prepare("UPDATE risings SET role = 'Shaper', element = 'IGNIS' WHERE account_id = ?").run(id);
    grantPlayerStartingPurse(id, db);
  }
  return db;
}

/** Qualifies the climber for tier 2 and pays the master's fee, as the master post does over HTTP. */
function paid(db: DatabaseSync): void {
  for (let i = 0; i < CLIMB.winsToQualify['2']!; i++) recordWin('climber', db);
  assert.equal(enrol('climber', true, db).outcome, 'accepted');
}

const trialNews = (economy: ZoneEconomy, events = economy.drain()) => events.filter(e => e.type === 'trial').map(e => e.body);

test('the master keeps a post in Sindr and in each home town', () => {
  assert.deepEqual(masterPostIn('sindr'), { master: 'master_ignis', x: POST.x, z: POST.z, facing: POST.facing });
  assert.equal(masterPostIn('keld')?.master, 'master_aques');
  assert.equal(masterPostIn('chromara'), null);
});

test('a paid trial is fought on the server: only its fighter can strike the challenger, and its fall raises the tier', () => {
  const db = setup();
  const world = new ZoneWorld('sindr', () => 0.5);
  const economy = new ZoneEconomy(world, db, Date.now, () => 0.5);
  try {
    const hero = world.join('hero', { accountId: 'climber', role: 'Shaper', element: 'IGNIS', tier: 1 }, 10);
    world.join('rival', { accountId: 'other', role: 'Shaper', element: 'IGNIS', tier: 1 }, 10);
    hero.x = POST.x; hero.z = POST.z + 2;

    // Nothing is set before the fee is paid, nor away from the post.
    assert.deepEqual(economy.trial('hero')[0]?.body, { outcome: 'refused', error: "Pay the master's fee first" });
    paid(db);
    hero.x = POST.x + 30;
    assert.deepEqual(economy.trial('hero')[0]?.body, { outcome: 'refused', error: "Stand at the master's post" });
    hero.x = POST.x;

    const started = economy.trial('hero')[0]!.body as { outcome: string; enemyId: string; next: number };
    assert.equal(started.outcome, 'started');
    assert.equal(started.next, 2);
    assert.equal(economy.trial('hero')[0]?.body.outcome, 'refused', 'one trial at a time');
    const challenger = world.enemies.get(started.enemyId)!;
    assert.equal(challenger.kind, CLIMB.trialKind);
    assert.equal(challenger.maxHp, CLIMB.trialHealth['2']);

    for (let t = 10; t < 11; t += 0.05) world.step(0.05, t);
    let time = 11, swing = 0;
    // Someone else's blow is refused: the trial is the climber's alone.
    const other = world.players.get('rival')!;
    other.x = challenger.x; other.y = challenger.y; other.z = challenger.z - 1;
    other.history.push(time, other.x, other.z, 0, other.y);
    challenger.history.push(time, challenger.x, challenger.z, Math.PI, challenger.y);
    const refused = world.hit('rival', { e: challenger.id, m: 'light_1', sw: ++swing, t: time, v: time, lit: false }, time + 0.02)[0]!;
    assert.equal(refused.type === 'hit_result' && refused.reason, 'story_reserved');

    for (let blows = 0; challenger.alive && blows < 100; blows++) {
      time += 2;
      hero.x = challenger.x; hero.y = challenger.y; hero.z = challenger.z - 1; hero.hp = hero.maxHp;
      hero.history.push(time, hero.x, hero.z, 0, hero.y);
      challenger.history.push(time, challenger.x, challenger.z, Math.PI, challenger.y);
      const verdict = world.hit('hero', { e: challenger.id, m: 'light_1', sw: ++swing, t: time, v: time, lit: false }, time + 0.02)[0]!;
      assert.equal(verdict.type === 'hit_result' && verdict.ok, true, JSON.stringify(verdict));
    }
    assert.equal(challenger.alive, false);
    const events = economy.drain();
    assert.deepEqual(trialNews(economy, events), [{ outcome: 'won', tier: 2 }]);
    assert.equal(events.filter(e => e.type === 'loot_new').length, 0, "the master's challenger carries nothing");
    assert.equal(getRising('climber', db)?.tier, 2);
    assert.equal(hero.tier, 2);
    assert.equal(climbTerms('climber', db).paid, false);
    economy.masterTrials.reap();
    assert.equal(world.enemies.has(started.enemyId), false, 'the fallen challenger is taken off');
  } finally { economy.dispose(); db.close(); }
});

test('a fighter who falls loses the trial; the challenger leaves and the fee stays paid', () => {
  const db = setup();
  const world = new ZoneWorld('sindr', () => 0.5);
  const economy = new ZoneEconomy(world, db, Date.now, () => 0.5);
  try {
    const hero = world.join('hero', { accountId: 'climber', role: 'Shaper', element: 'IGNIS', tier: 1 }, 10);
    hero.x = POST.x; hero.z = POST.z + 2;
    paid(db);
    const started = economy.trial('hero')[0]!.body as { enemyId: string };
    economy.death('hero');
    assert.deepEqual(trialNews(economy), [{ outcome: 'lost' }]);
    assert.equal(world.enemies.has(started.enemyId), false);
    assert.equal(climbTerms('climber', db).paid, true);
    assert.equal(getRising('climber', db)?.tier, CLIMB.startTier);
  } finally { economy.dispose(); db.close(); }
});
