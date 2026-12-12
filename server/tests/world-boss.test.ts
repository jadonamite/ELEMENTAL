import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  BEND_MOVE_IDS, BOSS_EPOCH, BOSS_MOVES, bossMaxHealth, EDGE_BONUS, FINAL_BLOW_SHARE, HOLLOW, PHASE_DAYS, rewardPurse,
  RIVAL_GUILD_ACCOUNT_ID, SAME_PENALTY, SURGE_MONSTER, SURGE_SHARD_PRICE, TREASURY_ACCOUNT_ID,
} from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import { bossTally, getAccountBalance, getBossBar, recordTransaction, strikeBoss, quoteMerchantTrade, getAllMerchants } from '../src/economy/index.js';
import { bossAwake, resetHollows, setBossClock } from '../src/net/boss-hub.js';
import { behindPillar, ServerBoss } from '../src/net/boss.js';
import { surge } from '../src/net/enemies.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { HOLLOW_CLOSE_GRACE, ZoneBoss } from '../src/net/zone-boss.js';
import type { EconEvent } from '../src/net/zone-economy.js';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
/** A morning rising in each phase: IGNIS, AQUES, TERRA, AURA. */
const rising = (phase: number) => BOSS_EPOCH + phase * PHASE_DAYS * DAY + 6.5 * HOUR;

function freshDb(treasury = 10_000): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  resetHollows();
  createOrGetAccount(TREASURY_ACCOUNT_ID, db);
  const held = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  if (held < treasury) recordTransaction({ from: 'genesis', to: TREASURY_ACCOUNT_ID, amount: treasury - held, reason: 'genesis' }, db);
  return db;
}

const who = (accountId: string, element: Identity['element'] = 'IGNIS', role: Identity['role'] = 'Shaper'): Identity => ({ accountId, role, element });

/** A copy of the Hollow with one fighter standing in sword reach of the boss's feet, facing it. */
function hollow(db: DatabaseSync, now = 10, element: Identity['element'] = 'IGNIS') {
  const world = new ZoneWorld('hollow', () => 0.5);
  const purse = (id: string): EconEvent[] => [{ to: id, type: 'purse', body: {} }];
  const zone = new ZoneBoss(world, purse, db, () => 0.5);
  const boss = zone.boss;
  boss.history.push(now - 1, boss.x, boss.z, Math.PI);
  boss.history.push(now, boss.x, boss.z, Math.PI);
  const p = world.join('A', who('acct_a', element), now);
  world.move('A', { t: now, x: 0, y: 0, z: -4.5, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, now);
  return { world, zone, boss, p };
}

test('The bar: blows chip it and are tallied; the final blow pays out of the treasury and it returns stronger', () => {
  const db = freshDb(10_000);
  const held = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  const rivalBefore = getAccountBalance(RIVAL_GUILD_ACCOUNT_ID, db);
  const bar = getBossBar(db);
  assert.equal(bar.hp, bossMaxHealth(0));
  strikeBoss({ accountId: 'a', damage: bar.hp - 500 }, db);
  strikeBoss({ accountId: RIVAL_GUILD_ACCOUNT_ID, damage: 300 }, db);
  const last = strikeBoss({ accountId: 'b', damage: 9999 }, db);
  assert.equal(last.dealt, 200, 'a blow past the bar counts only what was left');
  assert.ok(last.fall);
  const purse = rewardPurse(held);
  assert.equal(last.fall.purse, purse);
  assert.equal(last.fall.finalBlow, 'b');
  const bonus = Math.floor(purse * FINAL_BLOW_SHARE);
  assert.ok(getAccountBalance('b', db) >= bonus, 'the final blow carries the bonus');
  const rivalGot = getAccountBalance(RIVAL_GUILD_ACCOUNT_ID, db) - rivalBefore;
  assert.ok(getAccountBalance('a', db) > rivalGot, 'shares follow the damage');
  assert.ok(rivalGot > 0, 'the rival guild is paid on the ledger like anyone');
  const paid = getAccountBalance('a', db) + getAccountBalance('b', db) + rivalGot;
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), held - paid);
  const next = getBossBar(db);
  assert.equal(next.generation, 1);
  assert.equal(next.hp, bossMaxHealth(1));
  assert.ok(next.maxHp > bar.maxHp, 'it returns stronger');
  assert.equal(bossTally(1, db).size, 0, 'a new return starts a new tally');
  assert.equal(bossTally(0, db).get('a'), bar.hp - 500, 'the old tally is kept');
});

