import { Vector3, type Scene } from 'three';
import { homeRegistrarCopy } from '../../../shared/src/story/missions.js';
import { homeRegistrar, type HomeTown } from '../../../shared/src/world/home/hometowns.js';
import type { Loaders } from '../assets/loaders.js';
import type { HeroController } from '../controller.js';
import type { OutfitId } from '../body.js';
import type { ContextOffer } from '../ui/context-action.js';
import { MissionActor } from './mission-actor.js';
import { MissionApi, type MissionSnapshot } from './mission-api.js';
import { saveProgressAtGate } from '../auth/save-progress.js';
import type { DrawingResult } from '../opening.js';
import './mission-flow.css';

interface Options {
  scene: Scene; loaders: Loaders; controller: HeroController; town: HomeTown;
  notice(text: string): void;
  accountDrawing(drawing: DrawingResult): void;
  changed(snapshot: MissionSnapshot): void;
  reach(): void;
  retryGate(): void;
}
interface Reply { label: string; run(): void | Promise<void> }

const DRESS: Record<HomeTown['nation'], OutfitId> = { AQUES: 'hush_aques', TERRA: 'hush_terra', AURA: 'hush_aura' };

/**
 * The Lord's registrar in a home town, at the desk before the east arch: where a newcomer their master has trained
 * signs in (the age check and Privy, as at Sindr's West Gate), has their name written in the book and takes the first
 * pouch. The server holds every step; this is the desk, the clerk and the talk.
 */
export class HomeRegistrar {
  readonly api = new MissionApi();
  readonly ready: Promise<void>;
  private readonly clerk: MissionActor;
  private readonly at: { gate: { x: number; y: number; z: number }; registrar: { x: number; y: number; z: number; facing: number } };
  private readonly copy: ReturnType<typeof homeRegistrarCopy>;
  private readonly facing = new Vector3();
  private readonly offerAt = new Vector3();
  private panel: HTMLElement | null = null;
  private lastFocus: HTMLElement | null = null;
  private busy = false;
  private disposed = false;
  private speaking = false;
  private gestureUntil = 0;
  trainingReady = false;

  constructor(private readonly opts: Options) {
    this.at = homeRegistrar(opts.town);
    this.copy = homeRegistrarCopy(opts.town.name);
    // A clerk of the town in its working clothes, on the stool behind the desk.
    this.clerk = new MissionActor(opts.scene, opts.loaders, 'Registrar', this.at.registrar, false, DRESS[opts.town.nation]);
    void this.clerk.ready.catch(() => opts.notice('A story character could not load. Reload to retry.'));
    const r = this.at.registrar;
    this.facing.set(r.x + Math.sin(r.facing), r.y, r.z + Math.cos(r.facing));
    this.api.onChange = snapshot => opts.changed(snapshot);
    this.ready = this.api.load().then(snapshot => {
      if (snapshot && !this.disposed) this.trainingReady = snapshot.state.flags.training_complete;
    }).catch(error => { opts.notice((error as Error).message); });
  }

  get complete(): boolean { return this.api.snapshot?.state.flags.mission_1_complete === true; }
  get acting(): boolean { return performance.now() < this.gestureUntil; }

  /** The sign-in at the desk; resolves only after the server commits the first pouch. */
  async gate(): Promise<void> {
    if (this.busy) throw new Error('The registrar is already speaking with you.');
    await this.question(this.copy.registrar, 'Sign in or continue', 'Return later');
    const drawing = await saveProgressAtGate();
    if (!drawing) throw new Error(`Sign in to have your name written in ${this.opts.town.name}.`);
    this.opts.accountDrawing(drawing);
    await this.api.load();
    if (!this.api.snapshot?.state.flags.training_complete) await this.api.choose('training_complete');
    if (this.api.needsReconnect || !this.api.online) {
      // Signing in changes who the world knows; the town page opens again online, before this desk.
      if (!this.api.online && new URLSearchParams(window.location.search).has('online')) throw new Error('The world connection is not ready. Reload to retry.');
      window.location.assign(this.onlineHere());
      await new Promise<void>(() => {});
      return;
    }
    await this.api.choose('register');
    if (!this.complete) {
      await this.question(this.copy.pouch, 'Reach for the pouch', 'Return later');
      this.opts.reach(); this.gestureUntil = performance.now() + 900;
      await new Promise(resolve => setTimeout(resolve, 650));
      await this.api.choose('take_pouch');
      this.opts.notice(`Pouch received. ${this.api.snapshot!.balance.toLocaleString()} CHROMA carried.`);
    }
    await this.question(this.copy.clue, 'Thank the registrar');
  }

