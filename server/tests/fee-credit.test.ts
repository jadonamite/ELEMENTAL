import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { encodeEventTopics, type Hex } from 'viem';
import { chromaAbi } from '@elemental/holdings';
import { advanceMission, IGNIS_MISSION as M, COACH_FARE, COACH_STOPS, EDICT_SPEECH_FINE, TREASURY_ACCOUNT_ID, type MissionEvent } from '@elements/shared';
import { createOrGetAccount, createOrGetRising, migrateDatabase, setDatabase } from '../src/db.js';
import { getMission, missionChoice, saveMission } from '../src/story/missionService.js';
import { getAccountBalance, getActiveRedFlags, recordTransaction, useChainPayout, withSavepoint, buyPlot, depositToPlot, withdrawFromPlot, getPlot } from '../src/economy/index.js';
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
function onChain(accountId: string, db: DatabaseSync, events: readonly MissionEvent[] = ['training_complete', 'register', 'take_pouch'], wallet = WALLET): void {
  createOrGetAccount(accountId, db);
  createOrGetRising(accountId, () => 0.99, db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run(accountId, wallet);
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
  // The fine is on the ledger too, with what is owed.
  const fine = db.prepare("SELECT sender, receiver, amount, metadata FROM ledger_entries WHERE reason = 'edict_fine'").get() as { sender: string; receiver: string; amount: number; metadata: string };
  assert.deepEqual([fine.sender, fine.receiver, fine.amount], [TREASURY_ACCOUNT_ID, TREASURY_ACCOUNT_ID, 10]);
  assert.equal(JSON.parse(fine.metadata).owed, 8);
  assert.equal(JSON.parse(fine.metadata).chainFrom, 'w');
  // Owing 8, a 4 CHROMA fare asks for all 12 at once, not 4 and then 8.
  assert.throws(() => chargeTown({ accountId: 'w', amount: 4, reason: 'coach_fare', short: '' }, db), (e: unknown) => e instanceof FeeShort && e.owed === 12);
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
    [H(10)]: { status: 'success', to: CHROMA, logs: [transfer(WALLET, TREASURY)] },
    [H(11)]: { status: 'success', to: CHROMA, logs: [transfer(WALLET, '0x00000000000000000000000000000000000000d4')] },
    [H(12)]: { status: 'success', to: CHROMA, logs: [transfer(WALLET, TREASURY)] },
    // A rumour bought (or a keeper's deal) pays the treasury too, but in a transaction to another contract.
    [H(13)]: { status: 'success', to: '0x00000000000000000000000000000000000000e5', logs: [transfer(WALLET, TREASURY)] },
  };
  let reading = 5n;
  const desk = new FeeDesk({ chroma: CHROMA, treasury: TREASURY, receipt: async (h) => receipts[h], decrypt: async () => reading },
    db, { of: (a: string) => (a === 'w' ? { accountId: a, address: WALLET, relayer: 0 } : null) } as any);
  assert.deepEqual(await desk.confirm('w', H(10)), { paid: 5, credit: 5 });
  await assert.rejects(desk.confirm('w', H(10)), /counted already/);
  await assert.rejects(desk.confirm('w', H(11)), /nothing to the treasury/);
  await assert.rejects(desk.confirm('stranger', H(10)), /Link your wallet/);
  await assert.rejects(desk.confirm('w', H(13)), /paid for something else/);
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
  assert.equal(getAccountBalance('merchant_ignis', cook), merchant + 5, 'the treasury pays the stall on the ledger for the wallet');
});

test('the ledger stands the treasury in for a wallet player: spends come from credit, and takings are paid to the wallet once kept', async () => {
  const db = fresh();
  onChain('w', db);
  const paid: Array<[string, number, string]> = [];
  // Like the chain queue: the payout is written down with the row, and kept only if the row is.
  useChainPayout((a, n, k) => new Promise((resolve, reject) => queueMicrotask(() => {
    if (!db.prepare('SELECT 1 FROM ledger_entries WHERE id = ?').get(k.slice('ledger:'.length))) return reject(new Error('The change this job belonged to was not kept'));
    paid.push([a, n, k]); resolve(undefined);
  })));
  try {
    assert.throws(() => buyPlot({ accountId: 'w', nation: 'IGNIS', plotId: 'ignis_01' }, db), (e: unknown) => e instanceof FeeShort && e.owed > 0);
    addFeeCredit('w', H(40), 5000, db);
    const plot = buyPlot({ accountId: 'w', nation: 'IGNIS', plotId: 'ignis_01' }, db);
    assert.equal(getPlot('ignis_01', db)!.owner, 'w');
    depositToPlot({ accountId: 'w', plotId: plot.id, amount: 100 }, db);
    assert.equal(feeCredit('w', db), 5000 - plot.price - 100);
    withdrawFromPlot({ accountId: 'w', plotId: plot.id, amount: 60 }, db);
    // A payout inside a savepoint that rolls back pays nothing.
    assert.throws(() => withSavepoint(db, () => {
      recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'w', amount: 7, reason: 'bounty_payout' as never }, db);
      throw new Error('undone');
    }), /undone/);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(paid.map(([a, n]) => [a, n]), [['w', 60]]);
    assert.match(paid[0]![2], /^ledger:/);
    assert.equal(getAccountBalance('w', db), 0, 'the ledger never holds a wallet player\'s coin');
  } finally { useChainPayout(null); }
});

