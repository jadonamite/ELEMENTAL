import {
  type CharacterConfig,
  getDefaultCharacterConfig,
  getStoredCharacter,
  saveStoredCharacter,
  type Sex,
} from './creator/index.js';
import {
  clearGuestTicket,
  getStoredAuthToken,
  hasGameServer,
  isOfflineMode,
  postSession,
  setStoredAuthToken,
} from './auth/server-api.js';
import { guestRising } from './zama/drawing.js';
import { drawNation, roll } from '../../shared/src/rising/roll.js';
import type { RisingResult } from '../../shared/src/rising/types.js';
import { playDrawingReveal, prepareDrawing, type DrawingKit } from './opening/drawing-reveal.js';
import { compilesSettled, holdTurns } from './world/warmup.js';
import { fadeVolume } from './opening/fade.js';

/** How long the Drawing's score takes to fall silent after the player chooses who rises. */
const MUSIC_FADE_OUT_MS = 1800;

/**
 * Opening sequence, from Play Now: the opening film, the Drawing (85% Shaper across the four elements, 15% Hush,
 * who draw again for a nation), then the player chooses who rises. Everyone draws as a guest; training follows in
 * town, and the age check and sign-in come only at the registrar (auth/save-progress.ts), which gives the guest
 * Drawing to the account.
 */

export type DrawingResult = RisingResult;

const STORAGE_DRAWING_KEY = 'elements_drawing_result';

export function getStoredDrawing(): DrawingResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_DRAWING_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as DrawingResult;
    if (saved.role === 'Hush' && !saved.element) {
      // A Hush saved before the nation draw existed draws it once and keeps it.
      saved.element = drawNation();
      localStorage.setItem(STORAGE_DRAWING_KEY, JSON.stringify(saved));
    }
    return saved;
  } catch {
    return null;
  }
}

export function performDrawingRoll(): DrawingResult {
  return roll();
}

export { calculateAge, parseBirthDate, type BirthDate } from './auth/age-check.js';

/** The film's sizes, smallest first, with the screen width in device pixels each is made for and its bitrate. */
const FILM_TIERS = [
  { src: '/assets/film/opening-960.mp4', width: 960, mbps: 0.7 },
  { src: '/assets/film/opening-1080p.mp4', width: 1920, mbps: 2.4 },
  { src: '/assets/film/opening-1440p.mp4', width: 2560, mbps: 4.0 },
] as const;

/**
 * The film size for this screen and connection. A phone-sized screen takes the smallest whatever its pixel density;
 * a larger one takes the size its pixels can show. The film streams while the world downloads, so a connection that
 * reports less than about twice a size's bitrate (or asks to save data) steps down until one fits.
 */
export function filmSource(
  screen = { cssWidth: window.innerWidth, pixelRatio: window.devicePixelRatio || 1 },
  link = (navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean } }).connection,
): string {
  if (screen.cssWidth <= 900 || link?.saveData) return FILM_TIERS[0].src;
  const pixels = screen.cssWidth * screen.pixelRatio;
  let tier: 0 | 1 | 2 = pixels > 1920 ? 2 : 1;
  const downlink = link?.downlink;
  while (tier > 0 && downlink !== undefined && downlink > 0 && downlink < FILM_TIERS[tier].mbps * 2) tier = tier === 2 ? 1 : 0;
  return FILM_TIERS[tier].src;
}

export class OpeningFlow {
  private readonly container: HTMLDivElement;
  private readonly onComplete: (result: DrawingResult) => void;
  private readonly onCharacter: (config: CharacterConfig) => void;
  private music: HTMLAudioElement | null = null;
  private drawingKit: DrawingKit | null = null;
  /** What the opening has on screen over the world: the film, the Drawing, or nothing the world must yield to. */
  private showing: 'film' | 'drawing' | null = null;
  private rising: Promise<{ result: DrawingResult; offline: boolean }> | null = null;
  private isOffline = false;
  private settleDrawn: (result: DrawingResult) => void = () => {};
  /**
   * The Drawing's result as soon as it is known, long before the reveal: the account's, the one this browser already
   * holds, or a fresh roll as it lands (during the film). The page picks the town to raise from it, so a nation with
   * its own home town wakes there without a second page.
   */
  readonly drawn: Promise<DrawingResult> = new Promise(resolve => { this.settleDrawn = resolve; });
  /** True once this opening rolls a new Drawing, rather than resuming one. */
  fresh = false;

  /** `onCharacter` runs when the creator saves a character, so the hero can wear it before the town opens. */
  constructor(onComplete: (result: DrawingResult) => void, onCharacter: (config: CharacterConfig) => void = () => {}) {
    this.onComplete = onComplete;
    this.onCharacter = onCharacter;
    this.container = document.createElement('div');
    this.container.id = 'opening-overlay';
    document.body.appendChild(this.container);

    this.start();
  }

  /** The world draws sparingly under the film and not at all under the Drawing, which keeps time to its score. */
  get covering(): 'film' | 'drawing' | null {
    return this.showing;
  }

  /**
   * A signed-in player whose account holds a Drawing resumes it. A player who already finished the opening in
   * this browser resumes the Drawing they were shown (still a guest's until the registrar). Anyone else watches
   * the film and draws.
   */
  private start(): void {
    if (isOfflineMode() || !hasGameServer()) this.isOffline = true;
    const token = this.isOffline ? null : getStoredAuthToken();
    if (token) void this.resumeAccount(token);
    else this.begin();
  }

