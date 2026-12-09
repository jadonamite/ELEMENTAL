// Which Ethereum wallet belongs to which game account, and which relayer serves it. A wallet is
// bound only after the login service confirms it is that account's own embedded wallet, so a
// player can never relay actions for someone else's address.
import type { DatabaseSync } from 'node:sqlite';
import { getAddress, isAddress, keccak256, toBytes, type Address } from 'viem';
import { getPrivyClient } from '../auth.js';

/** True when `address` is one of the account's own Ethereum wallets. */
export type WalletOwnership = (accountId: string, address: Address) => Promise<boolean>;

export const privyOwnership: WalletOwnership = async (accountId, address) => {
  // Local development sign-in ("dev:<name>" tokens) has no login service behind it.
  if (accountId.startsWith('dev_') && process.env.ELEMENTS_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production') return true;
  const user = await getPrivyClient().getUser(accountId);
  return user.linkedAccounts.some((a) => a.type === 'wallet' && (a as { chainType?: string }).chainType === 'ethereum' && a.address.toLowerCase() === address.toLowerCase());
};

export interface BoundWallet { accountId: string; address: Address; relayer: number }

export function relayerIndex(accountId: string, poolSize: number): number {
  return Number(BigInt(keccak256(toBytes(accountId))) % BigInt(poolSize));
}

export class WalletBook {
  constructor(private readonly db: DatabaseSync, private readonly poolSize: number, private readonly owns: WalletOwnership = privyOwnership) {
  }

  /** Binds after the ownership check; `beforeBind` runs in the same step, just before the row is written. */
  async bind(accountId: string, raw: string, now = Date.now(), beforeBind?: () => void): Promise<BoundWallet> {
    if (!isAddress(raw)) throw new Error('Not a wallet address');
    const address = getAddress(raw);
    const current = this.of(accountId);
    if (current?.address === address) return current;
    if (!(await this.owns(accountId, address))) throw new Error('That wallet is not yours');
    const taken = this.byAddress(address);
    if (taken && taken.accountId !== accountId) throw new Error('That wallet belongs to another account');
    const relayer = relayerIndex(accountId, this.poolSize);
    if (!current) beforeBind?.();
    this.db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET address = excluded.address, relayer = excluded.relayer, bound_at = excluded.bound_at')
      .run(accountId, address, relayer, now);
    return { accountId, address, relayer };
  }

  of(accountId: string): BoundWallet | null {
    const r = this.db.prepare('SELECT account_id, address, relayer FROM zama_wallets WHERE account_id = ?').get(accountId) as { account_id: string; address: string; relayer: number } | undefined;
    return r ? { accountId: r.account_id, address: r.address as Address, relayer: r.relayer } : null;
  }

  byAddress(address: Address): BoundWallet | null {
    const r = this.db.prepare('SELECT account_id, address, relayer FROM zama_wallets WHERE address = ?').get(getAddress(address)) as { account_id: string; address: string; relayer: number } | undefined;
    return r ? { accountId: r.account_id, address: r.address as Address, relayer: r.relayer } : null;
  }
}
