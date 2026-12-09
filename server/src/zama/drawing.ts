// The Drawing on chain. The server rolls (the contract lets only the game roll, so every roll passes
// the per-address limit here), relays the guest key's hand-over to the player's wallet, and, after
// the player opens their result, posts Zama's decryption proof and stores the nation the contract
// accepted. It never reads a sealed result.
import type { DatabaseSync } from 'node:sqlite';
import { encodeFunctionData, getAddress, isAddress, verifyMessage, type Address, type Hex, type PublicClient } from 'viem';
import { checkRelayRequest, drawingAbi, drawingResult, type Fhe, type RelayRequest } from '@elemental/holdings';
import { GUEST_RISINGS_PER_IP_PER_DAY, getRising, storeRising, type RisingRecord } from '../db.js';
import type { ChainQueue, JobView } from './queue.js';
import type { ZamaSettings } from './settings.js';
import { relayerIndex, type WalletBook } from './wallets.js';

/** Contract stages, in the order an address passes through them. */
export const STAGE = { None: 0, Rolled: 1, Moved: 2, Opening: 3, Open: 4 } as const;

/** What a browser signs to show it holds the key it asks to roll for. */
export const riseMessage = (address: Address): string => `ELEMENTAL Drawing\nRise ${getAddress(address)}`;

export class DrawingRefused extends Error {}

export interface DrawingDeps {
  settings: ZamaSettings;
  db: DatabaseSync;
  queue: ChainQueue;
  wallets: WalletBook;
  client: Pick<PublicClient, 'readContract' | 'waitForTransactionReceipt'>;
  /** Public decryption with proof; any key can do it. */
  fhe: () => Pick<Fhe, 'publicDecrypt'>;
}

export class DrawingDesk {
  constructor(private readonly d: DrawingDeps) {}

  get contract(): Address {
    const a = this.d.settings.deployment.drawing;
    if (!a) throw new DrawingRefused('The Drawing is not deployed');
    return a;
  }

  stage(address: Address): Promise<number> {
    return this.d.client.readContract({ address: this.contract, abi: drawingAbi, functionName: 'stageOf', args: [address] }) as Promise<number>;
  }

  /** A guest's roll, on a key their browser holds. */
  async riseGuest(raw: string, signature: Hex, ip: string, now = Date.now()): Promise<JobView> {
    if (!isAddress(raw)) throw new DrawingRefused('Not an address');
    const address = getAddress(raw);
    if (!(await verifyMessage({ address, message: riseMessage(address), signature }).catch(() => false))) throw new DrawingRefused('Not signed by that key');
    const prior = this.d.db.prepare('SELECT 1 FROM zama_rises WHERE address = ?').get(address);
    if (!prior) {
      const used = this.d.db.prepare('SELECT COUNT(*) AS n FROM zama_rises WHERE ip = ? AND at > ?').get(ip, now - 86_400_000) as { n: number };
      if (used.n >= GUEST_RISINGS_PER_IP_PER_DAY) throw new DrawingRefused('Too many Drawings from here today');
      this.d.db.prepare('INSERT INTO zama_rises (address, ip, at) VALUES (?, ?, ?)').run(address, ip, now);
    }
    return this.rise(`drawing:${address}`, address);
  }

  /** A signed-in player with no guest roll to bring: their own wallet rolls. */
  async riseMine(accountId: string): Promise<JobView> {
    const bound = this.bound(accountId);
    return this.rise(accountId, bound.address);
  }

  /** The guest key signs its roll over to the account's wallet. */
  async moveGuest(accountId: string, request: RelayRequest): Promise<JobView> {
    const bound = this.bound(accountId);
    if (request?.action !== 'drawing.move') throw new DrawingRefused('Not a Drawing hand-over');
    if (!isAddress(request.args?.[0] ?? '') || getAddress(request.args[0]!) !== bound.address) throw new DrawingRefused('A Drawing can only move to your own wallet');
    const call = await checkRelayRequest(this.d.settings.deployment, request, { client: this.d.client as any });
    return this.d.queue.enqueue({ accountId, sender: this.relayerFor(accountId), kind: 'drawing.move', call, deadline: BigInt(request.auth.deadline) });
  }

  /**
   * After the player's reveal: proves the result on chain and stores it as the account's rising.
   * Safe to call again; it picks up wherever the chain is.
   */
  async open(accountId: string): Promise<RisingRecord> {
    const stored = getRising(accountId, this.d.db);
    if (stored) return stored;
    const { address } = this.bound(accountId);
    let stage = await this.stage(address);
    if (stage === STAGE.Opening) {
      const handle = (await this.d.client.readContract({ address: this.contract, abi: drawingAbi, functionName: 'resultOf', args: [address] })) as Hex;
      const fhe = this.d.fhe();
      if (!fhe.publicDecrypt) throw new Error('No public decryption available');
      const { value, proof } = await fhe.publicDecrypt(handle);
      const data = encodeFunctionData({ abi: drawingAbi, functionName: 'confirmReveal', args: [address, Number(value), proof] });
      const job = await this.d.queue.enqueue({ accountId, sender: this.relayerFor(accountId), kind: 'drawing.confirm', call: { to: this.contract, data } });
      if (job.status === 'failed' || !job.hash) throw new Error(job.error ?? 'The opening was not sent');
      const receipt = await this.d.client.waitForTransactionReceipt({ hash: job.hash as Hex });
      if (receipt.status !== 'success') throw new Error('The opening was refused on chain');
      stage = STAGE.Open;
    }
    if (stage !== STAGE.Open) throw new DrawingRefused(stage === STAGE.Rolled ? 'Open your Drawing first' : 'No Drawing yet');
    const code = Number(await this.d.client.readContract({ address: this.contract, abi: drawingAbi, functionName: 'openResultOf', args: [address] }));
    return storeRising(accountId, drawingResult(code), this.d.db);
  }

  private async rise(accountId: string, address: Address): Promise<JobView> {
    if ((await this.stage(address)) !== STAGE.None) throw new DrawingRefused('That key has already drawn');
    const data = encodeFunctionData({ abi: drawingAbi, functionName: 'rise', args: [address] });
    return this.d.queue.enqueue({ accountId, sender: this.relayerFor(address), kind: 'drawing.rise', call: { to: this.contract, data }, onceKey: `rise:${address}` });
  }

  private bound(accountId: string) {
    const bound = this.d.wallets.of(accountId);
    if (!bound) throw new DrawingRefused('Link your wallet first');
    return bound;
  }

  private relayerFor(key: string) {
    return this.d.settings.relayers[relayerIndex(key, this.d.settings.relayers.length)]!;
  }
}
