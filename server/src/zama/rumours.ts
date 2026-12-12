// Rumours on chain (BUILD-LIST 7). Rumours.sol rolls each world event under encryption when the
// director seals it, so the server never knows it early. A player pays from their wallet (their
// relayed `rumours.buy`) and reads it in their browser once the "paid in full" proof is posted. At the
// latest time the event can fall, the director asks the contract to open it and posts the proof, and
// only then learns what it is and applies it.
import { encodeFunctionData, keccak256, toBytes, type Address, type Hex } from 'viem';
import { rumoursAbi } from '@elemental/holdings';
import { RUMOURS } from '@elements/shared';
import { ChainRefused, Desk, type DeskDeps } from './desk.js';

/** The table the director seals from: the deploy script defines it under this key. */
export const RUMOUR_TABLE: Hex = keccak256(toBytes(RUMOURS.table));

export interface OpenedRumour { kind: number; target: number; at: number }

export class RumourDesk extends Desk {
  constructor(d: DeskDeps) { super(d); }

  private get address(): Address {
    const a = this.d.settings.deployment.rumours;
    if (!a) throw new ChainRefused('Rumours is not deployed');
    return a;
  }

  /** Seals rumour `id`: the contract rolls what, where and when. */
  async seal(id: number): Promise<void> {
    const data = encodeFunctionData({ abi: rumoursAbi, functionName: 'seal', args: [BigInt(id), RUMOUR_TABLE] });
    await this.send('director', 'director', 'rumours.seal', { to: this.address, data }, `rumours.seal:${id}`);
  }

  /** Opens rumour `id` for everyone and posts the proof; returns the event, its time in milliseconds. */
  async openRumour(id: number): Promise<OpenedRumour> {
    const rumour = (): Promise<readonly unknown[]> => this.d.client.readContract({ address: this.address, abi: rumoursAbi, functionName: 'rumourOf', args: [BigInt(id)] }) as Promise<readonly unknown[]>;
    let r = await rumour();
    if (!r[5]) {
      // Opening can be asked once; a retry after a lost proof goes straight on to posting it.
      await this.send('director', 'director', 'rumours.reveal', { to: this.address, data: encodeFunctionData({ abi: rumoursAbi, functionName: 'reveal', args: [BigInt(id)] }) }, `rumours.reveal:${id}`)
        .catch((e) => { if (!/AlreadyOpen|refused/i.test(String(e))) throw e; });
      const { values, proof } = await this.openMany([r[2] as Hex, r[3] as Hex, r[4] as Hex]);
      const [kind, target, at] = values as [bigint, bigint, bigint];
      const data = encodeFunctionData({ abi: rumoursAbi, functionName: 'confirmReveal', args: [BigInt(id), Number(kind), Number(target), at, proof] });
      await this.send('director', 'director', 'rumours.opened', { to: this.address, data }, `rumours.opened:${id}`);
      r = await rumour();
      if (!r[5]) throw new ChainRefused(`rumour ${id} did not open`);
    }
    return { kind: Number(r[6]), target: Number(r[7]), at: Number(r[8]) * 1000 };
  }

  /**
   * Asks the contract whether rumour `id`'s time has come. Only yes or no opens, so the event can be
   * applied at its time without its time being known early. `round` keeps each ask its own.
   */
  async isDue(id: number, round: number): Promise<boolean> {
    const data = encodeFunctionData({ abi: rumoursAbi, functionName: 'checkDue', args: [BigInt(id)] });
    await this.send('director', 'director', 'rumours.due', { to: this.address, data }, `rumours.due:${id}:${round}`);
    const handle = await this.d.client.readContract({ address: this.address, abi: rumoursAbi, functionName: 'dueCheckOf', args: [BigInt(id)] }) as Hex;
    const { value } = await this.open(handle);
    return value === 1n;
  }

  /** Posts the proof that a player's purchase paid in full, which grants them the right to read it. */
  async confirmPurchase(accountId: string, purchaseId: bigint, paidHandle: Hex): Promise<boolean> {
    const { value, proof } = await this.open(paidHandle);
    const data = encodeFunctionData({ abi: rumoursAbi, functionName: 'confirmPurchase', args: [purchaseId, value === 1n, proof] });
    await this.send(accountId, accountId, 'rumours.granted', { to: this.address, data }, `rumours.granted:${purchaseId}`);
    return value === 1n;
  }

  /** The sealed handles a reader decrypts in their browser, and whether they may. */
  async sealedFor(id: number, wallet: Address): Promise<{ contract: Address; canRead: boolean; kind: Hex; target: Hex; at: Hex }> {
    const r = await this.d.client.readContract({ address: this.address, abi: rumoursAbi, functionName: 'rumourOf', args: [BigInt(id)] }) as readonly unknown[];
    const canRead = await this.d.client.readContract({ address: this.address, abi: rumoursAbi, functionName: 'canRead', args: [BigInt(id), wallet] }) as boolean;
    return { contract: this.address, canRead, kind: r[2] as Hex, target: r[3] as Hex, at: r[4] as Hex };
  }
}
