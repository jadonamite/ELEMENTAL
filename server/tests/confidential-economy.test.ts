// Haggling, the gate and the road band with the chain off. The server plays the rules Market.sol,
// Gate.sol and Roads.sol play on encrypted values, through shared's haggle, gate and roads files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TREASURY_ACCOUNT_ID } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { addItems, ensureSindrMerchants, getAccountBalance, getActiveRedFlags, getItemCount, getMerchant, grantPlayerStartingPurse, recordTransaction } from '../src/economy/index.js';
import { makeOffer } from '../src/economy/haggleService.js';
import { declarationOf, declareAtGate, GATE_UNPAID_FLAG, passGate, recordChainPassage, roadBandOf, scanRoad, ROAD_SCAN_FRESH_MS } from '../src/economy/gateService.js';
import { gateSide, ServerGateWatch } from '../src/net/gate-watch.js';

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  ensureSindrMerchants(db, 0);
  return db;
}

const low = () => 0; // floor at 90% of base, ceiling at 40%, patience 2
const NOW = 5 * 86_400_000 + 1000;

test('Haggle: a low offer is refused in words, a fair one is a deal at the named price', () => {
  const db = freshDb();
  grantPlayerStartingPurse('p1', db);
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'p1', amount: 500, reason: 'grant' as never, timestamp: NOW }, db);
  const shelf = getMerchant('sindr_shards', db)!.inventory.shard!;
  const stockBefore = shelf.stock;

  const far = makeOffer({ merchantId: 'sindr_shards', accountId: 'p1', itemType: 'shard', side: 'buy', count: 1, price: 1, now: NOW }, db, low);
  assert.equal(far.answer, 'far');
  assert.equal(far.deal, undefined);
  assert.doesNotMatch(far.words, /\d/);

  const fair = Math.ceil(shelf.basePrice * 0.9);
  const coinBefore = getAccountBalance('p1', db);
  const deal = makeOffer({ merchantId: 'sindr_shards', accountId: 'p1', itemType: 'shard', side: 'buy', count: 2, price: fair, now: NOW }, db, low);
  assert.equal(deal.answer, 'deal');
  assert.equal(deal.deal?.unitPrice, fair);
  assert.equal(getAccountBalance('p1', db), coinBefore - deal.deal!.totalPrice);
  assert.equal(getMerchant('sindr_shards', db)!.inventory.shard!.stock, stockBefore - 2);
});

test('Haggle: a keeper loses patience for the day after too many refusals, and forgets by morning', () => {
  const db = freshDb();
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'p2', amount: 500, reason: 'grant' as never, timestamp: NOW }, db);
  const base = getMerchant('sindr_shards', db)!.inventory.shard!.basePrice;
  const offer = (price: number, now = NOW) => makeOffer({ merchantId: 'sindr_shards', accountId: 'p2', itemType: 'shard', side: 'buy', count: 1, price, now }, db, low).answer;
  assert.equal(offer(1), 'far');
  assert.equal(offer(1), 'far');
  assert.equal(offer(base * 2), 'walked');
  assert.equal(offer(base * 2, NOW + 86_400_000), 'deal');
});

test('Haggle: selling to a keeper above their hidden ceiling is refused; at it, a deal', () => {
  const db = freshDb();
  const base = getMerchant('sindr_shards', db)!.inventory.shard!.basePrice;
  addItems({ accountId: 'p3', from: 'world', stacks: [{ itemId: 'shard_ignis', quantity: 3 }], reason: 'grant', now: NOW }, db);
  const item = getMerchant('sindr_shards', db)!.nation.toLowerCase();
  const sell = (price: number) => makeOffer({ merchantId: 'sindr_shards', accountId: 'p3', itemType: `shard_${item}`, side: 'sell', count: 1, price, now: NOW }, db, low);
  assert.notEqual(sell(base * 3).answer, 'deal');
  const ceiling = Math.max(1, Math.floor((base * 40) / 100));
  const done = sell(ceiling);
  assert.equal(done.answer, 'deal');
  assert.equal(getItemCount('p3', `shard_${item}`, db), 2);
});

test('Gate: an honest declaration pays duty; an empty one caught with goods pays the fine', () => {
  const db = freshDb();
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'p4', amount: 1000, reason: 'grant' as never, timestamp: NOW }, db);
  addItems({ accountId: 'p4', from: 'world', stacks: [{ itemId: 'ember_glass', quantity: 5 }], reason: 'grant', now: NOW }, db); // 200 taxable
  const treasury = getAccountBalance(TREASURY_ACCOUNT_ID, db);

  declareAtGate('p4', 200, db, NOW);
  assert.equal(declarationOf('p4', db)?.value, 200);
  const honest = passGate('p4', 'east_gate', true, db, NOW);
  assert.deepEqual([honest.verdict, honest.owed, honest.paid], ['honest', 10, 10]);
  assert.equal(declarationOf('p4', db), null, 'a declaration is used up at the gate');

  const caught = passGate('p4', 'east_gate', true, db, NOW + 1);
  assert.deepEqual([caught.verdict, caught.owed, caught.paid], ['caught', 300, 300]);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), treasury + 310);

  const waved = passGate('p4', 'west_gate', false, db, NOW + 2);
  assert.equal(waved.action, 'wave');
  assert.equal(waved.paid, 0, 'nothing declared, nothing owed when waved through');
});

