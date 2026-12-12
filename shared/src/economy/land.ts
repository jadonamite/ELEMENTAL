import type { Element } from '../combat/types.js';

/**
 * Building and establishing (GAME-DESIGN, "Building and establishing"). Each nation keeps a field of plots
 * outside its home town, in limited supply. A plot is bought with CHROMA (home nation cheapest, outsiders pay
 * a premium, and every plot sold makes the next one dearer), holds a purse that pays its land tax and its
 * buildings' upkeep, and carries structures on a small grid: a forge, a dojo, market stalls, a shard mine and
 * walls. Neglected buildings decay; a plot whose tax goes unpaid for a week goes back to the Lord.
 *
 * These are the rules only. The server keeps the books (landService) and the browser draws what the books say.
 */

// --- The fields ---------------------------------------------------------------------------------------------

/** Metres of one grid cell, the plot's inner grid size in cells, and a plot's full side with its wall border. */
export const PLOT_CELL = 2;
export const PLOT_GRID = 7;
export const PLOT_SIZE = 16;
/** The border between a plot's edge and its grid, where the walls stand. */
export const PLOT_BORDER = (PLOT_SIZE - PLOT_GRID * PLOT_CELL) / 2;

export interface PlotSite {
  id: string;
  /** Centre of the plot in the field's own metres. */
  x: number; z: number;
  /** Which way the plot's gate looks: toward the road. +1 faces +x, -1 faces -x. */
  face: 1 | -1;
}

export interface LandField {
  /** The zone the field is in. */
  zone: string;
  name: string;
  nation: Element;
  /** The town the field's road leads back to, and where in it the road starts. */
  town: string;
  road: { x: number; z: number; reach: number };
  /** Where a traveller comes in from town, and the spot they walk back out from. */
  entry: { x: number; z: number; facing: number };
  exit: { x: number; z: number; reach: number };
  /** The Lord's surveyor, who sells plots and keeps the field's books. */
  surveyor: { x: number; z: number; reach: number };
  bounds: { x0: number; x1: number; z0: number; z1: number };
  plots: PlotSite[];
}

/** Rows of plots up the field, each side of the road. */
const ROWS = [-42, -22, -2, 18, 38, 58];
const SIDE_X = 15;

const sitesFor = (prefix: string): PlotSite[] => {
  const out: PlotSite[] = [];
  let n = 0;
  for (const z of ROWS) {
    for (const side of [-1, 1] as const) {
      out.push({ id: `${prefix}_${String(++n).padStart(2, '0')}`, x: side * SIDE_X, z, face: side < 0 ? 1 : -1 });
    }
  }
  return out;
};

/**
 * A field laid out like the Ashfield (road up the middle from a gate, plots either side) but standing in a home
 * town's own zone, its gate at (gateX, gateZ) and the field running away from it along +z (dir 1) or -z (dir -1).
 * There is no road between zones: a home town's field is walked to out of a town gate.
 */
function fieldAt(f: { zone: string; name: string; nation: Element; prefix: string; gateX: number; gateZ: number; dir: 1 | -1 }): LandField {
  const x = (lx: number): number => f.gateX + f.dir * lx;
  const z = (lz: number): number => f.gateZ + f.dir * (lz + 72);
  const xs = [x(-34), x(34)], zs = [z(-72), z(70)];
  return {
    zone: f.zone, name: f.name, nation: f.nation, town: f.zone,
    road: { x: x(0), z: z(-60), reach: 4 },
    entry: { x: x(0), z: z(-60), facing: f.dir > 0 ? 0 : Math.PI },
    exit: { x: x(0), z: z(-66), reach: 4 },
    surveyor: { x: x(-8), z: z(-56), reach: 4 },
    bounds: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) },
    plots: sitesFor(f.prefix).map((p) => ({ id: p.id, x: x(p.x), z: z(p.z), face: (p.face * f.dir) as 1 | -1 })),
  };
}

