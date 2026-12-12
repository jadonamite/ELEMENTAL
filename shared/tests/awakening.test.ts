import test from 'node:test';
import assert from 'node:assert/strict';
import { AWAKENING, awakeningChance, awakeningRefusal, nextSeasonAt, seasonOf, seasonShrine, vaknaRoom } from '../src/growth/awakening.js';
import { SHRINES } from '../src/net/places.js';
import { ALLBORN_RECORDS, allbornRecord, statueLine } from '../src/story/allborn.js';

const ids = SHRINES.map((s) => s.id);

test('each season the world listens at one shrine, the same for everyone, and it moves', () => {
  const picks = new Set<string>();
  for (let s = 0; s < 400; s++) {
    const id = seasonShrine(s);
    assert.ok(ids.includes(id), `season ${s} picks a real shrine`);
    assert.equal(seasonShrine(s), id);
    picks.add(id);
  }
  assert.ok(picks.size > ids.length / 2, 'the seasons visit many shrines');
  const now = Date.UTC(2026, 11, 12);
  assert.ok(nextSeasonAt(now) > now);
  assert.equal(seasonOf(nextSeasonAt(now)), seasonOf(now) + 1);
});

test('the chance falls as the world grows, and the Vakna are held to half a percent', () => {
  assert.equal(awakeningChance(10), AWAKENING.baseChance);
  assert.ok(awakeningChance(10_000) < awakeningChance(1_000));
  assert.equal(vaknaRoom(199), 0);
  assert.equal(vaknaRoom(1000), 5);
});

test('every refusal comes before the burn, in a fixed order', () => {
  const ok = { role: 'Hush', vakna: false, craftTier: 4, shrine: ids[0], seasonShrine: ids[0], triedThisSeason: false, purse: 300, vaknaCount: 0, population: 1000 };
  assert.equal(awakeningRefusal(ok), null);
  assert.equal(awakeningRefusal({ ...ok, role: 'Shaper' }), 'not_hush');
  assert.equal(awakeningRefusal({ ...ok, vakna: true }), 'vakna');
  assert.equal(awakeningRefusal({ ...ok, craftTier: 3 }), 'craft_tier');
  assert.equal(awakeningRefusal({ ...ok, shrine: ids[1] }), 'wrong_shrine');
  assert.equal(awakeningRefusal({ ...ok, triedThisSeason: true }), 'tried');
  assert.equal(awakeningRefusal({ ...ok, vaknaCount: 5 }), 'full');
  assert.equal(awakeningRefusal({ ...ok, purse: 299 }), 'short');
});

test('the Allborn records disagree, and the seal stays shut', () => {
  assert.equal(new Set(ALLBORN_RECORDS.map((r) => r.id)).size, ALLBORN_RECORDS.length);
  assert.equal(new Set(ALLBORN_RECORDS.map((r) => r.claims)).size, ALLBORN_RECORDS.length, 'each names someone different');
  assert.equal(allbornRecord('chromara_arena')?.town, 'chromara');
  assert.equal(statueLine(new Set()).done, false);
  const all = statueLine(new Set(ALLBORN_RECORDS.map((r) => r.id)));
  assert.equal(all.done, true);
  assert.match(all.text, /The seal stays shut/);
});
