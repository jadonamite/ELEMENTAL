import { Vector3 } from 'three';
import { atCoach, COACH_FARE, COACH_STOPS, otherTown, type CoachTown } from '../../../shared/src/net/coach.js';
import type { ContextOffer } from '../ui/context-action.js';

/** The room messages the coach uses. */
export interface CoachChannel {
  on(type: string, h: (m: unknown) => void): void;
  send(type: string, m: unknown): void;
}

export interface CoachRideHost {
  /** The town the page is in. */
  town: CoachTown;
  position(): { x: number; z: number };
  notice(message: string): void;
  /** False while the player cannot be offered a ride at all (in a menu, fallen, mid-fight). */
  free(): boolean;
  /** Leaves for the other town: the page reloads into it. */
  go(url: string): void;
  /** The page's address, for the ride's destination. */
  href(): string;
}

/** The page address for a rider arriving in `to`: Chromara is ?zone=chromara, Sindr is the town without it. */
export function coachUrl(to: CoachTown, href: string, offline: boolean): string {
  const url = new URL(href);
  if (to === 'chromara') url.searchParams.set('zone', 'chromara');
  else url.searchParams.delete('zone');
  // Set down at the coach's stop rather than the town's usual arrival.
  url.searchParams.set('arrive', 'coach');
  // Offline nothing on the server remembers the opening, so the ride does not show it again.
  if (offline) url.searchParams.set('skipIntro', '');
  return url.toString();
}

/**
 * The Lord's coach between Sindr's East Gate and Chromara's coach yard. Standing at the stop, the context key
 * offers the ride. Online the room takes the fare and moves the player's home to the other town, then says
 * `coach_depart` and the page reloads there; a refusal comes back as `coach` with the reason. Offline the ride is
 * free and the page simply reloads in the other town.
 */
export class CoachRide {
  private channel: CoachChannel | null = null;
  private waiting = false;

  constructor(private readonly host: CoachRideHost) {}

  get stop() { return COACH_STOPS[this.host.town]; }

  /** The room is joined: rides go through it from now on. */
  goOnline(channel: CoachChannel): void {
    this.channel = channel;
    channel.on('coach', (raw) => {
      const m = raw as { ok?: boolean; error?: string; fare?: number; to?: CoachTown };
      if (m.ok === false) {
        this.waiting = false;
        this.host.notice(m.error ?? 'The coachman turned you away');
      } else if (m.ok && m.to) {
        this.host.notice(`Paid the coachman ${m.fare ?? COACH_FARE} CHROMA. The coach leaves for ${m.to === 'chromara' ? 'Chromara' : 'Sindr'}.`);
      }
    });
    channel.on('coach_depart', (raw) => {
      const m = raw as { to?: CoachTown };
      const to = m.to ?? otherTown(this.host.town);
      this.host.go(coachUrl(to, this.host.href(), false));
    });
  }

  contextOffer(): ContextOffer | null {
    if (this.waiting || !this.host.free()) return null;
    const at = this.host.position();
    if (!atCoach(this.host.town, at.x, at.z)) return null;
    const to = otherTown(this.host.town);
    const fare = this.channel ? ` (${COACH_FARE} CHROMA)` : '';
    return {
      verb: `Ride the coach to ${to === 'chromara' ? 'Chromara' : 'Sindr'}${fare}`,
      at: new Vector3(this.stop.x, 2.4, this.stop.z),
      act: () => this.board(),
    };
  }

  board(): void {
    if (this.waiting) return;
    if (this.channel) {
      this.waiting = true;
      this.channel.send('coach', {});
      // The room answers at once; if it never does, the offer comes back.
      setTimeout(() => { this.waiting = false; }, 6000);
      return;
    }
    const to = otherTown(this.host.town);
    this.host.notice(`The coach leaves for ${to === 'chromara' ? 'Chromara' : 'Sindr'}.`);
    this.waiting = true;
    this.host.go(coachUrl(to, this.host.href(), true));
  }
}
