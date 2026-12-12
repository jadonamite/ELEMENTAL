import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { getAddress, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { itemId, keeperId } from '@elemental/holdings';
import { HAGGLE_ANSWERS } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { getMerchant } from '../src/economy/merchantService.js';
import { ensureSindrMerchants } from '../src/economy/agents/agentLoop.js';
import { ChainQueue } from '../src/zama/queue.js';
import { MarketDesk } from '../src/zama/market.js';

const MARKET = '0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B';
const WALLET = '0x00000000000000000000000000000000000000a1';
const H = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const DEAL = HAGGLE_ANSWERS.indexOf('deal');

/** A desk whose chain answers with a fixed mined offer: `count` shards bought from Sindr's shard keeper. */
class FixedOffer extends MarketDesk {
  offer = { offerId: 1n, count: 3n, item: 'shard_ignis' };
  protected override event(): any {
    return { offerId: this.offer.offerId, player: WALLET, keeper: keeperId('sindr_shards'), itemId: itemId(this.offer.item), count: this.offer.count, buying: true, answer: H(5) };
  }
}

function setup() {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  ensureSindrMerchants(db, 0);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('w', WALLET);
  const client = { readContract: async () => { throw new Error('unused'); }, waitForTransactionReceipt: async () => ({ status: 'success', logs: [] }) as any };
  let n = 0;
  const queue = new ChainQueue({ db, client, log: () => {}, send: async () => H(++n) });
  const settings = { relayers: [privateKeyToAccount(generatePrivateKey())], deployment: { chainId: 11155111, market: MARKET, chroma: MARKET, items: MARKET, notes: MARKET, carried: MARKET } } as any;
  const desk = new FixedOffer({ settings, queue, client: client as any, fhe: () => ({ publicDecrypt: async () => ({ value: BigInt(DEAL), proof: '0xab' as Hex }) }) } as any, db,
    { of: (a: string) => (a === 'w' ? { accountId: a, address: getAddress(WALLET), relayer: 0 } : null) } as any);
  return { db, desk };
}

test('settling the same mined deal twice moves the keeper\'s shelf once', async () => {
  const { db, desk } = setup();
  const stock = () => getMerchant('sindr_shards', db)!.inventory.shard!.stock;
  const before = stock();
  const first = await desk.settle('w', 'sindr_shards', 'shard_ignis', H(9));
  assert.equal(first.answer, 'deal');
  assert.equal(stock(), before - 3);
  const again = await desk.settle('w', 'sindr_shards', 'shard_ignis', H(9));
  assert.equal(again.answer, 'deal', 'the player still hears the answer');
  assert.equal(stock(), before - 3, 'but the shelf does not move again');
  desk.offer = { offerId: 2n, count: 2n, item: 'shard_ignis' };
  await desk.settle('w', 'sindr_shards', 'shard_ignis', H(10));
  assert.equal(stock(), before - 5, 'a new offer still moves it');
  db.close();
});

test('the shelf on chain follows the town\'s shelf once a game day, and a broke keeper is funded again', async () => {
  const { decodeFunctionData } = await import('viem');
  const { marketAbi } = await import('@elemental/holdings');
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  ensureSindrMerchants(db, 0);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('w', WALLET);
  const DAY = 86_400_000;
  let priced = 0n;
  const client = {
    readContract: async ({ functionName }: { functionName: string }) => functionName === 'keeperOf' ? [true, 0n, false] : priced,
    waitForTransactionReceipt: async () => ({ status: 'success', logs: [] }) as any,
  };
  const calls: Array<{ fn: string; args: readonly unknown[] }> = [];
  let n = 0;
  const queue = new ChainQueue({ db, client, log: () => {}, send: async (_s, call) => {
    const c = decodeFunctionData({ abi: marketAbi, data: call.data });
    calls.push({ fn: c.functionName, args: c.args ?? [] });
    return H(++n);
  } });
  let broke = 1n;
  class Keepers extends FixedOffer {
    protected override event(_abi: readonly unknown[], name: string): any {
      return name === 'PurseCheckAsked' ? { keeper: keeperId('sindr_shards'), below: H(1) } : super.event();
    }
  }
  const settings = { relayers: [privateKeyToAccount(generatePrivateKey())], deployment: { chainId: 11155111, market: MARKET, chroma: MARKET, items: MARKET, notes: MARKET, carried: MARKET } } as any;
  const desk = new Keepers({ settings, queue, client: client as any, fhe: () => ({ publicDecrypt: async (h: Hex) => ({ value: h === H(5) ? BigInt(DEAL) : broke, proof: '0xab' as Hex }) }) } as any, db,
    { of: (a: string) => (a === 'w' ? { accountId: a, address: getAddress(WALLET), relayer: 0 } : null) } as any);
  const shelf = () => getMerchant('sindr_shards', db)!.inventory.shard!;
  const town = shelf().stock;
  const moves = () => calls.filter((c) => c.fn === 'restock' || c.fn === 'destock').map((c) => [c.fn, c.args[2]]);
  const settled = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

  const day1 = 5 * DAY + 1000;
  const { item } = await desk.prepare('sindr_shards', 'shard_ignis', day1);
  await settled();
  assert.deepEqual(moves(), [['restock', BigInt(town)]], 'stocked once with the town\'s count');
  assert.equal(desk.chainShelf('sindr_shards', item), town);
  assert.deepEqual(calls.filter((c) => c.fn === 'fund').map((c) => c.args[1]), [5000n], 'the purse was below the broke line: funded');

  // A chain deal moves both shelves; a ledger player buys 2 more off chain.
  await desk.settle('w', 'sindr_shards', 'shard_ignis', H(9), day1 + 10);
  assert.equal(desk.chainShelf('sindr_shards', item), town - 3);
  const m = getMerchant('sindr_shards', db)!;
  m.inventory.shard!.stock -= 2;
  const { saveMerchant } = await import('../src/economy/merchantService.js');
  saveMerchant(m, db);

  broke = 0n;
  priced = 6n;
  await desk.prepare('sindr_shards', 'shard_ignis', day1 + 20);
  await settled();
  assert.deepEqual(moves(), [['restock', BigInt(town)]], 'nothing more the same day');
  await desk.prepare('sindr_shards', 'shard_ignis', day1 + DAY);
  await settled();
  assert.deepEqual(moves(), [['restock', BigInt(town)], ['destock', 2n]], 'the next day the 2 sold off chain come off');
  assert.equal(desk.chainShelf('sindr_shards', item), town - 5);
  assert.equal(calls.filter((c) => c.fn === 'fund').length, 1, 'a purse above the line is left alone');
  assert.equal(calls.filter((c) => c.fn === 'checkPurse').length, 2, 'checked once a day');
  db.close();
});