  private async resumeAccount(token: string): Promise<void> {
    try {
      const session = await postSession(token);
      if (session.rising) {
        clearGuestTicket();
        localStorage.setItem(STORAGE_DRAWING_KEY, JSON.stringify(session.rising));
        this.settleDrawn(session.rising);
        this.close(session.rising);
        return;
      }
    } catch {
      // An expired sign-in plays on as a guest; the registrar asks again.
      setStoredAuthToken(null);
    }
    this.begin();
  }

  private begin(): void {
    const held = getStoredCharacter() ? getStoredDrawing() : null;
    if (held) {
      this.settleDrawn(held);
      this.close(held);
      return;
    }
    this.fresh = true;
    this.rising = this.drawRising();
    void this.rising.then(r => this.settleDrawn(r.result));
    this.renderFilm();
  }

  /**
   * The Drawing is always a guest's here (on chain, a sealed roll on a key this browser holds); the registrar
   * gives it to the account. Offline, or if the server cannot be reached, the browser rolls it.
   */
  private async drawRising(): Promise<{ result: DrawingResult; offline: boolean }> {
    if (this.isOffline) return { result: performDrawingRoll(), offline: true };
    try {
      return { result: await guestRising(), offline: false };
    } catch {
      return { result: performDrawingRoll(), offline: true };
    }
  }

  /** The opening film, start to finish. It hands over to the Drawing as the elements surge. */
  private renderFilm(): void {
    this.container.innerHTML = `
      <div class="opening-film">
        <video class="opening-film-video" playsinline preload="auto" src="${filmSource()}" aria-label="The opening film"></video>
        <button type="button" class="opening-button opening-film-begin" hidden>Begin</button>
      </div>`;
    this.container.classList.add('is-film');
    this.showing = 'film';
    const video = this.container.querySelector<HTMLVideoElement>('video')!;
    const begin = this.container.querySelector<HTMLButtonElement>('.opening-film-begin')!;
    // The Drawing's art, score and drawn clip load during the film: once the film has enough to play through, or
    // in its last 30 seconds if it never does, so they never take its bandwidth at the start.
    const rising = (this.rising ??= this.drawRising());
    const prepare = (): void => {
      if (this.drawingKit) return;
      this.drawingKit = prepareDrawing(rising.then(r => r.result));
      this.music = this.drawingKit.music;
    };
    video.addEventListener('canplaythrough', prepare, { once: true });
    video.addEventListener('timeupdate', () => { if (video.duration - video.currentTime < 30) prepare(); });
    let handed = false;
    const handOver = (): void => {
      if (handed) return;
      handed = true;
      prepare();
      this.container.classList.remove('is-film');
      void this.renderDrawing();
    };
    video.addEventListener('ended', handOver, { once: true });
    // A film that cannot load never strands the player before their Drawing.
    video.addEventListener('error', handOver, { once: true });
    const play = (): void => {
      video.play().then(() => { begin.hidden = true; }).catch(() => {
        // The browser wants a fresh tap before sound plays.
        begin.hidden = false;
        begin.focus({ preventScroll: true });
      });
    };
    begin.addEventListener('click', play);
    play();
  }

  private async renderDrawing(): Promise<void> {
    const { result, offline } = await (this.rising ?? this.drawRising());
    localStorage.setItem(STORAGE_DRAWING_KEY, JSON.stringify(result));
    const kit = this.drawingKit ?? prepareDrawing(result);
    this.music = kit.music;
    this.showing = 'drawing';
    // The world's heavy work waits for the reveal, which starts once compiles already on the GPU are done.
    let revealed: () => void = () => {};
    holdTurns(new Promise<void>(resolve => { revealed = resolve; }));
    const reveal = playDrawingReveal(this.container, result, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      kit,
      quiet: compilesSettled(),
    }).finally(revealed);
    await reveal;
    this.renderRiseChoice(result, offline);
  }

  /** Who rises: a default man or woman for now; the full creator comes back later. */
  private renderRiseChoice(result: DrawingResult, offline: boolean): void {
    const after = this.container.querySelector<HTMLElement>('.draw-after');
    if (!after) return;
    after.innerHTML = `
      <div class="rise-choice" role="group" aria-labelledby="rise-choice-label">
        <p class="opening-kicker" id="rise-choice-label">Who rises</p>
        <div class="rise-choice-buttons">
          <button type="button" class="opening-button" data-sex="male">A man</button>
          <button type="button" class="opening-button" data-sex="female">A woman</button>
        </div>
        ${offline ? '<p class="opening-subtext">Offline: this Drawing is not saved.</p>' : ''}
      </div>`;
    after.querySelector<HTMLButtonElement>('button')!.focus({ preventScroll: true });
    after.querySelectorAll<HTMLButtonElement>('button[data-sex]').forEach(button => {
      button.addEventListener('click', () => {
        const config = getDefaultCharacterConfig(button.dataset.sex as Sex);
        saveStoredCharacter(config);
        this.onCharacter(config);
        this.container.querySelector('.draw-stage')?.classList.add('leaving');
        this.showing = null;
        // The score is gone before the world opens: the game starts in its own sound, never under the music.
        const music = this.music;
        if (!music) { setTimeout(() => this.close(result), 1200); return; }
        void fadeVolume(music, 0, MUSIC_FADE_OUT_MS).then(() => { music.pause(); this.close(result); });
      }, { once: true });
    });
  }

  private close(result: DrawingResult): void {
    this.container.classList.add('fade-out');
    setTimeout(() => {
      this.container.remove();
      this.onComplete(result);
    }, 400);
  }

  dispose(): void {
    this.music?.pause();
    this.container.remove();
  }
}
