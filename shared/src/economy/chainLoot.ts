import type { ArmourCatalogue } from './armour.js';
import { DROPS_CONFIG } from './constants.js';
import { calculateVillainDrop } from './loot.js';
import { COLOURS } from './worldLoot.js';
import { TREASURE } from '../world/treasure.js';

/**
 * The game's drop odds as on-chain loot tables. A table pays a fixed coin amount and, per group, at
 * most one item: the option whose [from, to) slice of a 0-1023 roll the chest's roll lands in. These
 * are the same odds the server rolls for players off chain.
 */
export const LOOT_ROLL_RANGE = 1024;

export interface ChainLootOption { item: string; from: number; to: number; count: number }
export interface ChainLootTable { key: string; coin: number; groups: ChainLootOption[][] }

/** The villain kinds the drop rules name; any other kind drops as 'other'. */
export const VILLAIN_LOOT_KINDS = ['boss', 'soldier', 'robber', 'miscreant', 'monster', 'other'] as const;

const slice = (chance: number): number => Math.max(0, Math.min(LOOT_ROLL_RANGE, Math.round(chance * LOOT_ROLL_RANGE)));
const shardOf = (colour: string): string => `shard_${colour.toLowerCase()}`;

/** The table a fallen enemy's chest rolls from. */
export function lootTableKey(source: 'monster' | 'villain', kind: string, nation: string, zoneKind = 'nation'): string {
  if (source === 'monster') {
    return zoneKind.toLowerCase() === 'chromara' || nation.toLowerCase() === 'chromara' ? 'monster.chromara' : `monster.${nation.toUpperCase()}`;
  }
  const k = (VILLAIN_LOOT_KINDS as readonly string[]).includes(kind) ? kind : 'other';
  return `villain.${k}.${nation.toUpperCase()}`;
}

export function chainLootTables(armour: ArmourCatalogue): ChainLootTable[] {
  const tables: ChainLootTable[] = [];
  for (const nation of COLOURS) {
    tables.push({ key: `monster.${nation}`, coin: 0, groups: [[{ item: shardOf(nation), from: 0, to: slice(DROPS_CONFIG.monsterNationDropChance), count: 1 }]] });
    // A foe carries at most one armour piece, of its own nation, tried in id order.
    const pieces = Object.values(armour.pieces)
      .filter((p) => p.nation === nation && p.dropChance > 0)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const armourGroup: ChainLootOption[] = [];
    let at = 0;
    for (const p of pieces) {
      const to = Math.min(LOOT_ROLL_RANGE, at + slice(p.dropChance));
      if (to > at) armourGroup.push({ item: p.id, from: at, to, count: 1 });
      at = to;
    }
    for (const kind of VILLAIN_LOOT_KINDS) {
      const odds = calculateVillainDrop(kind === 'other' ? '' : kind);
      const groups: ChainLootOption[][] = [];
      if (odds.shardChance > 0) groups.push([{ item: shardOf(nation), from: 0, to: slice(odds.shardChance), count: 1 }]);
      if (armourGroup.length) groups.push(armourGroup);
      tables.push({ key: `villain.${kind}.${nation}`, coin: odds.chroma, groups });
    }
  }
  // A buried cache: its coin, a shard of any colour three times in four, and IGNIS armour at twice a foe's odds.
  const quarter = LOOT_ROLL_RANGE / 4 * 0.75;
  const ignisArmour = Object.values(armour.pieces)
    .filter((p) => p.nation === 'IGNIS' && p.dropChance > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cacheArmour: ChainLootOption[] = [];
  let cat = 0;
  for (const p of ignisArmour) {
    const to = Math.min(LOOT_ROLL_RANGE, cat + slice(p.dropChance * 2));
    if (to > cat) cacheArmour.push({ item: p.id, from: cat, to, count: 1 });
    cat = to;
  }
  tables.push({
    key: TREASURE.lootTable,
    coin: TREASURE.coin,
    groups: [COLOURS.map((c, i) => ({ item: shardOf(c), from: Math.round(i * quarter), to: Math.round((i + 1) * quarter), count: 1 })), ...(cacheArmour.length ? [cacheArmour] : [])],
  });
  const each = slice(DROPS_CONFIG.monsterChromaraDropChance / COLOURS.length);
  tables.push({ key: 'monster.chromara', coin: 0, groups: [COLOURS.map((c, i) => ({ item: shardOf(c), from: i * each, to: (i + 1) * each, count: 1 }))] });
  return tables;
}

/** A table rolled off chain, with the same odds the contract uses: its coin and at most one item per group. */
export function rollLootTable(table: ChainLootTable, rng: () => number = Math.random): { coin: number; items: Record<string, number> } {
  const items: Record<string, number> = {};
  for (const group of table.groups) {
    const roll = Math.floor(rng() * LOOT_ROLL_RANGE);
    const hit = group.find((o) => roll >= o.from && roll < o.to);
    if (hit) items[hit.item] = (items[hit.item] ?? 0) + hit.count;
  }
  return { coin: table.coin, items };
}
