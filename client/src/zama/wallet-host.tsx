import { useEffect, useRef } from 'react';
import { useCreateWallet, usePrivy, useWallets } from '@privy-io/react-auth';
import { createWalletClient, custom, type Address, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import { inPrivy } from './privy-root.js';

export interface PlayerWallet {
  address: Address;
  client: WalletClient;
}

/** How long a fresh account's wallet is left to Privy's own create-on-login before this asks for one. */
const AUTO_CREATE_GRACE_MS = 3000;

/**
 * The player's embedded wallet, from the page's one Privy (the same one the sign-in uses), so it can sign
 * each action the moment the player takes it, without a window. Creates it first for an account that has
 * none. A failed start removes itself, so the next call tries afresh.
 */
export function startWalletHost(): Promise<PlayerWallet> {
  return new Promise((resolve, reject) => {
    let remove: (() => void) | null = null;
    const fail = (e: Error): void => {
      remove?.();
      reject(e);
    };
    try {
      remove = inPrivy(<Host resolve={resolve} reject={fail} />);
    } catch (e) {
      reject(e instanceof Error ? e : new Error('Sign-in is not configured'));
    }
  });
}

function Host({ resolve, reject }: { resolve: (w: PlayerWallet) => void; reject: (e: Error) => void }) {
  const { ready, authenticated, user } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const creating = useRef<ReturnType<typeof setTimeout> | true | null>(null);
  const done = useRef(false);

  useEffect(() => () => {
    if (creating.current && creating.current !== true) clearTimeout(creating.current);
  }, []);

  useEffect(() => {
    if (done.current || !ready || !walletsReady) return;
    if (!authenticated) {
      done.current = true;
      reject(new Error('Not signed in'));
      return;
    }
    const embedded = wallets.find((w) => w.walletClientType === 'privy');
    if (!embedded) {
      // The account has its wallet already and Privy is still loading it: wait for it.
      const linked = user?.linkedAccounts.some((a) => a.type === 'wallet' && (a as { walletClientType?: string }).walletClientType === 'privy');
      if (linked || creating.current) return;
      // A brand-new account: Privy makes its wallet on login. Ask for one only if that has not happened.
      creating.current = setTimeout(() => {
        creating.current = true;
        createWallet().catch((e: unknown) => {
          // Privy made it in the meantime; it arrives through useWallets.
          if (e instanceof Error && /already has/i.test(e.message)) return;
          done.current = true;
          reject(e instanceof Error ? e : new Error('Wallet could not be made'));
        });
      }, AUTO_CREATE_GRACE_MS);
      return;
    }
    if (creating.current && creating.current !== true) clearTimeout(creating.current);
    done.current = true;
    void (async () => {
      try {
        await embedded.switchChain(sepolia.id);
        const provider = await embedded.getEthereumProvider();
        const address = embedded.address as Address;
        resolve({ address, client: createWalletClient({ account: address, chain: sepolia, transport: custom(provider) }) });
      } catch (e) {
        reject(e instanceof Error ? e : new Error('Wallet could not start'));
      }
    })();
  }, [ready, walletsReady, authenticated, user, wallets, createWallet, resolve, reject]);

  return null;
}
