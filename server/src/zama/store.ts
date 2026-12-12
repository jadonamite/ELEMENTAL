// The server's chain records: which wallet each account bound, every server-sent transaction, and
// the indexer's position. Player wealth itself is never stored here.
import type { DatabaseSync } from 'node:sqlite';

export function migrateZama(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS zama_wallets (
      account_id TEXT PRIMARY KEY,
      address TEXT NOT NULL UNIQUE,
      relayer INTEGER NOT NULL,
      bound_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS zama_jobs (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      kind TEXT NOT NULL,
      call_to TEXT NOT NULL,
      call_data TEXT NOT NULL,
      pay_to TEXT,
      pay_amount TEXT,
      deadline INTEGER,
      status TEXT NOT NULL,
      hash TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS zama_jobs_account ON zama_jobs (account_id, created_at);
    CREATE INDEX IF NOT EXISTS zama_jobs_open ON zama_jobs (status);
    CREATE TABLE IF NOT EXISTS zama_once (
      key TEXT PRIMARY KEY,
      job_id TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS zama_rises (
      address TEXT PRIMARY KEY,
      ip TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS zama_rises_ip ON zama_rises (ip, at);
    -- A wallet player's payments to the treasury for the town's charges (feeCredit.ts), each counted once.
    CREATE TABLE IF NOT EXISTS chain_fees (
      hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      at INTEGER NOT NULL
    );
    -- Market offers already settled (market.ts): a deal's shelf change is mirrored once per offer.
    CREATE TABLE IF NOT EXISTS market_settled (
      offer_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      at INTEGER NOT NULL
    );
    -- What the server last put on each keeper's shelf on chain (market.ts): the daily sync moves the difference.
    CREATE TABLE IF NOT EXISTS market_chain_shelf (
      merchant_id TEXT NOT NULL,
      item TEXT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (merchant_id, item)
    );
    CREATE TABLE IF NOT EXISTS chain_fee_credit (
      account_id TEXT PRIMARY KEY,
      balance INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
        CREATE TABLE IF NOT EXISTS zama_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  // Columns added after the table first shipped.
  const jobColumns = db.prepare('PRAGMA table_info(zama_jobs)').all() as Array<{ name: string }>;
  for (const column of ['pay_to', 'pay_amount']) {
    if (!jobColumns.some((c) => c.name === column)) db.exec(`ALTER TABLE zama_jobs ADD COLUMN ${column} TEXT`);
  }
  if (!jobColumns.some((c) => c.name === 'tries')) db.exec('ALTER TABLE zama_jobs ADD COLUMN tries INTEGER NOT NULL DEFAULT 0');
}

/** True when the account's coin lives on chain: the server ledger may no longer move it. */
export function isChainAccount(accountId: string, db: DatabaseSync): boolean {
  return db.prepare('SELECT 1 FROM zama_wallets WHERE account_id = ?').get(accountId) !== undefined;
}

export class ChainAccountError extends Error {
  constructor() {
    super('This counter has not moved onto the chain yet');
  }
}
