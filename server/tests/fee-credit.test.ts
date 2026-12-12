import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { encodeEventTopics, type Hex } from 'viem';
import { chromaAbi } from '@elemental/holdings';
import { advanceMission, IGNIS_MISSION as M, COACH_FARE, COACH_STOPS, EDICT_SPEECH_FINE, TREASURY_ACCOUNT_ID, type MissionEvent } from '@elements/shared';
import { createOrGetAccount, createOrGetRising, migrateDatabase, setDatabase } from '../src/db.js';
import { getMission, missionChoice, saveMission } from '../src/story/missionService.js';
import { getAccountBalance, getActiveRedFlags } from '../src/economy/index.js';
import { addFeeCredit, chargeTown, feeCredit, feesOwed, FeeShort } from '../src/economy/feeCredit.js';
import { FeeDesk } from '../src/zama/fees.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneEconomy, type EconEvent } from '../src/net/zone-economy.js';

const WALLET = '0x00000000000000000000000000000000000000a1';
const TREASURY = '0x00000000000000000000000000000000000000b2';
const CHROMA = '0x00000000000000000000000000000000000000c3';
const H = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const who = (accountId: string): Identity => ({ accountId, role: 'Shaper', element: 'IGNIS', tier: 5 });
const ofType = (events: EconEvent[], type: string) => events.filter((e) => e.type === type);

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

/** An account whose coin lives in its wallet. */
function onChain(accountId: string, db: DatabaseSync, events: readonly MissionEvent[] = ['training_complete', 'register', 'take_pouch']): void {
  createOrGetAccount(accountId, db);
  createOrGetRising(accountId, () => 0.99, db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run(accountId, WALLET);
  let state = getMission(accountId, db);
  for (const e of events) state = advanceMission(state, e, false);
  saveMission(accountId, state, db);
}

test('fee credit: a wallet player is asked to pay first, pays once per payment, and a fine they cannot cover is owed', () => {
  const db = fresh();
  onChain('w', db);
  assert.throws(() => chargeTown({ accountId: 'w', amount: 4, reason: 'coach_fare', short: 'The fare is 4 CHROMA' }, db), (e: unknown) => e instanceof FeeShort && e.owed === 4);
  addFeeCredit('w', H(1), 6, db);
  assert.throws(() => addFeeCredit('w', H(1), 6, db), /counted already/);
  chargeTown({ accountId: 'w', amount: 4, reason: 'coach_fare', short: '' }, db);
  assert.equal(feeCredit('w', db), 2);
  assert.throws(() => chargeTown({ accountId: 'w', amount: 4, reason: 'coach_fare', short: '' }, db), (e: unknown) => e instanceof FeeShort && e.owed === 2);
  assert.deepEqual(chargeTown({ accountId: 'w', amount: 10, reason: 'edict_fine', owe: true, short: '' }, db), { owed: 8 });
  assert.equal(feesOwed('w', db), 8);
  addFeeCredit('w', H(2), 8, db);
  assert.equal(feeCredit('w', db), 0);
});

test('fee desk: counts a wallet payment to the treasury once, as much as the treasury reads, and nothing else', async () => {
  const db = fresh();
  onChain('w', db);
  const transfer = (from: string, to: string) => ({
    address: CHROMA, data: '0x' as Hex, topics: encodeEventTopics({ abi: chromaAbi, eventName: 'ConfidentialTransfer', args: { from, to, amount: H(77) } as any }),
    blockHash: H(1), blockNumber: 1n, logIndex: 0, transactionHash: H(9), transactionIndex: 0, removed: false,
  });
  const receipts: Record<string, any> = {
    [H(10)]: { status: 'success', logs: [transfer(WALLET, TREASURY)] },
    [H(11)]: { status: 'success', logs: [transfer(WALLET, '0x00000000000000000000000000000000000000d4')] },
    [H(12)]: { status: 'success', logs: [transfer(WALLET, TREASURY)] },
  };
  let reading = 5n;
  const desk = new FeeDesk({ chroma: CHROMA, treasury: TREASURY, receipt: async (h) => receipts[h], decrypt: async () => reading },
    db, { of: (a: string) => (a === 'w' ? { accountId: a, address: WALLET, relayer: 0 } : null) } as any);
  assert.deepEqual(await desk.confirm('w', H(10)), { paid: 5, credit: 5 });
  await assert.rejects(desk.confirm('w', H(10)), /counted already/);
  await assert.rejects(desk.confirm('w', H(11)), /nothing to the treasury/);
  await assert.rejects(desk.confirm('stranger', H(10)), /Link your wallet/);
  reading = 0n;
  await assert.rejects(desk.confirm('w', H(12)), /short/);
  assert.equal(feeCredit('w', db), 5);
});

test('a wallet player rides the coach, buys the meal and pays an Edict fine from what they paid in, with no red flag', () => {
  const db = fresh();
  onChain('w', db);
  const world = new ZoneWorld('chromara', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => 1_000, () => 0.99);
  const p = world.join('W', who('w'), 0);
  p.x = COACH_STOPS.chromara.x; p.z = COACH_STOPS.chromara.z;
  const asked = econ.boardCoach('W', 'sindr');
  assert.equal(asked.ride, undefined);
  assert.equal((ofType(asked.events, 'coach')[0]!.body as { pay: number }).pay, COACH_FARE);
  addFeeCredit('w', H(20), COACH_FARE, db);
  assert.equal(econ.boardCoach('W', 'sindr').ride?.to, 'sindr');
  assert.equal(feeCredit('w', db), 0);

  const fined = econ.speak('W', 'I miss the fire of the old days');
  assert.equal((ofType(fined, 'edict')[0]!.body as { owed: number }).owed, EDICT_SPEECH_FINE);
  assert.equal(getActiveRedFlags('w', db).length, 0, 'an empty ledger purse is no reason to flag a wallet player');
  econ.dispose();

  const cook = fresh();
  onChain('m', cook);
  const at = { ...M.stall, zone: 'sindr' };
  const merchant = getAccountBalance('merchant_ignis', cook);
  assert.throws(() => missionChoice('m', 'buy_meal', 'op1', at, cook), (e: unknown) => e instanceof FeeShort && e.owed === 5);
  addFeeCredit('m', H(30), 5, cook);
  assert.equal(missionChoice('m', 'buy_meal', 'op1', at, cook).state.flags.meal_purchased, true);
  assert.equal(feeCredit('m', cook), 0);
  assert.equal(getAccountBalance('merchant_ignis', cook), merchant, 'the wallet paid the treasury, not the ledger merchant');
});