/**
 * The fields by nation. IGNIS has the Ashfield outside Sindr's East Gate, a zone of its own reached by the field
 * road; Sindr's road post stands inside the East Gate on the north side of Cinder Row, clear of the coach. The other
 * nations' fields lie in their home town's land, out of a town gate: the Reedmere north of Varda, the Ochre Shelf
 * south of Halda, the High Leas north of Naust.
 */
export const LAND_FIELDS: Partial<Record<Element, LandField>> = {
  IGNIS: {
    zone: 'ashfield', name: 'The Ashfield', nation: 'IGNIS', town: 'sindr',
    road: { x: 212, z: -6.4, reach: 4 },
    entry: { x: 0, z: -60, facing: 0 },
    exit: { x: 0, z: -66, reach: 4 },
    surveyor: { x: -8, z: -56, reach: 4 },
    bounds: { x0: -34, x1: 34, z0: -72, z1: 70 },
    plots: sitesFor('ignis'),
  },
  AQUES: fieldAt({ zone: 'varda', name: 'The Reedmere', nation: 'AQUES', prefix: 'aques', gateX: 22, gateZ: -104, dir: -1 }),
  TERRA: fieldAt({ zone: 'halda', name: 'The Ochre Shelf', nation: 'TERRA', prefix: 'terra', gateX: 14, gateZ: 92, dir: 1 }),
  AURA: fieldAt({ zone: 'naust', name: 'The High Leas', nation: 'AURA', prefix: 'aura', gateX: 0, gateZ: -100, dir: -1 }),
};

/** Whether a field stands in its town's own zone (a home town's), not in a zone of its own. */
export const fieldInTown = (field: LandField): boolean => field.zone === field.town;

/** The zones that are fields and nothing else (a home town's field is in the town's zone). */
export const FIELD_ZONES: readonly string[] = Object.values(LAND_FIELDS).filter((f) => !fieldInTown(f!)).map((f) => f!.zone);

export function fieldOfZone(zone: string): LandField | null {
  return Object.values(LAND_FIELDS).find((f) => f!.zone === zone) ?? null;
}

/** A field with a room of its own, reached along a field road (the Ashfield), rather than one inside a home town's land. */
export function outlyingField(zone: string): LandField | null {
  const f = fieldOfZone(zone);
  return f && !fieldInTown(f) ? f : null;
}

export function fieldOfPlot(plotId: string): LandField | null {
  return Object.values(LAND_FIELDS).find((f) => f!.plots.some((p) => p.id === plotId)) ?? null;
}

export function plotSite(plotId: string): PlotSite | null {
  return fieldOfPlot(plotId)?.plots.find((p) => p.id === plotId) ?? null;
}

/** The plot whose ground (x, z) is on, or null. `slack` widens it, for a player standing at the gate. */
export function plotAt(zone: string, x: number, z: number, slack = 0): PlotSite | null {
  const field = fieldOfZone(zone);
  if (!field) return null;
  const half = PLOT_SIZE / 2 + slack;
  return field.plots.find((p) => Math.abs(x - p.x) <= half && Math.abs(z - p.z) <= half) ?? null;
}

export const nearSpot = (spot: { x: number; z: number; reach: number }, x: number, z: number, slack = 1.5): boolean =>
  Math.hypot(spot.x - x, spot.z - z) <= spot.reach + slack;

// --- Buying land ----------------------------------------------------------------------------------------------

export const LAND = {
  /** A plot's price at home before any is sold. */
  basePrice: 1200,
  /** Every plot sold in a field adds this share of the base price to the next. */
  scarcityStep: 0.5,
  /** An outsider pays this times the home price. */
  outsiderPremium: 1.5,
  /** A player (or a guild) may hold this many plots. */
  maxPerOwner: 1,
  /** CHROMA a plot pays the Lord each day, out of its purse. */
  landTax: 5,
  /** Days of unpaid tax before the plot goes back to the Lord. */
  forfeitDays: 7,
  /** The Lord's cut of a sale at a player's stall. */
  stallTax: 0.05,
} as const;

