import type { TimedRobberEvent } from '../../../shared/src/fight-sim/robber.js';

/** A clip to start: once, at `speed`, faded in over `fade` seconds, from `from` seconds into the clip. */
export interface ClipOrder {
  clip: string;
  speed: number;
  fade: number;
  from: number;
}

/** How hot the warning glow runs: people give a faint warning, a cast gathering fire glows hotter (as offline). */
const SWING_WARMTH = 0.22;
const CAST_WARMTH = 0.7;
/** A blow's answer with no known length holds this long. */
const UNKNOWN_REACTION = 0.4;
const SWING_FADE = 0.08;

/**
 * What the server's fight told one person to do, turned into clips for its puppet: each swing, fake, cast, blow,
 * stagger, get-up and death starts the clip the server runs, at the server's speed, from the moment it happened on the
 * server's clock, and holds it for as long as the server does. The swing's warning glow runs exactly as long as the
 * server's `glowUntil`, so the glow ends when a guard raised still parries.
 *
 * An event is shown as soon as this browser's guess of the server clock passes it (normally on arrival), not on the
 * smoothed position's later clock: a swing seen on arrival lands, in the picture, when the server's word that it hurt
 * arrives, which is what the player feels.
 */
export class FightPlayback {
  private readonly queue: TimedRobberEvent[] = [];
  /** A clip the fight is playing, held until this server time (Infinity: until a later event frees it). */
  private heldUntil = -Infinity;
  private glowUntil = -Infinity;
  private warmth = 0;
  /** Down for good until revived. */
  dead = false;

  add(timed: TimedRobberEvent): void {
    this.queue.push(timed);
  }

  /**
   * The clips due by server time `now`, in order. `seconds` gives a clip's length at speed 1 (0 if missing).
   * A clip shown late (the message came after the moment) starts as far in as the server has run it.
   */
  due(now: number, seconds: (clip: string) => number): ClipOrder[] {
    const orders: ClipOrder[] = [];
    while (this.queue.length && this.queue[0]!.t <= now) {
      const { t, ev } = this.queue.shift()!;
      const late = Math.max(0, now - t);
      const start = (clip: string, speed: number, fade: number): void => {
        const length = seconds(clip);
        const from = late * speed;
        orders.push({ clip, speed, fade, from: length > 0 ? Math.min(from, Math.max(0, length - 0.01)) : 0 });
      };
      switch (ev.type) {
        case 'swing':
          start(ev.clip, ev.speed, SWING_FADE);
          this.heldUntil = t + ev.length;
          this.glowUntil = t + ev.glowUntil;
          this.warmth = SWING_WARMTH;
          break;
        case 'feint':
          start(ev.clip, ev.speed, SWING_FADE);
          this.heldUntil = t + ev.length;
          this.glowUntil = -Infinity;
          break;
        case 'cast':
          start(ev.clip, ev.speed, SWING_FADE);
          this.heldUntil = t + ev.length;
          this.glowUntil = t + ev.landsAt;
          this.warmth = CAST_WARMTH;
          break;
        case 'blow': {
          this.glowUntil = -Infinity;
          // A blow that kills is drawn by the death that follows it.
          if (ev.fatal) break;
          start(ev.clip, ev.speed, ev.fade);
          const length = seconds(ev.clip);
          // Knocked down or thrown, it stays down until the server stands it up.
          this.heldUntil = ev.knockdown || ev.launch ? Infinity : t + (length > 0 ? length / ev.speed : UNKNOWN_REACTION);
          break;
        }
        case 'stagger':
        case 'getup':
          start(ev.clip, ev.speed, 0.12);
          this.heldUntil = t + ev.length;
          this.glowUntil = -Infinity;
          break;
        case 'death':
          start(ev.clip, ev.speed, 0.12);
          this.heldUntil = Infinity;
          this.glowUntil = -Infinity;
          this.dead = true;
          break;
        case 'revive':
          this.heldUntil = -Infinity;
          this.dead = false;
          break;
        default:
          // A blocked swing, a hit on a player: nothing of the robber's own body changes.
          break;
      }
    }
    return orders;
  }

  /** True while a clip the fight started still runs, so walking and standing clips wait. */
  holding(now: number): boolean {
    return now < this.heldUntil;
  }

  /** The warning glow's strength at server time `now`: 0 when none shows. */
  glow(now: number): number {
    return now < this.glowUntil ? this.warmth : 0;
  }
}
