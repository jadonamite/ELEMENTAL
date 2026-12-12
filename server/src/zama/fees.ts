// The town's small charges for a player whose coin lives in their wallet. The browser pays the treasury from the
// wallet; this desk finds that payment in its transaction, reads the amount as the treasury (the receiver may
// decrypt what it was sent), and holds it as the player's credit for the coach, a meal or a fine.
// Only a plain coin transfer counts: a transaction sent to any other contract (a rumour bought, a keeper's
// deal, a fine at the gate) also moves coin to the treasury, but that coin already paid for something.
import { getAddress, isAddressEqual, parseEventLogs, type Address, type Hex, type Log, type TransactionReceipt } from 'viem';
import type { DatabaseSync } from 'node:sqlite';
import { chromaAbi } from '@elemental/holdings';
import { addFeeCredit, feeCredit } from '../economy/feeCredit.js';
import { ChainRefused } from './desk.js';
import type { WalletBook } from './wallets.js';

export interface FeeDeps {
  chroma: Address;
  treasury: Address;
  receipt(hash: Hex): Promise<Pick<TransactionReceipt, 'status' | 'logs' | 'to'>>;
  /** Decrypts a coin amount the treasury may read. */
  decrypt(handle: Hex): Promise<bigint>;
}

export class FeeDesk {
  constructor(private readonly d: FeeDeps, private readonly db: DatabaseSync, private readonly wallets: WalletBook) {}

  /** Counts the payment in `hash` to the treasury from this account's wallet. Returns the credit after it. */
  async confirm(accountId: string, hash: Hex, now = Date.now()): Promise<{ paid: number; credit: number }> {
    const bound = this.wallets.of(accountId);
    if (!bound) throw new ChainRefused('Link your wallet first');
    if (this.db.prepare('SELECT 1 FROM chain_fees WHERE hash = ?').get(hash.toLowerCase())) throw new ChainRefused('That payment was counted already');
    const receipt = await this.d.receipt(hash);
    if (receipt.status !== 'success') throw new ChainRefused('That payment was refused on chain');
    if (!receipt.to || !isAddressEqual(receipt.to, this.d.chroma)) throw new ChainRefused('That transaction paid for something else, not the town');
    const logs = parseEventLogs({ abi: chromaAbi as any, logs: receipt.logs as Log[], eventName: 'ConfidentialTransfer' as any }) as any[];
    const hit = logs.find((l) => isAddressEqual(l.address, this.d.chroma)
      && isAddressEqual(l.args.from, getAddress(bound.address)) && isAddressEqual(l.args.to, this.d.treasury));
    if (!hit) throw new ChainRefused('That transaction paid nothing to the treasury from your purse');
    const paid = Number(await this.d.decrypt(hit.args.amount as Hex));
    if (!(paid > 0)) throw new ChainRefused('Your purse was short: nothing reached the treasury');
    const credit = addFeeCredit(accountId, hash, paid, this.db, now);
    return { paid, credit };
  }

  credit(accountId: string): number { return feeCredit(accountId, this.db); }
}
