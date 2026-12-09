import type { PrivyClientConfig } from '@privy-io/react-auth';
import { sepolia } from 'viem/chains';

/**
 * One Privy setup for sign-in and for the wallet that signs game actions. Every account gets an
 * Ethereum embedded wallet, and it signs without showing a window: the game asks for nothing the
 * player did not just do with their own hands.
 */
export const privyConfig: PrivyClientConfig = {
  loginMethods: ['google', 'email'],
  appearance: { theme: 'dark', showWalletLoginFirst: false },
  embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' }, showWalletUIs: false },
  defaultChain: sepolia,
  supportedChains: [sepolia],
};

export const privyAppId = (): string | undefined =>
  (import.meta as unknown as { env?: { VITE_PRIVY_APP_ID?: string } }).env?.VITE_PRIVY_APP_ID;
