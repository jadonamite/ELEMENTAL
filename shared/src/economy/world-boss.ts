/**
 * The world boss: the thing the old names were banished to contain. It has no name; the Lord banned that too.
 *
 * One shared health bar for the whole world. It rises in the Hollow outside Chromara's south gate at set hours,
 * shifts element every few days, pays out of the Lord's treasury by damage done with a large bonus for the final
 * blow, and returns stronger after it falls. These are the rules every side agrees on; the server keeps the bar.
 */
import type { Element } from '../combat/types.js';
import { chromaraAnchor } from '../world/chromara/chromara.js';

export const BOSS_TITLE = 'The Unnamed';
export const BOSS_ZONE = 'hollow';

// --- Element phases ---

/** The order it shifts through. Each phase gives a different nation the edge. */
export const BOSS_ELEMENTS: readonly Element[] = ['IGNIS', 'AQUES', 'TERRA', 'AURA'];
export const PHASE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The season's first phase starts here. */
export const BOSS_EPOCH = Date.UTC(2026, 11, 1);

/** Who has the edge over whom: AQUES quenches IGNIS, IGNIS scorches AURA, AURA wears TERRA, TERRA dams AQUES. */
export const EDGE_OVER: Readonly<Record<Element, Element>> = { AQUES: 'IGNIS', IGNIS: 'AURA', AURA: 'TERRA', TERRA: 'AQUES' };

/** The element with the edge over `e`. */
export function counterOf(e: Element): Element {
  return (Object.keys(EDGE_OVER) as Element[]).find((k) => EDGE_OVER[k] === e)!;
}

export function phaseIndex(now: number): number {
  return Math.floor((now - BOSS_EPOCH) / (PHASE_DAYS * DAY_MS));
}

/** Its element at `now`. */
export function bossElement(now: number): Element {
  const i = phaseIndex(now);
  return BOSS_ELEMENTS[((i % BOSS_ELEMENTS.length) + BOSS_ELEMENTS.length) % BOSS_ELEMENTS.length]!;
}

/** When it next shifts, and to what. */
export function nextShift(now: number): { at: number; element: Element } {
  const at = BOSS_EPOCH + (phaseIndex(now) + 1) * PHASE_DAYS * DAY_MS;
  return { at, element: bossElement(at) };
}

// --- When it rises ---

/**
 * It rises twice a day, at these UTC hours, for these many hours: 07:00 to 09:00 and 19:00 to 22:00 in Lagos.
 * Everyone turns up at once because everyone knows the hour.
 */
export const RISINGS: readonly { hour: number; hours: number }[] = [{ hour: 6, hours: 2 }, { hour: 18, hours: 3 }];

export interface RiseWindow { risen: boolean; opensAt: number; closesAt: number }

/** Whether it is up at `now`; when the current rising closes, or when the next one opens. */
export function riseWindow(now: number): RiseWindow {
  const day = Math.floor(now / DAY_MS) * DAY_MS;
  let next: { opensAt: number; closesAt: number } | null = null;
  for (const d of [day - DAY_MS, day, day + DAY_MS]) {
    for (const r of RISINGS) {
      const opensAt = d + r.hour * 3600_000;
      const closesAt = opensAt + r.hours * 3600_000;
      if (now >= opensAt && now < closesAt) return { risen: true, opensAt, closesAt };
      if (opensAt > now && (!next || opensAt < next.opensAt)) next = { opensAt, closesAt };
    }
  }
  return { risen: false, ...next! };
}

// --- How strong it is ---

export const BASE_HEALTH = 120_000;
/** Each time it falls it returns this much stronger, in health and in the weight of its blows. */
export const RETURN_GROWTH = 1.3;
export const BLOW_GROWTH = 1.12;

export const bossMaxHealth = (generation: number): number => Math.round(BASE_HEALTH * RETURN_GROWTH ** Math.max(0, generation));
export const bossBlowScale = (generation: number): number => BLOW_GROWTH ** Math.max(0, generation);