/** What a plot costs a buyer of `nation` in a field of `supply` plots where `sold` are already held. */
export function plotPrice(field: LandField, sold: number, buyerNation: Element | null, cfg = LAND): number {
  const scarcity = 1 + cfg.scarcityStep * (Math.max(0, Math.min(sold, field.plots.length)) / field.plots.length);
  const premium = buyerNation === field.nation ? 1 : cfg.outsiderPremium;
  return Math.round(cfg.basePrice * scarcity * premium);
}

/** The ledger account that holds a plot's purse. A guild's plot spends from the guild's purse instead. */
export const plotPurseAccount = (plotId: string): string => `plot_${plotId}`;
export const guildPurseAccount = (guildId: string): string => `guild_${guildId}`;

// --- Structures -----------------------------------------------------------------------------------------------

export type StructureKind = 'forge' | 'dojo' | 'stall' | 'mine' | 'walls';

export interface StructureSpec {
  kind: StructureKind;
  name: string;
  /** Footprint in cells, before turning. Walls take the border, not the grid. */
  w: number; d: number;
  /** CHROMA to raise it, paid to the Lord's builders. */
  cost: number;
  /** CHROMA a day to keep it standing. */
  upkeep: number;
  /** How many a plot can hold. */
  most: number;
  blurb: string;
}

export const STRUCTURES: Record<StructureKind, StructureSpec> = {
  forge: { kind: 'forge', name: 'Forge', w: 3, d: 3, cost: 400, upkeep: 8, most: 1,
    blurb: 'A Hush of the plot works it like the Great Forge, without the walk into town.' },
  dojo: { kind: 'dojo', name: 'Dojo', w: 4, d: 3, cost: 500, upkeep: 10, most: 1,
    blurb: 'Shapers train here once a day for a fight toward their next trial; the owner sets the fee.' },
  stall: { kind: 'stall', name: 'Market stall', w: 2, d: 2, cost: 200, upkeep: 4, most: 2,
    blurb: 'Sell from your own stock at your own price instead of to the merchants.' },
  mine: { kind: 'mine', name: 'Shard mine', w: 3, d: 3, cost: 700, upkeep: 12, most: 1,
    blurb: "Digs the nation's shards every day for the owner to collect." },
  walls: { kind: 'walls', name: 'Walls', w: 0, d: 0, cost: 300, upkeep: 5, most: 1,
    blurb: 'Keeps night thieves off the mine and halves the decay of everything inside.' },
};

export const isStructureKind = (v: unknown): v is StructureKind => typeof v === 'string' && Object.hasOwn(STRUCTURES, v);

export interface Structure {
  id: string;
  kind: StructureKind;
  /** Grid cell of the footprint's low corner, and whether it is turned a quarter. */
  i: number; j: number; turned: boolean;
  /** 0 to 100. Below 50 it is worn and works at half; at 0 it is a ruin and does nothing. */
  condition: number;
  /** A mine's shards waiting to be collected. */
  stock: number;
}

export const WORN_AT = 50;
/** Condition lost on a day whose upkeep went unpaid; walls halve it. */
export const DECAY_PER_DAY = 25;

export type StructureState = 'sound' | 'worn' | 'ruined';
export const structureState = (condition: number): StructureState =>
  condition <= 0 ? 'ruined' : condition < WORN_AT ? 'worn' : 'sound';

/** The cells a structure covers, as [i, j] pairs. */
export function footprint(kind: StructureKind, i: number, j: number, turned: boolean): Array<[number, number]> {
  const spec = STRUCTURES[kind];
  const w = turned ? spec.d : spec.w;
  const d = turned ? spec.w : spec.d;
  const out: Array<[number, number]> = [];
  for (let a = 0; a < w; a++) for (let b = 0; b < d; b++) out.push([i + a, j + b]);
  return out;
}

