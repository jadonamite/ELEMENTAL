// The signed-in player's holdings on chain: coin in the purse and coin in the counting house.
// Amounts are decrypted here, in the player's own browser; the game server only ever relays
// actions the player's wallet signed, and sees handles, never amounts.
import { createPublicClient, getAddress, http, type Address, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { createHoldings, walletSigner, zamaFhe, type Deployment, type RelayRequest } from '@elemental/holdings';
import { call } from '../economy/api.js';
import { startWalletHost } from './wallet-host.js';

interface ServerChainConfig {
  enabled: boolean;
  chainId?: number;
  rpcUrl?: string;
  contracts?: { chroma: string; items: string; notes: string; carried: string };
  wallet?: string | null;
  relayer?: string | null;
}

/** News the room pushes when something moved for this player on chain. */
export interface ChainNews {
  contract: 'chroma' | 'items' | 'notes';
  event: string;
  tx: Hex;
}

export interface ChainHoldingsView {
  /** Null until the first decryption has finished. */
  purse: bigint | null;
  banked: bigint | null;
  /** An action of the player's is on its way to the chain. */
  settling: string | null;
  lastTx: Hex | null;
}

type Holdings = ReturnType<typeof createHoldings>;

const NEVER_EXPIRES = 2n ** 47n;

export class ChainSession {
  readonly view: ChainHoldingsView = { purse: null, banked: null, settling: null, lastTx: null };
  private readonly listeners = new Set<(view: ChainHoldingsView) => void>();
  private refreshing: Promise<void> | null = null;
  private refreshAgain = false;

  private constructor(private readonly holdings: Holdings, private readonly deployment: Deployment, readonly address: Address) {}

  /**
   * Starts the player's chain session, or answers null when the server has no chain open.
   * Takes a while (the encryption library loads and warms), so it runs after the world is up.
   */
  static async start(): Promise<ChainSession | null> {
    let config = await call<ServerChainConfig>('/api/zama/config');
    if (!config.enabled) return null;
    const wallet = await startWalletHost();
    if (config.wallet !== wallet.address) {
      config = await call<ServerChainConfig>('/api/zama/wallet', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
    }
    if (!config.contracts || !config.relayer || !config.rpcUrl || !config.chainId) throw new Error('The chain answered without its settings');
    const deployment: Deployment = {
      chainId: config.chainId,
      chroma: getAddress(config.contracts.chroma),
      items: getAddress(config.contracts.items),
      notes: getAddress(config.contracts.notes),
      carried: getAddress(config.contracts.carried),
    };
    const publicClient = createPublicClient({ chain: sepolia, transport: http(config.rpcUrl) });
    const [{ ZamaSDK }, { web }, { createConfig }, { sepolia: sepoliaFhe }] = await Promise.all([
      import('@zama-fhe/sdk'),
      import('@zama-fhe/sdk/web'),
      import('@zama-fhe/sdk/viem'),
      import('@zama-fhe/sdk/chains'),
    ]);
    const fheChain = { ...sepoliaFhe, network: config.rpcUrl } as const;
    const sdk = new ZamaSDK(createConfig({
      chains: [fheChain],
      publicClient,
      walletClient: wallet.client,
      relayers: { [fheChain.id]: web({ offloadEncrypt: 'auto' }) },
      runtime: self.crossOriginIsolated ? { numberOfThreads: navigator.hardwareConcurrency } : { singleThread: true },
    } as any));
    const holdings = createHoldings({
      deployment,
      player: walletSigner(wallet.client as any, wallet.address),
      relayer: getAddress(config.relayer),
      fhe: zamaFhe(sdk as any),
      client: publicClient as any,
      relay: async (request: RelayRequest) => (await call<{ hash: Hex }>('/api/zama/relay', { method: 'POST', body: JSON.stringify(request) })).hash,
    });
    await holdings.grantPermit();
    const session = new ChainSession(holdings, deployment, wallet.address);
    void session.refresh();
    return session;
  }

  subscribe(fn: (view: ChainHoldingsView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  /** The room said something moved: read the balances again. */
  news(_news: ChainNews): void {
    void this.refresh();
  }

  /** Decrypts purse and counting-house balance; concurrent calls share one read and queue one more. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        const [purse, banked] = await Promise.all([this.holdings.purse(), this.holdings.banked()]);
        this.view.purse = purse;
        this.view.banked = banked;
        this.emit();
      } while (this.refreshAgain);
    })().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** Purse into the counting house. Returns the amount that actually moved (zero if the purse was short). */
  bank(amount: bigint): Promise<bigint> {
    return this.act('Depositing', async () => {
      // The counting house draws from the purse, so it must be the purse's operator first (once).
      if (!(await this.holdings.isOperator('chroma', this.deployment.notes))) {
        await this.holdings.allowOperator('chroma', this.deployment.notes, NEVER_EXPIRES);
      }
      return this.holdings.bank(amount);
    });
  }

  /** Counting house back into the purse. */
  withdraw(amount: bigint): Promise<bigint> {
    return this.act('Withdrawing', () => this.holdings.withdraw(amount));
  }

  txUrl(hash: Hex): string {
    return `https://sepolia.etherscan.io/tx/${hash}`;
  }

  private async act(label: string, run: () => Promise<{ hash: Hex; moved: bigint }>): Promise<bigint> {
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = label;
    this.emit();
    try {
      const { hash, moved } = await run();
      this.view.lastTx = hash;
      await this.refresh();
      return moved;
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.view);
  }
}

let shared: Promise<ChainSession | null> | null = null;

/** The one chain session for this page; a failed start is tried again on the next call. */
export function chainSession(): Promise<ChainSession | null> {
  shared ??= ChainSession.start().catch((e: unknown) => {
    console.warn('[chain] could not start:', e instanceof Error ? e.message : e);
    shared = null;
    return null;
  });
  return shared;
}
