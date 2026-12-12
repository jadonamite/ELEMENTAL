import { Vector3 } from 'three';
import { LAND_FIELDS, nearSpot, type LandField } from '../../../shared/src/economy/land.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { CoachChannel } from './coach.js';

/** Which end of the field road the page is at. */
export type FieldEnd = 'town' | 'field';

export interface FieldRoadHost {
  end: FieldEnd;
  position(): { x: number; z: number };
  notice(message: string): void;
  /** False while the player cannot be offered the road (fallen, mid-fight, in a menu). */
  free(): boolean;
  /** Takes the road: the page reloads at the other end. */
  go(url: string): void;
  href(): string;
  /** The field this road leads to; Sindr's Ashfield by default. */
  field?: LandField | undefined;
}

/**
 * The page address at the other end of the road: the field is ?zone=<field zone>; the town is the page with no
 * zone, standing by the road post (`arrive=field`) rather than at the town's spawn.
 */
export function fieldUrl(to: FieldEnd, field: LandField, href: string, offline: boolean): string {
  const url = new URL(href);
  if (to === 'field') { url.searchParams.set('zone', field.zone); url.searchParams.delete('arrive'); }
  else { url.searchParams.delete('zone'); url.searchParams.set('arrive', 'field'); }
  url.searchParams.delete('view');
  if (offline) url.searchParams.set('skipIntro', '');
  return url.toString();
}

/** Where a traveller back from the field stands in town: just off the road post, facing into town. */
export function townArrival(field: LandField): { x: number; z: number; facing: number } {
  return { x: field.road.x, z: field.road.z + 2, facing: -Math.PI / 2 };
}

/**
 * The road between Sindr's East Gate and the Ashfield. At the road post inside the gate the context key offers the
 * walk out; at the field's gate it offers the walk back. Online the room checks the traveller (signed in, not
 * fighting, at the post) and says `field_depart`, and the page reloads at the other end; a refusal comes back as
 * `field_refused`. Offline the page simply walks there.
 */
export class FieldRoad {
  private channel: CoachChannel | null = null;
  private waiting = false;
  readonly field: LandField;

  constructor(private readonly host: FieldRoadHost) {
    this.field = host.field ?? LAND_FIELDS.IGNIS!;
  }

  goOnline(channel: CoachChannel): void {
    this.channel = channel;
    channel.on('field_refused', (raw) => {
      const m = raw as { error?: string };
      this.waiting = false;
      this.host.notice(m.error ?? 'The road is closed to you');
    });
    channel.on('field_depart', (raw) => {
      const m = raw as { zone?: string };
      const to: FieldEnd = m.zone === this.field.zone ? 'field' : 'town';
      this.host.go(fieldUrl(to, this.field, this.host.href(), false));
    });
  }

  contextOffer(): ContextOffer | null {
    if (this.waiting || !this.host.free()) return null;
    const at = this.host.position();
    if (this.host.end === 'town') {
      if (!nearSpot(this.field.road, at.x, at.z, 0)) return null;
      return { verb: `Walk out to ${this.field.name}`, at: new Vector3(this.field.road.x + 0.4, 3.6, this.field.road.z - 1.1), act: () => this.take('field') };
    }
    if (!nearSpot(this.field.exit, at.x, at.z, 0)) return null;
    return { verb: 'Walk back to Sindr', at: new Vector3(this.field.exit.x, 3.2, this.field.exit.z - 3), act: () => this.take('town') };
  }

  private take(to: FieldEnd): void {
    if (this.waiting) return;
    this.waiting = true;
    if (this.channel) {
      this.channel.send(to === 'field' ? 'field_enter' : 'field_leave', {});
      setTimeout(() => { this.waiting = false; }, 6000);
      return;
    }
    this.host.notice(to === 'field' ? `You walk out of the East Gate to ${this.field.name}.` : 'You walk back to Sindr.');
    this.host.go(fieldUrl(to, this.field, this.host.href(), true));
  }
}
