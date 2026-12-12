import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decodeFunctionData, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { rumoursAbi } from '@elemental/holdings';
import { RUMOURS, rumourOpensBy } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { ChainQueue } from '../src/zama/queue.js';
import { RumourDesk, RUMOUR_TABLE } from '../src/zama/rumours.js';
import { boardRumours, buyRumour, CHAIN_SEAL, rumourChainSettled, tickRumours, useRumourChain, type RumourChain } from '../src/story/rumourService.js';

const RUMOURS_AT = '0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B';
const H = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;

function deskSetup(opened = { kind: 1, target: 2, at: 1_000_000n }) {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const sent: Hex[] = [];
  let isOpen = false;
  const client = {
    readContract: async ({ functionName }: any) => {
      if (functionName === 'rumourOf') return [RUMOUR_TABLE, 1n, H(1), H(2), H(3), isOpen, isOpen ? opened.kind : 0, isOpen ? opened.target : 0, isOpen ? opened.at : 0n, false];
      if (functionName === 'canRead') return true;
      if (functionName === 'dueCheckOf') return H(4);
      throw new Error(functionName);
    },
    waitForTransactionReceipt: async () => ({ status: 'success', logs: [] }) as any,
  };
  const queue = new ChainQueue({ db, client, log: () => {}, send: async (_s, call) => {
    sent.push(call.data);
    if (decodeFunctionData({ abi: rumoursAbi, data: call.data }).functionName === 'confirmReveal') isOpen = true;
    return H(sent.length);
  } });
  const relayers = [privateKeyToAccount(generatePrivateKey())] as any;
  const settings = { relayers, deployment: { chainId: 11155111, rumours: RUMOURS_AT, chroma: RUMOURS_AT, items: RUMOURS_AT, notes: RUMOURS_AT, carried: RUMOURS_AT } } as any;
  const desk = new RumourDesk({ settings, queue, client: client as any, fhe: () => ({
    publicDecrypt: async () => ({ value: 1n, proof: '0xab' as Hex }),
    publicDecryptMany: async (hs: Hex[]) => ({ values: [BigInt(opened.kind), BigInt(opened.target), opened.at].slice(0, hs.length), proof: '0xcd' as Hex }),
  }) });
  const calls = () => sent.map((d) => decodeFunctionData({ abi: rumoursAbi, data: d }));
  return { db, desk, calls };
}

test('the desk seals from the world table, opens with one proof for all three, and grants a paid read', async () => {
  const { db, desk, calls } = deskSetup();
  await desk.seal(7);
  assert.deepEqual(calls()[0]!.args, [7n, RUMOUR_TABLE]);
  const o = await desk.openRumour(7);
  assert.deepEqual(o, { kind: 1, target: 2, at: 1_000_000_000 });
  const names = calls().map((c) => c.functionName);
  assert.deepEqual(names, ['seal', 'reveal', 'confirmReveal']);
  assert.deepEqual(calls()[2]!.args, [7n, 1, 2, 1_000_000n, '0xcd']);
  assert.equal(await desk.confirmPurchase('a', 3n, H(9)), true);
  assert.deepEqual(calls()[3]!.args, [3n, true, '0xab']);
  assert.equal(await desk.isDue(7, 1), true);
  assert.equal(calls()[4]!.functionName, 'checkDue');
  assert.deepEqual(calls()[4]!.args, [7n]);
  db.close();
});

test('with Rumours.sol the director keeps no roll of its own: the board shows a chain seal until the contract opens it', async () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const sealedIds: number[] = [];
  const fake: RumourChain = {
    seal: async (id) => { sealedIds.push(id); },
    openRumour: async () => ({ kind: 1, target: 1, at: 50_000_000 }),
  };
  useRumourChain(fake);
  try {
    const t0 = 100_000_000;
    tickRumours(t0, db);
    await rumourChainSettled();
    assert.deepEqual(sealedIds, [1]);
    const board = boardRumours(null, t0 + 1, db);
    assert.equal(board.sealed[0]!.seal, CHAIN_SEAL);
    assert.equal(board.sealed[0]!.onChain, true);
    assert.equal(board.sealed[0]!.read, null);
    assert.throws(() => buyRumour('x', 1, t0 + 2, db), /kept purse/);
    const row = db.prepare('SELECT kind, target, at FROM rumours WHERE id = 1').get() as { kind: number };
    assert.equal(row.kind, -1, 'the server holds nothing to leak');
    // It opens at the latest its event can fall, and the director applies what the contract says.
    tickRumours(rumourOpensBy(t0) - 1, db);
    await rumourChainSettled();
    assert.equal((db.prepare('SELECT opened_at FROM rumours WHERE id = 1').get() as { opened_at: number | null }).opened_at, null);
    tickRumours(rumourOpensBy(t0), db);
    await rumourChainSettled();
    const opened = boardRumours(null, rumourOpensBy(t0) + 1, db).opened[0]!;
    assert.equal(opened.onChain, true);
    assert.match(opened.words, /caravan.*Varda/);
    assert.ok(db.prepare("SELECT 1 FROM world_director_events WHERE id = 'rumour_1' AND event_type = 'caravan' AND nation = 'AQUES'").get());
  } finally {
    useRumourChain(null);
    db.close();
  }
});

