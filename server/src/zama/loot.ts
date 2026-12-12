// Chests on chain. A pile on the ground whose contents are sealed is a chest keyed by the pile's id:
// rolled when an enemy falls to a player on chain, or seized from a fallen player on chain. Picking
// the pile up claims the chest for the walker's wallet. Roll and claim go out from the same relayer,
// so a claim never lands before its chest.
import type { DatabaseSync } from 'node:sqlite';
import { encodeFunctionData, zeroAddress, type Address } from 'viem';
import { cacheChestIdOf, chestIdOf, itemId, lootAbi, lootTableId } from '@elemental/holdings';
import type { ChainQueue, JobView } from './queue.js';
import type { ZamaSettings } from './settings.js';
import { relayerIndex, type WalletBook } from './wallets.js';

/** The pile's chest kind: a loot table key, or SEIZED for a fallen player's carried goods. */
export const SEIZED = 'seized';
/** What a death drop seizes besides coin: every carried shard, as off chain. */
export const SEIZED_ITEMS = ['shard_ignis', 'shard_aques', 'shard_terra', 'shard_aura'];

export class LootDesk {
  constructor(
    private readonly settings: ZamaSettings,
    private readonly db: DatabaseSync,
    private readonly queue: ChainQueue,
    private readonly wallets: WalletBook,
  ) {}

  private get contract(): Address {
    return this.settings.deployment.loot!;
  }

  /** Seals a pile's contents in a chest; nobody owns it until someone picks the pile up. */
  seal(pileId: string, chest: string, victimAccountId?: string): Promise<JobView> {
    const chestId = chestIdOf(pileId);
    let data;
    if (chest === SEIZED) {
      const victim = victimAccountId ? this.wallets.of(victimAccountId) : null;
      if (!victim) throw new Error('A seized chest needs the fallen player\'s wallet');
      data = encodeFunctionData({ abi: lootAbi, functionName: 'seize', args: [chestId, victim.address, zeroAddress, SEIZED_ITEMS.map(itemId)] });
    } else {
      data = encodeFunctionData({ abi: lootAbi, functionName: 'roll', args: [chestId, lootTableId(chest), zeroAddress] });
    }
    return this.queue.enqueue({ accountId: `pile:${pileId}`, sender: this.laneFor(pileId), kind: chest === SEIZED ? 'loot.seize' : 'loot.roll', call: { to: this.contract, data }, onceKey: `chest:${pileId}` });
  }

  /** The room saw this account pick the pile up: the chest becomes theirs. */
  claim(pileId: string, accountId: string): Promise<JobView> {
    const wallet = this.wallets.of(accountId);
    if (!wallet) throw new Error('Link your wallet first');
    const data = encodeFunctionData({ abi: lootAbi, functionName: 'claim', args: [chestIdOf(pileId), wallet.address] });
    return this.queue.enqueue({ accountId, sender: this.laneFor(pileId), kind: 'loot.claim', call: { to: this.contract, data }, onceKey: `claim:${pileId}` });
  }

  /** The pile expired with nobody picking it up: a seized chest's goods go back to the treasury. */
  reclaim(pileId: string): Promise<JobView> {
    const data = encodeFunctionData({ abi: lootAbi, functionName: 'reclaim', args: [chestIdOf(pileId)] });
    return this.queue.enqueue({ accountId: `pile:${pileId}`, sender: this.laneFor(pileId), kind: 'loot.reclaim', call: { to: this.contract, data }, onceKey: `reclaim:${pileId}` });
  }

  /** Chests this account picked up, newest first, with whether each is still sealed. */
  chestsOf(accountId: string): Array<{ pileId: string; chestId: string; chest: string; at: number }> {
    const rows = this.db.prepare(`
      SELECT p.id, p.chest, p.claimed_at FROM loot_piles p
      WHERE p.claimed_by = ? AND p.chest IS NOT NULL ORDER BY p.claimed_at DESC LIMIT 100
    `).all(accountId) as Array<{ id: string; chest: string; claimed_at: number }>;
    // A cache dug up on Maps.sol rolls its chest straight to the digger: listed as `cache:<id>`.
    const caches = this.db.prepare(`SELECT id, claimed_at FROM caches WHERE claimed_by = ? AND chain = 2 ORDER BY claimed_at DESC LIMIT 20`)
      .all(accountId) as Array<{ id: number; claimed_at: number }>;
    return [
      ...caches.map((c) => ({ pileId: `cache:${c.id}`, chestId: cacheChestIdOf(c.id).toString(), chest: 'cache.IGNIS', at: c.claimed_at })),
      ...rows.map((r) => ({ pileId: r.id, chestId: chestIdOf(r.id).toString(), chest: r.chest, at: r.claimed_at })),
    ].sort((a, b) => b.at - a.at);
  }

  private laneFor(pileId: string) {
    return this.settings.relayers[relayerIndex(pileId, this.settings.relayers.length)]!;
  }
}
