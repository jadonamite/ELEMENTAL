import type { Address, Hex } from 'viem';

/** What the operator check needs from the player's holdings. */
export type OperatorHoldings = {
  isOperator(contract: 'chroma' | 'items', operator: Address): Promise<boolean>;
  allowOperator(contract: 'chroma' | 'items', operator: Address, until: bigint): Promise<{ hash: Hex }>;
};

export const NEVER_EXPIRES = 2n ** 47n;

/**
 * Makes `operator` an operator of the player's coin or goods, once. Concurrent callers share one
 * check and at most one transaction; a failed attempt is forgotten so the next call tries again.
 */
export function operatorKeeper(holdings: OperatorHoldings) {
  const done = new Map<string, Promise<void>>();
  return (contract: 'chroma' | 'items', operator: Address): Promise<void> => {
    const key = `${contract}:${operator.toLowerCase()}`;
    let p = done.get(key);
    if (!p) {
      p = (async () => {
        if (!(await holdings.isOperator(contract, operator))) await holdings.allowOperator(contract, operator, NEVER_EXPIRES);
      })();
      p.catch(() => done.delete(key));
      done.set(key, p);
    }
    return p;
  };
}
