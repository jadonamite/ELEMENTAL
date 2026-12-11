// What every chain user in the browser shares: the contract addresses and RPC the server names, a
// public client on that one RPC, and the Zama SDK started for a given signer.
import { createPublicClient, getAddress, http, type PublicClient, type WalletClient } from 'viem';
import { sepolia } from 'viem/chains';
import { zamaFhe, type Deployment, type Fhe } from '@elemental/holdings';
import { call } from '../economy/api.js';

export interface ChainFacts {
  enabled: boolean;
  chainId?: number;
  rpcUrl?: string;
  contracts?: { chroma: string; items: string; notes: string; carried: string; drawing?: string | null; loot?: string | null; market?: string | null; roads?: string | null; gate?: string | null; rumours?: string | null; maps?: string | null };
}

export interface ChainBasics {
  deployment: Deployment;
  rpcUrl: string;
  publicClient: PublicClient;
}

export function basicsFrom(facts: ChainFacts): ChainBasics | null {
  if (!facts.enabled || !facts.contracts || !facts.rpcUrl || !facts.chainId) return null;
  const c = facts.contracts;
  return {
    deployment: {
      chainId: facts.chainId,
      chroma: getAddress(c.chroma),
      items: getAddress(c.items),
      notes: getAddress(c.notes),
      carried: getAddress(c.carried),
      ...(c.drawing ? { drawing: getAddress(c.drawing) } : {}),
      ...(c.loot ? { loot: getAddress(c.loot) } : {}),
      ...(c.market ? { market: getAddress(c.market) } : {}),
      ...(c.roads ? { roads: getAddress(c.roads) } : {}),
      ...(c.gate ? { gate: getAddress(c.gate) } : {}),
      ...(c.rumours ? { rumours: getAddress(c.rumours) } : {}),
      ...(c.maps ? { maps: getAddress(c.maps) } : {}),
    },
    rpcUrl: facts.rpcUrl,
    publicClient: createPublicClient({ chain: sepolia, transport: http(facts.rpcUrl) }) as PublicClient,
  };
}

let facts: Promise<ChainBasics | null> | null = null;

/** The chain as the server names it, asked once per page; null when the server has no chain. */
export function chainBasics(): Promise<ChainBasics | null> {
  facts ??= call<ChainFacts>('/api/zama/public').then(basicsFrom).catch(() => {
    facts = null;
    return null;
  });
  return facts;
}

/**
 * The Zama SDK for one signer: it encrypts, and decrypts what that signer may read. Single-threaded
 * unless the page is cross-origin isolated (Privy's wallet frame does not load when it is).
 */
export async function fheFor(basics: ChainBasics, walletClient: WalletClient): Promise<Fhe> {
  const [{ ZamaSDK }, { web }, { createConfig }, { sepolia: sepoliaFhe }] = await Promise.all([
    import('@zama-fhe/sdk'),
    import('@zama-fhe/sdk/web'),
    import('@zama-fhe/sdk/viem'),
    import('@zama-fhe/sdk/chains'),
  ]);
  const fheChain = { ...sepoliaFhe, network: basics.rpcUrl } as const;
  const sdk = new ZamaSDK(createConfig({
    chains: [fheChain],
    publicClient: basics.publicClient,
    walletClient,
    relayers: { [fheChain.id]: web({ offloadEncrypt: 'auto' }) },
    runtime: self.crossOriginIsolated ? { numberOfThreads: navigator.hardwareConcurrency } : { singleThread: true },
  } as any));
  return zamaFhe(sdk as any);
}
