// What every feature desk does with the chain: send a call from one relayer lane and wait for it to
// be mined, and open a publicly decryptable handle with Zama's proof.
import { parseEventLogs, type Account, type Address, type Hex, type Log, type PublicClient, type TransactionReceipt } from 'viem';
import type { Fhe } from '@elemental/holdings';
import type { ChainQueue } from './queue.js';
import type { ZamaSettings } from './settings.js';
import { relayerIndex } from './wallets.js';

export interface DeskDeps {
  settings: ZamaSettings;
  queue: ChainQueue;
  client: Pick<PublicClient, 'waitForTransactionReceipt' | 'readContract'>;
  /** Public decryption with proof; any key can do it. */
  fhe: () => Pick<Fhe, 'publicDecrypt' | 'publicDecryptMany'>;
  /** Encrypts a value a relayer will send to `contract`, bound to that relayer, for a desk that hides its inputs. */
  encrypt?: (sender: Account, contract: Address, value: bigint) => Promise<{ handle: Hex; inputProof: Hex }>;
}

export class ChainRefused extends Error {}

export class Desk {
  constructor(protected readonly d: DeskDeps) {}

  protected lane(key: string) {
    return this.d.settings.relayers[relayerIndex(key, this.d.settings.relayers.length)]!;
  }

  /** Queues a call on `laneKey`'s relayer and waits until it is mined. */
  protected async send(accountId: string, laneKey: string, kind: string, call: { to: Address; data: Hex }, onceKey?: string): Promise<TransactionReceipt> {
    const job = await this.d.queue.enqueue({ accountId, sender: this.lane(laneKey), kind, call, ...(onceKey ? { onceKey } : {}) });
    if (job.status === 'failed' || !job.hash) throw new ChainRefused(job.error ?? `${kind} was not sent`);
    const receipt = await this.d.client.waitForTransactionReceipt({ hash: job.hash as Hex });
    if (receipt.status !== 'success') throw new ChainRefused(`${kind} was refused on chain`);
    return receipt;
  }

  protected async open(handle: Hex): Promise<{ value: bigint; proof: Hex }> {
    const fhe = this.d.fhe();
    if (!fhe.publicDecrypt) throw new Error('No public decryption available');
    return fhe.publicDecrypt(handle);
  }

  /** Opens several public handles under one proof, for a contract that checks them together. */
  protected async openMany(handles: Hex[]): Promise<{ values: bigint[]; proof: Hex }> {
    const fhe = this.d.fhe();
    if (!fhe.publicDecryptMany) throw new Error('No public decryption available');
    return fhe.publicDecryptMany(handles);
  }

  protected event(abi: readonly unknown[], name: string, receipt: TransactionReceipt, at: Address): any {
    const logs = parseEventLogs({ abi: abi as any, logs: receipt.logs as Log[], eventName: name as any }) as any[];
    const hit = logs.find((l) => l.address.toLowerCase() === at.toLowerCase());
    if (!hit) throw new ChainRefused(`no ${name} in ${receipt.transactionHash}`);
    return hit.args;
  }
}
