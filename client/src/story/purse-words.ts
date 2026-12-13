import { ARRIVAL_GRANT } from '../../../shared/src/story/missions.js';
import { incoming } from '../zama/chain.js';
import type { MissionSnapshot } from './mission-api.js';

/**
 * What the registrar's notice says once the first pouch is taken. A wallet player's coin is sealed on chain and
 * the pouch reaches it by a payment from the treasury, so the ledger's balance (0 for them) is not their purse:
 * they are told the pouch's own amount, and the purse in the corner shows it on its way until it lands.
 */
export function tookPouch(snapshot: MissionSnapshot): string {
  if (!snapshot.onChain) return `Pouch received. ${snapshot.balance.toLocaleString()} CHROMA carried.`;
  void incoming.check();
  return `Pouch received: ${ARRIVAL_GRANT.toLocaleString()} CHROMA, on its way to your purse.`;
}

/** " N CHROMA carried." after a charge, where the server holds the coin; nothing for a wallet player, whose purse shows it. */
export function carriedAfter(snapshot: MissionSnapshot): string {
  return snapshot.onChain ? '' : ` ${snapshot.balance.toLocaleString()} CHROMA carried.`;
}
