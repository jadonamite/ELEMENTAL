// The gate and the road on chain. When a player with a bound wallet leaves town, the watch waves
// them through (Gate.sol charges duty on their encrypted declaration) or opens their packs (the
// contract fines the undeclared share with select and opens only the verdict). Then Roads.sol reads
// their carried value as a band and opens only that. The server posts both proofs and keeps the
// opened verdict and band; it never learns a declaration, a purse or a fine.
import type { DatabaseSync } from 'node:sqlite';
import { encodeFunctionData, type Hex } from 'viem';
import { gateAbi, roadsAbi } from '@elemental/holdings';
import { gateVerdictOf, roadBandOf, type GateVerdict, type RoadBand } from '@elements/shared';
import { recordChainPassage, recordRoadScan } from '../economy/gateService.js';
import { ChainRefused, Desk, type DeskDeps } from './desk.js';
import type { WalletBook } from './wallets.js';

export interface ChainGateReport {
  gate: string;
  action: 'wave' | 'inspect';
  verdict: GateVerdict | null;
  band: RoadBand | null;
  /** Caught and could not pay: a red flag was set against their name. */
  flagged?: boolean;
}

export class GateDesk extends Desk {
  constructor(d: DeskDeps, private readonly db: DatabaseSync, private readonly wallets: WalletBook) {
    super(d);
  }

  /** Whether this player has a declaration waiting at the gate. */
  async hasDeclared(accountId: string): Promise<boolean> {
    const gate = this.d.settings.deployment.gate;
    const bound = this.wallets.of(accountId);
    if (!gate || !bound) return false;
    return ((await this.d.client.readContract({ address: gate, abi: gateAbi, functionName: 'declaredAt', args: [bound.address] })) as bigint) > 0n;
  }

  async pass(accountId: string, gateName: string, inspect: boolean, now = Date.now()): Promise<ChainGateReport> {
    const bound = this.wallets.of(accountId);
    if (!bound) throw new ChainRefused('Link your wallet first');
    const report: ChainGateReport = { gate: gateName, action: inspect ? 'inspect' : 'wave', verdict: null, band: null };
    const gate = this.d.settings.deployment.gate;
    if (gate) {
      const data = encodeFunctionData({ abi: gateAbi, functionName: inspect ? 'inspect' : 'waveThrough', args: [bound.address] });
      const receipt = await this.send(accountId, accountId, inspect ? 'gate.inspect' : 'gate.wave', { to: gate, data });
      if (inspect) {
        const ev = this.event(gateAbi, 'Inspected', receipt, gate);
        const { value, proof } = await this.open(ev.verdict as Hex);
        const confirm = encodeFunctionData({ abi: gateAbi, functionName: 'confirmVerdict', args: [ev.inspectionId, Number(value), proof] });
        await this.send(accountId, accountId, 'gate.verdict', { to: gate, data: confirm }, `gate.verdict:${ev.inspectionId}`);
        report.verdict = gateVerdictOf(Number(value));
      }
      if (recordChainPassage(accountId, gateName, report.action, report.verdict, this.db, now)) report.flagged = true;
    }
    const roads = this.d.settings.deployment.roads;
    if (roads) {
      try {
        const receipt = await this.send(accountId, accountId, 'roads.scan', { to: roads, data: encodeFunctionData({ abi: roadsAbi, functionName: 'scan', args: [bound.address] }) });
        const ev = this.event(roadsAbi, 'Scanned', receipt, roads);
        const { value, proof } = await this.open(ev.band as Hex);
        await this.send(accountId, accountId, 'roads.band', { to: roads, data: encodeFunctionData({ abi: roadsAbi, functionName: 'confirmBand', args: [bound.address, Number(value), proof] }) });
        report.band = roadBandOf(Number(value));
        recordRoadScan(accountId, report.band, true, this.db, now);
      } catch (e) {
        // A second scan inside the minute is refused by the contract; the last band stands.
        if (!(e instanceof ChainRefused)) throw e;
      }
    }
    return report;
  }
}
