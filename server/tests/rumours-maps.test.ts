import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { DIG_SQUARES, RUMOURS, TREASURE, TREASURY_ACCOUNT_ID, rumourOpensBy } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { getAccountBalance, grantPlayerStartingPurse } from '../src/economy/ledgerService.js';
import { ensureSindrMerchants, quoteMerchantTrade } from '../src/economy/index.js';
import { getActiveFirestorm } from '../src/economy/worldDirectorService.js';
import { activeCaravan, boardRumours, buyRumour, rumourSeal, sealRumour, tickRumours } from '../src/story/rumourService.js';
import { buryCache, dig, mapFromChest, mapsOf, takePinnedMap } from '../src/story/treasureService.js';

function fresh(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

/** A roll that answers from a list, then the middle of the range. */
const rolls = (...xs: number[]) => (below: number) => (xs.length ? xs.shift()! : Math.floor(below / 2)) % below;

const T0 = Date.UTC(2026, 11, 12, 3);

test('the director keeps sealed rumours on the board, and their seal binds the roll it hides', () => {
  const db = fresh();
  tickRumours(T0, db);
  tickRumours(T0 + 1000, db);
  let board = boardRumours(null, T0 + 2000, db);
  assert.equal(board.sealed.length, 1, 'one rumour at a time, every few hours');
  for (let h = 1; h <= 9; h++) tickRumours(T0 + h * RUMOURS.everyMs / 3, db);
  board = boardRumours(null, T0 + 3 * RUMOURS.everyMs, db);
  assert.ok(board.sealed.length <= RUMOURS.keepSealed);
  for (const r of board.sealed) assert.equal(r.read, null, 'a sealed rumour tells nothing until it is paid for');
  const row = db.prepare('SELECT * FROM rumours WHERE id = 1').get() as Record<string, any>;
  assert.equal(row.seal, rumourSeal(1, row.kind, row.target, row.at, row.salt));
  assert.ok(row.at >= row.sealed_at + RUMOURS.minDelaySeconds * 1000 && row.at < rumourOpensBy(row.sealed_at));
});

test('a player pays to read a rumour early; at its time it opens for all, with the proof of its seal', () => {
  const db = fresh();
  grantPlayerStartingPurse('reader', db);
  const before = getAccountBalance('reader', db);
  // A firestorm (roll 0) over AQUES (roll 300), falling 6 h plus 100 s after sealing.
  const id = sealRumour(T0, db, rolls(0, 300, 100));
  const bought = buyRumour('reader', id, T0 + 60_000, db);
  assert.match(bought.read!.words, /firestorm will close the passes into AQUES/);
  assert.equal(getAccountBalance('reader', db), before - RUMOURS.price);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db) >= RUMOURS.price, true);
  buyRumour('reader', id, T0 + 120_000, db);
  assert.equal(getAccountBalance('reader', db), before - RUMOURS.price, 'reading it again costs nothing');
  assert.equal(boardRumours('reader', T0 + 1, db).sealed[0]!.read?.at, T0 + (RUMOURS.minDelaySeconds + 100) * 1000);
  assert.equal(boardRumours('someone', T0 + 1, db).sealed[0]!.read, null);

  const at = T0 + (RUMOURS.minDelaySeconds + 100) * 1000;
  assert.equal(getActiveFirestorm('AQUES', at - 1, db), null);
  tickRumours(at, db);
  const opened = boardRumours(null, at + 1, db).opened[0]!;
  assert.equal(opened.id, id);
  assert.equal(opened.holding, true);
  assert.equal(opened.seal, rumourSeal(id, opened.proof.kind, opened.proof.target, opened.proof.at, opened.proof.salt));
  assert.ok(getActiveFirestorm('AQUES', at + 1, db), 'the director applies it');
  assert.throws(() => buyRumour('reader', id, at + 2, db), /already posted/);
  tickRumours(at + RUMOURS.lastsMs + 1, db);
  assert.equal(getActiveFirestorm('AQUES', at + RUMOURS.lastsMs + 1, db), null, 'and it burns out');
});

test("a caravan rumour come true cuts a nation's prices while it stays", () => {
  const db = fresh();
  ensureSindrMerchants(db, 0);
  const id = sealRumour(T0, db, rolls(400, 10, 0));
  const at = T0 + RUMOURS.minDelaySeconds * 1000;
  const quote = (now: number) => quoteMerchantTrade({ merchantId: 'sindr_shards', itemType: 'shard', action: 'buy', quantity: 1, now }, db);
  const before = quote(at - 1).unitPrice;
  tickRumours(at, db);
  assert.equal(activeCaravan('IGNIS', at + 1, db), true);
  const during = quote(at + 1);
  assert.ok(during.unitPrice < before, `${during.unitPrice} < ${before}`);
  assert.ok(during.steps.some((s) => s.rule === 'rumour_caravan'));
  assert.equal(boardRumours(null, at + 1, db).opened[0]!.id, id);
});

