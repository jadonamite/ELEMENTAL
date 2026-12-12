import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  DEATH_WEAR, FORGE_PLACES, FORGE_RECIPES, forgedItemId, GEAR_BLOWS, pieceIdOf, QUALITY, RELIC_HITS, REPAIR_TAX, repairCost,
  TREASURY_ACCOUNT_ID,
} from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import {
  addItems, beginCraft, deathWear, finishCraft, getAccountBalance, getCraftSkill, getHeldRelic, getPiece, getSatchel,
  getWornArmour, holdRelic, mergePieces, recordTransaction, relicMight, removeItems, repairPiece, verifyItemLedger,
  wearArmour, wearPiece, wornLook,
} from '../src/economy/index.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneForge } from '../src/net/zone-forge.js';
import type { EconEvent } from '../src/net/zone-economy.js';

const FORGE = FORGE_PLACES[0]!;
/** Item-ledger mismatches for players; merchants' opening shelves predate the ledger in a fresh database. */
const playerMismatches = (db: DatabaseSync) => verifyItemLedger(db).mismatches.filter((m) => !m.startsWith('merchant_'));

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

function fund(db: DatabaseSync, accountId: string, chroma: number, items: Record<string, number> = {}): void {
  createOrGetAccount(accountId, db);
  if (chroma > 0) recordTransaction({ from: TREASURY_ACCOUNT_ID, to: accountId, amount: chroma, reason: 'genesis' }, db);
  const stacks = Object.entries(items).map(([itemId, quantity]) => ({ itemId, quantity }));
  if (stacks.length) addItems({ accountId, from: 'world', stacks, reason: 'grant' }, db);
}

/** Hands a piece from the Hush who made it to the Shaper, as a trade would. */
function give(db: DatabaseSync, item: string): void {
  removeItems({ accountId: 'hush', to: 'world', stacks: [{ itemId: item, quantity: 1 }], reason: 'trade' }, db);
  addItems({ accountId: 'shaper', from: 'world', stacks: [{ itemId: item, quantity: 1 }], reason: 'trade' }, db);
}

/** Crafts a piece straight through the books, as the room would after grading. */
function craft(db: DatabaseSync, accountId: string, recipeId: string, quality: keyof typeof QUALITY = 'common', trial = false) {
  const cost = FORGE_RECIPES[recipeId]!.cost;
  addItems({ accountId, from: 'world', stacks: Object.entries(cost).map(([itemId, quantity]) => ({ itemId, quantity })), reason: 'grant' }, db);
  const { ref } = beginCraft({ accountId, role: 'Hush', recipeId, trial }, db);
  return finishCraft({ accountId, recipeId, quality, ref, trial }, db);
}

test('Forge: only a Hush crafts, only what their tier allows, and the cost is taken before the hammer falls', () => {
  const db = freshDb();
  fund(db, 'hush', 0, { shard_ignis: 3, material: 2, shard_terra: 4 });
  assert.throws(() => beginCraft({ accountId: 'hush', role: 'Shaper', recipeId: 'relic_ember_knife' }, db), /Only the Hush/);
  assert.throws(() => beginCraft({ accountId: 'hush', role: 'Hush', recipeId: 'relic_stone_maul' }, db), /Journeyman makes that/);
  assert.throws(() => beginCraft({ accountId: 'hush', role: 'Hush', recipeId: 'nothing' }, db), /No such piece/);
  const { ref } = beginCraft({ accountId: 'hush', role: 'Hush', recipeId: 'relic_ember_knife' }, db);
  assert.equal(getSatchel('hush', db).shard_ignis ?? 0, 0, 'the shards went into the fire at once');
  assert.throws(() => beginCraft({ accountId: 'hush', role: 'Hush', recipeId: 'relic_ember_knife' }, db), /Not enough/);
  const made = finishCraft({ accountId: 'hush', recipeId: 'relic_ember_knife', quality: 'fine', ref }, db);
  assert.equal(getSatchel('hush', db)[made.item], 1);
  assert.equal(made.name, 'Fine Ember knife');
  assert.equal(getPiece(made.piece.id, db)?.durability, FORGE_RECIPES.relic_ember_knife!.durability);
  assert.equal(getCraftSkill('hush', db).xp, QUALITY.fine.xp);
  assert.deepEqual(playerMismatches(db), []);
});

