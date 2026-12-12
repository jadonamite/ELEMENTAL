// Keepers on chain. Each merchant is a keeper in Market.sol with its purse and stock inside the
// contract; its floor, ceiling and patience are rolled there each game day and nobody can read them.
// The server sets keepers up, rolls the day's prices, and, after a player's signed offer is mined,
// posts the proof of the answer and mirrors a deal on the merchant's shelf. The coin and goods have
// already moved on chain by then.
import type { DatabaseSync } from 'node:sqlite';
import { encodeFunctionData, getAddress, type Hex } from 'viem';
import { itemId, keeperId, marketAbi } from '@elemental/holdings';
import { haggleAnswerOf, haggleWords, stockKeyForItem, type HaggleAnswer } from '@elements/shared';
import { concreteItemId, getMerchant, recordMerchantDemand, saveMerchant } from '../economy/merchantService.js';
import { ChainRefused, Desk, type DeskDeps } from './desk.js';
import type { WalletBook } from './wallets.js';

/** Coin the treasury puts in a new keeper's purse on chain. */
export const KEEPER_FUND = BigInt(process.env.ZAMA_KEEPER_FUND ?? '5000');

const DAY_MS = 86_400_000;

export class MarketDesk extends Desk {
  constructor(d: DeskDeps, private readonly db: DatabaseSync, private readonly wallets: WalletBook) {
    super(d);
  }

  get contract() {
    const a = this.d.settings.deployment.market;
    if (!a) throw new ChainRefused('The market is not on chain');
    return a;
  }

  keeperOf(merchantId: string): Hex {
    return keeperId(merchantId);
  }

  /**
   * Readies a keeper to take offers on `itemKey` today: defined and funded once, the shelf stocked
   * once from the merchant's stock, today's prices rolled. All on the keeper's own lane, in order.
   */
  async prepare(merchantId: string, itemKey: string, now = Date.now()): Promise<{ keeper: Hex; item: string }> {
    const merchant = getMerchant(merchantId, this.db);
    if (!merchant) throw new ChainRefused('Merchant not found');
    const stockKey = stockKeyForItem(itemKey, merchant.inventory);
    const shelf = stockKey ? merchant.inventory[stockKey] : undefined;
    if (!shelf) throw new ChainRefused('I do not trade in those goods.');
    const keeper = this.keeperOf(merchantId);
    // On chain a shelf holds one exact item: a plain "shard" is the keeper's own nation's colour.
    const item = concreteItemId(itemKey, stockKey, merchant.nation);
    const id = itemId(item);
    const lane = `keeper:${merchantId}`;
    const call = (functionName: string, args: unknown[]) => ({ to: this.contract, data: encodeFunctionData({ abi: marketAbi, functionName: functionName as any, args: args as any }) });
    const [defined] = (await this.d.client.readContract({ address: this.contract, abi: marketAbi, functionName: 'keeperOf', args: [keeper] })) as [boolean, bigint, boolean];
    if (!defined) {
      await this.send(lane, lane, 'market.define', call('defineKeeper', [keeper]), `market.define:${merchantId}`);
      await this.send(lane, lane, 'market.fund', call('fund', [keeper, KEEPER_FUND]), `market.fund:${merchantId}`);
    }
    const day = BigInt(Math.floor(now / DAY_MS) + 1);
    await this.syncShelf(merchantId, item, Math.max(0, shelf.stock), day, (fn, n) => this.send(lane, lane, `market.${fn}`, call(fn, [keeper, id, BigInt(n)]), `market.sync:${merchantId}:${item}:${day}`));
    const priced = (await this.d.client.readContract({ address: this.contract, abi: marketAbi, functionName: 'priceDayOf', args: [keeper, id] })) as bigint;
    if (priced !== day) await this.send(lane, lane, 'market.roll', call('rollPrices', [keeper, [id]]), `market.roll:${merchantId}:${item}:${day}`);
    // Once a game day the keeper's purse is checked, and topped up from the treasury if it is below the broke line.
    if (!this.onced(`market.purse:${merchantId}:${day}`)) void this.topUp(merchantId, keeper, lane, day).catch((e: unknown) => console.log(`[chain] purse check for ${merchantId} failed: ${e instanceof Error ? e.message : e}`));
    return { keeper, item };
  }

  private onced(key: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM zama_once WHERE key = ?').get(key);
  }

  /** What the server last put on this keeper's shelf on chain, or null before the first stocking. */
  chainShelf(merchantId: string, item: string): number | null {
    const row = this.db.prepare('SELECT count FROM market_chain_shelf WHERE merchant_id = ? AND item = ?').get(merchantId, item) as { count: number } | undefined;
    return row ? row.count : null;
  }

  private setChainShelf(merchantId: string, item: string, count: number): void {
    this.db.prepare('INSERT INTO market_chain_shelf (merchant_id, item, count) VALUES (?, ?, ?) ON CONFLICT(merchant_id, item) DO UPDATE SET count = excluded.count')
      .run(merchantId, item, Math.max(0, count));
  }

