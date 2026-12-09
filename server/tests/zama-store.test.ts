import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrateZama } from '../src/zama/store.js';

test('migrateZama adds the payment columns to a job table made before they existed', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE zama_jobs (
    id TEXT PRIMARY KEY, account_id TEXT NOT NULL, sender TEXT NOT NULL, kind TEXT NOT NULL,
    call_to TEXT NOT NULL, call_data TEXT NOT NULL, deadline INTEGER, status TEXT NOT NULL,
    hash TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  )`);
  migrateZama(db);
  migrateZama(db);
  const columns = (db.prepare('PRAGMA table_info(zama_jobs)').all() as Array<{ name: string }>).map((c) => c.name);
  assert.ok(columns.includes('pay_to'));
  assert.ok(columns.includes('pay_amount'));
});
