// Treasure maps on chain (BUILD-LIST 7). Maps.sol rolls where each cache lies under encryption, so
// the server never knows the spot. A map lets its holder's wallet read the spot in their browser. The
// room attests where a digger stood; the contract judges the dig encrypted and opens only "found or
// not"; the first proven find claims the cache and Loot rolls its chest straight to the digger.
import { encodeFunctionData, type Address, type Hex } from 'viem';
import { lootTableId, mapsAbi } from '@elemental/holdings';
import { TREASURE, type DigSquare } from '@elements/shared';
import { ChainRefused, Desk, type DeskDeps } from './desk.js';
import type { WalletBook } from './wallets.js';

/** The loot table a cache's chest rolls from: the deploy script defines it under this key. */
export const CACHE_TABLE: Hex = lootTableId(TREASURE.lootTable);

export interface DigVerdict { found: boolean; claimed: boolean }

export class MapDesk extends Desk {
  constructor(d: DeskDeps, private readonly wallets: Pick<WalletBook, 'of' | 'byAddress'>) { super(d); }

  private get address(): Address {
    const a = this.d.settings.deployment.maps;
    if (!a) throw new ChainRefused('Maps is not deployed');
    return a;
  }

  private boundWallet(accountId: string): Address {
    const w = this.wallets.of(accountId);
    if (!w) throw new ChainRefused('Link your wallet first');
    return w.address;
  }

  /** True when this player can carry a map on chain: they have a bound wallet. */
  canHold(accountId: string): boolean {
    return this.wallets.of(accountId) !== null;
  }

  /** The wallet a sealed map is handed to. */
  walletOf(accountId: string): string | null {
    return this.wallets.of(accountId)?.address ?? null;
  }

  /** True when the contract has map `mapId` in this player's wallet. */
  async holderIs(mapId: number, accountId: string): Promise<boolean> {
    const w = this.wallets.of(accountId);
    if (!w) return false;
    const holder = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'holderOf', args: [BigInt(mapId)] }) as Address;
    return holder.toLowerCase() === w.address.toLowerCase();
  }

  /** Who the contract has holding map `mapId`: the player bound to that wallet, or `wallet:<address>`. */
  async holderOf(mapId: number): Promise<string> {
    const holder = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'holderOf', args: [BigInt(mapId)] }) as Address;
    return this.wallets.byAddress(holder)?.accountId ?? `wallet:${holder.toLowerCase()}`;
  }

  /** Buries cache `cacheId` in `square`: the contract rolls the spot. */
  async bury(cacheId: number, square: DigSquare): Promise<void> {
    const data = encodeFunctionData({
      abi: mapsAbi, functionName: 'bury',
      args: [BigInt(cacheId), square.cornerX, square.cornerZ, square.size, TREASURE.reach, CACHE_TABLE],
    });
    await this.send('director', 'director', 'maps.bury', { to: this.address, data }, `maps.bury:${cacheId}`);
  }

  /** Draws map `mapId` to the cache for this player's wallet, which may then read the spot. */
  async drawMap(mapId: number, cacheId: number, accountId: string): Promise<void> {
    const data = encodeFunctionData({ abi: mapsAbi, functionName: 'drawMap', args: [BigInt(mapId), BigInt(cacheId), this.boundWallet(accountId)] });
    await this.send('director', 'director', 'maps.draw', { to: this.address, data }, `maps.draw:${mapId}`);
  }

  /**
   * Attests a dig at (x, z) inside the cache's square by the holder of map `mapId`, encrypted so the chain
   * never shows the spot; opens the contract's "found" and posts the proof. The earliest dig that found
   * the cache claims it, so on a find this also settles any earlier dig still waiting for its proof (anyone
   * may post one), then reads who claimed. `key` keeps one dig from being sent twice.
   */
  async dig(cacheId: number, accountId: string, x: number, z: number, key: string, mapId: number): Promise<DigVerdict> {
    if (!this.d.encrypt) throw new ChainRefused('No encryption for digs');
    const sender = this.lane(accountId);
    const spot = await this.d.encrypt(sender, this.address, BigInt(x) * 65536n + BigInt(z));
    const call = encodeFunctionData({ abi: mapsAbi, functionName: 'dig', args: [BigInt(mapId), this.boundWallet(accountId), spot.handle, spot.inputProof] });
    const dug = this.event(mapsAbi, 'Dug', await this.send(accountId, accountId, 'maps.dig', { to: this.address, data: call }, `maps.dig:${key}`), this.address);
    const digId = dug.digId as bigint;
    const found = await this.settle(accountId, digId, dug.found as Hex, `maps.settle:${key}`);
    if (!found) return { found: false, claimed: false };
    const earlier = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'unsettledBefore', args: [BigInt(cacheId), digId] }) as readonly bigint[];
    for (const id of earlier) {
      const d = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'digOf', args: [id] }) as readonly unknown[];
      // Another may post the same proof first; then this one is refused, which is fine.
      await this.settle(accountId, id, d[2] as Hex, `maps.settle:dig:${id}`).catch(() => false);
    }
    const claim = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'claimOf', args: [BigInt(cacheId)] }) as bigint;
    return { found: true, claimed: claim === digId };
  }

  private async settle(accountId: string, digId: bigint, handle: Hex, onceKey: string): Promise<boolean> {
    const { value, proof } = await this.open(handle);
    const data = encodeFunctionData({ abi: mapsAbi, functionName: 'confirmDig', args: [digId, value === 1n, proof] });
    await this.send(accountId, accountId, 'maps.settle', { to: this.address, data }, onceKey).catch(async (e) => {
      // Someone else posted this dig's proof first: what it found is the same either way.
      const d = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'digOf', args: [digId] }) as readonly unknown[];
      if (!d[3]) throw e;
    });
    return value === 1n;
  }

  /** The sealed spot a holder decrypts in their browser. */
  async sealedFor(cacheId: number): Promise<{ contract: Address; claimed: boolean; x: Hex; z: Hex }> {
    const c = await this.d.client.readContract({ address: this.address, abi: mapsAbi, functionName: 'cacheOf', args: [BigInt(cacheId)] }) as readonly unknown[];
    if (!c[0]) throw new ChainRefused(`cache ${cacheId} is not buried`);
    return { contract: this.address, claimed: Boolean(c[1]), x: c[6] as Hex, z: c[7] as Hex };
  }
}
