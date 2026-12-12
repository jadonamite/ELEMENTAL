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