test('Forge: a test piece needs the craft and the fee, and only a fine one raises the tier', () => {
  const db = freshDb();
  fund(db, 'hush', 200);
  assert.throws(() => beginCraft({ accountId: 'hush', role: 'Hush', recipeId: 'relic_ember_knife', trial: true }, db), /Forge more first/);
  for (let i = 0; i < 4; i++) craft(db, 'hush', 'relic_ember_knife', 'fine');
  assert.equal(getCraftSkill('hush', db).trialReady, true);
  const treasury = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  const failed = craft(db, 'hush', 'relic_ember_knife', 'common', true);
  assert.equal(failed.passed, false);
  assert.equal(failed.skill.tier, 1);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), treasury + 60, 'the master smith keeps the fee either way');
  const passed = craft(db, 'hush', 'relic_ember_knife', 'masterwork', true);
  assert.equal(passed.passed, true);
  assert.equal(passed.skill.tier, 2);
  assert.equal(passed.skill.name, 'Journeyman');
  assert.equal(getAccountBalance('hush', db), 200 - 120);
  assert.doesNotThrow(() => craft(db, 'hush', 'relic_stone_maul'));
});

test('Forge: a Shaper merges two pieces of one kind into the better one, mended, and the other is gone', () => {
  const db = freshDb();
  fund(db, 'shaper', 0);
  const a = craft(db, 'hush', 'relic_ember_knife', 'common');
  const b = craft(db, 'hush', 'relic_ember_knife', 'masterwork');
  const c = craft(db, 'hush', 'relic_tide_hook', 'fine');
  give(db, a.item); give(db, b.item); give(db, c.item);
  wearPiece(a.piece.id, 30, db);
  assert.throws(() => mergePieces({ accountId: 'hush', role: 'Hush', a: a.item, b: b.item }, db), /Only a Shaper/);
  assert.throws(() => mergePieces({ accountId: 'shaper', role: 'Shaper', a: a.item, b: c.item }, db), /same kind/);
  assert.throws(() => mergePieces({ accountId: 'shaper', role: 'Shaper', a: a.item, b: 'forged_nope' }, db), /carry both/);
  holdRelic({ accountId: 'shaper', itemId: b.item }, db);
  const merged = mergePieces({ accountId: 'shaper', role: 'Shaper', a: a.item, b: b.item }, db);
  assert.equal(merged.name, 'Masterwork Ember knife +1');
  assert.equal(getPiece(a.piece.id, db)?.durability, FORGE_RECIPES.relic_ember_knife!.durability);
  assert.equal(getPiece(b.piece.id, db), null);
  assert.equal(getSatchel('shaper', db)[b.item] ?? 0, 0);
  assert.equal(getHeldRelic('shaper', db), null, 'the merged-away relic leaves the hand');
  assert.deepEqual(playerMismatches(db), []);
});

test('Forge: mending — a Hush mends their own for coal, the smithy charges most, a Hush paid by another pays the Lord his share', () => {
  const db = freshDb();
  fund(db, 'hush', 100);
  fund(db, 'shaper', 100);
  const own = craft(db, 'hush', 'gear_forge_apron');
  assert.throws(() => repairPiece({ ownerId: 'hush', itemId: own.item, mender: 'self', role: 'Hush' }, db), /needs no mending/);
  wearPiece(own.piece.id, 40, db);
  const selfCost = repairCost(getPiece(own.piece.id, db)!, 'self');
  const done = repairPiece({ ownerId: 'hush', itemId: own.item, mender: 'self', role: 'Hush' }, db);
  assert.equal(done.cost, selfCost);
  assert.equal(getAccountBalance('hush', db), 100 - selfCost);
  assert.equal(getPiece(own.piece.id, db)?.durability, 100);

  const theirs = craft(db, 'hush', 'gear_forge_apron');
  give(db, theirs.item);
  wearPiece(theirs.piece.id, 50, db);
  assert.throws(() => repairPiece({ ownerId: 'shaper', itemId: theirs.item, mender: 'self', role: 'Shaper' }, db), /Only a Hush/);
  const smithy = repairCost(getPiece(theirs.piece.id, db)!, 'smithy');
  const hush = repairCost(getPiece(theirs.piece.id, db)!, 'hush');
  assert.ok(smithy > hush);
  const hushBefore = getAccountBalance('hush', db);
  const treasury = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  const paid = repairPiece({ ownerId: 'shaper', itemId: theirs.item, mender: 'hush', hushId: 'hush', role: 'Shaper' }, db);
  assert.equal(paid.cost, hush);
  assert.equal(paid.tax, Math.floor(hush * REPAIR_TAX));
  assert.equal(getAccountBalance('shaper', db), 100 - hush);
  assert.equal(getAccountBalance('hush', db), hushBefore + hush - paid.tax);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), treasury + paid.tax);
});