/** Why a structure can't go where it is asked, or null when it can. */
export function placementRefusal(
  existing: readonly Pick<Structure, 'kind' | 'i' | 'j' | 'turned'>[], kind: StructureKind, i: number, j: number, turned: boolean,
): string | null {
  const spec = STRUCTURES[kind];
  if (existing.filter((s) => s.kind === kind).length >= spec.most) {
    return spec.most === 1 ? `This plot already has a ${spec.name.toLowerCase()}` : `A plot holds at most ${spec.most} ${spec.name.toLowerCase()}s`;
  }
  if (kind === 'walls') return null;
  if (![i, j].every((n) => Number.isInteger(n))) return 'Pick a spot on the plot';
  const cells = footprint(kind, i, j, turned);
  if (cells.some(([a, b]) => a < 0 || b < 0 || a >= PLOT_GRID || b >= PLOT_GRID)) return 'That runs off the plot';
  const taken = new Set(existing.filter((s) => s.kind !== 'walls').flatMap((s) => footprint(s.kind, s.i, s.j, s.turned).map(([a, b]) => `${a},${b}`)));
  if (cells.some(([a, b]) => taken.has(`${a},${b}`))) return 'Something already stands there';
  return null;
}

/** The field-space centre of a structure on a plot, and its yaw (it faces the road). */
export function structurePlace(site: PlotSite, s: Pick<Structure, 'kind' | 'i' | 'j' | 'turned'>): { x: number; z: number; yaw: number; w: number; d: number } {
  const spec = STRUCTURES[s.kind];
  if (s.kind === 'walls') return { x: site.x, z: site.z, yaw: 0, w: PLOT_SIZE, d: PLOT_SIZE };
  const w = (s.turned ? spec.d : spec.w) * PLOT_CELL;
  const d = (s.turned ? spec.w : spec.d) * PLOT_CELL;
  const x0 = site.x - (PLOT_GRID * PLOT_CELL) / 2;
  const z0 = site.z - (PLOT_GRID * PLOT_CELL) / 2;
  return { x: x0 + s.i * PLOT_CELL + w / 2, z: z0 + s.j * PLOT_CELL + d / 2, yaw: site.face > 0 ? Math.PI / 2 : -Math.PI / 2, w, d };
}

/** What putting a structure right costs: a share of its price for every point it has lost. */
export const REPAIR_SHARE = 0.4;
export function repairCostOf(kind: StructureKind, condition: number): number {
  const missing = Math.max(0, 100 - condition);
  return missing <= 0 ? 0 : Math.max(1, Math.round(STRUCTURES[kind].cost * REPAIR_SHARE * (missing / 100)));
}

/** What a plot owes the Lord each day: its land tax and its buildings' upkeep. */
export function dailyBill(structures: readonly Pick<Structure, 'kind'>[], cfg = LAND): { tax: number; upkeep: number; total: number } {
  const upkeep = structures.reduce((sum, s) => sum + STRUCTURES[s.kind].upkeep, 0);
  return { tax: cfg.landTax, upkeep, total: cfg.landTax + upkeep };
}

// --- Mines --------------------------------------------------------------------------------------------------

export const MINE = {
  /** Shards dug in a day when sound; half when worn; none when ruined. */
  perDay: 4,
  /** Most shards the mine keeps before digging stops. */
  cap: 30,
  /** Unwalled, night thieves take this share of the stock. */
  theft: 1 / 3,
} as const;

export const shardOf = (nation: Element): string => `shard_${nation.toLowerCase()}`;

export function mineYield(condition: number, cfg = MINE): number {
  const state = structureState(condition);
  return state === 'ruined' ? 0 : state === 'worn' ? Math.floor(cfg.perDay / 2) : cfg.perDay;
}

// --- A day on the plot ------------------------------------------------------------------------------------------

export interface PlotDayIn {
  /** CHROMA in the plot's purse at dawn. */
  purse: number;
  /** Days the land tax has already gone unpaid in a row. */
  unpaidDays: number;
  structures: readonly Structure[];
}

