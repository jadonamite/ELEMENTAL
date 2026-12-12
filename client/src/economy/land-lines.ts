import {
  footprint, PLOT_GRID, placementRefusal, plotAt, plotSite, structurePlace, type StructureKind, type StructureState,
} from '../../../shared/src/economy/land.js';
import type { ForgePlace } from '../../../shared/src/economy/forge.js';
import type { PlotView } from '../world/plot-buildings.js';

// The land window's words and sums, kept apart from the window so the tests can run them without a page.

/** A structure on a plot as the land window sees it, for one who works the plot or stands on it. */
export interface StructureDetail {
  id: string; kind: StructureKind; name: string; i: number; j: number; turned: boolean;
  condition: number; state: StructureState; stock: number; repair: number; upkeep: number;
  at: { x: number; z: number; yaw: number; w: number; d: number };
}

export interface PlotDetail {
  id: string; held?: boolean; mark?: string; guild?: string | null; yours?: boolean; manage?: boolean;
  purse?: number | null; bill?: { tax: number; upkeep: number; total: number } | null; unpaidDays?: number | null;
  dojoFee?: number; structures?: StructureDetail[];
  listings?: Array<{ id: string; item: string; quantity: number; price: number }>;
}

export interface StructureRule { kind: StructureKind; name: string; w: number; d: number; cost: number; upkeep: number; most: number; blurb: string }

export interface GuildDetail {
  id: string; name: string; purse: number; founder: boolean; size: number; most: number;
  members: Array<{ mark: string; founder: boolean; you: boolean; account?: string }>;
}

/** What the room says in `land`: the field, the price to this buyer, their plots, the plot underfoot, their guild. */
export interface LandView {
  guest?: boolean;
  field?: { zone: string; name: string; nation: string } | null;
  nation?: string; role?: 'Shaper' | 'Hush';
  price?: number | null; atSurveyor?: boolean; free?: number | null;
  yours?: PlotDetail[]; here?: PlotDetail | null; guild?: GuildDetail | null;
  rules?: { landTax: number; forfeitDays: number; stallTax: number; dojoMax: number; stallLots: number; structures: StructureRule[] };
}

/** The plot's number as its post shows it: ignis_04 is plot 4. */
export function plotNumber(plotId: string): number {
  const n = Number(/_(\d+)$/.exec(plotId)?.[1]);
  return Number.isFinite(n) ? n : 0;
}

export const STATE_WORD: Record<StructureState, string> = { sound: 'Sound', worn: 'Worn, working at half', ruined: 'A ruin, doing nothing' };

/** How many whole days the purse pays the plot's bill for. */
export function daysCovered(purse: number, total: number): number {
  return total > 0 ? Math.max(0, Math.floor(purse / total)) : Infinity;
}

/** The plot's bill in a line: what it costs a day and how long the purse lasts. */
export function billLine(purse: number, bill: { tax: number; upkeep: number; total: number }, unpaidDays = 0): string {
  const cost = bill.upkeep > 0 ? `${bill.total} CHROMA a day (${bill.tax} land tax, ${bill.upkeep} upkeep)` : `${bill.total} CHROMA a day in land tax`;
  const days = daysCovered(purse, bill.total);
  const lasts = days === 0 ? 'The purse cannot pay tomorrow\'s bill' : `The purse pays for ${days} day${days === 1 ? '' : 's'}`;
  const owed = unpaidDays > 0 ? ` The tax has gone unpaid ${unpaidDays} day${unpaidDays === 1 ? '' : 's'} running.` : '';
  return `This plot costs ${cost}. ${lasts}.${owed}`;
}

/** The cells of the plot's grid that buildings already cover, as "i,j". Walls stand on the border, not the grid. */
export function takenCells(structures: ReadonlyArray<{ kind: StructureKind; i: number; j: number; turned: boolean }>): Set<string> {
  return new Set(structures.filter((s) => s.kind !== 'walls').flatMap((s) => footprint(s.kind, s.i, s.j, s.turned).map(([a, b]) => `${a},${b}`)));
}

/** The grid as rows of cells for the builder's picker: what stands in each, and whether the chosen piece fits there. */
export function gridCells(
  structures: ReadonlyArray<{ kind: StructureKind; i: number; j: number; turned: boolean }>, kind: StructureKind | null, turned: boolean,
): Array<Array<{ i: number; j: number; taken: StructureKind | null; fits: boolean }>> {
  const byCell = new Map<string, StructureKind>();
  for (const s of structures) if (s.kind !== 'walls') for (const [a, b] of footprint(s.kind, s.i, s.j, s.turned)) byCell.set(`${a},${b}`, s.kind);
  const rows: Array<Array<{ i: number; j: number; taken: StructureKind | null; fits: boolean }>> = [];
  for (let j = PLOT_GRID - 1; j >= 0; j--) {
    const row = [];
    for (let i = 0; i < PLOT_GRID; i++) {
      row.push({ i, j, taken: byCell.get(`${i},${j}`) ?? null, fits: kind !== null && kind !== 'walls' && placementRefusal(structures, kind, i, j, turned) === null });
    }
    rows.push(row);
  }
  return rows;
}

/** Why the chosen piece cannot go at (i, j), in the rules' own words, or null when it can. */
export function placeRefusal(
  structures: ReadonlyArray<{ kind: StructureKind; i: number; j: number; turned: boolean }>, kind: StructureKind, i: number, j: number, turned: boolean,
): string | null {
  return placementRefusal(structures, kind, i, j, turned);
}

/** The free plots of a field as `land_plots` tells them, in number order. */
export function freePlots(plots: readonly PlotView[]): string[] {
  return plots.filter((p) => !p.held).map((p) => p.id).sort((a, b) => plotNumber(a) - plotNumber(b));
}

/** The plot whose ground the player stands on, a little slack at its edge. */
export function plotUnderfoot(zone: string, x: number, z: number): string | null {
  return plotAt(zone, x, z, 1)?.id ?? null;
}

/**
 * The forge on one of the player's plots, if they stand at it: the same test the room makes (a forge that still
 * stands, on a plot they work, within reach). The room checks again on every strike.
 */
export function plotForgeHere(zone: string, plots: readonly PlotView[], mine: ReadonlySet<string>, hero: { x: number; z: number }): ForgePlace | null {
  for (const p of plots) {
    if (!mine.has(p.id)) continue;
    const site = plotSite(p.id);
    const forge = p.structures.find((s) => s.kind === 'forge' && s.state !== 'ruined');
    if (!site || !forge) continue;
    const at = structurePlace(site, forge);
    const reach = 6;
    if (Math.hypot(hero.x - at.x, hero.z - at.z) > reach) continue;
    if (plotUnderfoot(zone, hero.x, hero.z) !== p.id) continue;
    return { id: `${p.id}_forge`, name: 'Your forge', town: zone, x: at.x, y: 0, z: at.z, reach };
  }
  return null;
}

/** A holder's name for a plot: their mark, or their guild's name. */
export function holderLine(p: { mark?: string | null; guild?: string | null }): string {
  return p.guild ? `held by ${p.guild}` : p.mark ? `held by ${p.mark}` : 'free';
}
