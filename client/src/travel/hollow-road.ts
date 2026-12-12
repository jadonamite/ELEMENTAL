import { Vector3 } from 'three';
import { HOLLOW, HOLLOW_GATE, riseWindow } from '../../../shared/src/economy/world-boss.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { CoachChannel } from './coach.js';

/** Which end of the road the page is at. */
export type RoadEnd = 'chromara' | 'hollow';

export interface HollowRoadHost {
  end: RoadEnd;
  position(): { x: number; z: number };
  notice(message: string): void;
  /** False while the player cannot be offered the road (fallen, mid-fight, in a menu). */
  free(): boolean;
  /** Takes the road: the page reloads at the other end. */
  go(url: string): void;
  href(): string;
  /** Chromara's portcullis on the road gate, when the page is in Chromara. */
  gate?: { setOpen(open: boolean): void } | undefined;
  /** The clock the rising is read by; the page's own clock by default. */
  now?: (() => number) | undefined;
}

/**
 * The page address at the other end of the road: the Hollow is ?zone=hollow; Chromara is ?zone=chromara, standing
 * inside the road gate (`arrive=hollow`) rather than at the coach.
 */
export function hollowUrl(to: RoadEnd, href: string, offline: boolean): string {
  const url = new URL(href);
  url.searchParams.set('zone', to);
  if (to === 'chromara') url.searchParams.set('arrive', 'hollow');
  else url.searchParams.delete('arrive');
  url.searchParams.delete('view');
  if (offline) url.searchParams.set('skipIntro', '');
  return url.toString();
}

/** A time of day in the player's own clock, the way the gate's notice reads it. */
export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * The road between Chromara's south gate and the Hollow. In Chromara the portcullis is up while the Unnamed is up
 * (twice a day, at hours everyone knows), and standing at the gate the context key offers the way down; when it is
 * shut, the key says when it next opens. In the Hollow the same key at the top of the causeway climbs back up.
 * Online the room checks the gate and says `hollow_depart`, and the page reloads at the other end; a refusal comes
 * back as `hollow_refused`. Offline the page simply walks there.
 */
export class HollowRoad {
  private channel: CoachChannel | null = null;
  private waiting = false;
  private open: boolean | null = null;

  constructor(private readonly host: HollowRoadHost) {}

  private now(): number { return this.host.now?.() ?? Date.now(); }

  goOnline(channel: CoachChannel): void {
    this.channel = channel;
    channel.on('hollow_refused', (raw) => {
      const m = raw as { error?: string };
      this.waiting = false;
      this.host.notice(m.error ?? 'The Sentries turned you back');
    });
    channel.on('hollow_depart', (raw) => {
      const m = raw as { zone?: string };
      const to: RoadEnd = m.zone === 'hollow' ? 'hollow' : 'chromara';
      this.host.go(hollowUrl(to, this.host.href(), false));
    });
  }

  /** Raises or lowers Chromara's portcullis with the rising. */
  update(): void {
    if (this.host.end !== 'chromara' || !this.host.gate) return;
    const risen = riseWindow(this.now()).risen;
    if (risen === this.open) return;
    this.open = risen;
    this.host.gate.setOpen(risen);
    // Heard across the south avenue as it happens; not on arrival.
    if (this.announced) this.host.notice(risen ? 'The road gate is opening: the Unnamed stirs in the Hollow.' : 'The road gate comes down. The Hollow is quiet.');
    this.announced = true;
  }

  private announced = false;

  contextOffer(): ContextOffer | null {
    if (this.waiting || !this.host.free()) return null;
    const at = this.host.position();
    if (this.host.end === 'chromara') {
      if (Math.hypot(at.x - HOLLOW_GATE.x, at.z - HOLLOW_GATE.z) > HOLLOW_GATE.reach) return null;
      const w = riseWindow(this.now());
      const where = new Vector3(HOLLOW_GATE.x, 3, HOLLOW_GATE.z + 6);
      if (!w.risen) {
        return { verb: `The road gate is shut until ${clockTime(w.opensAt)}`, at: where,
          act: () => this.host.notice(`Nothing stirs in the Hollow now. The Unnamed rises at ${clockTime(w.opensAt)}.`) };
      }
      return { verb: 'Go down to the Hollow', at: where, act: () => this.take('hollow') };
    }
    if (Math.hypot(at.x - HOLLOW.exit.x, at.z - HOLLOW.exit.z) > HOLLOW.exit.reach) return null;
    return { verb: 'Climb back up to Chromara', at: new Vector3(HOLLOW.exit.x, 2.6, HOLLOW.exit.z - 2), act: () => this.take('chromara') };
  }

  private take(to: RoadEnd): void {
    if (this.waiting) return;
    this.waiting = true;
    if (this.channel) {
      this.channel.send(to === 'hollow' ? 'hollow_enter' : 'hollow_leave', {});
      setTimeout(() => { this.waiting = false; }, 6000);
      return;
    }
    this.host.notice(to === 'hollow' ? 'You go down the road into the Hollow.' : 'You climb back up to Chromara.');
    this.host.go(hollowUrl(to, this.host.href(), true));
  }
}