export interface PlotDayOut {
  /** CHROMA paid out of the purse to the Lord. */
  paid: number;
  taxPaid: boolean;
  unpaidDays: number;
  /** True when the plot goes back to the Lord today. */
  forfeit: boolean;
  structures: Structure[];
  /** Mine shards dug and taken by thieves, for the owner's news. */
  dug: number;
  stolen: number;
  /** Structures whose upkeep wasn't met, by id. */
  decayed: string[];
}

/**
 * One day on a plot, in order: the land tax first, then each building's upkeep in the order they were raised
 * (the purse runs dry on the newest), then decay for any unpaid, then the mine digs and, without walls, the
 * night thieves come. A ruin costs no upkeep: there is nothing left to keep.
 */
export function plotDay(input: PlotDayIn, cfg = LAND, mine = MINE): PlotDayOut {
  let purse = Math.max(0, input.purse);
  let paid = 0;
  const taxPaid = purse >= cfg.landTax;
  if (taxPaid) { purse -= cfg.landTax; paid += cfg.landTax; }
  const unpaidDays = taxPaid ? 0 : input.unpaidDays + 1;
  if (unpaidDays >= cfg.forfeitDays) {
    return { paid, taxPaid, unpaidDays, forfeit: true, structures: [], dug: 0, stolen: 0, decayed: [] };
  }
  const walled = input.structures.some((s) => s.kind === 'walls' && s.condition > 0);
  const decayed: string[] = [];
  let dug = 0;
  let stolen = 0;
  const structures = input.structures.map((s) => {
    const next = { ...s };
    if (next.condition > 0) {
      const upkeep = STRUCTURES[s.kind].upkeep;
      if (purse >= upkeep) { purse -= upkeep; paid += upkeep; } else {
        const loss = walled && s.kind !== 'walls' ? Math.ceil(DECAY_PER_DAY / 2) : DECAY_PER_DAY;
        next.condition = Math.max(0, next.condition - loss);
        decayed.push(s.id);
      }
    }
    if (next.kind === 'mine') {
      const add = Math.min(mineYield(next.condition, mine), Math.max(0, mine.cap - next.stock));
      next.stock += add;
      dug += add;
      if (!walled && next.stock > 0) {
        const take = Math.floor(next.stock * mine.theft);
        next.stock -= take;
        stolen += take;
      }
    }
    return next;
  });
  return { paid, taxPaid, unpaidDays, forfeit: false, structures, dug, stolen, decayed };
}

// --- The dojo and the stall ------------------------------------------------------------------------------------------

export const DOJO = {
  /** The owner's fee for a session when they set none, and the most they may ask. */
  defaultFee: 10,
  maxFee: 60,
  /** A Shaper may train at a dojo once in this many hours. */
  everyHours: 24,
} as const;

export const STALL = {
  /** Listings a stall can hold, and the dearest price a player may set. */
  maxListings: 6,
  maxPrice: 50_000,
} as const;

/** Who works a plot's buildings as their own: the owner, or every member of the guild that holds it. */
export function worksPlot(plot: { owner: string | null; guild: string | null }, accountId: string, guildOf: string | null): boolean {
  if (plot.guild) return guildOf === plot.guild;
  return plot.owner === accountId;
}

// --- Guilds lite ------------------------------------------------------------------------------------------------------

export const GUILD = {
  /** CHROMA to found a guild, paid to the Lord's registry. */
  foundingFee: 100,
  maxMembers: 8,
  nameMin: 3,
  nameMax: 24,
} as const;

/** A guild's name, trimmed and checked, or the reason it won't do. */
export function guildName(raw: unknown, cfg = GUILD): { ok: true; name: string } | { ok: false; error: string } {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  if (name.length < cfg.nameMin || name.length > cfg.nameMax) return { ok: false, error: `A guild's name is ${cfg.nameMin} to ${cfg.nameMax} letters` };
  if (!/^[\p{L}\p{N}' -]+$/u.test(name)) return { ok: false, error: 'Letters, numbers, spaces and apostrophes only' };
  return { ok: true, name };
}