test('It wakes at its hours and sleeps once felled until the next rising', () => {
  const db = freshDb();
  const bar = getBossBar(db);
  setBossClock(() => rising(0));
  assert.equal(bossAwake(bar), true);
  setBossClock(() => rising(0) + 5 * HOUR);
  assert.equal(bossAwake(bar), false, 'between risings the road gate is shut');
  setBossClock(() => rising(0));
  assert.equal(bossAwake({ ...bar, fellAt: rising(0) - 10 * 60_000 }), false, 'felled in this rising: it sleeps');
  assert.equal(bossAwake({ ...bar, fellAt: rising(0) - DAY }), true, 'felled yesterday: up again');
  process.env.ELEMENTS_BOSS_RISEN = 'always';
  setBossClock(() => rising(0) + 5 * HOUR);
  assert.equal(bossAwake(bar), true, 'held up for trying it out');
  delete process.env.ELEMENTS_BOSS_RISEN;
  setBossClock(null);
});

test('In the Hollow: a fair sword blow lands on the world bar, and every copy shares it', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const { world, zone, boss } = hollow(db);
  const out = world.hit('A', { e: boss.id, m: 'light_1', sw: 1, t: 10, v: 10, lit: false }, 10.05);
  const result = out.find((e) => e.type === 'hit_result')!;
  assert.equal(result.type === 'hit_result' && result.ok, true, JSON.stringify(result));
  const dealt = result.type === 'hit_result' ? result.damage! : 0;
  assert.ok(dealt > 0);
  assert.equal(getBossBar(db).hp, bossMaxHealth(0) - dealt);
  // A second copy of the arena reads the same bar.
  const other = new ZoneWorld('hollow', () => 0.5);
  const second = new ZoneBoss(other, () => [], db, () => 0.5);
  assert.equal(second.boss.hp, getBossBar(db).hp);
  assert.equal(zone.boss.hp, getBossBar(db).hp);
  zone.dispose(); second.dispose();
  setBossClock(null);
});

test('The counter element bites deeper, its own barely marks it, and a blade is even', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const bend = BEND_MOVE_IDS[0]!;
  const aques = hollow(db, 10, 'AQUES');
  assert.equal(aques.world.onBossHit!(aques.p, aques.boss, 100, bend).dealt, 100 * EDGE_BONUS);
  assert.equal(aques.world.onBossHit!(aques.p, aques.boss, 100, 'light_1').dealt, 100, 'weapons are even');
  aques.zone.dispose();
  const ignis = hollow(db, 10, 'IGNIS');
  assert.equal(ignis.world.onBossHit!(ignis.p, ignis.boss, 100, bend).dealt, 100 * SAME_PENALTY);
  ignis.zone.dispose();
  setBossClock(null);
});

test('Its slam lands all round after the windup; a raised stone shelters from the sweep', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const { world, p } = hollow(db);
  let hurt = 0;
  for (let t = 0; t < BOSS_MOVES.slam.windup + 2.5; t += 0.05) {
    world.move('A', { t: 10 + t, x: 0, y: 0, z: -4.5, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10 + t);
    for (const ev of world.step(0.05, 10 + t)) if (ev.type === 'hurt' && ev.to === 'A') hurt += ev.d;
  }
  assert.ok(hurt > 0, 'standing at its feet, the slam catches you');
  assert.ok(p.hp < p.maxHp);
  assert.equal(behindPillar(0, 0, 0, -12, [{ x: 0, z: -6, r: 1.5 }]), true);
  assert.equal(behindPillar(0, 0, 8, -12, [{ x: 0, z: -6, r: 1.5 }]), false);
  setBossClock(null);
});

