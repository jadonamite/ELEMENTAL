import { Vector3 } from 'three';
import { atCoach, COACH_FARE, COACH_STOPS, coachTownName, type CoachTown } from '../../../shared/src/net/coach.js';
import { isHomeZone } from '../../../shared/src/world/home/hometowns.js';
import type { ContextOffer } from '../ui/context-action.js';

/** The room messages the coach uses. */
export interface CoachChannel {
  on(type: string, h: (m: unknown) => void): void;
  send(type: string, m: unknown): void;
}

export interface CoachRideHost {
  /** The town the page is in. */
  town: CoachTown;
  /** Where the coach from here may take this rider: Sindr's coach goes to the capital and to the rider's home town. */
  routes(): CoachTown[];
  position(): { x: number; z: number };
  notice(message: string): void;
  /** False while the player cannot be offered a ride at all (in a menu, fallen, mid-fight). */
  free(): boolean;
  /** Leaves for the other town: the page reloads into it. */
  go(url: string): void;
  /** The page's address, for the ride's destination. */
  href(): string;
  /** Pays the fare from the player's wallet when the coachman asks for it there (online, wallet linked). */
  payFromWallet?(amount: number): Promise<void>;
}

/** Played offline, a rider who left their home town for Sindr: the page then opens in Sindr, not at home. */
export const ABROAD_KEY = 'elements_abroad';

/**
 * The page address for a rider arriving in `to`: Chromara and the home towns are ?zone=…, Sindr is the town without
 * it.
 */
export function coachUrl(to: CoachTown, href: string, offline: boolean, from?: CoachTown): string {
  const url = new URL(href);
  if (to === 'sindr') url.searchParams.delete('zone');
  else url.searchParams.set('zone', to);
  url.searchParams.delete('drawn');
  // Set down at the coach's stop rather than the town's usual arrival.
  url.searchParams.set('arrive', 'coach');
  // Offline nothing on the server remembers the opening, so the ride does not show it again. A newcomer coming
  // from home still has Sindr's gate ahead: the Draw is skipped, the walk to the registrar is not.
  if (offline && from && isHomeZone(from) && to === 'sindr') url.searchParams.set('drawn', '1');
  else if (offline) url.searchParams.set('skipIntro', '');
  return url.toString();
}

/** Remembers, for a page played offline, whether its rider is at home or abroad. */
export function noteRide(from: CoachTown, to: CoachTown, store: Pick<Storage, 'setItem' | 'removeItem'> = localStorage): void {
  if (isHomeZone(to)) store.removeItem(ABROAD_KEY);
  else if (isHomeZone(from) && to === 'sindr') store.setItem(ABROAD_KEY, '1');
}

/**
 * The coaches: the Lord's coach between Sindr's East Gate and Chromara's coach yard, and each home town's post coach
 * to Sindr. Standing at the stop, the context key offers the ride; where the coach goes more than one way, it asks
 * where to. Online the room takes the fare and moves the player's home to the other town, then says `coach_depart`
 * and the page reloads there; a refusal comes back as `coach` with the reason. Offline the ride is free and the page
 * simply reloads in the other town.
 */
export class CoachRide {
  private channel: CoachChannel | null = null;
  private waiting = false;
  private chooser: HTMLElement | null = null;
  private asked: CoachTown | null = null;
  private paying = false;
  /** One wallet payment for each time the rider asks to board, so a refusal after paying never pays twice. */
  private paidOnce = false;

  constructor(private readonly host: CoachRideHost) {}

  get stop() { return COACH_STOPS[this.host.town]; }

  /** The room is joined: rides go through it from now on. */
  goOnline(channel: CoachChannel): void {
    this.channel = channel;
    channel.on('coach', (raw) => {
      const m = raw as { ok?: boolean; error?: string; fare?: number; to?: CoachTown; pay?: number };
      if (m.ok === false && m.pay && this.host.payFromWallet && this.asked && !this.paying && !this.paidOnce) {
        // The fare comes from the wallet: pay the coachman there, then board again.
        const to = this.asked;
        this.paying = true;
        this.paidOnce = true;
        this.host.notice(`Paying the coachman ${m.pay} CHROMA…`);
        void this.host.payFromWallet(m.pay)
          .then(() => { this.waiting = false; this.board(to, true); })
          .catch((e: unknown) => { this.waiting = false; this.host.notice(e instanceof Error ? e.message : 'The coachman turned you away'); })
          .finally(() => { this.paying = false; });
      } else if (m.ok === false) {
        this.waiting = false;
        this.host.notice(m.error ?? 'The coachman turned you away');
      } else if (m.ok && m.to) {
        this.host.notice(`Paid the coachman ${m.fare ?? COACH_FARE} CHROMA. The coach leaves for ${coachTownName(m.to)}.`);
      }
    });
    channel.on('coach_depart', (raw) => {
      const m = raw as { to?: CoachTown };
      const to = m.to ?? this.host.routes()[0]!;
      noteRide(this.host.town, to);
      this.host.go(coachUrl(to, this.host.href(), false, this.host.town));
    });
  }

  contextOffer(): ContextOffer | null {
    if (this.waiting || this.chooser || !this.host.free()) return null;
    const at = this.host.position();
    if (!atCoach(this.host.town, at.x, at.z)) return null;
    const routes = this.host.routes();
    if (routes.length === 0) return null;
    const fare = this.channel ? ` (${COACH_FARE} CHROMA)` : '';
    const where = new Vector3(this.stop.x, 2.4, this.stop.z);
    if (routes.length === 1) return { verb: `Ride the coach to ${coachTownName(routes[0]!)}${fare}`, at: where, act: () => this.board(routes[0]!) };
    return { verb: `Ride the coach${fare}`, at: where, act: () => this.choose(routes) };
  }

  /** Asks where to, one button for each way the coach goes from here. */
  private choose(routes: CoachTown[]): void {
    const panel = document.createElement('section');
    panel.className = 'coach-choice';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Where to?');
    const title = document.createElement('h2');
    title.textContent = 'Where to?';
    panel.append(title);
    const close = (): void => { panel.remove(); this.chooser = null; window.removeEventListener('keydown', onKey); };
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };
    for (const to of routes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'mission-choice';
      button.dataset.to = to;
      button.textContent = coachTownName(to);
      button.addEventListener('click', () => { close(); this.board(to); });
      panel.append(button);
    }
    const stay = document.createElement('button');
    stay.type = 'button';
    stay.className = 'mission-choice coach-stay';
    stay.textContent = 'Stay';
    stay.addEventListener('click', close);
    panel.append(stay);
    document.body.append(panel);
    window.addEventListener('keydown', onKey);
    this.chooser = panel;
    (panel.querySelector('button') as HTMLButtonElement | null)?.focus();
  }

  board(to: CoachTown = this.host.routes()[0]!, afterPaying = false): void {
    if (this.waiting) return;
    if (!afterPaying) this.paidOnce = false;
    if (this.channel) {
      this.waiting = true;
      this.asked = to;
      this.channel.send('coach', { to });
      // The room answers at once; if it never does, the offer comes back.
      setTimeout(() => { this.waiting = false; }, 6000);
      return;
    }
    this.host.notice(`The coach leaves for ${coachTownName(to)}.`);
    this.waiting = true;
    noteRide(this.host.town, to);
    this.host.go(coachUrl(to, this.host.href(), true, this.host.town));
  }

  dispose(): void { this.chooser?.remove(); this.chooser = null; }
}
