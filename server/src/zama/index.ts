// The game server's side of the chain: bound wallets, the relayer pool, the send queue, treasury
// payments and the indexer. `zama()` is null when chain settings are absent.
import type { DatabaseSync } from 'node:sqlite';
import { encodeFunctionData, getAddress, type Account, type Address, type Hex } from 'viem';
import { checkRelayRequest, chromaAbi, type RelayRequest } from '@elemental/holdings';
import { ARRIVAL_GRANT, TREASURY_ACCOUNT_ID } from '@elements/shared';
import { getDatabase } from '../db.js';
import { chainPouchLocked } from '../net/money.js';
import { getAccountBalance, recordTransaction, useChainPayout } from '../economy/ledgerService.js';
import { chainClient, sendFrom } from './chain.js';
import { DrawingDesk } from './drawing.js';
import { encryptAs, fheFor } from './fhe.js';
import { Indexer } from './indexer.js';
import { GateDesk } from './gate.js';
import { LootDesk } from './loot.js';
import { MarketDesk } from './market.js';
import { RumourDesk } from './rumours.js';
import { MapDesk } from './maps.js';
import { FeeDesk } from './fees.js';
import { useRumourChain } from '../story/rumourService.js';
import { useMapChain } from '../story/treasureService.js';
import { ChainQueue, type JobView } from './queue.js';
import { zamaSettings, type ZamaSettings } from './settings.js';
import { WalletBook, type WalletOwnership } from './wallets.js';

export type { ChainNews } from './indexer.js';
export type { JobView } from './queue.js';

export class ZamaService {
  readonly wallets: WalletBook;
  readonly queue: ChainQueue;
  readonly indexer: Indexer;
  /** Null until the Drawing contract is deployed. */
  readonly drawing: DrawingDesk | null;
  /** Null until the Loot contract is deployed. */
  readonly loot: LootDesk | null;
  /** Null until the Market contract is deployed. */
  readonly market: MarketDesk | null;
  /** Null until the Gate or Roads contract is deployed. */
  readonly gate: GateDesk | null;
  /** Null until the Rumours contract is deployed. */
  readonly rumours: RumourDesk | null;
  /** Maps.sol: caches buried and dug on chain. */
  readonly maps: MapDesk | null;
  readonly fees: FeeDesk;

  constructor(readonly settings: ZamaSettings, private readonly db: DatabaseSync, owns?: WalletOwnership) {
    const client = chainClient(settings);
    this.wallets = new WalletBook(db, settings.relayers.length, owns);
    this.queue = new ChainQueue({
      db, client,
      send: (sender, call) => sendFrom(settings, sender, call),
      preparePay: async (sender, pay) => {
        const e = await encryptAs(settings, sender, settings.deployment.chroma, pay.amount);
        return { to: settings.deployment.chroma, data: encodeFunctionData({ abi: chromaAbi, functionName: 'confidentialTransfer', args: [pay.to, e.handle, e.inputProof] }) as Hex };
      },
    });
    this.indexer = new Indexer(settings, db, this.wallets, client);
    this.drawing = settings.deployment.drawing
      ? new DrawingDesk({ settings, db, queue: this.queue, wallets: this.wallets, client, fhe: () => fheFor(settings, settings.treasury) })
      : null;
    this.loot = settings.deployment.loot ? new LootDesk(settings, db, this.queue, this.wallets) : null;
    const desk = { settings, queue: this.queue, client, fhe: () => fheFor(settings, settings.treasury), encrypt: (sender: Account, contract: Address, value: bigint) => encryptAs(settings, sender, contract, value) };
    this.market = settings.deployment.market ? new MarketDesk(desk, db, this.wallets) : null;
    this.gate = settings.deployment.gate || settings.deployment.roads ? new GateDesk(desk, db, this.wallets) : null;
    this.rumours = settings.deployment.rumours ? new RumourDesk(desk) : null;
    this.maps = settings.deployment.maps ? new MapDesk(desk, this.wallets) : null;
    const treasuryFhe = () => fheFor(settings, settings.treasury);
    let permitted: Promise<void> | null = null;
    this.fees = new FeeDesk({
      chroma: settings.deployment.chroma,
      treasury: settings.treasury.address,
      receipt: (hash) => client.waitForTransactionReceipt({ hash }),
      decrypt: async (handle) => {
        const fhe = treasuryFhe();
        permitted ??= Promise.resolve(fhe.grantPermit?.([settings.deployment.chroma])).then(() => undefined).catch(() => { permitted = null; });
        await permitted;
        return fhe.decrypt64(handle, settings.deployment.chroma);
      },
    }, db, this.wallets);
  }

  start(): void {
    this.queue.resume([...this.settings.relayers, this.settings.treasury]);
    this.indexer.start();
  }

  /** What the browser needs to act: contracts, chain, and this account's relayer and wallet. */
  publicConfig(accountId: string) {
    const bound = this.wallets.of(accountId);
    return {
      ...this.chainFacts(),
      wallet: bound?.address ?? null,
      treasury: this.settings.treasury.address,
      relayer: bound ? this.settings.relayers[bound.relayer]!.address : null,
    };
  }