test('The rival guild fights in one copy, strikes the bar on its own, and cannot be struck', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const a = hollow(db);
  const bWorld = new ZoneWorld('hollow', () => 0.5);
  const b = new ZoneBoss(bWorld, () => [], db, () => 0.5);
  bWorld.join('B', who('acct_b'), 10);
  for (let i = 0; i < 200; i++) { a.zone.step(0.05, 10 + i * 0.05); b.step(0.05, 10 + i * 0.05); }
  assert.equal(a.zone.rivals.length, 4, 'the first copy hosts them');
  assert.equal(b.rivals.length, 0, 'one guild, one copy');
  assert.ok((bossTally(0, db).get(RIVAL_GUILD_ACCOUNT_ID) ?? 0) > 0, 'their blows land on the bar');
  const r = a.zone.rivals[0]!;
  const refused = a.world.hit('A', { e: r.id, m: 'light_1', sw: 9, t: 20, v: 20, lit: false }, 20);
  assert.equal(refused[0]!.type === 'hit_result' && refused[0]!.reason, 'not_hostile');
  a.zone.dispose();
  for (let i = 0; i < 2; i++) b.step(0.05, 30);
  assert.equal(b.rivals.length, 4, 'when their copy closes, another hosts them');
  b.dispose();
  setBossClock(null);
});

test('Fire burns the ground under a fighter who stays; wind throws everyone; the pit knocks you out, nothing lost', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const fire = hollow(db);
  fire.world.move('A', { t: 10, x: 0, y: 0, z: -20, vx: 0, vz: 0, f: 0, a: 'idle', r: 1 }, 10);
  fire.p.x = 0; fire.p.z = -20;
  let burnt = 0;
  for (let i = 0; i < 400; i++) for (const ev of fire.zone.step(0.05, 10 + i * 0.05).world) if (ev.type === 'hurt') burnt += ev.d;
  assert.ok(burnt > 0, 'standing in the burning ground hurts');
  fire.zone.dispose();
  resetHollows();

  setBossClock(() => rising(3));
  const wind = hollow(db, 10, 'TERRA');
  wind.p.x = 0; wind.p.z = -10;
  const shoves: EconEvent[] = [];
  for (let i = 0; i < 400; i++) shoves.push(...wind.zone.step(0.05, 10 + i * 0.05).econ.filter((e) => e.type === 'boss_shove'));
  assert.ok(shoves.length > 0, 'the gale throws');
  const s = shoves[0]!.body as { dx: number; dz: number };
  assert.ok(s.dz < 0, 'away from the boss');
  wind.p.x = HOLLOW.floor + 6; wind.p.z = 0; wind.p.y = -5;
  const fell = wind.zone.step(0.05, 40).world.find((e) => e.type === 'fell');
  assert.ok(fell, 'over the pit, you are out');
  assert.equal(wind.p.downFor, HOLLOW.knockedOut);
  wind.zone.dispose();
  setBossClock(null);
});