test('a room asks a wallet player to pay a refused charge from the wallet and says what to send again', async () => {
  const { ZoneRoom } = await import('../src/rooms/ZoneRoom.js');
  const { ChainShort } = await import('../src/economy/ledgerService.js');
  const sent: Array<{ type: string; body: any }> = [];
  const room = new ZoneRoom() as any;
  room.clients.push({ sessionId: 'S', send: (type: string, body: unknown) => sent.push({ type, body: body as any }) });
  room.asking = { sessionId: 'S', type: 'land_buy', message: { plot: 'ignis_01' } };
  new ChainShort(40, 'The surveyor asks 40 CHROMA');
  room.pay([{ to: 'S', type: 'land_reply', body: { ok: false, error: 'The surveyor asks 40 CHROMA' } }]);
  assert.deepEqual(sent[0]!.body, { ok: false, error: 'The surveyor asks 40 CHROMA', pay: 40, retry: { type: 'land_buy', message: { plot: 'ignis_01' } } });
  room.asking = null;
  room.pay([{ to: 'S', type: 'land_reply', body: { ok: false, error: 'Stand on the plot' } }]);
  assert.equal(sent[1]!.body.pay, undefined, 'outside a handler nothing is asked');
  // A shortfall the handler caught, then refused for another reason: that refusal asks for no coin.
  room.asking = { sessionId: 'S', type: 'land_buy', message: { plot: 'ignis_01' } };
  new ChainShort(900, 'That costs 900 CHROMA');
  room.pay([{ to: 'S', type: 'land_reply', body: { ok: false, error: 'Stand on the plot' } }]);
  assert.equal(sent[2]!.body.pay, undefined);
});

test('a refused town charge keeps what the wallet paid in, and paying the treasury itself needs no ledger coin', () => {
  const db = fresh();
  onChain('w', db);
  addFeeCredit('w', H(77), 50, db);
  // The treasury holds nothing on this ledger, so it cannot stand in to pay a stall: the write is refused...
  createOrGetAccount('stall', db);
  createOrGetAccount('sink', db);
  const held = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  if (held > 0) recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'sink', amount: held, reason: 'bounty_payout' as never }, db);
  assert.throws(() => recordTransaction({ from: 'w', to: 'stall', amount: 10, reason: 'merchant_trade' as never }, db), /Insufficient/);
  assert.equal(feeCredit('w', db), 50, '...and the credit is untouched');
  // A charge paid to the treasury itself moves nothing on the ledger and goes through.
  recordTransaction({ from: 'w', to: TREASURY_ACCOUNT_ID, amount: 10, reason: 'coach_fare' as never }, db);
  assert.equal(feeCredit('w', db), 40);
});

test('two wallet players trade coin: the payer puts it up from the wallet, and the other is paid to their wallet', async () => {
  const db = fresh();
  onChain('a', db);
  onChain('b', db, undefined, '0x00000000000000000000000000000000000000a2');
  const paid: Array<[string, number]> = [];
  useChainPayout(async (acct, n) => { paid.push([acct, n]); });
  try {
    const world = new ZoneWorld('sindr', () => 0.5);
    const econ = new ZoneEconomy(world, db, () => 10_000_000, () => 0.99);
    world.join('A', who('a'), 0);
    world.join('B', who('b'), 0);
    const short = econ.offer('A', { with: 'B', chroma: 50 });
    assert.match(String((short[0]!.body as { error?: string }).error), /Not enough coin/);
    const { peekChainShort, takeChainShort } = await import('../src/economy/ledgerService.js');
    assert.equal(peekChainShort()?.owed, 50);
    assert.equal(peekChainShort()?.accountId, 'a', 'only the payer is asked');
    takeChainShort();
    addFeeCredit('a', H(90), 50, db);
    econ.offer('A', { with: 'B', chroma: 50 });
    econ.offer('B', { with: 'A' });
    econ.accept('A');
    const done = econ.accept('B');
    assert.equal((done[0]!.body as { done?: boolean }).done, true);
    assert.equal(feeCredit('a', db), 0);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(paid.length, 1);
    assert.equal(paid[0]![0], 'b');
    assert.ok(paid[0]![1] > 0 && paid[0]![1] <= 50, 'b is paid 50 less the trade tax');
    econ.dispose();
  } finally { useChainPayout(null); }
});

