// The gate. A traveller declares the value of their taxable goods; the watch either waves them
// through (duty on the declaration) or opens their packs (duty plus a fine on whatever was left
// undeclared). On chain, Gate.sol does these sums in FHE and opens only the verdict; off chain the
// server does them the same way. Both follow this file.

export const GATE_VERDICTS = ['honest', 'caught', 'caught_unpaid'] as const;
export type GateVerdict = (typeof GATE_VERDICTS)[number];

/** Matches Gate.sol's defaults. */
export const GATE_RATES = { dutyPct: 5, finePct: 150, tolerancePct: 10 } as const;

export interface GateRates { dutyPct: number; finePct: number; tolerancePct: number }

export const gateDuty = (declared: number, r: GateRates = GATE_RATES): number => Math.floor((declared * r.dutyPct) / 100);

/** An inspection: whether the declaration was honest, what is owed, and what the traveller's coin pays. */
export function gateInspection(declared: number, taxable: number, coin: number, r: GateRates = GATE_RATES): { verdict: GateVerdict; owed: number; paid: number } {
  const honest = declared * 100 >= taxable * (100 - r.tolerancePct);
  const undeclared = honest ? 0 : taxable - Math.min(declared, taxable);
  const owed = gateDuty(declared, r) + Math.floor((undeclared * r.finePct) / 100);
  // A charge the purse cannot cover moves nothing, as a confidential transfer does.
  const paid = coin >= owed ? owed : 0;
  const verdict: GateVerdict = honest ? 'honest' : paid === owed ? 'caught' : 'caught_unpaid';
  return { verdict, owed, paid };
}

/** Waved through: duty on the declaration, all or nothing. */
export function gateWaveThrough(declared: number, coin: number, r: GateRates = GATE_RATES): { owed: number; paid: number } {
  const owed = gateDuty(declared, r);
  return { owed, paid: coin >= owed ? owed : 0 };
}

export function gateVerdictOf(code: number): GateVerdict {
  const v = GATE_VERDICTS[code];
  if (!v) throw new Error(`not a gate verdict: ${code}`);
  return v;
}