test('Gate: a fine the purse cannot cover moves nothing', () => {
  const db = freshDb();
  addItems({ accountId: 'p5', from: 'world', stacks: [{ itemId: 'warden_core', quantity: 2 }], reason: 'grant', now: NOW }, db);
  const caught = passGate('p5', 'east_gate', true, db, NOW);
  assert.equal(caught.verdict, 'caught_unpaid');
  assert.equal(caught.paid, 0);
  assert.equal(getAccountBalance('p5', db), 0);
});

test('Gate: a smuggler who cannot pay is red-flagged, off chain and on, and an honest traveller is not', () => {
  const db = freshDb();
  addItems({ accountId: 'p7', from: 'world', stacks: [{ itemId: 'warden_core', quantity: 2 }], reason: 'grant', now: NOW }, db);
  const caught = passGate('p7', 'east_gate', true, db, NOW);
  assert.equal(caught.flagged, true);
  assert.deepEqual(getActiveRedFlags('p7', db).map((f) => f.reason), [GATE_UNPAID_FLAG]);

  assert.equal(recordChainPassage('p8', 'east_gate', 'inspect', 'caught_unpaid', db, NOW), true);
  assert.deepEqual(getActiveRedFlags('p8', db).map((f) => f.reason), [GATE_UNPAID_FLAG]);
  assert.equal(recordChainPassage('p9', 'east_gate', 'inspect', 'caught', db, NOW), false);
  assert.equal(recordChainPassage('p9', 'west_gate', 'wave', null, db, NOW), false);
  assert.deepEqual(getActiveRedFlags('p9', db), []);
});

test('Gate: a passage that fails part way leaves the declaration and the purse as they were', () => {
  const db = freshDb();
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'p6', amount: 1000, reason: 'grant' as never, timestamp: NOW }, db);
  addItems({ accountId: 'p6', from: 'world', stacks: [{ itemId: 'ember_glass', quantity: 5 }], reason: 'grant', now: NOW }, db);
  declareAtGate('p6', 200, db, NOW);
  const coin = getAccountBalance('p6', db);
  db.exec("CREATE TRIGGER no_passage BEFORE INSERT ON gate_passages BEGIN SELECT RAISE(ABORT, 'gate book jammed'); END");
  assert.throws(() => passGate('p6', 'east_gate', true, db, NOW), /jammed/);
  assert.equal(declarationOf('p6', db)?.value, 200);
  assert.equal(getAccountBalance('p6', db), coin);
});

test('Road: the band comes from a fresh scan, else from what the traveller carries', () => {
  const db = freshDb();
  assert.equal(roadBandOf('p6', db, NOW), 'empty');
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'p6', amount: 120, reason: 'grant' as never, timestamp: NOW }, db);
  assert.equal(scanRoad('p6', db, NOW), 'modest');
  addItems({ accountId: 'p6', from: 'world', stacks: [{ itemId: 'warden_core', quantity: 2 }], reason: 'grant', now: NOW }, db);
  assert.equal(roadBandOf('p6', db, NOW + 1000), 'modest', 'the scan stands while fresh');
  assert.equal(roadBandOf('p6', db, NOW + ROAD_SCAN_FRESH_MS + 1), 'rich');
});

test('Gate watch: leaving the streets through a gate is judged once until the traveller comes back in', () => {
  assert.equal(gateSide(120, 0), 'inside');
  assert.equal(gateSide(230, 2), 'east_gate');
  assert.equal(gateSide(40, -3), 'west_gate');
  assert.equal(gateSide(120, 80), null);

  const passed: string[] = [];
  const player = { accountId: 'acct', x: 120, y: 0, z: 0 };
  const world = { zone: 'sindr', players: new Map([['s1', player]]) } as never;
  const economy = { passGate: (id: string, gate: string) => { passed.push(`${id}:${gate}`); return []; } } as never;
  const watch = new ServerGateWatch();
  watch.update(world, economy);
  player.x = 232;
  watch.update(world, economy);
  watch.update(world, economy);
  assert.deepEqual(passed, ['s1:east_gate']);
  player.x = 200;
  watch.update(world, economy);
  player.x = 30;
  watch.update(world, economy);
  assert.deepEqual(passed, ['s1:east_gate', 's1:west_gate']);
});
