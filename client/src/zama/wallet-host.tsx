import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { PrivyProvider, useCreateWallet, usePrivy, useWallets } from '@privy-io/react-auth';
import { createWalletClient, custom, type Address, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import { privyAppId, privyConfig } from './privy.js';

export interface PlayerWallet {
  address: Address;
  client: WalletClient;
}

/**
 * Keeps Privy running, out of sight, for as long as the game is open, so the player's embedded
 * wallet can sign each action the moment they take it. Resolves with that wallet, creating it
 * first for an account that has none.
 */
export function startWalletHost(): Promise<PlayerWallet> {
  const appId = privyAppId();
  if (!appId) return Promise.reject(new Error('Sign-in is not configured'));
  const holder = document.createElement('div');
  holder.hidden = true;
  holder.dataset.role = 'wallet-host';
  document.body.appendChild(holder);
  return new Promise((resolve, reject) => {
    createRoot(holder).render(
      <PrivyProvider appId={appId} config={privyConfig}>
        <Host resolve={resolve} reject={reject} />
      </PrivyProvider>,
    );
  });
}

function Host({ resolve, reject }: { resolve: (w: PlayerWallet) => void; reject: (e: Error) => void }) {
  const { ready, authenticated } = usePrivy();
  const { wallets, ready: walletsReady } = useWallets();
  const { createWallet } = useCreateWallet();
  const creating = useRef(false);
  const done = useRef(false);

  useEffect(() => {
    if (done.current || !ready || !walletsReady) return;
    if (!authenticated) {
      done.current = true;
      reject(new Error('Not signed in'));
      return;
    }
    const embedded = wallets.find((w) => w.walletClientType === 'privy');
    if (!embedded) {
      if (!creating.current) {
        creating.current = true;
        createWallet().catch((e: unknown) => {
          done.current = true;
          reject(e instanceof Error ? e : new Error('Wallet could not be made'));
        });
      }
      return;
    }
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
  }, [ready, walletsReady, authenticated, wallets, createWallet, resolve, reject]);

  return null;
}
