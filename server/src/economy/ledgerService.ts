import type { DatabaseSync } from 'node:sqlite';
import { ChainAccountError, isChainAccount } from '../zama/store.js';
import { randomUUID } from 'node:crypto';
import {
  type LedgerEntry,
  type LedgerReason,
  TOTAL_CHROMA_SUPPLY,
  TREASURY_ACCOUNT_ID,
  INITIAL_BALANCES,
  validateLedgerEntry,
} from '@elements/shared';
import { getDatabase } from '../db.js';

interface RawLedgerRow {
  id: string;
  sender: string;
  receiver: string;
  amount: number;
  reason: string;
  ref_id: string | null;
  metadata: string | null;
  timestamp: number;
}

function mapRowToEntry(row: RawLedgerRow): LedgerEntry {
  let metadata: Record<string, unknown> | undefined;
  if (row.metadata) {
    try {
      metadata = JSON.parse(row.metadata) as Record<string, unknown>;
    } catch {
      metadata = undefined;
    }
  }

  const entry: LedgerEntry = {
    id: row.id,
    from: row.sender,
    to: row.receiver,
    amount: row.amount,
    reason: row.reason as LedgerReason,
    timestamp: row.timestamp,
  };

  if (row.ref_id) {
    entry.refId = row.ref_id;
  }
  if (metadata) {
    entry.metadata = metadata;
  }

  return entry;
}

export function getAllAccountBalances(db: DatabaseSync = getDatabase()): Map<string, number> {
  const balances = new Map<string, number>();

  const rows = db.prepare('SELECT sender, receiver, amount, reason FROM ledger_entries').all() as Array<{
    sender: string;
    receiver: string;
    amount: number;
    reason: string;
  }>;

  for (const row of rows) {
    if (row.reason !== 'genesis') {
      const fromBal = balances.get(row.sender) ?? 0;
      balances.set(row.sender, fromBal - row.amount);
    }
    const toBal = balances.get(row.receiver) ?? 0;
    balances.set(row.receiver, toBal + row.amount);
  }

  return balances;
}

export function getAccountBalance(accountId: string, db: DatabaseSync = getDatabase()): number {
  const incoming = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM ledger_entries WHERE receiver = ?')
    .get(accountId) as { total: number };

  const outgoing = db
    .prepare(
      'SELECT COALESCE(SUM(amount), 0) as total FROM ledger_entries WHERE sender = ? AND reason != ?',
    )
    .get(accountId, 'genesis') as { total: number };

  return (incoming.total ?? 0) - (outgoing.total ?? 0);
}

export function verifyWorldSupply(db: DatabaseSync = getDatabase()): boolean {
  const balances = getAllAccountBalances(db);
  let total = 0;
  for (const b of balances.values()) {
    total += b;
  }
  return total === TOTAL_CHROMA_SUPPLY;
}

export function recordTransaction(
  params: {
    from: string;
    to: string;
    amount: number;
    reason: LedgerReason;
    refId?: string;
    metadata?: Record<string, unknown>;
    id?: string;
    timestamp?: number;
    /** A wallet player short of credit owes the rest (a fine) instead of being refused; the row records it. */
    owe?: boolean;
  },
  db: DatabaseSync = getDatabase(),
): LedgerEntry {
  const entry: LedgerEntry = {
    id: params.id ?? `tx_${randomUUID()}`,
    from: params.from,
    to: params.to,
    amount: params.amount,
    reason: params.reason,
    timestamp: params.timestamp ?? Date.now(),
  };

  if (params.refId) {
    entry.refId = params.refId;
  }
  if (params.metadata) {
    entry.metadata = params.metadata;
  }

  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) {
    throw new Error('Ledger validation error: Amount must be a positive integer');
  }
  if (!entry.from || !entry.to) {
    throw new Error('Ledger validation error: Both sender and receiver are required');
  }
  if (entry.from === entry.to) {
    throw new Error('Ledger validation error: Sender and receiver cannot be the same');
  }
  // A player whose wallet is bound keeps coin on chain only; the ledger never holds it again. Coin they spend in
  // town comes from what they paid the treasury from the wallet (their credit), and the treasury stands in for
  // them on the ledger; coin paid to them goes to the treasury here and from the treasury to the wallet on chain.
  const fromChain = isChainAccount(entry.from, db);
  const toChain = isChainAccount(entry.to, db);
  let spendCredit: string | null = null;
  if (fromChain || toChain) {
    // Wallet to wallet (a trade) goes both ways through the treasury: the payer's credit, then a payout.
    if (toChain && !chainPayout) throw new ChainAccountError();
    const payer = entry.from;
    const holder = entry.to;
    if (fromChain) {
      const credit = chainCredit(entry.from, db);
      if (credit < entry.amount && !params.owe) throw new ChainShort(entry.amount - credit, `That costs ${entry.amount} CHROMA`, entry.from);
      if (credit < entry.amount) entry.metadata = { ...(entry.metadata ?? {}), owed: entry.amount - Math.max(0, credit) };
      spendCredit = entry.from;
    }
    entry.metadata = { ...(entry.metadata ?? {}), ...(fromChain ? { chainFrom: payer } : {}), ...(toChain ? { chainTo: holder } : {}) };
    if (fromChain) entry.from = TREASURY_ACCOUNT_ID;
    if (toChain) entry.to = TREASURY_ACCOUNT_ID;
    // Treasury to wallet (or wallet to treasury) leaves a treasury-to-treasury row: it nets to nothing and keeps the record.
    if (toChain) {
      const payout = chainPayout!;
      const paid = { ...entry };
      afterCommit(db, paid.id, () => payout(holder, paid.amount, `ledger:${paid.id}`));
    }
  }

  // A treasury-to-treasury row (a wallet paying the town) moves nothing on the ledger, so it needs no balance.
  if (entry.reason !== 'genesis' && entry.from !== entry.to) {
    const senderBal = getAccountBalance(entry.from, db);
    if (senderBal < entry.amount) {
      throw new Error(
        `Ledger validation error: Insufficient balance: ${entry.from} has ${senderBal}, needs ${entry.amount}`,
      );
    }
  }

  db.prepare(
    'INSERT INTO ledger_entries (id, sender, receiver, amount, reason, ref_id, metadata, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    entry.id,
    entry.from,
    entry.to,
    entry.amount,
    entry.reason,
    entry.refId ?? null,
    entry.metadata ? JSON.stringify(entry.metadata) : null,
    entry.timestamp,
  );
  // Spend the credit only once the row is written, so a refused write never eats what the wallet paid.
  if (spendCredit) adjustChainCredit(spendCredit, -entry.amount, db, entry.timestamp);

  return entry;
}

