import { decideHall, decideSalvage, type HallAction, type HallObservation, type ItemKindDef, type SalvageAction, type SalvageConfig, type SalvageState } from '@elements/shared';

export interface HallDecider { decide(obs: HallObservation): Promise<{ actions: HallAction[]; reasoning: string }> }
export interface SalvageDecider { decide(s: SalvageState, kinds: Record<string, ItemKindDef>, cfg: SalvageConfig): Promise<{ actions: SalvageAction[]; reasoning: string }> }

export class RuleHallDecider implements HallDecider {
  async decide(obs: HallObservation) { return decideHall(obs); }
}

export class RuleSalvageDecider implements SalvageDecider {
  async decide(s: SalvageState, kinds: Record<string, ItemKindDef>, cfg: SalvageConfig) { return decideSalvage(s, kinds, cfg); }
}