test('a cache rumour pins a map to the board; the first to take it can dig it up, once', () => {
  const db = fresh();
  sealRumour(T0, db, rolls(800, 0, 0));
  const at = T0 + RUMOURS.minDelaySeconds * 1000;
  tickRumours(at, db);
  assert.equal(boardRumours(null, at, db).pinnedMaps, 1);
  const map = takePinnedMap('first', db);
  assert.throws(() => takePinnedMap('second', db), /Nothing is pinned/);
  assert.equal(mapsOf('first', db).length, 1);
  assert.equal(mapsOf('second', db).length, 0);
  const square = DIG_SQUARES.find((s) => s.id === map.square)!;
  const spot = { x: square.cornerX + map.spot.x + 0.5, z: square.cornerZ + map.spot.z + 0.5, zone: square.zone };
  assert.equal(dig('second', spot, at, db).found, false, 'a cache nobody showed you is not yours to find');
  const miss = dig('first', { ...spot, x: spot.x + TREASURE.reach + 3 }, at, db);
  assert.equal(miss.found, false);
  const hit = dig('first', { ...spot, x: spot.x + 1.4, z: spot.z - 1.2 }, at, db);
  assert.equal(hit.found, true);
  assert.equal(dig('first', spot, at, db).found, false);
  assert.equal(mapsOf('first', db).length, 0, 'a found map is spent');
});

test("a foe's chest holds a map now and then, and the world keeps maps rare", () => {
  const db = fresh();
  assert.equal(mapFromChest('a', T0, db, () => 0.99), null);
  const got = mapFromChest('a', T0, db, () => 0, rolls(2, 5, 7));
  assert.ok(got);
  assert.equal(got.square.id, DIG_SQUARES[2]!.id);
  assert.deepEqual(mapsOf('a', db)[0]!.spot, { x: 5, z: 7 });
  for (let i = 1; i < TREASURE.mapsHeld; i++) assert.ok(mapFromChest('a', T0, db, () => 0));
  assert.equal(mapFromChest('a', T0, db, () => 0), null, 'no more than five maps carried');
  for (let i = 0; i < TREASURE.openCaches; i++) buryCache({ source: 'board', now: T0 }, db);
  assert.equal(mapFromChest('b', T0, db, () => 0), null, 'the ground holds its share already');
});

test('Dari sells one surveyor\'s map a day at the stall: the keeper\'s purse takes the price and a cache is buried for the buyer', async () => {
  const { buyMap, nextMapSale } = await import('../src/story/treasureService.js');
  const { getMerchant } = await import('../src/economy/merchantService.js');
  const db = fresh();
  ensureSindrMerchants(db);
  grantPlayerStartingPurse('buyer', db);
  const { recordTransaction } = await import('../src/economy/ledgerService.js');
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'buyer', amount: 200, reason: 'loot_pickup', refId: 'test' }, db);
  const coin = getAccountBalance('buyer', db);
  const purse = getMerchant(TREASURE.mapSeller, db)!.balance;
  const map = buyMap('buyer', T0, db, rolls(0, 5, 6));
  assert.equal(map.square, DIG_SQUARES[0]!.id);
  assert.deepEqual(map.spot, { x: 5, z: 6 });
  assert.equal(getAccountBalance('buyer', db), coin - TREASURE.mapPrice);
  assert.equal(getMerchant(TREASURE.mapSeller, db)!.balance, purse + TREASURE.mapPrice);
  assert.throws(() => buyMap('buyer', T0 + 60_000, db), /today already/);
  assert.equal(nextMapSale('buyer', T0 + 60_000, db), T0 + TREASURE.mapsSoldEveryMs);
  assert.equal(buyMap('buyer', T0 + TREASURE.mapsSoldEveryMs, db).square.length > 0, true, 'a day later Dari draws another');
  assert.throws(() => buyMap('broke', T0, db), /costs/);
  assert.equal(mapsOf('broke', db).length, 0, 'nothing is drawn for a short purse');
  db.close();
});

test('a map that cannot be drawn and a rumour read that cannot be kept both leave the coin where it was', async () => {
  const { buyMap } = await import('../src/story/treasureService.js');
  const { getMerchant } = await import('../src/economy/merchantService.js');
  const db = fresh();
  ensureSindrMerchants(db);
  grantPlayerStartingPurse('buyer', db);
  const coin = getAccountBalance('buyer', db);
  const purse = getMerchant(TREASURE.mapSeller, db)!.balance;
  assert.throws(() => buyMap('buyer', T0, db, () => { throw new Error('the ground gave way'); }), /ground gave way/);
  assert.equal(getAccountBalance('buyer', db), coin);
  assert.equal(getMerchant(TREASURE.mapSeller, db)!.balance, purse);
  assert.equal(mapsOf('buyer', db).length, 0);

  const id = sealRumour(T0, db, rolls(0, 300, 100));
  db.exec("CREATE TRIGGER refuse_read BEFORE INSERT ON rumour_reads BEGIN SELECT RAISE(ABORT, 'disk full'); END");
  assert.throws(() => buyRumour('buyer', id, T0 + 60_000, db), /disk full/);
  assert.equal(getAccountBalance('buyer', db), coin);
  db.exec('DROP TRIGGER refuse_read');
  buyRumour('buyer', id, T0 + 60_000, db);
  assert.equal(getAccountBalance('buyer', db), coin - RUMOURS.price, 'the retry goes through, once');
  db.close();
});
