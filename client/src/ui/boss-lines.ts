import { BOSS_TITLE, RIVAL_GUILD } from '../../../shared/src/economy/world-boss.js';
import type { Element } from '../../../shared/src/index.js';
import type { HazardView } from '../world/hollow-fx.js';

/** What the room says of the world boss to one fighter, about twice a second. */
export interface BossView {
  hp: number;
  max: number;
  generation: number;
  element: Element;
  counter: Element;
  awake: boolean;
  risen: boolean;
  opensAt: number;
  closesAt: number;
  shift: { at: number; element: Element };
  /** Fighters in every copy of the Hollow across the world, and in this one. */
  fighters: number;
  copies: number;
  here: number;
  /** This fighter's damage to the bar since it last fell. */
  mine: number;
  hazard: HazardView;
  move: 'slam' | 'sweep' | null;
  rivals: Array<{ id: string; name: string; element: Element; stance: 'front' | 'support' | 'push' }>;
  /** Seconds until the Hollow takes everyone back up, once it has sunk; null while it stands. */
  closing: number | null;
}

/** The boss_fell message: the bar emptied, in this copy or another. */
export interface BossFell {
  generation: number;
  purse: number;
  rival: boolean;
  you: boolean;
  guild: string;
  reward: number;
  damage: number;
  /** The guild of whoever took the last blow, which takes the last-blow share into its purse; null when none. */
  blowGuild?: string | null;
}

export const ELEMENT_NAME: Record<Element, string> = { IGNIS: 'Ignis', AQUES: 'Aques', TERRA: 'Terra', AURA: 'Aura' };

/** The warning line for the hazard coming or under way, in plain words. */
export function hazardLine(h: HazardView | null): string {
  if (!h || h.phase === 'calm') return '';
  const warn = h.phase === 'warn';
  switch (h.kind) {
    case 'burning': return warn ? 'The ground is catching: step off the marks' : 'The ground burns';
    case 'flood': return warn ? 'The water is rising' : 'The Hollow is flooded: only the Aques move freely';
    case 'stone': return warn ? 'Stone is breaking the floor: step off the cracks' : 'Pillars stand: get behind one';
    case 'gale': return warn ? 'The wind is gathering round it' : 'The gale throws everyone back';
  }
}

/** The line about the rival guild, the Ashen Hand. */
export function rivalLine(rivals: BossView['rivals']): string {
  if (rivals.length === 0) return '';
  if (rivals.some((r) => r.stance === 'push')) return `${RIVAL_GUILD.name} are pressing for the last blow`;
  const front = rivals.filter((r) => r.stance === 'front').map((r) => r.name.split(' ')[0]);
  return front.length ? `${RIVAL_GUILD.name} fight here. ${front.join(' and ')} leads` : `${RIVAL_GUILD.name} fight here`;
}

/** What the fall means for this fighter, in one notice. */
export function fellLine(f: BossFell): string {
  const guild = !f.rival && f.blowGuild ? f.blowGuild : null;
  const who = f.you
    ? (guild ? `Your blow brought it down, and the last-blow share goes to ${guild}'s purse` : 'Your blow brought it down')
    : f.rival ? `${f.guild} took the last blow` : guild ? `A fighter of ${guild} took the last blow` : 'Another fighter took the last blow';
  const paid = f.reward > 0 ? ` The Lord's treasury paid you ${f.reward.toLocaleString()} CHROMA for ${Math.round(f.damage).toLocaleString()} damage.` : '';
  return `${BOSS_TITLE} has fallen. ${who}.${paid} It will return stronger.`;
}

