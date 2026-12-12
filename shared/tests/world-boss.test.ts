import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOSS_EPOCH, BOSS_ELEMENTS, bossElement, bossMaxHealth, counterOf, EDGE_BONUS, elementScale, FINAL_BLOW_SHARE, HOLLOW,
  nextShift, overThePit, PHASE_DAYS, REWARD_CAP, REWARD_FLOOR, rewardPurse, riseWindow, rivalStances, RIVAL_GUILD,
  SAME_PENALTY, splitPurse, surgingElement,
} from '../src/index.js';

const DAY = 24 * 3600_000;

test('it shifts element every few days, through all four, and each has a counter', () => {
  assert.equal(bossElement(BOSS_EPOCH), 'IGNIS');
  assert.equal(bossElement(BOSS_EPOCH + PHASE_DAYS * DAY - 1), 'IGNIS');
  assert.equal(bossElement(BOSS_EPOCH + PHASE_DAYS * DAY), 'AQUES');
  const seen = new Set(Array.from({ length: 4 }, (_, i) => bossElement(BOSS_EPOCH + i * PHASE_DAYS * DAY)));
  assert.deepEqual([...seen].sort(), [...BOSS_ELEMENTS].sort());
  assert.equal(bossElement(BOSS_EPOCH - 1), 'AURA', 'before the epoch the cycle runs backwards cleanly');
  const shift = nextShift(BOSS_EPOCH + 10);
  assert.equal(shift.at, BOSS_EPOCH + PHASE_DAYS * DAY);
  assert.equal(shift.element, 'AQUES');
  assert.equal(counterOf('IGNIS'), 'AQUES');
  assert.equal(counterOf('AQUES'), 'TERRA');
  assert.equal(counterOf('TERRA'), 'AURA');
  assert.equal(counterOf('AURA'), 'IGNIS');
  assert.equal(elementScale('AQUES', 'IGNIS'), EDGE_BONUS);
  assert.equal(elementScale('IGNIS', 'IGNIS'), SAME_PENALTY);
  assert.equal(elementScale('TERRA', 'IGNIS'), 1);
  assert.equal(elementScale(null, 'IGNIS'), 1, 'a blade is even against every phase');
});

test('it rises at set hours, so everyone knows when, and sleeps between', () => {
  const day = Date.UTC(2026, 11, 12);
  const morning = riseWindow(day + 6.5 * 3600_000);
  assert.equal(morning.risen, true);
  assert.equal(morning.closesAt, day + 8 * 3600_000);
  const noon = riseWindow(day + 12 * 3600_000);
  assert.equal(noon.risen, false);
  assert.equal(noon.opensAt, day + 18 * 3600_000);
  const late = riseWindow(day + 23 * 3600_000);
  assert.equal(late.risen, false);
  assert.equal(late.opensAt, day + DAY + 6 * 3600_000, 'after the evening rising, the next is tomorrow morning');
  assert.equal(riseWindow(day + 20.9 * 3600_000).risen, true);
});

test('it returns stronger after it falls', () => {
  assert.ok(bossMaxHealth(1) > bossMaxHealth(0));
  assert.ok(bossMaxHealth(3) > bossMaxHealth(2));
});

test('the treasury pays by damage done, with a large bonus for the final blow', () => {
  assert.equal(rewardPurse(1_000_000), REWARD_CAP);
  assert.equal(rewardPurse(10_000), 2000);
  assert.equal(rewardPurse(300), REWARD_FLOOR, 'a thin treasury still puts up its floor');
  assert.equal(rewardPurse(100), 100, 'it never pays what it does not hold');
  const damage = new Map([['a', 600], ['b', 300], ['rival_guild', 100]]);
  const pay = splitPurse(1000, damage, 'b');
  const by = Object.fromEntries(pay.map((p) => [p.account, p.amount]));
  const bonus = Math.floor(1000 * FINAL_BLOW_SHARE);
  assert.equal(by.a, Math.floor((750 * 600) / 1000));
  assert.equal(by.b, Math.floor((750 * 300) / 1000) + bonus);
  assert.equal(by.rival_guild, 75, 'the rival guild is paid like anyone else');
  assert.ok(pay.reduce((s, p) => s + p.amount, 0) <= 1000);
  assert.equal(pay.find((p) => p.finalBlow)?.account, 'b');
  assert.deepEqual(splitPurse(1000, new Map(), null), []);
  assert.equal(splitPurse(1000, new Map([['a', 1]]), 'ghost').reduce((s, p) => s + p.amount, 0), 1000, 'no bonus for a blow nobody on the tally landed');
});

test('while it sleeps, the element it will wake in leaks into the world', () => {
  const day = Date.UTC(2026, 11, 12);
  assert.equal(surgingElement(day + 6.5 * 3600_000), null, 'nothing leaks while it is up');
  assert.equal(surgingElement(day + 12 * 3600_000), bossElement(day + 18 * 3600_000));
});

test('the Hollow: a floor ringed by the pit, a causeway up to the road', () => {
  assert.equal(overThePit(0, 0), false);
  assert.equal(overThePit(HOLLOW.floor + 2, 0), true);
  assert.equal(overThePit(HOLLOW.entry.x, HOLLOW.entry.z), false, 'the entry stands on the causeway');
  assert.equal(overThePit(HOLLOW.exit.x, HOLLOW.exit.z), false);
  assert.equal(overThePit(12, HOLLOW.entry.z), true);
});

test('the rival guild: the counter leads, and everyone races when the bar is low', () => {
  const s = rivalStances('IGNIS', 0.6);
  assert.equal(s.rival_aques, 'front');
  assert.equal(s.rival_ignis, 'support');
  assert.ok(Object.values(rivalStances('IGNIS', RIVAL_GUILD.pushAt)).every((v) => v === 'push'));
  assert.equal(RIVAL_GUILD.members.length, 4);
});
