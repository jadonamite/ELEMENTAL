// Haggling at a keeper's counter when the chain is off. The keeper's hidden floor and ceiling for each
// item, and their patience with each player, are rolled once a game day and kept in the server's own
// tables, never sent to a browser. The answer follows the same rules as Market.sol (shared/haggle.ts),
// and a deal goes through the merchant's ordinary buy or sell at the agreed price.
import { randomInt } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  HAGGLE_BANDS,
  haggleWords,
  judgeOffer,
  rollKeeperPrices,
  rollPatience,
  stockKeyForItem,
  type HaggleAnswer,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import { getAccountBalance } from './ledgerService.js';
import { buyFromMerchant, getMerchant, sellToMerchant } from './merchantService.js';
import { getItemCount } from './satchelService.js';

const DAY_MS = 86_400_000;
/** The game day, numbered as Market.sol numbers it. */
export const haggleDay = (now: number): number => Math.floor(now / DAY_MS) + 1;

const secureRand = () => randomInt(0, 2 ** 32) / 2 ** 32;

export interface HaggleResult {
  answer: HaggleAnswer;
  /** What the keeper says; never a number. */
  words: string;
  /** On a deal: what moved. */
  deal?: { unitPrice: number; totalPrice: number; itemId?: string };
}

export interface OfferParams {
  merchantId: string;
  accountId: string;
  itemType: string;
  side: 'buy' | 'sell';
  count: number;
  /** Per unit. */
  price: number;
  isOutsider?: boolean;
  now?: number;
}

/** Today's hidden prices for a shelf, rolled on first use. */
function pricesFor(merchantId: string, stockKey: string, base: number, day: number, db: DatabaseSync, rand: () => number) {
  const row = db.prepare('SELECT day, floor, ceiling FROM haggle_prices WHERE merchant_id = ? AND stock_key = ?').get(merchantId, stockKey) as { day: number; floor: number; ceiling: number } | undefined;
  if (row && row.day === day) return row;
  const rolled = rollKeeperPrices(base, rand);
  db.prepare('INSERT OR REPLACE INTO haggle_prices (merchant_id, stock_key, day, floor, ceiling) VALUES (?, ?, ?, ?, ?)').run(merchantId, stockKey, day, rolled.floor, rolled.ceiling);
  return { day, ...rolled };
}

function moodFor(merchantId: string, accountId: string, day: number, db: DatabaseSync, rand: () => number) {
  const row = db.prepare('SELECT day, patience, refused FROM haggle_moods WHERE merchant_id = ? AND account_id = ?').get(merchantId, accountId) as { day: number; patience: number; refused: number } | undefined;
  if (row && row.day === day) return row;
  const mood = { day, patience: rollPatience(rand), refused: 0 };
  db.prepare('INSERT OR REPLACE INTO haggle_moods (merchant_id, account_id, day, patience, refused) VALUES (?, ?, ?, ?, ?)').run(merchantId, accountId, day, mood.patience, 0);
  return mood;
}

/** One offer at a keeper's counter. Refused offers wear the keeper's patience for the day. */
export function makeOffer(params: OfferParams, db: DatabaseSync = getDatabase(), rand: () => number = secureRand): HaggleResult {
  const count = Math.floor(params.count);
  const price = Math.floor(params.price);
  if (!(count >= 1) || !(price >= 1)) throw new Error('An offer needs a count and a price of at least 1');
  const merchant = getMerchant(params.merchantId, db);
  if (!merchant) throw new Error('Merchant not found');
  if (merchant.status === 'closed') throw new Error('The shop is shut');
  const stockKey = stockKeyForItem(params.itemType, merchant.inventory);
  const shelf = stockKey ? merchant.inventory[stockKey] : undefined;
  if (!stockKey || !shelf) throw new Error('I do not trade in those goods.');

  const now = params.now ?? Date.now();
  const day = haggleDay(now);
  const hidden = pricesFor(merchant.id, stockKey, shelf.basePrice, day, db, rand);
  const mood = moodFor(merchant.id, params.accountId, day, db, rand);
  const buying = params.side === 'buy';
  const answer = judgeOffer(
    { side: params.side, price, count },
    {
      floor: hidden.floor,
      ceiling: hidden.ceiling,
      patience: mood.patience,
      refused: mood.refused,
      keeperHas: buying ? shelf.stock : merchant.balance,
      playerHas: buying ? getAccountBalance(params.accountId, db) : getItemCount(params.accountId, params.itemType, db),
    },
    HAGGLE_BANDS,
  );
  const words = haggleWords(answer, params.side);
  if (answer !== 'deal') {
    db.prepare('UPDATE haggle_moods SET refused = refused + 1 WHERE merchant_id = ? AND account_id = ?').run(merchant.id, params.accountId);
    return { answer, words };
  }
  const extra = { ...(params.isOutsider ? { isOutsider: true } : {}), now, agreedUnitPrice: price };
  const done = buying
    ? buyFromMerchant({ merchantId: merchant.id, buyerAccountId: params.accountId, itemType: params.itemType, quantity: count, ...extra }, db)
    : sellToMerchant({ merchantId: merchant.id, sellerAccountId: params.accountId, itemType: params.itemType, quantity: count, ...extra }, db);
  return { answer, words, deal: { unitPrice: done.unitPrice, totalPrice: done.totalPrice, ...('itemId' in done ? { itemId: String(done.itemId) } : {}) } };
}