test('when the chain will not seal, the director rolls the rumour itself so the board still fills', async () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  useRumourChain({ seal: async () => { throw new Error('rpc down'); }, openRumour: async () => { throw new Error('unused'); } });
  const log = console.log;
  console.log = () => {};
  try {
    tickRumours(100_000_000, db, () => 0);
    await rumourChainSettled();
    const row = db.prepare('SELECT kind, chain, seal FROM rumours WHERE id = 1').get() as { kind: number; chain: number; seal: string };
    assert.equal(row.chain, 0);
    assert.equal(row.kind, 0);
    assert.notEqual(row.seal, CHAIN_SEAL);
    assert.equal(boardRumours(null, 100_000_001, db).sealed[0]!.price, RUMOURS.price);
  } finally {
    console.log = log;
    useRumourChain(null);
    db.close();
  }
});

test('a rumour on chain that never opens comes down after a grace, freeing its place on the board', async () => {
  const { CHAIN_OPEN_GRACE_MS } = await import('../src/story/rumourService.js');
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  useRumourChain({ seal: async () => {}, openRumour: async () => { throw new Error('NoRumour'); } });
  try {
    const t0 = 100_000_000;
    tickRumours(t0, db);
    await rumourChainSettled();
    const due = rumourOpensBy(t0);
    tickRumours(due + 1, db);
    await rumourChainSettled();
    assert.equal(boardRumours(null, due + 2, db).sealed.length >= 1, true, 'within the grace it waits');
    const before = boardRumours(null, due + 2, db).sealed.map((r) => r.id);
    assert.ok(before.includes(1));
    await rumourChainSettled();
    tickRumours(due + CHAIN_OPEN_GRACE_MS + 1, db);
    await rumourChainSettled();
    const board = boardRumours(null, due + CHAIN_OPEN_GRACE_MS + 2, db);
    assert.ok(!board.sealed.some((r) => r.id === 1), 'taken down');
    assert.ok(!board.opened.some((r) => r.id === 1), 'and never posted as if it had happened');
  } finally { useRumourChain(null as any); db.close(); }
});

test('a rumour on chain opens at its own time: the director asks only whether it is due, from the earliest it can fall', async () => {
  const { DUE_POLL_MS } = await import('../src/story/rumourService.js');
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const t0 = 100_000_000;
  const at = t0 + RUMOURS.minDelaySeconds * 1000 + 1_000_000;
  const asked: number[] = [];
  useRumourChain({
    seal: async () => {},
    openRumour: async () => ({ kind: 1, target: 1, at }),
    isDue: async (_id, round) => { asked.push(round); return round * DUE_POLL_MS >= at; },
  });
  try {
    tickRumours(t0, db);
    await rumourChainSettled();
    tickRumours(t0 + 60_000, db);
    await rumourChainSettled();
    assert.equal(asked.length, 0, 'not asked before the earliest it can fall');
    const earliest = t0 + RUMOURS.minDelaySeconds * 1000;
    tickRumours(earliest, db);
    tickRumours(earliest + 1000, db);
    await rumourChainSettled();
    assert.equal(asked.length, 1, 'asked once a poll');
    const openedAt = () => (db.prepare('SELECT opened_at FROM rumours WHERE id = 1').get() as { opened_at: number | null }).opened_at;
    assert.equal(openedAt(), null);
    let t = earliest;
    while (openedAt() == null && t < rumourOpensBy(t0)) {
      t += DUE_POLL_MS;
      tickRumours(t, db);
      await rumourChainSettled();
    }
    assert.ok(openedAt() != null);
    assert.ok(t >= at && t < at + 2 * DUE_POLL_MS, 'opened within a poll of its time');
    assert.ok(t < rumourOpensBy(t0), 'well before the latest it could fall');
    tickRumours(t + 1, db);
    assert.ok(db.prepare("SELECT 1 FROM world_director_events WHERE id = 'rumour_1' AND started_at = ?").get(at));
  } finally { useRumourChain(null); db.close(); }
});
