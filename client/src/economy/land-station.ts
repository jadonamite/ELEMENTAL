import { Vector3 } from 'three';
import { nearSpot, type LandField } from '../../../shared/src/economy/land.js';
import type { ForgePlace } from '../../../shared/src/economy/forge.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { RoomChannel } from './door.js';
import { holderLine, plotForgeHere, plotNumber, plotUnderfoot, type LandView } from './land-lines.js';
import { LandWindow, type GuildView } from './land-window.js';
import type { PlotView } from '../world/plot-buildings.js';

export interface LandStationEvents {
  notice(text: string): void;
  coin(): number;
  satchel(): Record<string, number>;
  /** Draws the field's plots as the room tells them. */
  showPlots(plots: readonly PlotView[]): void;
  /** The purse or the satchel changed with a sale, a purchase or a mine's shards. */
  changed(): void;
}

/**
 * Land and guilds in the page: the surveyor's table and the plots as places to stand, the land window, and the
 * room's land and guild messages. In the field the room tells every plot as it changes and the page draws it; off
 * the field only the guild page works. Offline nothing is kept, so the surveyor's register stays shut.
 */
export class LandStation {
  readonly window: LandWindow;
  private room: RoomChannel | null = null;
  private plots: PlotView[] = [];
  /** The plots the player works (their own and their guild's), from the room's last `land`. */
  private mine = new Set<string>();
  private under: string | null = null;
  private atSurveyor = false;
  private readonly at = new Vector3();

  constructor(private readonly field: LandField | null, private readonly events: LandStationEvents) {
    this.window = new LandWindow({
      send: (type, message) => this.room?.send(type, message),
      coin: () => events.coin(),
      satchel: () => events.satchel(),
      plots: () => this.plots,
    });
  }

  goOnline(room: RoomChannel): void {
    this.room = room;
    room.on('land_plots', (raw) => {
      const m = raw as { plots?: PlotView[] };
      this.plots = m.plots ?? [];
      this.events.showPlots(this.plots);
    });
    room.on('land', (raw) => {
      const view = raw as LandView;
      this.mine = new Set((view.yours ?? []).map((p) => p.id));
      this.window.showLand(view);
    });
    room.on('land_reply', (raw) => {
      const m = raw as Parameters<LandWindow['reply']>[0];
      this.window.reply(m);
      if (m.ok) this.events.changed();
      if (!this.window.isOpen && !m.ok && m.error) this.events.notice(m.error);
    });
    room.on('land_sale', (raw) => {
      const m = raw as { plot?: string; paid?: number };
      this.events.notice(`A sale at your stall on plot ${plotNumber(m.plot ?? '')}${m.paid ? `: ${m.paid} CHROMA into its purse` : ''}.`);
    });
    room.on('guild', (raw) => this.window.showGuild(raw as GuildView));
    room.on('guild_reply', (raw) => {
      const m = raw as Parameters<LandWindow['reply']>[0];
      this.window.reply(m);
      if (m.ok) this.events.changed();
    });
    room.on('guild_invited', (raw) => {
      const m = raw as { name?: string; from?: string };
      this.events.notice(`${m.from ?? 'Someone'} invites you to join ${m.name ?? 'their guild'}. Open the guild page to answer.`);
      this.window.invited();
    });
    room.on('guild_joined', (raw) => {
      const m = raw as { mark?: string };
      this.events.notice(`${m.mark ?? 'A new member'} joined your guild.`);
    });
    // Learn which plots are the player's, for the forge and the context key, without opening the window.
    if (this.field) room.send('land_open', {});
  }

  /** Called each frame with where the hero stands. */
  update(hero: { x: number; y: number; z: number }): void {
    if (!this.field) return;
    this.atSurveyor = nearSpot(this.field.surveyor, hero.x, hero.z, 0);
    const under = plotUnderfoot(this.field.zone, hero.x, hero.z);
    // Walking onto another plot with the window open: what is underfoot is read again.
    if (under !== this.under) {
      this.under = under;
      if (this.window.isOpen && this.room) this.room.send('land_open', {});
    }
    if (this.atSurveyor) this.at.set(this.field.surveyor.x - 1, 2.6, this.field.surveyor.z);
    else if (under) this.at.set(hero.x, hero.y + 2.4, hero.z);
  }

  /** The forge on one of the player's plots, if they stand at it. */
  forgeHere(hero: { x: number; z: number }): ForgePlace | null {
    return this.field ? plotForgeHere(this.field.zone, this.plots, this.mine, hero) : null;
  }

  contextOffer(): ContextOffer | null {
    if (!this.field || this.window.isOpen) return null;
    if (this.atSurveyor) {
      if (!this.room) return { verb: "The surveyor's register", at: this.at, act: () => this.events.notice("The surveyor's register is shut: land is kept only when you play online.") };
      return { verb: 'Speak to the surveyor', at: this.at, act: () => this.window.open('land') };
    }
    if (!this.under || !this.room) return null;
    const plot = this.plots.find((p) => p.id === this.under);
    const verb = this.mine.has(this.under) ? 'Work your plot' : plot?.held ? `Plot ${plotNumber(this.under)}, ${holderLine(plot)}` : `Plot ${plotNumber(this.under)}, for sale`;
    return { verb, at: this.at, act: () => this.window.open('land') };
  }

  /** Opens the guild page, from anywhere. */
  openGuild(): void {
    if (!this.room) { this.events.notice('Guilds are kept only when you play online.'); return; }
    this.window.open('guild');
  }

  dispose(): void {
    this.window.dispose();
  }
}
