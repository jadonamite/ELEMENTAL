import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decodeFunctionData, zeroAddress, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { chestIdOf, lootAbi, lootTableId } from '@elemental/holdings';
import { TREASURY_ACCOUNT_ID } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { claimLootPile, createLootPile, getAccountBalance, sweepExpiredPiles } from '../src/economy/index.js';
import { dropForDeath, dropForKill } from '../src/net/money.js';
import { setZama } from '../src/zama/index.js';
import { LootDesk } from '../src/zama/loot.js';
import { ChainQueue } from '../src/zama/queue.js';
import { WalletBook } from '../src/zama/wallets.js';

const LOOT = '0xa8a83172581E041E6D09f2AE4a0A97d611c37857';
let sentTotal = 0;
/** Waits until no new chain call has gone out for a few ticks (the queue runs in the background). */
const settle = async () => {
  let last = -1, still = 0;
  for (let i = 0; i < 200 && still < 3; i++) {
    await new Promise((r) => setTimeout(r, 10));
    still = sentTotal === last ? still + 1 : 0;
    last = sentTotal;
  }
};

function setup() {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const sent: { from: string; data: Hex }[] = [];
  const paid: { to: string; amount: bigint }[] = [];
  const client = { waitForTransactionReceipt: async () => ({ status: 'success' }) as any };
  const queue = new ChainQueue({
    db, client, log: () => {},
    send: async (s, call) => { sentTotal++; sent.push({ from: s.address, data: call.data }); return `0x${String(sent.length).padStart(64, '0')}` as Hex; },
  });
  const relayers = [privateKeyToAccount(generatePrivateKey()), privateKeyToAccount(generatePrivateKey())] as any;
  const settings = { relayers, deployment: { chainId: 11155111, loot: LOOT } } as any;
  const wallets = new WalletBook(db, 2, async () => true);
  const loot = new LootDesk(settings, db, queue, wallets);
  setZama({
    loot,
    payFromTreasury: (accountId: string, amount: bigint) => { paid.push({ to: wallets.of(accountId)!.address, amount }); return Promise.resolve({} as any); },
  } as any);
  const calls = () => sent.map((s) => ({ from: s.from, ...decodeFunctionData({ abi: lootAbi, data: s.data }) }));
  return { db, wallets, calls, paid };
}

test.afterEach(() => setZama(null));

const kill = (killer: string, kind = 'armed') =>
  ({ zone: 'sindr', worldId: 'w', enemyId: 'v1', kind, x: 140, z: 9, killerAccountId: killer, damageBy: {}, at: 1 }) as any;

test('a player on chain wins a sealed chest, rolled from the table for that foe, and claims it from the same key', async () => {
  const { db, wallets, calls } = setup();
  const alice = privateKeyToAccount(generatePrivateKey()).address;
  await wallets.bind('alice', alice);
  const pile = dropForKill(kill('alice'), () => 0, db)!;
  assert.equal(pile.chest, 'villain.robber.IGNIS');
  assert.equal(pile.contents.chroma, 0, 'nothing of a sealed chest is known off chain');
  claimLootPile({ pileId: pile.id, accountId: 'alice', x: pile.x, z: pile.z, now: Date.now() }, db);
  await settle();
  const [roll, claim] = calls();
  assert.equal(roll!.functionName, 'roll');
  assert.deepEqual(roll!.args, [chestIdOf(pile.id), lootTableId('villain.robber.IGNIS'), zeroAddress]);
  assert.equal(claim!.functionName, 'claim');
  assert.deepEqual(claim!.args, [chestIdOf(pile.id), alice]);
  assert.equal(roll!.from, claim!.from, 'the claim is sent after the roll by the same key');
});

test('a player off chain still drops in the open', async () => {
  const { db, calls } = setup();
  const pile = dropForKill(kill('bob', 'hound'), () => 0, db)!;
  assert.equal(pile.chest, null);
  await settle();
  assert.equal(calls().length, 0);
});

test('a fallen player on chain has their carried coin seized into a chest', async () => {
  const { db, wallets, calls } = setup();
  const alice = privateKeyToAccount(generatePrivateKey()).address;
  await wallets.bind('alice', alice);
  const pile = dropForDeath('alice', 'sindr', 140, 9, { kind: 'none' }, db)!;
  assert.equal(pile.chest, 'seized');
  await settle();
  const [seize] = calls();
  assert.equal(seize!.functionName, 'seize');
  assert.equal(seize!.args[1], alice);
});

test('a sealed chest cannot be picked up by an account with no wallet, and stays on the ground', async () => {
  const { db, wallets, calls } = setup();
  await wallets.bind('alice', privateKeyToAccount(generatePrivateKey()).address);
  const pile = dropForKill(kill('alice'), () => 0, db)!;
  await settle();
  assert.throws(() => claimLootPile({ pileId: pile.id, accountId: 'bob', x: pile.x, z: pile.z, now: Date.now() + 600_000 }, db), /Link your wallet/);
  await settle();
  assert.equal(calls().length, 1, 'only the roll was sent');
  const row = db.prepare('SELECT claimed FROM loot_piles WHERE id = ?').get(pile.id) as { claimed: number };
  assert.equal(row.claimed, 0);
});

test('open coin picked up by a player on chain is paid by the treasury on chain', async () => {
  const { db, wallets, paid } = setup();
  const alice = privateKeyToAccount(generatePrivateKey()).address;
  await wallets.bind('alice', alice);
  const pile = createLootPile({ x: 0, z: 0, zone: 'sindr', source: 'villain', contents: { chroma: 40, shards: { IGNIS: 0, AQUES: 0, TERRA: 0, AURA: 0 }, materials: {} } }, db);
  const before = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  claimLootPile({ pileId: pile.id, accountId: 'alice', x: 0, z: 0, now: Date.now() }, db);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), before + 40);
  assert.deepEqual(paid, [{ to: alice, amount: 40n }]);
});

test('a sealed pile nobody picked up is reclaimed on chain when it expires', async () => {
  const { db, wallets, calls } = setup();
  await wallets.bind('alice', privateKeyToAccount(generatePrivateKey()).address);
  const pile = dropForDeath('alice', 'sindr', 140, 9, { kind: 'none' }, db)!;
  sweepExpiredPiles(pile.expiresAt + 1, db);
  await settle();
  const [seize, reclaim] = calls();
  assert.equal(seize!.functionName, 'seize');
  assert.equal(reclaim!.functionName, 'reclaim');
  assert.deepEqual(reclaim!.args, [chestIdOf(pile.id)]);
  assert.equal(seize!.from, reclaim!.from);
});
