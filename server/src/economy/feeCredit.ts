import type { DatabaseSync } from 'node:sqlite';
import { TREASURY_ACCOUNT_ID } from '@elements/shared';
import { getDatabase } from '../db.js';
import { isChainAccount } from '../zama/store.js';
import { recordTransaction } from './ledgerService.js';
import type { LedgerReason } from '@elements/shared';

// A player whose coin lives in their wallet pays the town's small charges (the coach, a meal, an Edict fine) by
// paying the treasury from the wallet first. The server checks that payment on chain and holds it here as credit,
// then takes each charge from it. A fine the credit can't cover is owed instead, and the next payment settles it.

/** A charge the player can only pay from their wallet: pay `owed` to the treasury, then ask again. */
export class FeeShort extends Error {
  constructor(readonly owed: number, message: string) { super(message); }
}

export function feeCredit(accountId: string, db: DatabaseSync = getDatabase()): number {
  const row = db.prepare('SELECT balance FROM chain_fee_credit WHERE account_id = ?').get(accountId) as { balance: number } | undefined;
  return row?.balance ?? 0;
}

function adjust(accountId: string, by: number, db: DatabaseSync, now: number): void {
  db.prepare(`INSERT INTO chain_fee_credit (account_id, balance, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET balance = balance + excluded.balance, updated_at = excluded.updated_at`).run(accountId, by, now);
}

/** Records a wallet payment to the treasury, once per transaction. Returns the credit after it. */
export function addFeeCredit(accountId: string, hash: string, amount: number, db: DatabaseSync = getDatabase(), now = Date.now()): number {
  const seen = db.prepare('SELECT account_id FROM chain_fees WHERE hash = ?').get(hash.toLowerCase());
  if (seen) throw new Error('That payment was counted already');
  db.prepare('INSERT INTO chain_fees (hash, account_id, amount, at) VALUES (?, ?, ?, ?)').run(hash.toLowerCase(), accountId, amount, now);
  adjust(accountId, amount, db, now);
  return feeCredit(accountId, db);
}

/**
 * Takes a charge to the treasury: from the ledger purse, or for a wallet player from their credit. With `owe`
 * a wallet player short of credit owes the rest instead of being refused (for fines).
 */
export function chargeTown(
  params: { accountId: string; amount: number; reason: LedgerReason; refId?: string; to?: string; owe?: boolean; short: string; now?: number },
  db: DatabaseSync = getDatabase(),
): { owed: number } {
  const now = params.now ?? Date.now();
  if (params.amount <= 0) return { owed: 0 };
  if (!isChainAccount(params.accountId, db)) {
    recordTransaction({ from: params.accountId, to: params.to ?? TREASURY_ACCOUNT_ID, amount: params.amount, reason: params.reason, ...(params.refId ? { refId: params.refId } : {}), timestamp: now }, db);
    return { owed: 0 };
  }
  const credit = feeCredit(params.accountId, db);
  if (credit < params.amount && !params.owe) throw new FeeShort(params.amount - Math.max(0, credit), params.short);
  adjust(params.accountId, -params.amount, db, now);
  return { owed: Math.max(0, params.amount - Math.max(0, credit)) };
}

/** What a wallet player still owes in fines (a credit below zero). */
export const feesOwed = (accountId: string, db: DatabaseSync = getDatabase()): number => Math.max(0, -feeCredit(accountId, db));
