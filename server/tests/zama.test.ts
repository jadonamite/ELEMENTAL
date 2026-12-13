import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { Account, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { TREASURY_ACCOUNT_ID } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { getAccountBalance, recordTransaction } from '../src/economy/ledgerService.js';
import { FeeCeilingError } from '../src/zama/chain.js';
import { ChainQueue, PAYMENT_TRIES } from '../src/zama/queue.js';
import { ChainAccountError } from '../src/zama/store.js';
import { WalletBook } from '../src/zama/wallets.js';

/** Waits for `ok` to hold, for up to two seconds: the queue settles jobs in the background. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
}

const WALLET_A = '0x1111111111111111111111111111111111111111';
const WALLET_B = '0x2222222222222222222222222222222222222222';
const relayer = privateKeyToAccount(`0x${'11'.repeat(32)}`);

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

const owns = (map: Record<string, string>) => async (account: string, address: string) => map[account]?.toLowerCase() === address.toLowerCase();

test('a wallet binds only to the account that owns it, and only once', async () => {
  const db = freshDb();
  const book = new WalletBook(db, 4, owns({ alice: WALLET_A, bob: WALLET_A }));
  await assert.rejects(book.bind('alice', WALLET_B), /not yours/);
  await assert.rejects(book.bind('alice', 'not-an-address'), /Not a wallet/);
  const bound = await book.bind('alice', WALLET_A);
  assert.equal(bound.address, WALLET_A);
  assert.ok(bound.relayer >= 0 && bound.relayer < 4);
  await assert.rejects(book.bind('bob', WALLET_A), /another account/);
  assert.equal(book.byAddress(WALLET_A)?.accountId, 'alice');
});

test('the ledger refuses to move coin for an account on chain', async () => {
  const db = freshDb();
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'alice', amount: 40, reason: 'player_starting_grant' }, db);
  const book = new WalletBook(db, 4, owns({ alice: WALLET_A }));
  let carried = 0;
  await book.bind('alice', WALLET_A, Date.now(), () => {
    carried = getAccountBalance('alice', db);
    recordTransaction({ from: 'alice', to: TREASURY_ACCOUNT_ID, amount: carried, reason: 'moved_on_chain' }, db);
  });
  assert.equal(carried, 40);
  assert.equal(getAccountBalance('alice', db), 0);
  assert.throws(() => recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'alice', amount: 5, reason: 'bounty_payout' }, db), ChainAccountError);
});

function fakeChain() {
  const sent: Hex[] = [];
  let release!: () => void;
  const receipts = new Promise<void>((r) => (release = r));
  return {
    sent,
    release: () => release(),
    client: { waitForTransactionReceipt: async () => { await receipts; return { status: 'success' } as any; } },
    send: async (_s: Account, call: { data: Hex }) => { sent.push(call.data); return `0x${String(sent.length).padStart(64, '0')}` as Hex; },
  };
}

test('a key sends its next job only after the last one is mined, and each records its hash', async () => {
  const db = freshDb();
  const chain = fakeChain();
  const queue = new ChainQueue({ db, client: chain.client, send: chain.send, log: () => {} });
  const settled: string[] = [];
  queue.onSettled((j) => settled.push(`${j.kind}:${j.status}`));
  const a = queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'one', call: { to: WALLET_A, data: '0x01' } });
  const b = queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'two', call: { to: WALLET_A, data: '0x02' } });
  assert.equal((await a).status, 'sent');
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(chain.sent, ['0x01'], 'the second waits for the first to be mined');
  chain.release();
  assert.ok((await b).hash);
  assert.deepEqual(chain.sent, ['0x01', '0x02']);
  await until(() => settled.length === 2);
  assert.deepEqual(settled.sort(), ['one:done', 'two:done']);
  assert.equal(queue.jobsFor('alice').length, 2);
});

test('a once-only job is never queued twice', async () => {
  const db = freshDb();
  const chain = fakeChain();
  const queue = new ChainQueue({ db, client: chain.client, send: chain.send, log: () => {} });
  const first = await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'arrival', call: { to: WALLET_A, data: '0x01' }, onceKey: 'arrival:alice' });
  const second = await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'arrival', call: { to: WALLET_A, data: '0x01' }, onceKey: 'arrival:alice' });
  assert.equal(first.id, second.id);
  assert.equal(chain.sent.length, 1);
});

test('high fees wait; an expired signature is dropped unsent', async () => {
  const db = freshDb();
  let tries = 0;
  let clock = 1_000_000;
  const queue = new ChainQueue({
    db, retryMs: 1, log: () => {}, now: () => clock,
    client: { waitForTransactionReceipt: async () => ({ status: 'success' }) as any },
    send: async () => { tries++; if (tries < 3) throw new FeeCeilingError('high'); return `0x${'ab'.repeat(32)}`; },
  });
  const ok = await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'pay', call: { to: WALLET_A, data: '0x01' }, deadline: 2000n });
  assert.equal(ok.status, 'sent');
  assert.equal(tries, 3);
  clock = 3_000_000;
  const late = await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'pay', call: { to: WALLET_A, data: '0x01' }, deadline: 2000n });
  assert.equal(late.status, 'failed');
  assert.match(late.error ?? '', /expired/);
});

test('after a restart, queued jobs are sent and sent jobs are watched', async () => {
  const db = freshDb();
  const chain = fakeChain();
  const at = Date.now();
  db.exec('BEGIN');
  db.prepare("INSERT INTO zama_jobs (id, account_id, sender, kind, call_to, call_data, status, hash, created_at, updated_at) VALUES ('j1', 'alice', ?, 'pay', ?, '0x01', 'queued', NULL, ?, ?)").run(relayer.address, WALLET_A, at, at);
  db.prepare("INSERT INTO zama_jobs (id, account_id, sender, kind, call_to, call_data, status, hash, created_at, updated_at) VALUES ('j2', 'alice', ?, 'pay', ?, '0x02', 'sent', ?, ?, ?)").run(relayer.address, WALLET_A, `0x${'cd'.repeat(32)}`, at, at);
  db.exec('COMMIT');
  const queue = new ChainQueue({ db, client: chain.client, send: chain.send, log: () => {} });
  queue.resume([relayer]);
  chain.release();
  await until(() => queue.jobsFor('alice').every((j) => j.status === 'done'));
  assert.deepEqual(chain.sent, ['0x01']);
  assert.deepEqual(queue.jobsFor('alice').map((j) => j.status).sort(), ['done', 'done']);
});

test('a payment is written down before it is encrypted, and waits out an encryption outage', async () => {
  const db = freshDb();
  const chain = fakeChain();
  let outage = 2;
  const queue = new ChainQueue({
    db, client: chain.client, send: chain.send, log: () => {}, retryMs: 1,
    preparePay: async (_s, pay) => { if (outage-- > 0) throw new Error('relayer 503'); return { to: WALLET_A, data: `0x${pay.amount.toString(16).padStart(2, '0')}` }; },
  });
  const job = queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'arrival', pay: { to: WALLET_B, amount: 255n }, onceKey: 'arrival:alice' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM zama_once WHERE key = 'arrival:alice'").get()!.n, 1);
  const sent = await job;
  assert.equal(sent.status, 'sent');
  assert.deepEqual(chain.sent, ['0xff']);
  // The player's browser lists it as coin on its way to their purse; a player's own signed call carries none.
  assert.equal(sent.amount, '255');
  assert.deepEqual(queue.jobsFor('alice').map((j) => j.amount), ['255']);
});

test('a job queued inside a game transaction is kept and sent only if that transaction is', async () => {
  const db = freshDb();
  const chain = fakeChain();
  const queue = new ChainQueue({ db, client: chain.client, send: chain.send, log: () => {} });
  db.exec('BEGIN');
  const kept = queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'arrival', call: { to: WALLET_A, data: '0x01' }, onceKey: 'arrival:alice' });
  db.exec('COMMIT');
  db.exec('BEGIN');
  const dropped = queue.enqueue({ accountId: 'bob', sender: relayer, kind: 'arrival', call: { to: WALLET_B, data: '0x02' }, onceKey: 'arrival:bob' });
  db.exec('ROLLBACK');
  assert.equal((await kept).status, 'sent');
  await assert.rejects(dropped, /not kept/);
  assert.deepEqual(chain.sent, ['0x01']);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM zama_once WHERE key = 'arrival:bob'").get()!.n, 0);
});

test('a revert at estimation is checked once more a block later before the job fails', async () => {
  const db = freshDb();
  let tries = 0;
  const send = async () => { tries++; if (tries === 1) throw new Error('Execution reverted for an unknown reason.'); return `0x${'1'.padStart(64, '0')}` as Hex; };
  const queue = new ChainQueue({ db, client: fakeChain().client, send, log: () => {}, recheckMs: 1 });
  assert.equal((await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'loot.open', call: { to: WALLET_A, data: '0x01' } })).status, 'sent');
  let fails = 0;
  const always = new ChainQueue({ db, client: fakeChain().client, send: async () => { fails++; throw new Error('execution reverted'); }, log: () => {}, recheckMs: 1 });
  assert.equal((await always.enqueue({ accountId: 'alice', sender: relayer, kind: 'loot.open', call: { to: WALLET_A, data: '0x02' } })).status, 'failed');
  assert.equal(fails, 2);
});

test('a payment the ledger owes is tried again when sending fails or it reverts, and raised as an alert when it never goes', async () => {
  const db = freshDb();
  const prepare = async (_s: unknown, pay: { amount: bigint }) => ({ to: WALLET_A as `0x${string}`, data: `0x${pay.amount.toString(16).padStart(2, '0')}` as `0x${string}` });
  let sends = 0;
  let receipts = 0;
  const queue = new ChainQueue({
    db, retryMs: 1, recheckMs: 1, log: () => {}, preparePay: prepare,
    client: { waitForTransactionReceipt: async () => ({ status: receipts++ === 0 ? 'reverted' : 'success' }) as any },
    send: async () => { if (++sends <= 2) throw new Error('nonce too low'); return `0x${sends.toString(16).padStart(64, '0')}`; },
  });
  const job = await queue.enqueue({ accountId: 'alice', sender: relayer, kind: 'town_payout', pay: { to: WALLET_B, amount: 40n } });
  assert.equal(job.status, 'sent', 'two failed sends, then sent');
  await until(() => queue.view(job.id)?.status === 'done');
  assert.equal(sends, 4, 'the reverted one was sent again');

  const lines: string[] = [];
  const never = new ChainQueue({
    db, retryMs: 1, recheckMs: 1, log: (l) => lines.push(l), preparePay: prepare,
    client: { waitForTransactionReceipt: async () => ({ status: 'success' }) as any },
    send: async () => { throw new Error('insufficient funds for gas'); },
  });
  const lost = await never.enqueue({ accountId: 'bob', sender: relayer, kind: 'town_payout', pay: { to: WALLET_B, amount: 7n } });
  assert.equal(lost.status, 'failed');
  assert.equal((db.prepare('SELECT tries FROM zama_jobs WHERE id = ?').get(lost.id) as { tries: number }).tries, PAYMENT_TRIES - 1);
  assert.match(lines.join('\n'), /ALERT: town_payout .* owed 7 .* for bob and failed after 6 tries/);

  // A player's own signed call is not retried: one failure is final.
  let calls = 0;
  const once = new ChainQueue({ db, retryMs: 1, recheckMs: 1, log: () => {}, client: { waitForTransactionReceipt: async () => ({ status: 'success' }) as any }, send: async () => { calls++; throw new Error('bad signature'); } });
  assert.equal((await once.enqueue({ accountId: 'alice', sender: relayer, kind: 'loot.open', call: { to: WALLET_A, data: '0x02' } })).status, 'failed');
  assert.equal(calls, 1);
});