  /** What anyone may know before signing in: the chain and the contract addresses. */
  chainFacts() {
    const s = this.settings;
    return {
      enabled: true,
      chainId: s.deployment.chainId,
      rpcUrl: s.rpcUrl,
      contracts: { chroma: s.deployment.chroma, items: s.deployment.items, notes: s.deployment.notes, carried: s.deployment.carried, drawing: s.deployment.drawing ?? null, loot: s.deployment.loot ?? null, market: s.deployment.market ?? null, roads: s.deployment.roads ?? null, gate: s.deployment.gate ?? null, rumours: s.deployment.rumours ?? null, maps: s.deployment.maps ?? null },
    };
  }

  /**
   * Binds the account's wallet. From here its coin lives on chain only: whatever the ledger still
   * held for it goes back to the treasury, and the treasury pays the same amount on chain, once.
   */
  async bindWallet(accountId: string, address: string) {
    let carried = 0;
    const bound = await this.wallets.bind(accountId, address, Date.now(), () => {
      carried = getAccountBalance(accountId, this.db);
      if (carried > 0) recordTransaction({ id: `carry:${accountId}`, from: accountId, to: TREASURY_ACCOUNT_ID, amount: carried, reason: 'moved_on_chain', refId: accountId }, this.db);
    });
    if (carried > 0) void this.payFromTreasury(accountId, BigInt(carried), 'carry_over', `carry:${accountId}`).catch((e) => console.log(`[chain] carry-over for ${accountId} failed: ${e}`));
    return bound;
  }

  /** The registrar's arrival pouch, paid on chain once per account. */
  payArrival(accountId: string): Promise<JobView> {
    return this.payFromTreasury(accountId, BigInt(ARRIVAL_GRANT), 'arrival_pouch', `arrival:${accountId}`);
  }

  /** Checks a player's signed request and queues it on their relayer. */
  async relay(accountId: string, request: RelayRequest): Promise<JobView> {
    const bound = this.wallets.of(accountId);
    if (!bound) throw new Error('Link your wallet first');
    if (getAddress(request.player) !== bound.address) throw new Error('That request is not signed for your wallet');
    if (chainPouchLocked(accountId, Date.now(), this.db) && handsCoinAway(request, this.settings.deployment, this.settings.treasury.address)) throw new Error('Your starting purse stays with you for your first hour');
    const call = await checkRelayRequest(this.settings.deployment, request, { client: chainClient(this.settings) as any });
    return this.queue.enqueue({ accountId, sender: this.settings.relayers[bound.relayer]!, kind: request.action, call, deadline: BigInt(request.auth.deadline) });
  }

  /** The treasury pays coin to an account's wallet. `onceKey` makes a payment that can happen only once. */
  async payFromTreasury(accountId: string, amount: bigint, kind: string, onceKey?: string): Promise<JobView> {
    const bound = this.wallets.of(accountId);
    if (!bound) throw new Error('No wallet linked');
    return this.queue.enqueue({ accountId, sender: this.settings.treasury, kind, pay: { to: bound.address, amount }, ...(onceKey ? { onceKey } : {}) });
  }
}

/**
 * Whether a signed request would put coin in another player's reach: a transfer anywhere but the treasury,
 * an operator that isn't one of the game's contracts, or a bearer note issued or handed on.
 */
export function handsCoinAway(request: RelayRequest, d: ZamaSettings['deployment'], treasury: Address): boolean {
  const game = new Set([d.chroma, d.items, d.notes, d.carried, d.drawing, d.loot, d.market, d.roads, d.gate, d.rumours, d.maps]
    .filter((a): a is Address => !!a).map((a) => a.toLowerCase()));
  const to = (request.args[0] ?? '').toLowerCase();
  switch (request.action) {
    case 'chroma.transfer': return to !== treasury.toLowerCase();
    case 'chroma.setOperator': return !game.has(to);
    case 'notes.issue':
    case 'notes.transferNote': return true;
    default: return false;
  }
}

let service: ZamaService | null | undefined;

export function zama(): ZamaService | null {
  if (service !== undefined) return service;
  const s = zamaSettings();
  service = s ? new ZamaService(s, getDatabase()) : null;
  return service;
}

/** Tests swap in their own service, or none. */
export function setZama(next: ZamaService | null): void {
  service = next;
}

export function startZama(): void {
  const z = zama();
  if (!z) {
    console.log('[chain] off: set ZAMA_RPC_URL, ZAMA_SERVER_MNEMONIC and ZAMA_TREASURY_KEY to turn it on');
    return;
  }
  z.start();
  // The world director seals and opens its rumours on Rumours.sol from here on.
  if (z.rumours) useRumourChain(z.rumours);
  // Caches for players with a wallet are buried and dug on Maps.sol.
  if (z.maps) useMapChain(z.maps);
  // Coin the ledger owes a wallet player (a plot's takings, a guild's purse) is paid from the treasury on chain.
  useChainPayout((accountId, amount, onceKey) => z.payFromTreasury(accountId, BigInt(amount), 'town_payout', onceKey));
  // Gate verdicts that could not be read when the traveller passed are read again every few minutes.
  if (z.gate) {
    const gate = z.gate;
    const sweep = () => { void gate.reopen().catch(() => undefined); };
    setTimeout(sweep, 30_000).unref();
    setInterval(sweep, 5 * 60_000).unref();
  }
  console.log(`[chain] on: ${z.settings.relayers.length} relayers, treasury ${z.settings.treasury.address}`);
}