  /**
   * Keeps the shelf on chain in step with the town's shelf, once a game day: the town's restocks and its ledger
   * players' trades reach the chain as one restock or destock of the difference. Deals made on chain move both
   * shelves together (`mirrorDeal`), so they need nothing here.
   */
  private async syncShelf(merchantId: string, item: string, town: number, day: bigint, move: (fn: 'restock' | 'destock', n: number) => Promise<unknown>): Promise<void> {
    const held = this.chainShelf(merchantId, item);
    if (held === null) {
      // The first stocking. A shelf stocked by the old once-only restock is taken as in step from here on.
      if (!this.onced(`market.stock:${merchantId}:${item}`) && town > 0) await move('restock', town);
      this.setChainShelf(merchantId, item, town);
      return;
    }
    if (held === town || this.onced(`market.sync:${merchantId}:${item}:${day}`)) return;
    await move(town > held ? 'restock' : 'destock', Math.abs(town - held));
    this.setChainShelf(merchantId, item, town);
  }

  /** Checks whether the keeper's purse is below the broke line (only that opens) and funds it again if so. */
  private async topUp(merchantId: string, keeper: Hex, lane: string, day: bigint): Promise<void> {
    const call = (functionName: string, args: unknown[]) => ({ to: this.contract, data: encodeFunctionData({ abi: marketAbi, functionName: functionName as any, args: args as any }) });
    const receipt = await this.send(lane, lane, 'market.purse', call('checkPurse', [keeper]), `market.purse:${merchantId}:${day}`);
    const ev = this.event(marketAbi, 'PurseCheckAsked', receipt, this.contract);
    const { value, proof } = await this.open(ev.below as Hex);
    const below = value !== 0n;
    await this.send(lane, lane, 'market.purse_open', call('confirmPurse', [keeper, below, proof]), `market.purse_open:${merchantId}:${day}`);
    if (below) await this.send(lane, lane, 'market.fund', call('fund', [keeper, KEEPER_FUND]), `market.topup:${merchantId}:${day}`);
  }

  /**
   * After the player's relayed offer is mined: opens its answer with Zama's proof, records it on chain,
   * and on a deal moves the merchant's shelf the way the coin and goods already moved.
   */
  async settle(accountId: string, merchantId: string, itemKey: string, hash: Hex, now = Date.now()): Promise<{ answer: HaggleAnswer; words: string }> {
    const bound = this.wallets.of(accountId);
    if (!bound) throw new ChainRefused('Link your wallet first');
    const receipt = await this.d.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new ChainRefused('The offer was refused on chain');
    const ev = this.event(marketAbi, 'OfferMade', receipt, this.contract);
    if (getAddress(ev.player) !== bound.address) throw new ChainRefused('That offer is not yours');
    if (ev.keeper.toLowerCase() !== this.keeperOf(merchantId).toLowerCase() || ev.itemId !== itemId(itemKey)) throw new ChainRefused('That offer was made to another keeper or for another item');
    const { value, proof } = await this.open(ev.answer as Hex);
    const answer = haggleAnswerOf(Number(value));
    const data = encodeFunctionData({ abi: marketAbi, functionName: 'confirmAnswer', args: [ev.offerId, Number(value), proof] });
    await this.send(accountId, `keeper:${merchantId}`, 'market.answer', { to: this.contract, data }, `market.answer:${ev.offerId}`);
    const side = ev.buying ? 'buy' : 'sell';
    // The same mined offer may be settled again (a retry, or a replayed request): its deal moves the shelf once.
    const first = this.db.prepare('INSERT OR IGNORE INTO market_settled (offer_id, account_id, at) VALUES (?, ?, ?)')
      .run(String(ev.offerId), accountId, now).changes > 0;
    if (answer === 'deal' && first) this.mirrorDeal(merchantId, itemKey, side, Number(ev.count), now);
    return { answer, words: haggleWords(answer, side) };
  }

  private mirrorDeal(merchantId: string, itemKey: string, side: 'buy' | 'sell', count: number, now: number): void {
    const merchant = getMerchant(merchantId, this.db);
    if (!merchant) return;
    const stockKey = stockKeyForItem(itemKey, merchant.inventory);
    const shelf = stockKey ? merchant.inventory[stockKey] : undefined;
    if (!shelf) return;
    shelf.stock = Math.max(0, shelf.stock + (side === 'buy' ? -count : count));
    saveMerchant(merchant, this.db);
    // The chain's shelf moved the same way with the deal itself.
    const item = concreteItemId(itemKey, stockKey!, merchant.nation);
    const held = this.chainShelf(merchantId, item);
    if (held !== null) this.setChainShelf(merchantId, item, held + (side === 'buy' ? -count : count));
    recordMerchantDemand({ merchantId, itemType: itemKey, action: side, quantity: count, timestamp: now }, this.db);
  }
}
