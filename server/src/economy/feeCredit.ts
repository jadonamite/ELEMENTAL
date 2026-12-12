import type { DatabaseSync } from 'node:sqlite';
import { TREASURY_ACCOUNT_ID, type LedgerReason } from '@elements/shared';
import { getDatabase } from '../db.js';
import { isChainAccount } from '../zama/store.js';
import { adjustChainCredit, chainCredit, ChainShort, getAccountBalance, recordTransaction } from './ledgerService.js';

// A player whose coin lives in their wallet pays the town (the coach, a meal, land, the forge, a fine) by paying
// the treasury from the wallet first. The server checks that payment on chain and holds it as credit; the ledger
// takes each charge from it (ledgerService). A fine the credit can't cover is owed instead, and the next payment
// settles it.

/** A charge the player can only pay from their wallet: pay `owed` to the treasury, then ask again. */
export { ChainShort as FeeShort } from './ledgerService.js';

export const feeCredit = (accountId: string, db: DatabaseSync = getDatabase()): number => chainCredit(accountId, db);

/** Records a wallet payment to the treasury, once per transaction. Returns the credit after it. */
export function addFeeCredit(accountId: string, hash: string, amount: number, db: DatabaseSync = getDatabase(), now = Date.now()): number {
  const seen = db.prepare('SELECT account_id FROM chain_fees WHERE hash = ?').get(hash.toLowerCase());
  if (seen) throw new Error('That payment was counted already');
  // Two confirmations of one payment can race past the check above: the key still counts it once.
  const added = db.prepare('INSERT OR IGNORE INTO chain_fees (hash, account_id, amount, at) VALUES (?, ?, ?, ?)').run(hash.toLowerCase(), accountId, amount, now);
  if (Number(added.changes) === 0) throw new Error('That payment was counted already');
  adjustChainCredit(accountId, amount, db, now);
  return feeCredit(accountId, db);
}

/**
 * Refuses a spend the player can't make. A ledger player is told `message`; a wallet player short of credit is
 * asked to pay the rest from the wallet, and the charge itself then comes from the credit.
 */
export function requireCoin(accountId: string, amount: number, message: string, db: DatabaseSync = getDatabase()): void {
  if (amount <= 0) return;
  if (isChainAccount(accountId, db)) {
    const credit = chainCredit(accountId, db);
    if (credit < amount) throw new ChainShort(amount - credit, message, accountId);
    return;
  }
  if (getAccountBalance(accountId, db) < amount) throw new Error(message);
}

/** What a player may spend in town right now: a wallet player can always pay from the wallet when asked. */
export const canSpend = (accountId: string, db: DatabaseSync = getDatabase()): number =>
  (isChainAccount(accountId, db) ? Number.MAX_SAFE_INTEGER : getAccountBalance(accountId, db));

/**
 * Takes a charge: from the ledger purse, or for a wallet player from their credit. With `owe` a wallet player
 * short of credit owes the rest instead of being refused (for fines).
 */
export function chargeTown(
  params: { accountId: string; amount: number; reason: LedgerReason; refId?: string; to?: string; owe?: boolean; short: string; now?: number },
  db: DatabaseSync = getDatabase(),
): { owed: number } {
  const now = params.now ?? Date.now();
  if (params.amount <= 0) return { owed: 0 };
  const to = params.to ?? TREASURY_ACCOUNT_ID;
  const credit = isChainAccount(params.accountId, db) ? chainCredit(params.accountId, db) : 0;
  // The fine is written to the ledger like any charge (the row carries what is owed), and the credit goes below zero.
  if (params.owe && isChainAccount(params.accountId, db) && credit < params.amount) {
    recordTransaction({ from: params.accountId, to, amount: params.amount, reason: params.reason, ...(params.refId ? { refId: params.refId } : {}), timestamp: now, owe: true }, db);
    return { owed: params.amount - Math.max(0, credit) };
  }
  requireCoin(params.accountId, params.amount, params.short, db);
  recordTransaction({ from: params.accountId, to, amount: params.amount, reason: params.reason, ...(params.refId ? { refId: params.refId } : {}), timestamp: now }, db);
  return { owed: 0 };
}

/** What a wallet player still owes in fines (a credit below zero). */
export const feesOwed = (accountId: string, db: DatabaseSync = getDatabase()): number => Math.max(0, -feeCredit(accountId, db));
