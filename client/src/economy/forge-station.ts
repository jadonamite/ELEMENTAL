import { Vector3 } from 'three';
import type { ForgePlace } from '../../../shared/src/economy/forge.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { RoomChannel } from './door.js';
import { ForgeWindow, type ForgeView } from './forge-window.js';
import { forgeHere } from './forge-beat.js';

export interface ForgeStationEvents {
  notice(text: string): void;
  strikeSound(clean: boolean): void;
  coin(): number;
  nameOf(sessionId: string): string;
  /** The relic in hand changed: what it adds to blows. */
  relicChanged?(relic: { item: string | null; might: number }): void;
  /** A forge raised during play that the player may work, such as the forge on their own plot. */
  extraPlace?(hero: { x: number; y: number; z: number }): ForgePlace | null;
}

/**
 * The town's forge: the context offer by the anvils, the window, and the room's forge messages. The forge
 * works only through the zone room, which times every strike; offline the fire is banked.
 */
export class ForgeStation {
  readonly window: ForgeWindow;
  private room: RoomChannel | null = null;
  private near: ForgePlace | null = null;
  private readonly at = new Vector3();

  constructor(private readonly town: string, private readonly events: ForgeStationEvents) {
    this.window = new ForgeWindow({
      send: (type, message) => this.room?.send(type, message),
      strikeSound: (clean) => events.strikeSound(clean),
      coin: () => events.coin(),
      nameOf: (id) => events.nameOf(id),
    });
  }

  goOnline(room: RoomChannel): void {
    this.room = room;
    room.on('forge', (m) => this.window.show(m as ForgeView));
    room.on('forge_beats', (m) => this.window.beats(m as { recipe: string; trial: boolean; beats: number[] }));
    room.on('forge_result', (m) => {
      const body = m as Parameters<ForgeWindow['result']>[0];
      this.window.result(body);
      if (!this.window.isOpen && body.ok) this.events.notice(`${body.name ?? 'Your piece'} is done.`);
    });
    room.on('forge_reply', (m) => this.window.reply(m as Parameters<ForgeWindow['reply']>[0]));
    room.on('forge_ask', (m) => {
      const ask = m as { from?: string; name?: string; fee?: number };
      if (!ask.from) return;
      this.events.notice(`${this.events.nameOf(ask.from)} asks you to mend their ${ask.name ?? 'piece'} for ${ask.fee ?? 0} CHROMA.`);
      if (this.window.isOpen) room.send('forge_open', {});
    });
    room.on('forge_wear', (m) => {
      const said = this.window.wear(m as Parameters<ForgeWindow['wear']>[0]);
      if (said) this.events.notice(said);
    });
    room.on('relic', (m) => {
      const r = m as { item: string | null; might: number };
      this.events.relicChanged?.(r);
      if (this.window.isOpen) room.send('forge_open', {});
    });
    // Putting forged gear on or off answers as an outfit: the window redraws from the books.
    room.on('outfit', () => { if (this.window.isOpen) room.send('forge_open', {}); });
  }

  /** Called each frame with where the hero stands. */
  update(hero: { x: number; y: number; z: number }): void {
    this.near = forgeHere(this.town, hero) ?? this.events.extraPlace?.(hero) ?? null;
    if (this.near) this.at.set(this.near.x, this.near.y + 2.6, this.near.z + 1.5);
  }

  contextOffer(): ContextOffer | null {
    if (!this.near || this.window.isOpen) return null;
    if (!this.room) {
      return { verb: 'The forge', at: this.at, act: () => this.events.notice('The fires are banked: the forge works only when you play online.') };
    }
    return { verb: 'Work the forge', at: this.at, act: () => this.window.open() };
  }

  dispose(): void {
    this.window.dispose();
  }
}
