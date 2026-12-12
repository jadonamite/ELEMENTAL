// The gate and the road scan when the chain is off. A traveller's declaration waits at the gate; on
// leaving town the watch waves them through (duty on what they declared) or opens their packs (duty
// plus a fine on the undeclared share), and the road reads them as a band. The sums follow Gate.sol
// and Roads.sol through shared/gate.ts and shared/roads.ts; on chain the desks in ../zama do the same
// with encrypted values and only the verdict and the band open.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { withSavepoint } from './satchelService.js';
import { gateInspection, gateWaveThrough, roadBand, TREASURY_ACCOUNT_ID, type GateVerdict, type RoadBand } from '@elements/shared';
import { getDatabase } from '../db.js';
import { valueOf } from './catalogue.js';
import { getAccountBalance, recordTransaction } from './ledgerService.js';
import { addRedFlag } from './crimeService.js';
import { getSatchel } from './satchelService.js';

/** How long a road scan describes a traveller before the road judges them afresh. */
export const ROAD_SCAN_FRESH_MS = 30 * 60_000;

/** The watch opens packs more often when nothing was declared. */
export const GATE_INSPECT_ODDS = { declared: 0.3, undeclared: 0.6 } as const;

export function carriedValue(accountId: string, db: DatabaseSync = getDatabase()): { value: number; taxable: number } {
  return valueOf(getAccountBalance(accountId, db), getSatchel(accountId, db));
}

/** The traveller's declaration of their taxable goods. A new one replaces the old. */
export function declareAtGate(accountId: string, value: number, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  const v = Math.floor(value);
  if (!(v >= 0) || v > 1e12) throw new Error('Declare a whole number of coin');
  db.prepare('INSERT OR REPLACE INTO gate_declarations (account_id, value, at) VALUES (?, ?, ?)').run(accountId, v, now);
}

export function declarationOf(accountId: string, db: DatabaseSync = getDatabase()): { value: number; at: number } | null {
  return (db.prepare('SELECT value, at FROM gate_declarations WHERE account_id = ?').get(accountId) as { value: number; at: number } | undefined) ?? null;
}

export interface GatePassage {
  action: 'wave' | 'inspect';
  /** Inspections only. */
  verdict?: GateVerdict;
  owed: number;
  paid: number;
  declared: boolean;
  /** Caught smuggling with too little coin for duty and fine: a red flag is set against their name. */
  flagged?: boolean;
}

/** Why a traveller who could not pay at the gate is flagged. */
export const GATE_UNPAID_FLAG = 'Caught smuggling at the gate and could not pay the fine';

/** A smuggler who cannot pay is not let off: the watch sets a red flag against their name, as the Edict does. */
function flagIfUnpaid(accountId: string, verdict: GateVerdict | null | undefined, db: DatabaseSync): boolean {
  if (verdict !== 'caught_unpaid') return false;
  addRedFlag(accountId, GATE_UNPAID_FLAG, db);
  return true;
}

/** Whether the watch opens this traveller's packs. Decided on what the watch can see: a declaration or none. */
export function watchInspects(declared: boolean, rand: () => number = Math.random): boolean {
  return rand() < (declared ? GATE_INSPECT_ODDS.declared : GATE_INSPECT_ODDS.undeclared);
}

/** The traveller leaves through `gate`; the declaration is used up either way. */
export function passGate(accountId: string, gate: string, inspect: boolean, db: DatabaseSync = getDatabase(), now = Date.now()): GatePassage {
  // The declaration, the duty and the record of passing stand or fall together.
  return withSavepoint(db, () => passGateNow(accountId, gate, inspect, db, now));
}

