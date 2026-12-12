import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beatPlan, BEAT_LEAD, betterQuality, CRAFT_TIERS, craftTierName, FORGE_PLACES, FORGE_RECIPES, forgeAt, forgedItemId,
  gradeStrikes, isForgedItem, MAX_LATENCY, MAX_MERGES, mergedPiece, mergeRefusal, nextCraftTier, pieceIdOf, pieceName,
  pieceStats, QUALITY, repairCost, trialReady, type ForgedPiece,
} from '../src/index.js';

const seq = (values: number[]) => { let i = 0; return () => values[i++ % values.length]!; };
const piece = (over: Partial<ForgedPiece> = {}): ForgedPiece => ({
  id: 'p1', recipe: 'relic_ember_knife', quality: 'common', durability: 80, maxDurability: 80, merges: 0, maker: 'a', ...over,
});

test('every recipe costs shards or materials, has a tier the ladder knows and does one thing', () => {
  for (const r of Object.values(FORGE_RECIPES)) {
    assert.ok(r.tier >= 1 && r.tier <= CRAFT_TIERS.length, r.id);
    assert.ok(Object.keys(r.cost).every((k) => k === 'material' || k.startsWith('shard_')), r.id);
    assert.ok(Object.values(r.cost).every((n) => Number.isInteger(n) && n > 0), r.id);
    if (r.kind === 'relic') assert.ok(r.might! > 0 && !r.armour, r.id);
    else assert.ok(r.armour! > 0 && r.outfit && !r.might, r.id);
    assert.ok(r.durability > 0 && r.repairPerPoint > 0);
  }
  // Each tier has something to make.
  for (const t of CRAFT_TIERS) assert.ok(Object.values(FORGE_RECIPES).some((r) => r.tier === t.tier), `tier ${t.tier}`);
});

test('craft tiers climb by xp and fee, and only the next tier can be sat', () => {
  assert.equal(craftTierName(1), 'Apprentice');
  assert.equal(craftTierName(9), 'Master smith');
  assert.equal(nextCraftTier(1)?.tier, 2);
  assert.equal(nextCraftTier(4), null);
  assert.equal(trialReady(1, 11), false);
  assert.equal(trialReady(1, 12), true);
  assert.equal(trialReady(4, 999), false);
  for (let i = 1; i < CRAFT_TIERS.length; i++) {
    assert.ok(CRAFT_TIERS[i]!.xp > CRAFT_TIERS[i - 1]!.xp && CRAFT_TIERS[i]!.fee > CRAFT_TIERS[i - 1]!.fee);
  }
});

test('beat plans grow with tier, a test piece is longer and quicker, and every beat is after the lead', () => {
  const a = beatPlan(1, seq([0.5]));
  const b = beatPlan(4, seq([0.5]));
  const t = beatPlan(1, seq([0.5]), true);
  assert.equal(a.length, 5);
  assert.equal(b.length, 8);
  assert.equal(t.length, 7);
  assert.equal(a[0], BEAT_LEAD);
  const gap = (xs: number[]) => xs[1]! - xs[0]!;
  assert.ok(gap(t) < gap(a));
  for (const plan of [a, b, t]) for (let i = 1; i < plan.length; i++) assert.ok(plan[i]! > plan[i - 1]!);
});

test('strikes on the beat are masterwork, whatever the delay of the connection', () => {
  const beats = beatPlan(2, seq([0.2, 0.7, 0.4]));
  assert.equal(gradeStrikes(beats, beats).quality, 'masterwork');
  const late = beats.map((b) => b + 0.35);
  const graded = gradeStrikes(beats, late);
  assert.equal(graded.quality, 'masterwork');
  assert.ok(Math.abs(graded.offset - 0.35) < 1e-9);
  // Beyond the furthest delay a connection may have, the shift no longer saves it.
  assert.notEqual(gradeStrikes(beats, beats.map((b) => b + MAX_LATENCY + 0.3)).quality, 'masterwork');
});

