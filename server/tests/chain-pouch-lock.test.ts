import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import type { Address } from 'viem';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { chainPouchLocked, PURSE_LOCK_SECONDS, tradeableChroma } from '../src/net/money.js';
import { handsCoinAway } from '../src/zama/index.js';

const A = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const deployment = { chainId: 11155111, chroma: A(1), items: A(2), notes: A(3), carried: A(4), market: A(5), rumours: A(6) };
const TREASURY = A(9);
const req = (action: string, args: string[]) => ({ action, player: A(20), args, auth: { nonce: '0', deadline: '0', signature: '0x' } }) as any;

test('a wallet player\'s starting purse stays with them for their first hour', () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('w', A(20));
  assert.equal(tradeableChroma('w', 1_000, db), Number.MAX_SAFE_INTEGER, 'no pouch yet, nothing held back');
  db.prepare('INSERT INTO zama_once (key, job_id, at) VALUES (?, ?, ?)').run('arrival:w', 'j1', 10_000);
  assert.equal(chainPouchLocked('w', 10_000 + 60_000, db), true);
  assert.equal(tradeableChroma('w', 10_000 + 60_000, db), 0);
  const after = 10_000 + PURSE_LOCK_SECONDS * 1000;
  assert.equal(chainPouchLocked('w', after, db), false);
  assert.equal(tradeableChroma('w', after, db), Number.MAX_SAFE_INTEGER);
  db.close();
});

test('the hour counts from the ledger\'s grant when the player had one before their wallet', () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('c', A(21));
  db.prepare("INSERT INTO ledger_entries (id, sender, receiver, amount, reason, timestamp) VALUES ('g', 'treasury', 'c', 1000, 'player_starting_grant', 5000)").run();
  assert.equal(chainPouchLocked('c', 5000 + 1000, db), true, 'the carry-over to the wallet does not free it');
  assert.equal(chainPouchLocked('c', 5000 + PURSE_LOCK_SECONDS * 1000, db), false);
  db.close();
});

test('in that hour the relay refuses only what would put coin in another player\'s reach', () => {
  assert.equal(handsCoinAway(req('chroma.transfer', [TREASURY, '0x' + '1'.repeat(64)]), deployment, TREASURY), false, 'paying the town');
  assert.equal(handsCoinAway(req('chroma.transfer', [A(30), '0x' + '1'.repeat(64)]), deployment, TREASURY), true, 'to another wallet');
  assert.equal(handsCoinAway(req('chroma.setOperator', [A(5), '9']), deployment, TREASURY), false, 'letting the market take a price');
  assert.equal(handsCoinAway(req('chroma.setOperator', [A(30), '9']), deployment, TREASURY), true, 'letting another wallet pull');
  assert.equal(handsCoinAway(req('notes.issue', ['0x' + '1'.repeat(64)]), deployment, TREASURY), true);
  assert.equal(handsCoinAway(req('notes.transferNote', ['1', A(30)]), deployment, TREASURY), true);
  assert.equal(handsCoinAway(req('notes.bank', ['0x' + '1'.repeat(64)]), deployment, TREASURY), false, 'banking stays theirs');
  assert.equal(handsCoinAway(req('rumours.buy', ['1']), deployment, TREASURY), false);
});