function passGateNow(accountId: string, gate: string, inspect: boolean, db: DatabaseSync, now: number): GatePassage {
  const d = declarationOf(accountId, db);
  db.prepare('DELETE FROM gate_declarations WHERE account_id = ?').run(accountId);
  const declared = d?.value ?? 0;
  const coin = getAccountBalance(accountId, db);
  let out: GatePassage;
  if (inspect) {
    const r = gateInspection(declared, carriedValue(accountId, db).taxable, coin);
    out = { action: 'inspect', verdict: r.verdict, owed: r.owed, paid: r.paid, declared: !!d };
  } else {
    const r = gateWaveThrough(declared, coin);
    out = { action: 'wave', owed: r.owed, paid: r.paid, declared: !!d };
  }
  if (out.paid > 0) {
    recordTransaction({ from: accountId, to: TREASURY_ACCOUNT_ID, amount: out.paid, reason: inspect && out.verdict !== 'honest' ? 'gate_fine' : 'gate_duty', refId: gate, timestamp: now }, db);
  }
  db.prepare('INSERT INTO gate_passages (id, account_id, gate, action, verdict, paid, on_chain, at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)')
    .run(randomUUID(), accountId, gate, out.action, out.verdict ?? null, out.paid, now);
  if (flagIfUnpaid(accountId, out.verdict, db)) out.flagged = true;
  return out;
}

/** A passage settled on chain: the opened verdict, when there was one. Answers whether the traveller was flagged. */
export function recordChainPassage(accountId: string, gate: string, action: 'wave' | 'inspect', verdict: GateVerdict | null, db: DatabaseSync = getDatabase(), now = Date.now(), id: string = randomUUID()): boolean {
  return withSavepoint(db, () => {
    const added = db.prepare('INSERT OR IGNORE INTO gate_passages (id, account_id, gate, action, verdict, paid, on_chain, at) VALUES (?, ?, ?, ?, ?, NULL, 1, ?)')
      .run(id, accountId, gate, action, verdict, now);
    return Number(added.changes) > 0 && flagIfUnpaid(accountId, verdict, db);
  });
}

/** The passage id of an inspection on chain: the record is written once its call is mined, before the verdict opens. */
export const chainInspectionPassage = (inspectionId: bigint | number | string): string => `chain:inspect:${inspectionId}`;

/** An inspection whose verdict has now opened. Answers whether the traveller was flagged (once only). */
export function openChainPassage(id: string, verdict: GateVerdict, db: DatabaseSync = getDatabase()): boolean {
  return withSavepoint(db, () => {
    const row = db.prepare('SELECT account_id FROM gate_passages WHERE id = ? AND verdict IS NULL').get(id) as { account_id: string } | undefined;
    if (!row) return false;
    db.prepare('UPDATE gate_passages SET verdict = ? WHERE id = ?').run(verdict, id);
    return flagIfUnpaid(row.account_id, verdict, db);
  });
}

/** Inspections on chain whose verdict has not opened yet (the decryption or its proof failed), oldest first. */
export function unopenedChainPassages(db: DatabaseSync = getDatabase()): Array<{ id: string; accountId: string; inspectionId: bigint }> {
  const rows = db.prepare("SELECT id, account_id FROM gate_passages WHERE on_chain = 1 AND action = 'inspect' AND verdict IS NULL AND id LIKE 'chain:inspect:%' ORDER BY at").all() as Array<{ id: string; account_id: string }>;
  return rows.map((r) => ({ id: r.id, accountId: r.account_id, inspectionId: BigInt(r.id.slice('chain:inspect:'.length)) }));
}

/** The road's band for a traveller, as scanned on leaving a gate (on chain, the opened band). */
export function recordRoadScan(accountId: string, band: RoadBand | null, onChain: boolean, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  db.prepare('INSERT OR REPLACE INTO road_scans (account_id, band, on_chain, at) VALUES (?, ?, ?, ?)').run(accountId, band, onChain ? 1 : 0, now);
}

/** The road scan, off chain: the band of what the traveller carries now. */
export function scanRoad(accountId: string, db: DatabaseSync = getDatabase(), now = Date.now()): RoadBand {
  const band = roadBand(carriedValue(accountId, db).value);
  recordRoadScan(accountId, band, false, db, now);
  return band;
}

/**
 * What the robbers know of a traveller: the last fresh road scan, or, with none, the band of what they
 * carry now (the town's streets read a purse the way the road does). Never the sum.
 */
export function roadBandOf(accountId: string, db: DatabaseSync = getDatabase(), now = Date.now()): RoadBand {
  const row = db.prepare('SELECT band, at FROM road_scans WHERE account_id = ?').get(accountId) as { band: string | null; at: number } | undefined;
  if (row?.band && now - row.at <= ROAD_SCAN_FRESH_MS) return row.band as RoadBand;
  return roadBand(carriedValue(accountId, db).value);
}
