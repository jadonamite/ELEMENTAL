/** Sums up to this are paid without a word: the coach, a meal, a fine, a rumour. Anything more is asked first. */
export const PAY_QUIETLY = 30;

/**
 * Wraps a payer so small sums go quietly and larger ones are asked in the game first. A "keep it" refuses with
 * a plain line, which reaches the page as the refusal.
 */
export function payWithAsk(pay: (amount: number) => Promise<void>, ask: (amount: number) => Promise<boolean>) {
  return async (amount: number): Promise<void> => {
    if (!(amount > 0) || !Number.isSafeInteger(amount)) throw new Error('That sum makes no sense');
    if (amount > PAY_QUIETLY && !(await ask(amount))) throw new Error('You kept your coin');
    await pay(amount);
  };
}