test('Forge: forged gear is worn like armour, its numbers come from the piece, and it gives nothing once broken', () => {
  const db = freshDb();
  const coat = craft(db, 'hush', 'gear_forge_apron', 'fine');
  const knife = craft(db, 'hush', 'relic_ember_knife');
  assert.throws(() => wearArmour({ accountId: 'hush', itemId: knife.item }, db), /is not worn/);
  assert.throws(() => wearArmour({ accountId: 'other', itemId: coat.item }, db), /do not own/);
  const on = wearArmour({ accountId: 'hush', itemId: coat.item }, db);
  assert.deepEqual(on, { item: coat.item, outfit: 'hush_ignis', armour: Math.round(15 * QUALITY.fine.mult) });
  assert.deepEqual(wornLook('hush', db), on);
  wearPiece(coat.piece.id, 1000, db);
  assert.equal(wornLook('hush', db).armour, 0, 'a broken piece still shows but stops nothing');
  removeItems({ accountId: 'hush', to: 'world', stacks: [{ itemId: coat.item, quantity: 1 }], reason: 'item_use' }, db);
  assert.equal(getWornArmour('hush', db), null);
});

test('Forge: a held relic adds its might, a fall wears what is held and worn', () => {
  const db = freshDb();
  const knife = craft(db, 'hush', 'relic_ember_knife', 'masterwork');
  const apron = craft(db, 'hush', 'gear_forge_apron');
  assert.throws(() => holdRelic({ accountId: 'hush', itemId: apron.item }, db), /not a relic/);
  holdRelic({ accountId: 'hush', itemId: knife.item }, db);
  assert.deepEqual(relicMight('hush', db), { item: knife.item, might: Math.round(0.08 * QUALITY.masterwork.mult * 1000) / 1000 });
  wearArmour({ accountId: 'hush', itemId: apron.item }, db);
  const worn = deathWear('hush', apron.item, db);
  assert.equal(worn.length, 2);
  assert.equal(getPiece(knife.piece.id, db)?.durability, FORGE_RECIPES.relic_ember_knife!.durability - DEATH_WEAR);
  assert.equal(getPiece(apron.piece.id, db)?.durability, FORGE_RECIPES.gear_forge_apron!.durability - DEATH_WEAR);
  holdRelic({ accountId: 'hush', itemId: null }, db);
  assert.deepEqual(relicMight('hush', db), { item: null, might: 0 });
});

// --- At the anvil, through the room ---

function anvil() {
  const db = freshDb();
  let clock = 0;
  const world = new ZoneWorld('sindr', () => 0.5);
  const forge = new ZoneForge(world, () => [], db, () => clock, () => 0.5);
  const join = (id: string, accountId: string, role: Identity['role']) => {
    const p = world.join(id, { accountId, role, element: 'IGNIS', tier: 5 }, 0);
    p.x = FORGE.x + 1; p.z = FORGE.z; p.y = FORGE.y;
    return p;
  };
  return { db, world, forge, join, at: (ms: number) => { clock = ms; }, now: () => clock };
}
const ofType = (events: EconEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.body as Record<string, unknown>);

test('Anvil: strikes timed by the server on the beats make a masterwork, even through a slow connection', () => {
  const { db, forge, join, at } = anvil();
  fund(db, 'hush', 0, { shard_ignis: 3, material: 2 });
  join('H', 'hush', 'Hush');
  at(1000);
  const sent = ofType(forge.begin('H', { recipe: 'relic_ember_knife' }), 'forge_beats')[0]!;
  const beats = sent.beats as number[];
  assert.ok(beats.length >= 5);
  // Every strike arrives 0.3 s late: the delay is the same on each, so it cancels out.
  for (const b of beats) { at(1000 + (b + 0.3) * 1000); forge.strike('H'); }
  at(1000 + (beats.at(-1)! + 0.5) * 1000);
  assert.deepEqual(forge.step(), [], 'the anvil waits out the slowest connection');
  at(1000 + (beats.at(-1)! + 2) * 1000);
  const result = ofType(forge.step(), 'forge_result')[0]!;
  assert.equal(result.ok, true);
  assert.equal(result.quality, 'masterwork');
  assert.equal(getSatchel('hush', db)[result.item as string], 1);
});

test('Anvil: you must stand at the forge, be a Hush to craft, and a smith who walks away keeps a crude piece', () => {
  const { db, forge, join, at } = anvil();
  fund(db, 'hush', 0, { shard_ignis: 3, material: 2 });
  fund(db, 'shaper', 0, { shard_ignis: 3, material: 2 });
  const h = join('H', 'hush', 'Hush');
  join('S', 'shaper', 'Shaper');
  assert.match(String(ofType(forge.begin('S', { recipe: 'relic_ember_knife' }), 'forge_reply')[0]!.error), /Only the Hush/);
  h.x = FORGE.x + 40;
  assert.equal(ofType(forge.begin('H', { recipe: 'relic_ember_knife' }), 'forge_reply')[0]!.error, 'Stand at the forge');
  h.x = FORGE.x;
  at(0);
  forge.begin('H', { recipe: 'relic_ember_knife' });
  assert.equal(ofType(forge.begin('H', { recipe: 'relic_ember_knife' }), 'forge_reply')[0]!.error, 'Finish the piece on the anvil first');
  at(1800); forge.strike('H');
  const left = ofType(forge.leave('H'), 'forge_result')[0]!;
  assert.equal(left.quality, 'crude');
  const guest = join('G', 'guest:x', 'Hush');
  assert.ok(guest);
  assert.match(String(ofType(forge.begin('G', { recipe: 'relic_ember_knife' }), 'forge_reply')[0]!.error), /Sign in/);
  assert.equal(ofType(forge.view('H'), 'forge')[0]!.place, 'The Great Forge');
});