  /** This town's page, online: the Draw is done (no opening), and the server places a trained newcomer at the desk. */
  private onlineHere(): string {
    const url = new URL(window.location.href);
    url.searchParams.set('zone', this.opts.town.zone);
    url.searchParams.set('drawn', '1');
    url.searchParams.set('online', '1');
    url.searchParams.delete('offline');
    return url.href;
  }

  contextOffer(): ContextOffer | null {
    if (this.panel || this.busy || this.complete || !this.trainingReady) return null;
    const hero = this.opts.controller.position, g = this.at.gate;
    if (Math.hypot(hero.x - g.x, hero.z - g.z) > 6 || Math.abs(hero.y - g.y) > 3) return null;
    return { verb: 'Speak with the registrar', at: this.offerAt.set(g.x, g.y + 1.8, g.z), act: this.opts.retryGate };
  }

  update(dt: number): void {
    const hero = this.opts.controller.position, g = this.at.gate;
    // At the desk the clerk writes; they look up when a traveller comes to the front, and talk while they speak.
    const atDesk = Math.hypot(hero.x - g.x, hero.z - g.z) < 3.5;
    this.clerk.pose(this.panel && this.speaking ? 'sit_talk' : atDesk ? 'sit_table' : 'sit_write');
    this.clerk.tick(dt, this.facing);
  }

  private question(text: string, accept: string, cancel?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.show(text, [
        { label: accept, run: () => { this.close(); resolve(); } },
        ...(cancel ? [{ label: cancel, run: () => { this.close(); reject(new Error('Return to the registrar when you are ready.')); } }] : []),
      ]);
    });
  }

  private show(text: string, replies: Reply[]): void {
    this.close();
    this.speaking = true;
    this.lastFocus = document.activeElement as HTMLElement | null;
    if (document.pointerLockElement) document.exitPointerLock();
    const panel = document.createElement('section');
    panel.className = 'mission-dialogue'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Registrar');
    const title = document.createElement('h2'); title.textContent = 'Registrar';
    const line = document.createElement('p'); line.textContent = text;
    const choices = document.createElement('div'); choices.className = 'mission-choices';
    for (const reply of replies) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'mission-choice'; button.textContent = reply.label;
      button.addEventListener('click', () => {
        if (this.busy) return;
        this.busy = true;
        for (const b of choices.querySelectorAll('button')) b.disabled = true;
        void Promise.resolve().then(() => reply.run()).catch(error => {
          let message = panel.querySelector('.mission-error');
          if (!message) { message = document.createElement('p'); message.className = 'mission-error'; message.setAttribute('role', 'alert'); panel.appendChild(message); }
          message.textContent = `${(error as Error).message} You can retry this choice.`;
        }).finally(() => { this.busy = false; for (const b of choices.querySelectorAll('button')) b.disabled = false; });
      });
      choices.appendChild(button);
    }
    panel.append(title, line, choices);
    panel.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      if (!buttons.length) return;
      const first = buttons[0]!, last = buttons[buttons.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    this.panel = panel;
    document.body.classList.add('mission-open'); document.body.appendChild(panel);
    choices.querySelector('button')?.focus();
  }

  private close(): void {
    this.panel?.remove(); this.panel = null; this.speaking = false;
    document.body.classList.remove('mission-open');
    if (this.lastFocus?.isConnected) this.lastFocus.focus({ preventScroll: true });
  }

  dispose(): void {
    this.disposed = true; this.close(); this.api.dispose(); this.clerk.dispose();
  }
}
