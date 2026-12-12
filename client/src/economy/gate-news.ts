// What the hero hears at Sindr's gates. The watch waves a traveller through (duty on their papers)
// or opens their packs (duty, plus a fine on what was left off the papers), and the road reads them
// as empty, modest or rich. On chain the sums are sealed and only the verdict and the band open.

export interface GateNews {
  gate?: string;
  action?: 'wave' | 'inspect';
  verdict?: 'honest' | 'caught' | 'caught_unpaid' | null;
  /** Off chain only: what was owed and what the purse paid. */
  owed?: number;
  paid?: number;
  declared?: boolean;
  /** Caught and could not pay: the watch set a red flag against the traveller's name. */
  flagged?: boolean;
  band?: 'empty' | 'modest' | 'rich' | null;
  onChain?: boolean;
  /** On chain: the watch has the traveller and the contract is still counting. */
  pending?: boolean;
  /** On chain: the packs were opened, but the watch's word is still being read; it is recorded once it is. */
  unopened?: boolean;
  error?: string;
}

const GATE_NAMES: Record<string, string> = { west_gate: 'the West Gate', east_gate: 'the East Gate' };

const ROAD_WORDS: Record<string, string> = {
  empty: 'The road takes you for an empty purse.',
  modest: 'The road marks you as carrying a little.',
  rich: 'Word on the road is that you carry plenty. Watch the hills.',
};

/** One line for the notice feed; null when there is nothing worth saying. */
export function gateNotice(n: GateNews): string | null {
  const where = GATE_NAMES[n.gate ?? ''] ?? 'the gate';
  if (n.error) return `The watch at ${where} could not settle your papers: ${n.error}`;
  if (n.pending) return n.action === 'inspect' ? `The watch at ${where} is opening your packs.` : null;
  const parts: string[] = [];
  if (n.action === 'inspect') {
    if (n.verdict === 'honest') parts.push(`The watch at ${where} opened your packs and found your papers true.`);
    else if (n.verdict === 'caught') parts.push(`The watch at ${where} found goods left off your papers and took the fine.`);
    else if (n.verdict === 'caught_unpaid') parts.push(`The watch at ${where} found goods left off your papers. Your purse could not cover the fine${n.flagged ? ', so they set a red flag against your name' : ''}.`);
    else if (n.unopened) parts.push(`The watch at ${where} opened your packs and kept your papers. Its word on them is still to come.`);
    else parts.push(`The watch at ${where} opened your packs.`);
  } else if (n.action === 'wave') {
    parts.push(n.declared || (n.paid ?? 0) > 0 ? `The watch at ${where} waved you through on your papers.` : `The watch at ${where} waved you through.`);
  }
  if (!n.onChain && (n.paid ?? 0) > 0) parts.push(`You paid ${n.paid} CHROMA.`);
  else if (!n.onChain && (n.owed ?? 0) > 0 && !n.paid) parts.push(`${n.owed} CHROMA was owed and none was paid.`);
  if (n.band) parts.push(ROAD_WORDS[n.band] ?? '');
  const text = parts.filter(Boolean).join(' ');
  return text || null;
}