/** A bend of the counter element bites deeper; its own element barely marks it. Weapons, relics and hands are even. */
export const EDGE_BONUS = 1.5;
export const SAME_PENALTY = 0.5;

export function elementScale(attack: Element | null, boss: Element): number {
  if (!attack) return 1;
  if (attack === counterOf(boss)) return EDGE_BONUS;
  if (attack === boss) return SAME_PENALTY;
  return 1;
}

// --- Its attacks ---

export type BossMove = 'slam' | 'sweep' | 'hazard';

export interface BossMoveTune {
  /** Seconds of warning, then the blow. */
  windup: number;
  /** Metres from the boss the blow reaches (slam: all round; sweep: in front). */
  reach: number;
  damage: number;
  cooldown: number;
}

export const BOSS_MOVES: Readonly<Record<'slam' | 'sweep', BossMoveTune>> = {
  slam: { windup: 1.5, reach: 8, damage: 34, cooldown: 2.5 },
  sweep: { windup: 1.1, reach: 13, damage: 24, cooldown: 2 },
};
/** Half the angle the sweep covers in front of it. */
export const SWEEP_HALF_ANGLE = 1.0;
/** The body a blade meets: it is huge, so its legs are always in reach of someone. */
export const BOSS_RADIUS = 3.2;

/**
 * Each phase fights differently. Fire spreads burning ground; water floods the floor and slows all but the AQUES;
 * earth raises stone; wind throws fighters toward the ledges.
 */
/** How tall a stone pillar of the earth phase stands once risen, metres: solid cover in the browser and on the server. */
export const PILLAR_HEIGHT = 5.2;

export interface PhaseHazard { kind: 'burning' | 'flood' | 'stone' | 'gale'; every: number; warn: number; radius: number; damage: number; lasts: number }

export const PHASE_HAZARDS: Readonly<Record<Element, PhaseHazard>> = {
  IGNIS: { kind: 'burning', every: 7, warn: 1.6, radius: 3.2, damage: 7, lasts: 6 },
  AQUES: { kind: 'flood', every: 18, warn: 3, radius: 0, damage: 0, lasts: 9 },
  TERRA: { kind: 'stone', every: 10, warn: 1.4, radius: 2.2, damage: 26, lasts: 12 },
  AURA: { kind: 'gale', every: 9, warn: 1.8, radius: 0, damage: 0, lasts: 1.2 },
};
/** In flood, every body but the AQUES wades at this speed; the AQUES strike harder. */
export const FLOOD_SLOW = 0.7;
export const FLOOD_AQUES_BONUS = 1.15;
/** A gust throws everyone this far, away from the boss. */
export const GALE_THROW = 7;

// --- The Hollow ---

/** The Hollow's own metres: the boss stands at the centre of a sunken floor ringed by ledges. */
export const HOLLOW = {
  boss: { x: 0, z: 0 },
  /** The floor's edge; beyond it the ledges fall away to the pit. */
  floor: 34,
  /** Where a fighter steps in from Chromara, and where a fighter knocked out stands again. */
  entry: { x: 0, z: -44, facing: 0 },
  /** Walk back up the causeway to here and the road returns you to Chromara. */
  exit: { x: 0, z: -52, reach: 4 },
  /** Fighters in one copy of the arena. */
  copySize: 20,
  /** Seconds a fighter knocked out waits before stepping back in. They lose nothing. */
  knockedOut: 15,
} as const;

const gate = chromaraAnchor('boss_gate');
/** Chromara's road gate to the Hollow, in the city's metres: stand here to go down; come back up to stand inside it. */
export const HOLLOW_GATE = { x: gate.x, z: gate.z, reach: gate.reach ?? 6, inside: { x: gate.x, z: gate.z - 7, facing: Math.PI } } as const;

/** Whether a point is over the pit: off the floor and off the causeway. */
export function overThePit(x: number, z: number): boolean {
  if (Math.hypot(x, z) <= HOLLOW.floor) return false;
  return !(Math.abs(x) <= 5 && z < 0 && z >= HOLLOW.exit.z - 6);
}

