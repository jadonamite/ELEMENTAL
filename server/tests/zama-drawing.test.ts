import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { GUEST_RISINGS_PER_IP_PER_DAY, getRising, migrateDatabase, setDatabase } from '../src/db.js';
import { DrawingDesk, DrawingRefused, riseMessage, STAGE } from '../src/zama/drawing.js';
import { ChainQueue } from '../src/zama/queue.js';
import { WalletBook } from '../src/zama/wallets.js';

const DRAWING = '0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B';

function setup(stages: Map<string, number>, openCode = 6) {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const sent: string[] = [];
  const client = {
    readContract: async ({ functionName, args }: any) => {
      if (functionName === 'stageOf') return stages.get(args[0]) ?? STAGE.None;
      if (functionName === 'resultOf') return `0x${'aa'.repeat(32)}`;
      if (functionName === 'openResultOf') return openCode;
      throw new Error(functionName);
    },
    waitForTransactionReceipt: async () => ({ status: 'success' }) as any,
  };
  const queue = new ChainQueue({ db, client, log: () => {}, send: async (_s, call) => { sent.push(call.data); return `0x${String(sent.length).padStart(64, '0')}` as Hex; } });
  const relayers = [privateKeyToAccount(generatePrivateKey()), privateKeyToAccount(generatePrivateKey())] as any;
  const settings = { relayers, deployment: { chainId: 11155111, drawing: DRAWING, chroma: DRAWING, items: DRAWING, notes: DRAWING, carried: DRAWING } } as any;
  const wallets = new WalletBook(db, 2, async () => true);
  const desk = new DrawingDesk({ settings, db, queue, wallets, client: client as any, fhe: () => ({ publicDecrypt: async () => ({ value: BigInt(openCode), proof: '0x1234' as Hex }) }) });
  return { db, desk, sent, wallets };
}

test('a guest rolls only on a key it holds, once per key, within the per-address limit', async () => {
  const { desk, sent } = setup(new Map());
  const key = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  await assert.rejects(desk.riseGuest(key.address, await other.signMessage({ message: riseMessage(key.address) }), '1.1.1.1'), DrawingRefused);
  const job = await desk.riseGuest(key.address, await key.signMessage({ message: riseMessage(key.address) }), '1.1.1.1');
  assert.equal(job.status, 'sent');
  const again = await desk.riseGuest(key.address, await key.signMessage({ message: riseMessage(key.address) }), '1.1.1.1');
  assert.equal(again.id, job.id);
  assert.equal(sent.length, 1);
});

test('the per-address limit stops a roll farm', async () => {
  const { desk } = setup(new Map());
  for (let i = 0; i < GUEST_RISINGS_PER_IP_PER_DAY; i++) {
    const k = privateKeyToAccount(generatePrivateKey());
    await desk.riseGuest(k.address, await k.signMessage({ message: riseMessage(k.address) }), '2.2.2.2');
  }
  const k = privateKeyToAccount(generatePrivateKey());
  await assert.rejects(desk.riseGuest(k.address, await k.signMessage({ message: riseMessage(k.address) }), '2.2.2.2'), /Too many/);
});

test('a guest roll moves only to the account\'s own wallet', async () => {
  const { desk, wallets } = setup(new Map());
  const mine = privateKeyToAccount(generatePrivateKey());
  await wallets.bind('alice', mine.address);
  const request = { action: 'drawing.move', player: privateKeyToAccount(generatePrivateKey()).address, args: [privateKeyToAccount(generatePrivateKey()).address], auth: { nonce: '1', deadline: '9999999999', signature: '0x' } } as any;
  await assert.rejects(desk.moveGuest('alice', request), /your own wallet/);
  await assert.rejects(desk.moveGuest('alice', { ...request, action: 'notes.bank' }), /hand-over/);
});

test('opening posts the proof, then stores the nation the contract accepted', async () => {
  const stages = new Map<string, number>();
  const { desk, wallets, sent, db } = setup(stages, 6);
  const mine = privateKeyToAccount(generatePrivateKey());
  await wallets.bind('alice', mine.address);
  stages.set(mine.address, STAGE.Rolled);
  await assert.rejects(desk.open('alice'), /Open your Drawing first/);
  stages.set(mine.address, STAGE.Opening);
  const rising = await desk.open('alice');
  assert.equal(sent.length, 1);
  assert.deepEqual([rising.role, rising.element], ['Hush', 'TERRA']);
  assert.equal(getRising('alice', db)?.element, 'TERRA');
  assert.equal((await desk.open('alice')).element, 'TERRA');
  assert.equal(sent.length, 1);
});