test('Anvil: a Shaper asks a Hush at the forge to mend, the Hush takes it up and is paid', () => {
  const { db, forge, join } = anvil();
  fund(db, 'hush', 0);
  fund(db, 'shaper', 100);
  const piece = craft(db, 'hush', 'gear_forge_apron');
  give(db, piece.item);
  wearPiece(piece.piece.id, 40, db);
  join('H', 'hush', 'Hush');
  join('S', 'shaper', 'Shaper');
  const asked = forge.repair('S', { item: piece.item, mender: 'hush', hush: 'H' });
  const ask = ofType(asked, 'forge_ask')[0]!;
  assert.equal(ask.from, 'S');
  assert.equal(ask.fee, repairCost({ ...getPiece(piece.piece.id, db)! }, 'hush'));
  assert.equal(ofType(forge.mend('H', { from: 'nobody' }), 'forge_reply')[0]!.ok, false);
  forge.repair('S', { item: piece.item, mender: 'hush', hush: 'H' });
  const mended = forge.mend('H', { from: 'S' });
  assert.equal(ofType(mended, 'forge_reply')[0]!.ok, true);
  assert.equal(getPiece(piece.piece.id, db)?.durability, 100);
  assert.ok(getAccountBalance('hush', db) > 0);
});

test('Anvil: a mend costs no more than the owner was shown, and a guest Hush takes no mending work', () => {
  const { db, forge, join } = anvil();
  fund(db, 'hush', 0);
  fund(db, 'shaper', 100);
  const piece = craft(db, 'hush', 'gear_forge_apron');
  give(db, piece.item);
  wearPiece(piece.piece.id, 20, db);
  join('H', 'hush', 'Hush');
  join('S', 'shaper', 'Shaper');
  join('G', 'guest:y', 'Hush');
  assert.match(String(ofType(forge.repair('S', { item: piece.item, mender: 'hush', hush: 'G' }), 'forge_reply')[0]!.error), /not at the forge/);
  forge.repair('S', { item: piece.item, mender: 'hush', hush: 'H' });
  wearPiece(piece.piece.id, 30, db);
  const coin = getAccountBalance('shaper', db);
  assert.match(String(ofType(forge.mend('H', { from: 'S' }), 'forge_reply')[0]!.error), /ask again/);
  assert.equal(getAccountBalance('shaper', db), coin, 'nothing was taken for the dearer mend');
});

test('Anvil: blows wear forged gear, landed hits wear the relic, and the relic’s might reaches the fight', () => {
  const { db, world, forge, join } = anvil();
  const coat = craft(db, 'hush', 'gear_forge_apron');
  const knife = craft(db, 'hush', 'relic_ember_knife', 'fine');
  const p = join('H', 'hush', 'Hush');
  wearArmour({ accountId: 'hush', itemId: coat.item }, db);
  p.dress(wornLook('hush', db));
  forge.hold('H', { item: knife.item });
  assert.equal(p.relic, knife.item);
  assert.equal(p.might, relicMight('hush', db).might);
  assert.ok(p.might > 0);
  assert.equal(p.armour, 15);
  let gearPoints = 0;
  for (let i = 0; i < GEAR_BLOWS * 3; i++) if (p.gearTookBlow()) gearPoints++;
  let relicPoints = 0;
  for (let i = 0; i < RELIC_HITS * 2; i++) if (p.relicLanded()) relicPoints++;
  assert.equal(gearPoints, 3);
  assert.equal(relicPoints, 2);
  forge.wear('H', 'gear');
  forge.wear('H', 'relic');
  assert.equal(getPiece(coat.piece.id, db)?.durability, 99);
  assert.equal(getPiece(pieceIdOf(knife.item)!, db)?.durability, 79);
  // Worn to nothing, the coat stops stopping blows.
  wearPiece(coat.piece.id, 98, db);
  const broke = forge.wear('H', 'gear');
  assert.equal(ofType(broke, 'forge_wear')[0]!.broken, true);
  assert.equal(ofType(broke, 'outfit')[0]!.armour, 0);
  assert.equal(p.armour, 0);
  // A fall wears what is held.
  const fell = forge.fell('H');
  assert.equal(ofType(fell, 'forge_wear').length, 2);
  assert.ok(world.players.get('H'));
  assert.equal(forgedItemId(coat.piece.id), coat.item);
});