// --- What it pays ---

/** The treasury puts up this share of what it holds when it falls, up to the cap, and never less than the floor. */
export const REWARD_SHARE = 0.2;
export const REWARD_CAP = 6000;
export const REWARD_FLOOR = 200;
/** Of the purse, this share goes to whoever lands the final blow; the rest is split by damage done. */
export const FINAL_BLOW_SHARE = 0.25;

export function rewardPurse(treasury: number): number {
  return Math.max(0, Math.min(treasury, Math.max(REWARD_FLOOR, Math.min(REWARD_CAP, Math.floor(treasury * REWARD_SHARE)))));
}

export interface BossPayout { account: string; amount: number; damage: number; finalBlow: boolean }

/**
 * How a purse splits: the final blow's bonus, then everyone (the final blow too) by their share of the damage,
 * rounded down. Whatever rounding leaves stays in the treasury. Biggest share first.
 */
export function splitPurse(purse: number, damageBy: ReadonlyMap<string, number>, finalBlow: string | null): BossPayout[] {
  const total = [...damageBy.values()].reduce((a, b) => a + Math.max(0, b), 0);
  if (purse <= 0 || total <= 0) return [];
  const bonus = finalBlow && damageBy.has(finalBlow) ? Math.floor(purse * FINAL_BLOW_SHARE) : 0;
  const shared = purse - bonus;
  const out: BossPayout[] = [];
  for (const [account, damage] of damageBy) {
    if (damage <= 0) continue;
    const amount = Math.floor((shared * damage) / total) + (account === finalBlow ? bonus : 0);
    if (amount > 0) out.push({ account, amount, damage, finalBlow: account === finalBlow });
  }
  return out.sort((a, b) => b.amount - a.amount || b.damage - a.damage);
}

// --- While it sleeps ---

/** While it sleeps, the element it will wake in leaks into the world: its monsters hit harder and its shard costs more. */
export const SURGE_MONSTER = 1.2;
export const SURGE_SHARD_PRICE = 1.25;

/** The element leaking into the world at `now`, or null while it is up and fighting. */
export function surgingElement(now: number): Element | null {
  const w = riseWindow(now);
  return w.risen ? null : bossElement(w.opensAt);
}

// --- The rival guild ---

export interface RivalMember { id: string; name: string; element: Element; kind: 'bender' }

/** A clan of AI players, one of each nation, who race the world for the final blow. Their purse is on the ledger. */
export const RIVAL_GUILD = {
  name: 'The Ashen Hand',
  members: [
    { id: 'rival_ignis', name: 'Vesk of the Ashen Hand', element: 'IGNIS', kind: 'bender' },
    { id: 'rival_aques', name: 'Maro of the Ashen Hand', element: 'AQUES', kind: 'bender' },
    { id: 'rival_terra', name: 'Hadrun of the Ashen Hand', element: 'TERRA', kind: 'bender' },
    { id: 'rival_aura', name: 'Sel of the Ashen Hand', element: 'AURA', kind: 'bender' },
  ] as readonly RivalMember[],
  /** Damage a member deals per blow before element, and seconds between blows: a few players together out-hit them. */
  blow: 30,
  every: 3,
  /** Below this share of health they stop holding back and race for the final blow. */
  pushAt: 0.1,
  pushRate: 2.2,
} as const;

export type RivalStance = 'front' | 'support' | 'push';

/**
 * The guild's choices, made by rule: the member whose element has the edge leads, the one that shares the boss's
 * element hangs back, and everyone pushes when the bar is low and they are ahead of the field.
 */
export function rivalStances(boss: Element, healthShare: number): Record<string, RivalStance> {
  const out: Record<string, RivalStance> = {};
  for (const m of RIVAL_GUILD.members) {
    out[m.id] = healthShare <= RIVAL_GUILD.pushAt ? 'push' : m.element === counterOf(boss) ? 'front' : 'support';
  }
  return out;
}