test('When it falls, every fighter in every copy hears it and those who hit it are paid', () => {
  const db = freshDb(20_000);
  setBossClock(() => rising(0));
  const a = hollow(db);
  const bWorld = new ZoneWorld('hollow', () => 0.5);
  const b = new ZoneBoss(bWorld, () => [], db, () => 0.5);
  bWorld.join('B', who('acct_b'), 10);
  b.step(0.05, 10);
  strikeBoss({ accountId: 'acct_b', damage: 1000 }, db);
  const left = getBossBar(db).hp;
  a.world.onBossHit!(a.p, a.boss, left + 50, 'light_1');
  const firstA = a.zone.step(0.05, 11).econ;
  const fellA = firstA.find((e) => e.type === 'boss_fell')!.body as { you: boolean; reward: number };
  const fellB = b.step(0.05, 11).econ.find((e) => e.type === 'boss_fell')!.body as { you: boolean; reward: number };
  assert.equal(fellA.you, true);
  assert.equal(fellB.you, false);
  assert.ok(fellA.reward > fellB.reward && fellB.reward > 0);
  assert.equal(getAccountBalance('acct_a', db), fellA.reward);
  const tally = (a.zone.view('A')[0]!.body as { mine: number }).mine;
  assert.equal(tally, 0, 'the felling blow starts nobody a count in the next rising');
  // Felled, it sinks; the Hollow empties after the grace.
  let evicted: string[] = [];
  let sinks = firstA.some((e) => e.type === 'boss_sinks');
  for (let t = 0; t <= HOLLOW_CLOSE_GRACE + 1; t += 0.5) {
    const out = a.zone.step(0.5, 12 + t);
    sinks ||= out.econ.some((e) => e.type === 'boss_sinks');
    if (out.evict.length) evicted = out.evict;
  }
  assert.ok(sinks);
  assert.deepEqual(evicted, ['A']);
  a.zone.dispose(); b.dispose();
  setBossClock(null);
});

test('While it sleeps, its coming element leaks: those monsters hit harder and those shards cost more', () => {
  const db = freshDb();
  const asleep = rising(1) - 4 * HOUR;
  delete process.env.ELEMENTS_BOSS_SURGE;
  try {
    assert.equal(surge('AQUES', asleep), SURGE_MONSTER);
    assert.equal(surge('IGNIS', asleep), 1);
    assert.equal(surge('AQUES', rising(1)), 1, 'while it is up, nothing leaks');
    const merchant = getAllMerchants(db).find((m) => Object.keys(m.inventory).some((k) => k.startsWith('shard')))!;
    const item = Object.keys(merchant.inventory).find((k) => k.startsWith('shard'))!;
    const calm = quoteMerchantTrade({ merchantId: merchant.id, itemType: item, action: 'buy', quantity: 1, now: rising(1), shardSales: {} }, db);
    const leaking = quoteMerchantTrade({ merchantId: merchant.id, itemType: item, action: 'buy', quantity: 1, now: rising(merchant.nation === 'IGNIS' ? 4 : 1) - 4 * HOUR, shardSales: {} }, db);
    const surged = leaking.steps.some((s) => s.rule === 'boss_surge');
    if (surged) assert.ok(leaking.unitPrice >= Math.floor(calm.unitPrice * SURGE_SHARD_PRICE) - 1);
    assert.ok(surged || merchant.nation !== 'IGNIS' && merchant.nation !== 'AQUES', 'a shard of the coming colour climbs');
  } finally {
    process.env.ELEMENTS_BOSS_SURGE = 'off';
  }
});

test('The boss body: it never dies to a single room, and its health bar is the world’s', () => {
  const boss = new ServerBoss(() => 0.5);
  boss.sync({ hp: 500, maxHp: 9000, generation: 2 }, 'TERRA', true);
  assert.equal(boss.wound(), false);
  assert.equal(boss.maxHp, 9000);
  assert.equal(boss.hp, 500);
  boss.sync({ hp: 500, maxHp: 9000, generation: 2 }, 'TERRA', false);
  assert.equal(boss.shownState, 'dead', 'asleep, it is not there to strike');
});

test('A new phase brings its own hazard, calm, not the last phase\'s mid-warning', () => {
  const db = freshDb();
  setBossClock(() => rising(0));
  const { zone } = hollow(db);
  const z = zone as unknown as { hazard: { kind: string; phase: string; t: number }; hazardStep(dt: number, ev: unknown[]): void };
  z.hazard = { ...z.hazard, kind: 'gale', phase: 'warn', t: 99 };
  z.hazardStep(0.5, []);
  assert.equal(z.hazard.kind, 'burning');
  assert.equal(z.hazard.phase, 'calm');
  assert.equal(z.hazard.t, 0.5, 'the step counts on the new hazard');
  zone.dispose();
  setBossClock(null);
});