test('a wallet player whose trade falls through gets the coin they put up sent back to the wallet', async () => {
  const db = fresh();
  onChain('a', db);
  onChain('b', db, undefined, '0x00000000000000000000000000000000000000a2');
  onChain('c', db, undefined, '0x00000000000000000000000000000000000000a3');
  const paid: Array<[string, number]> = [];
  useChainPayout(async (acct, n) => { paid.push([acct, n]); });
  try {
    const world = new ZoneWorld('sindr', () => 0.5);
    const econ = new ZoneEconomy(world, db, () => 10_000_000, () => 0.99);
    world.join('A', who('a'), 0);
    world.join('B', who('b'), 0);
    world.join('C', who('c'), 0);
    addFeeCredit('a', H(92), 60, db);
    econ.offer('A', { with: 'B', chroma: 50 });
    // Turning to someone else with a smaller offer keeps what the new offer needs and sends back the rest.
    econ.offer('A', { with: 'C', chroma: 20 });
    assert.equal(feeCredit('a', db), 20);
    econ.cancelTrade('A');
    assert.equal(feeCredit('a', db), 0);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(paid, [['a', 40], ['a', 20]]);
    // Walking off sends it back too, but never past a fine they owe in the meantime.
    addFeeCredit('a', H(93), 5, db);
    econ.offer('A', { with: 'B', chroma: 5 });
    chargeTown({ accountId: 'a', amount: 10, reason: 'edict_fine', owe: true, short: '' }, db);
    econ.leave('A');
    assert.equal(feeCredit('a', db), -5);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(paid.length, 2);
    econ.dispose();
  } finally { useChainPayout(null); }
});

test('a wallet player buys a shop from the wallet, and its upkeep comes from what they paid in or else from its takings', async () => {
  const { getMerchant, saveMerchant } = await import('../src/economy/merchantService.js');
  const { ensureSindrMerchants } = await import('../src/economy/agents/agentLoop.js');
  const { buyShop, tickShopDay } = await import('../src/economy/shopService.js');
  const { getActiveShopOwnership } = await import('../src/db.js');
  const { SHOPS_CONFIG } = await import('@elements/shared');
  const db = fresh();
  ensureSindrMerchants(db, 0);
  onChain('w', db);
  useChainPayout(async () => {});
  try {
    const shop = getMerchant('sindr_supplies', db)!;
    shop.status = 'closed';
    saveMerchant(shop, db);
    assert.throws(() => buyShop({ merchantId: 'sindr_supplies', buyerAccountId: 'w', now: 100_000 }, db), (e: unknown) => e instanceof FeeShort);
    addFeeCredit('w', H(91), SHOPS_CONFIG.salePrice + SHOPS_CONFIG.upkeepPerDay, db);
    buyShop({ merchantId: 'sindr_supplies', buyerAccountId: 'w', now: 100_000 }, db);
    assert.equal(getActiveShopOwnership('sindr_supplies', db)?.ownerId, 'w');
    // Day one comes out of their credit; day two, with none left, out of the shop's takings.
    assert.equal(tickShopDay({ merchantId: 'sindr_supplies', now: 200_000 }, db).unpaidUpkeepDays, 0);
    assert.equal(feeCredit('w', db), 0);
    const till = getMerchant('sindr_supplies', db)!.balance;
    assert.equal(tickShopDay({ merchantId: 'sindr_supplies', now: 300_000 }, db).unpaidUpkeepDays, 0);
    assert.equal(getMerchant('sindr_supplies', db)!.balance, till - SHOPS_CONFIG.upkeepPerDay);
    // Paying upkeep by hand asks the wallet for it, then takes it from the credit.
    const { payShopUpkeep } = await import('../src/economy/shopService.js');
    assert.throws(() => payShopUpkeep({ merchantId: 'sindr_supplies', ownerAccountId: 'w', now: 310_000 }, db), (e: unknown) => e instanceof FeeShort && e.owed === SHOPS_CONFIG.upkeepPerDay);
    addFeeCredit('w', H(95), SHOPS_CONFIG.upkeepPerDay, db);
    assert.equal(payShopUpkeep({ merchantId: 'sindr_supplies', ownerAccountId: 'w', now: 310_000 }, db).success, true);
    assert.equal(feeCredit('w', db), 0);
  } finally { useChainPayout(null); }
});

test('a wallet player pays off their own bounty from the wallet', async () => {
  const { createBounty, pardonBounty } = await import('../src/economy/crimeService.js');
  const db = fresh();
  onChain('w', db);
  const bounty = createBounty({ targetAccountId: 'w', rewardChroma: 20, reason: 'test', issuerId: TREASURY_ACCOUNT_ID }, db);
  assert.throws(() => pardonBounty({ bountyId: bounty.id, payerId: 'w' }, db), (e: unknown) => e instanceof FeeShort && e.owed === 20);
  addFeeCredit('w', H(94), 20, db);
  assert.equal(pardonBounty({ bountyId: bounty.id, payerId: 'w' }, db).status, 'pardoned');
  assert.equal(feeCredit('w', db), 0);
});