// --- Coin in the wallet --------------------------------------------------------------------------------------

/** A charge a wallet player pays from the wallet first: pay `owed` to the treasury, then ask again. */
export class ChainShort extends Error {
  /** `accountId`: whose wallet is short, so only that player is asked to pay. */
  constructor(readonly owed: number, message: string, readonly accountId?: string) {
    super(message);
    lastShort = this;
  }
}

let lastShort: ChainShort | null = null;

/** The latest wallet charge refused for want of credit since the last call, so a room can ask the browser to pay it. */
export const peekChainShort = (): ChainShort | null => lastShort;

export function takeChainShort(): ChainShort | null {
  const s = lastShort;
  lastShort = null;
  return s;
}

/** What a wallet player has paid the treasury and not yet spent in town (below zero: fines owed). */
export function chainCredit(accountId: string, db: DatabaseSync = getDatabase()): number {
  const row = db.prepare('SELECT balance FROM chain_fee_credit WHERE account_id = ?').get(accountId) as { balance: number } | undefined;
  return row?.balance ?? 0;
}

export function adjustChainCredit(accountId: string, by: number, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  db.prepare(`INSERT INTO chain_fee_credit (account_id, balance, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET balance = balance + excluded.balance, updated_at = excluded.updated_at`).run(accountId, by, now);
}

type ChainPayout = (accountId: string, amount: number, onceKey: string) => Promise<unknown>;
let chainPayout: ChainPayout | null = null;

/** Set when the chain runs: how the treasury pays a wallet what the ledger owed it. */
export function useChainPayout(fn: ChainPayout | null): void { chainPayout = fn; }

/**
 * Payouts wait until the ledger write that owes them is kept: every write here is synchronous, so by the next
 * microtask any savepoint around it has been released or rolled back, and a rolled-back row pays nothing.
 */
function afterCommit(db: DatabaseSync, entryId: string, fn: () => Promise<unknown>): void {
  queueMicrotask(() => {
    if (!db.prepare('SELECT 1 FROM ledger_entries WHERE id = ?').get(entryId)) return;
    fn().catch((e: unknown) => console.log(`[chain] payout for ${entryId} failed: ${e instanceof Error ? e.message : e}`));
  });
}

export function grantPlayerStartingPurse(
  accountId: string,
  db: DatabaseSync = getDatabase(),
): LedgerEntry | null {
  const existingGrant = db
    .prepare(
      "SELECT id FROM ledger_entries WHERE receiver = ? AND reason = 'player_starting_grant'",
    )
    .get(accountId) as { id: string } | undefined;

  if (existingGrant) {
    return null;
  }

  return recordTransaction(
    {
      from: TREASURY_ACCOUNT_ID,
      to: accountId,
      amount: INITIAL_BALANCES.playerStartingPurse,
      reason: 'player_starting_grant',
      refId: accountId,
      metadata: { note: 'Starting purse from The Lord Treasury' },
    },
    db,
  );
}

export function getLedgerHistory(
  accountId?: string,
  limit = 100,
  db: DatabaseSync = getDatabase(),
): LedgerEntry[] {
  let rows: RawLedgerRow[];
  if (accountId) {
    rows = (db
      .prepare(
        'SELECT id, sender, receiver, amount, reason, ref_id, metadata, timestamp FROM ledger_entries WHERE sender = ? OR receiver = ? ORDER BY timestamp DESC LIMIT ?',
      )
      .all(accountId, accountId, limit) as unknown) as RawLedgerRow[];
  } else {
    rows = (db
      .prepare(
        'SELECT id, sender, receiver, amount, reason, ref_id, metadata, timestamp FROM ledger_entries ORDER BY timestamp DESC LIMIT ?',
      )
      .all(limit) as unknown) as RawLedgerRow[];
  }

  return rows.map(mapRowToEntry);
}
