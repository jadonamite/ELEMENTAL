// Haggling with a keeper at a price they never show. On chain, Market.sol rolls each keeper's floor
// (the least they sell for) and ceiling (the most they pay) every game day and compares offers in
// FHE; nobody, the server included, can read them. Off chain the server plays the same rules with
// the numbers kept in its own database. The two must answer alike, so both follow this file.

/** A keeper's answer to an offer. Codes match Market.sol: FAR=0, CLOSE=1, DEAL=2, WALKED=3, SHORT=4. */
export const HAGGLE_ANSWERS = ['far', 'close', 'deal', 'walked', 'short'] as const;
export type HaggleAnswer = (typeof HAGGLE_ANSWERS)[number];

export const HAGGLE_ROLL_RANGE = 1024;

export interface HaggleBands {
  /** Floor in [base * sellFrom%, base * (sellFrom + sellSpan)%). */
  sellFromPct: number;
  sellSpanPct: number;
  /** Ceiling in [base * buyFrom%, base * (buyFrom + buySpan)%). */
  buyFromPct: number;
  buySpanPct: number;
  /** A refused offer within this % of the hidden price is CLOSE. */
  closePct: number;
  /** Refused offers a keeper takes from one player in a day: min + a roll in [0, span). */
  patienceMin: number;
  patienceSpan: number;
}

/** The defaults Market.sol deploys with. */
export const HAGGLE_BANDS: HaggleBands = { sellFromPct: 90, sellSpanPct: 60, buyFromPct: 40, buySpanPct: 50, closePct: 85, patienceMin: 2, patienceSpan: 4 };

/** base * from% + roll * (base * span%) / 1024, rounded down as the contract does; never below 1. */
export function priceInBand(base: number, fromPct: number, spanPct: number, roll: number): number {
  let low = Math.floor((base * fromPct) / 100);
  const span = Math.floor((base * spanPct) / 100);
  if (low === 0) low = 1;
  return Math.floor((roll * span) / HAGGLE_ROLL_RANGE) + low;
}

/** A roll in [0, n): `rand` returns [0, 1). */
const rollBelow = (n: number, rand: () => number) => Math.min(n - 1, Math.floor(rand() * n));

/** Today's hidden prices for one item at one keeper. */
export function rollKeeperPrices(base: number, rand: () => number, b: HaggleBands = HAGGLE_BANDS): { floor: number; ceiling: number } {
  return {
    floor: priceInBand(base, b.sellFromPct, b.sellSpanPct, rollBelow(HAGGLE_ROLL_RANGE, rand)),
    ceiling: priceInBand(base, b.buyFromPct, b.buySpanPct, rollBelow(HAGGLE_ROLL_RANGE, rand)),
  };
}

/** Today's patience for one player at one keeper. */
export function rollPatience(rand: () => number, b: HaggleBands = HAGGLE_BANDS): number {
  return b.patienceMin + rollBelow(b.patienceSpan, rand);
}

export interface HaggleOffer {
  /** buy: the player buys from the keeper; sell: the player sells to the keeper. */
  side: 'buy' | 'sell';
  /** Per unit. */
  price: number;
  count: number;
}

export interface HaggleBook {
  floor: number;
  ceiling: number;
  patience: number;
  /** Offers refused today, this one not counted. */
  refused: number;
  /** Buying: the keeper's stock of the item. Selling: the keeper's purse. */
  keeperHas: number;
  /** Buying: the player's coin. Selling: how many of the item the player holds. */
  playerHas: number;
}

/** The keeper's answer, exactly as Market.sol works it out. */
export function judgeOffer(o: HaggleOffer, book: HaggleBook, b: HaggleBands = HAGGLE_BANDS): HaggleAnswer {
  const patient = book.refused < book.patience;
  const buying = o.side === 'buy';
  const priceOk = patient && (buying ? o.price >= book.floor : o.price <= book.ceiling);
  const close = buying ? o.price * 100 >= book.floor * b.closePct : o.price * 100 <= book.ceiling * (200 - b.closePct);
  const total = o.price * o.count;
  const settle = buying
    ? priceOk && book.keeperHas >= o.count && book.playerHas >= total
    : priceOk && book.keeperHas >= total && book.playerHas >= o.count;
  if (settle) return 'deal';
  if (!patient) return 'walked';
  if (priceOk) return 'short';
  return close ? 'close' : 'far';
}

export const haggleAnswerCode = (a: HaggleAnswer): number => HAGGLE_ANSWERS.indexOf(a);
export function haggleAnswerOf(code: number): HaggleAnswer {
  const a = HAGGLE_ANSWERS[code];
  if (!a) throw new Error(`not a haggle answer: ${code}`);
  return a;
}

/** What the keeper says. Never a number: the price stays theirs. */
export function haggleWords(a: HaggleAnswer, side: 'buy' | 'sell'): string {
  switch (a) {
    case 'deal': return side === 'buy' ? 'Done. Take it before I change my mind.' : 'Done. Leave it on the counter.';
    case 'close': return side === 'buy' ? 'Closer. Not there yet.' : 'You are near enough to tempt me. Not quite.';
    case 'far': return side === 'buy' ? 'That is an insult to the forge that made it.' : 'For that? I would sooner sell you my apron.';
    case 'walked': return 'Enough. Come back tomorrow, when I have forgotten your face.';
    case 'short': return side === 'buy' ? 'The price would do, but one of us is short.' : 'The price would do, but my purse or your pack is short.';
  }
}
