import { Vector3 } from 'three';
import { AWAKENING, LEGACY_SINDR_ORIGIN, NATION_LANDS, SHRINES, awakeningChance, isHomeZone, nationShrineAt, settlementY, type Shrine } from '../../../shared/src/index.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { RecordPanel } from '../ui/record-panel.js';

export interface AwakeningRoom {
  send(type: string, message?: unknown): void;
  on(type: string, fn: (message: unknown) => void): void;
}

export interface AwakeningTermsMsg {
  season: number; shrine: string; shrineName: string; nextSeasonAt: number; burn: number; chance: number;
  refusal: string | null; vakna: boolean; line: string | null;
}

export interface AwakeningShrineHost {
  panel: RecordPanel;
  notice(text: string): void;
  /** Whether this player is a Hush who has not awakened. */
  hush(): boolean;
  /** Reloads the page so the room seats the player as a Vakna. */
  awakened(element: string): void;
  /** The home town whose land the player walks (AQUES, TERRA or AURA), or none for IGNIS land round Sindr. */
  zone?: string | null;
}

/** A shrine where the player stands, in scene metres. */
interface ShrineSpot { name: string; x: number; y: number; z: number }

/** The shrine a player at scene position (x, z) in Sindr's nation stands at, if any. */
export function shrineAt(scene: { x: number; z: number }, reach = AWAKENING.reach): Shrine | null {
  const x = scene.x + LEGACY_SINDR_ORIGIN.x, z = scene.z + LEGACY_SINDR_ORIGIN.z;
  let best: Shrine | null = null, near = reach;
  for (const s of SHRINES) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= near) { near = d; best = s; }
  }
  return best;
}

/** The nation shrine a player at (x, z) in a home town's land stands at, in that town's (scene) metres. */
export function homeShrineAt(zone: string, scene: { x: number; z: number }, reach = AWAKENING.reach): ShrineSpot | null {
  if (!isHomeZone(zone)) return null;
  const s = nationShrineAt(zone, scene.x, scene.z, reach);
  if (!s) return null;
  const land = NATION_LANDS[zone];
  const settlement = land.settlements.find((q) => q.kind === 'shrine')!;
  return { name: s.name, x: s.x, y: settlementY(land, settlement.id), z: s.z };
}

/** The chance as the shrine tells it: "1 in 200". */
export const chanceWords = (chance: number): string => chance > 0 ? `1 in ${Math.round(1 / chance).toLocaleString('en-US')}` : 'none';

/**
 * Awakening in the page: a Hush at a shrine may kneel; the room says whether this is the season's shrine, what it
 * burns and the chance, and on their word burns the CHROMA and rolls. Offline the shrines only tell the rule.
 */
export class AwakeningShrine {
  private room: AwakeningRoom | null = null;
  private here: ShrineSpot | null = null;
  private asking = false;
  private readonly offerAt = new Vector3();

  constructor(private readonly host: AwakeningShrineHost) {}

  goOnline(room: AwakeningRoom): void {
    this.room = room;
    room.on('awaken_terms', (raw) => { this.asking = false; this.showTerms(raw as AwakeningTermsMsg); });
    room.on('awaken_reply', (raw) => {
      this.asking = false;
      const m = raw as { ok: boolean; error?: string; awakened?: boolean; element?: string | null; burned?: number };
      if (!m.ok) { this.host.panel.close(); this.host.notice(m.error ?? 'The shrine is silent'); return; }
      if (m.awakened) {
        const el = m.element ?? 'IGNIS';
        this.host.panel.show(this.here ?? { x: 0, z: 0 }, 'You awaken', 'Vakna', `The ${m.burned} CHROMA burns white on the stone, and something in you answers. You are Vakna now: still Hush at the forge, and ${el} answers your hands.`, '', []);
        this.host.awakened(el);
      } else {
        this.host.panel.show(this.here ?? { x: 0, z: 0 }, 'The shrine is silent', 'Still Hush', `The ${m.burned} CHROMA burns away and nothing answers. The shrine will hear you again next season.`, '');
      }
    });
  }

  update(scene: { x: number; z: number }): void {
    if (!this.host.hush()) { this.here = null; return; }
    if (this.host.zone) { this.here = homeShrineAt(this.host.zone, scene); return; }
    const s = shrineAt(scene);
    this.here = s ? { name: s.name, x: s.x - LEGACY_SINDR_ORIGIN.x, y: s.y - LEGACY_SINDR_ORIGIN.y, z: s.z - LEGACY_SINDR_ORIGIN.z } : null;
  }

  contextOffer(): ContextOffer | null {
    const s = this.here;
    if (!s || this.asking || this.host.panel.isOpen) return null;
    return { verb: 'Kneel at the shrine', at: this.offerAt.set(s.x, s.y + 2.4, s.z), act: () => this.kneel() };
  }

  private kneel(): void {
    const s = this.here;
    if (!s) return;
    if (!this.room) {
      this.host.panel.show({ x: s.x, z: s.z }, s.name, 'Awakening',
        `A Hush of the fourth craft tier may try to awaken here once a season, if this is the shrine the world listens at. Each try burns ${AWAKENING.burn} CHROMA; the chance is ${chanceWords(awakeningChance(1))} at most and falls as the world grows.`,
        'Sign in and play online to try');
      return;
    }
    this.asking = true;
    this.room.send('awaken_terms', {});
  }

  private showTerms(t: AwakeningTermsMsg): void {
    const s = this.here;
    const at = s ? { x: s.x, z: s.z } : { x: 0, z: 0 };
    const name = s?.name ?? t.shrineName;
    const season = `Season ${t.season}: the world listens at ${t.shrineName}`;
    if (t.refusal) {
      this.host.panel.show(at, name, 'Awakening', t.line ?? 'The shrine will not take you', season);
      return;
    }
    this.host.panel.show(at, name, 'Awakening',
      `This season the world listens here. Burn ${t.burn} CHROMA and try once: the chance is ${chanceWords(t.chance)}. Whatever comes of it, the CHROMA is gone and your try for the season is spent.`,
      season,
      [{ label: `Burn ${t.burn} and try`, primary: true, act: () => { this.asking = true; this.room?.send('awaken', {}); } }]);
  }
}