test('sloppy, missing and spare strikes cost quality', () => {
  const beats = beatPlan(1, seq([0.5]));
  const wobble = beats.map((b, i) => b + (i % 2 ? 0.1 : -0.1));
  assert.equal(gradeStrikes(beats, wobble).quality, 'fine');
  const sloppy = beats.map((b, i) => b + (i % 2 ? 0.2 : -0.2));
  assert.equal(gradeStrikes(beats, sloppy).quality, 'common');
  assert.equal(gradeStrikes(beats, []).quality, 'crude');
  assert.equal(gradeStrikes(beats, beats.slice(0, 2)).quality, 'crude');
  // Hammering every tenth of a second does not find the beats for free.
  const spam = Array.from({ length: 60 }, (_, i) => i * 0.1);
  assert.notEqual(gradeStrikes(beats, spam).quality, 'masterwork');
  assert.equal(gradeStrikes([], [1]).quality, 'crude');
});

test('quality and merges set a piece’s power, and a broken piece gives nothing', () => {
  const common = pieceStats(piece());
  const master = pieceStats(piece({ quality: 'masterwork' }));
  const merged = pieceStats(piece({ quality: 'masterwork', merges: 2 }));
  assert.equal(common.might, 0.08);
  assert.ok(master.might > common.might && merged.might > master.might);
  assert.equal(common.armour, 0);
  const coat = pieceStats(piece({ recipe: 'gear_tidewoven_coat', durability: 110, maxDurability: 110, quality: 'fine' }));
  assert.equal(coat.armour, Math.round(25 * QUALITY.fine.mult));
  assert.equal(coat.outfit, 'hush_aques');
  const broken = pieceStats(piece({ durability: 0 }));
  assert.equal(broken.broken, true);
  assert.equal(broken.might, 0);
  assert.equal(pieceStats(piece({ recipe: 'nothing' })).might, 0);
});

test('names read the make and the merges', () => {
  assert.equal(pieceName(piece({ quality: 'fine', merges: 1 })), 'Fine Ember knife +1');
  assert.equal(pieceName(piece()), 'Common Ember knife');
});

test('only two pieces of the same kind merge, up to the limit, into the better make mended to full', () => {
  const a = piece({ id: 'a', quality: 'common', durability: 10 });
  const b = piece({ id: 'b', quality: 'fine', merges: 1 });
  assert.equal(mergeRefusal(a, a), 'Choose two different pieces');
  assert.match(mergeRefusal(a, piece({ id: 'c', recipe: 'relic_tide_hook' }))!, /same kind/);
  assert.match(mergeRefusal(piece({ id: 'x', merges: 2 }), piece({ id: 'y', merges: 1 }))!, new RegExp(`${MAX_MERGES}`));
  assert.equal(mergeRefusal(a, b), null);
  const m = mergedPiece(a, b);
  assert.equal(m.id, 'a');
  assert.equal(m.quality, 'fine');
  assert.equal(m.merges, 2);
  assert.equal(m.durability, m.maxDurability);
  assert.equal(betterQuality('crude', 'masterwork'), 'masterwork');
});

test('mending costs by the point, least for a Hush on their own piece and most at the smithy', () => {
  const worn = piece({ durability: 40 });
  assert.equal(repairCost(piece(), 'smithy'), 0);
  const self = repairCost(worn, 'self');
  const hush = repairCost(worn, 'hush');
  const smithy = repairCost(worn, 'smithy');
  assert.equal(hush, 20);
  assert.ok(self < hush && hush < smithy);
  assert.equal(repairCost(piece({ durability: 79 }), 'self'), 1);
});

test('forged item ids carry the piece id', () => {
  assert.equal(forgedItemId('abc'), 'forged_abc');
  assert.equal(isForgedItem('forged_abc'), true);
  assert.equal(isForgedItem('forged_'), false);
  assert.equal(isForgedItem('armour_shaper_ignis'), false);
  assert.equal(pieceIdOf('forged_abc'), 'abc');
  assert.equal(pieceIdOf('potion'), null);
});

test('the Great Forge stands in Sindr and is reached on its own floor', () => {
  assert.equal(FORGE_PLACES.length, 1);
  const f = FORGE_PLACES[0]!;
  assert.equal(f.id, 'great_forge');
  assert.equal(forgeAt('sindr', f.x + 2, f.z - 2)?.id, 'great_forge');
  assert.equal(forgeAt('sindr', f.x + 2, f.z - 2, f.y + 10), null);
  assert.equal(forgeAt('sindr', f.x + 30, f.z), null);
  assert.equal(forgeAt('chromara', f.x, f.z), null);
});
