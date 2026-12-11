import { Vector3, type Scene } from 'three';
import { CHROMARA_MISSION as C, MISSION_COPY as COPY, type MissionEvent } from '../../../shared/src/story/missions.js';
import type { Loaders } from '../assets/loaders.js';
import type { HeroController } from '../controller.js';
import type { ContextOffer } from '../ui/context-action.js';
import { DialoguePanel } from './dialogue-panel.js';
import { MissionActor } from './mission-actor.js';
import { MissionApi, type MissionSnapshot } from './mission-api.js';

interface Options {
  scene: Scene; loaders: Loaders; controller: HeroController;
  notice(text: string): void;
  changed(snapshot: MissionSnapshot): void;
}

/**
 * Mission 2's end, in Chromara: the Sentry who reads the Edict of Unnaming to newcomers by the stone, and the Arena's
 * registrar at her desk before the grate, whose book holds the first trace of Tarin. The server judges every step;
 * this only shows the people and the conversation.
 */
export class CityMission {
  readonly api = new MissionApi();
  readonly ready: Promise<void>;
  private readonly sentry: MissionActor;
  private readonly registrar: MissionActor;
  private readonly dialogue = new DialoguePanel();
  private readonly offerAt = new Vector3();
  private readonly registrarFacing: Vector3;
  private disposed = false;

  constructor(private readonly opts: Options) {
    this.sentry = new MissionActor(opts.scene, opts.loaders, 'Sentry', C.sentry, false, 'soldier');
    this.registrar = new MissionActor(opts.scene, opts.loaders, 'Arena registrar', C.registrar, true, 'hush_aura');
    this.registrarFacing = new Vector3(C.registrar.x + Math.sin(C.registrar.facing), C.registrar.y, C.registrar.z + Math.cos(C.registrar.facing));
    for (const actor of [this.sentry, this.registrar]) void actor.ready.catch(() => opts.notice('A story character could not load. Reload to retry.'));
    this.api.onChange = (snapshot) => opts.changed(snapshot);
    this.ready = this.api.load().then(() => undefined).catch((error: unknown) => { if (!this.disposed) opts.notice((error as Error).message); });
  }

  private get flags() { return this.api.snapshot?.state.flags ?? null; }
  get talking(): boolean { return this.dialogue.open; }

  contextOffer(): ContextOffer | null {
    if (this.dialogue.open || this.dialogue.busy) return null;
    const hero = this.opts.controller.position;
    const near = (at: { x: number; z: number }, reach = 3.4) => Math.hypot(hero.x - at.x, hero.z - at.z) < reach;
    const offer = (verb: string, at: { x: number; y: number; z: number }, act: () => void): ContextOffer => ({ verb, at: this.offerAt.set(at.x, at.y + 1.9, at.z), act });
    if (near(C.sentry)) return offer('Speak with the Sentry', C.sentry, () => this.talkSentry());
    if (near(C.desk)) return offer('Speak with the Arena registrar', C.registrar, () => this.talkRegistrar());
    return null;
  }

  private talkSentry(): void {
    const f = this.flags;
    const arena = { label: 'Where is the Arena?', run: () => this.dialogue.show('Sentry', COPY.sentryArena, [{ label: 'Leave', run: () => this.dialogue.close() }]) };
    if (f?.reached_chromara && !f.edict_heard) {
      this.dialogue.show('Sentry', COPY.sentryEdict, [{ label: 'I understand', run: async () => {
        await this.event('hear_edict');
        this.opts.notice('You have heard the Edict of Unnaming. A banished name spoken here costs ten CHROMA.');
        this.dialogue.show('Sentry', COPY.sentryArena, [{ label: 'Leave', run: () => this.dialogue.close() }]);
      } }]);
      return;
    }
    this.dialogue.show('Sentry', COPY.sentryEdict, [arena, { label: 'Leave', run: () => this.dialogue.close() }]);
  }

  private talkRegistrar(): void {
    const f = this.flags;
    const leave = { label: 'Leave', run: () => this.dialogue.close() };
    const book = { label: 'Who else brought this seal?', run: async () => {
      if (!f?.tarin_trace) await this.event('read_arena_book');
      this.dialogue.show('Arena registrar', COPY.arenaBook, [{ label: 'Thank her', run: () => {
        this.dialogue.close();
        this.opts.notice('Tarin of Sindr signed the Arena book a season ago and never came to fight.');
      } }]);
    } };
    if (f?.arena_registered) { this.dialogue.show('Arena registrar', COPY.arenaRegistered, [book, leave]); return; }
    if (!f?.invitation_identified || !f.reached_chromara) {
      this.dialogue.show('Arena registrar', `${COPY.arenaRegistrar} Without an invitation there is nothing for you here until the games open.`, [leave]);
      return;
    }
    if (!f.edict_heard) {
      this.dialogue.show('Arena registrar', `${COPY.arenaRegistrar} First hear the Edict from the Sentry by the stone. Every newcomer does.`, [leave]);
      return;
    }
    this.dialogue.show('Arena registrar', COPY.arenaRegistrar, [
      { label: 'Show the invitation', run: async () => {
        await this.event('register_arena');
        this.dialogue.show('Arena registrar', COPY.arenaRegistered, [book, leave]);
      } },
      leave,
    ]);
  }

  update(dt: number): void {
    const hero = this.opts.controller.position;
    this.sentry.pose(this.dialogue.speaking === 'Sentry' ? 'talk' : 'idle');
    this.sentry.tick(dt, hero);
    const atDesk = Math.hypot(hero.x - C.desk.x, hero.z - C.desk.z) < 3.5;
    this.registrar.pose(this.dialogue.speaking === 'Arena registrar' ? 'sit_talk' : atDesk ? 'sit_table' : 'sit_write');
    this.registrar.tick(dt, this.registrarFacing);
  }

  private event(event: MissionEvent): Promise<MissionSnapshot> { return this.api.choose(event); }

  dispose(): void {
    this.disposed = true;
    this.dialogue.close(false);
    this.api.dispose(); this.sentry.dispose(); this.registrar.dispose();
  }
}
