import { anvilCloses, feelStrike, STRIKE_LINE, trackBeats } from './forge-beat.js';
import { itemName, rememberPieceName } from './items.js';
import './forge-window.css';

// The Great Forge. A Hush picks a piece and strikes the anvil on the beats; the server times the strikes and
// says how well it came out. Shapers bring two pieces of a kind to merge. Anyone mends here, takes up a relic
// or puts on forged gear.

export interface ForgeRecipeView {
  id: string; name: string; kind: 'relic' | 'gear'; tier: number; cost: Record<string, number>; blurb: string;
  might: number; armour: number; open: boolean; afford: boolean;
}

export interface ForgePieceView {
  id: string; item: string; recipe: string; name: string; kind: 'relic' | 'gear'; quality: string;
  durability: number; maxDurability: number; merges: number; might: number; armour: number;
  mend: { self: number; hush: number; smithy: number };
}

export interface ForgeView {
  place: string | null;
  guest?: boolean;
  role?: 'Shaper' | 'Hush';
  skill?: { tier: number; xp: number; name: string; next: { tier: number; name: string; xp: number; fee: number } | null; trialReady: boolean };
  recipes?: ForgeRecipeView[];
  pieces?: ForgePieceView[];
  relic?: string | null;
  worn?: string | null;
  busy?: boolean;
  asks?: Array<{ from: string; item: string; name: string; fee: number; wear: number }>;
  smiths?: string[];
}

export interface ForgeWindowEvents {
  send(type: string, message: unknown): void;
  /** A ring of the hammer on the anvil; `clean` when it found the beat. */
  strikeSound(clean: boolean): void;
  coin(): number;
  /** A name for another player in the room. */
  nameOf(sessionId: string): string;
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const pct = (n: number, d: number) => (d > 0 ? Math.max(0, Math.min(100, Math.round((n / d) * 100))) : 0);
const QUALITY_WORD: Record<string, string> = { crude: 'Crude', common: 'Common', fine: 'Fine', masterwork: 'Masterwork' };

export class ForgeWindow {
  private readonly el: HTMLDivElement;
  private view: ForgeView | null = null;
  private notice = '';
  private mergePick: string | null = null;
  /** The anvil in play: beats, when they arrived and which have been struck. */
  private anvil: { recipe: string; trial: boolean; beats: number[]; at: number; struck: Set<number>; word: string; raf: number } | null = null;
  private waiting = false;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!this.anvil) this.close();
      return;
    }
    if (this.anvil && (e.code === 'Space' || e.key === 'e' || e.key === 'E') && !e.repeat) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.strike();
    }
  };

  constructor(private readonly events: ForgeWindowEvents) {
    this.el = document.createElement('div');
    this.el.className = 'forge-window';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'The Great Forge');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  get isOpen(): boolean { return !this.el.hidden; }
  get striking(): boolean { return this.anvil !== null; }

  open(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hidden = false;
    document.body.classList.add('forge-open');
    this.notice = '';
    this.mergePick = null;
    this.render();
    this.events.send('forge_open', {});
  }

  close(): void {
    if (this.anvil) return;
    this.el.hidden = true;
    document.body.classList.remove('forge-open');
    document.querySelector<HTMLCanvasElement>('canvas')?.focus();
  }

  dispose(): void {
    if (this.anvil) cancelAnimationFrame(this.anvil.raf);
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.el.remove();
  }

  // --- What the room says ---

  show(view: ForgeView): void {
    this.view = view;
    for (const p of view.pieces ?? []) rememberPieceName(p.item, p.name);
    this.waiting = false;
    if (this.isOpen && !this.anvil) this.render();
  }

  beats(msg: { recipe: string; trial: boolean; beats: number[]; fee?: number }): void {
    if (!this.isOpen) this.open();
    this.waiting = false;
    this.anvil = { recipe: msg.recipe, trial: msg.trial, beats: msg.beats, at: performance.now(), struck: new Set(), word: 'Strike on each mark as it reaches the line', raf: 0 };
    this.renderAnvil();
    const tick = () => {
      const a = this.anvil;
      if (!a) return;
      this.drawTrack();
      if ((performance.now() - a.at) / 1000 < anvilCloses(a.beats) + 0.6) a.raf = requestAnimationFrame(tick);
      else this.drawTrack();
    };
    this.anvil.raf = requestAnimationFrame(tick);
  }

  result(msg: { ok: boolean; name?: string; item?: string; quality?: string; errorMs?: number; xp?: number; passed?: boolean | null; skill?: ForgeView['skill']; error?: string }): void {
    if (this.anvil) cancelAnimationFrame(this.anvil.raf);
    this.anvil = null;
    if (!msg.ok) this.notice = msg.error ?? 'The piece cracked';
    else {
      if (msg.item && msg.name) rememberPieceName(msg.item, msg.name);
      const trial = msg.passed === true ? ` You passed the test: you are now ${msg.skill?.name ?? 'a better smith'}.`
        : msg.passed === false ? ' The master smith is not satisfied: the test needs a Fine piece or better.' : '';
      this.notice = `${msg.name ?? 'The piece'} is done: ${QUALITY_WORD[msg.quality ?? ''] ?? msg.quality}, off the beat by ${msg.errorMs ?? 0} ms on average. +${msg.xp ?? 0} craft.${trial}`;
    }
    if (this.isOpen) this.render();
  }

  reply(msg: { ok: boolean; action?: string; error?: string; name?: string; cost?: number; earned?: number; tax?: number; asked?: string; by?: string }): void {
    this.waiting = false;
    if (!msg.ok) this.notice = msg.error ?? 'The forge refused';
    else if (msg.action === 'merge') this.notice = `Merged into ${msg.name ?? 'one piece'}.`;
    else if (msg.action === 'repair' && msg.asked) this.notice = `You asked ${this.events.nameOf(msg.asked)} to mend it. They will take it up if they agree.`;
    else if (msg.action === 'repair') this.notice = msg.by ? `${this.events.nameOf(msg.by)} mended it for ${msg.cost ?? 0} CHROMA.` : `Mended for ${msg.cost ?? 0} CHROMA.`;
    else if (msg.action === 'mend') this.notice = `You mended it and kept ${msg.earned ?? 0} CHROMA. The Lord's share was ${msg.tax ?? 0}.`;
    else if (msg.action === 'hold') this.notice = '';
    if (this.isOpen && !this.anvil) this.render();
  }

  // --- The anvil ---

  private strike(): void {
    const a = this.anvil;
    if (!a) return;
    const elapsed = (performance.now() - a.at) / 1000;
    if (elapsed > anvilCloses(a.beats)) return;
    this.events.send('forge_strike', {});
    const felt = feelStrike(a.beats, elapsed, a.struck);
    a.word = felt.word;
    this.events.strikeSound(felt.word === 'On the beat' || felt.word === 'Close');
    const sparks = this.el.querySelector<HTMLElement>('.forge-anvil-sparks');
    if (sparks) {
      sparks.classList.remove('forge-spark-on');
      void sparks.offsetWidth;
      sparks.classList.add('forge-spark-on');
      sparks.dataset.clean = String(felt.word === 'On the beat');
    }
    this.drawTrack();
  }

  private renderAnvil(): void {
    const a = this.anvil!;
    const recipe = this.view?.recipes?.find((r) => r.id === a.recipe);
    this.el.innerHTML = `
      <div class="forge-panel forge-panel-anvil">
        <div class="forge-header">
          <div>
            <h2 class="forge-title">${escape(recipe?.name ?? 'At the anvil')}</h2>
            <div class="forge-subtitle">${a.trial ? 'Test piece before the master smith' : 'Strike on the beat'}</div>
          </div>
        </div>
        <div class="forge-body">
          <div class="forge-track" aria-hidden="true">
            <div class="forge-track-line" style="left:${STRIKE_LINE * 100}%"></div>
            <div class="forge-track-beats"></div>
            <div class="forge-anvil-sparks"></div>
          </div>
          <p class="forge-strike-word" role="status" aria-live="polite"></p>
          <button type="button" class="forge-btn forge-strike-btn">Strike <kbd>Space</kbd></button>
          <p class="forge-hint">Every strike is timed at the forge. Only the rhythm counts, not how quickly your hammer reaches it.</p>
        </div>
      </div>`;
    const btn = this.el.querySelector<HTMLButtonElement>('.forge-strike-btn');
    btn?.addEventListener('pointerdown', (e) => { e.preventDefault(); this.strike(); });
    btn?.focus();
    this.drawTrack();
  }

  private drawTrack(): void {
    const a = this.anvil;
    if (!a) return;
    const host = this.el.querySelector<HTMLElement>('.forge-track-beats');
    const word = this.el.querySelector<HTMLElement>('.forge-strike-word');
    if (!host) return;
    const elapsed = (performance.now() - a.at) / 1000;
    host.innerHTML = trackBeats(a.beats, elapsed, a.struck)
      .map((b) => `<span class="forge-beat forge-beat-${b.state}" style="left:${(b.x * 100).toFixed(2)}%"></span>`).join('');
    if (word) word.textContent = elapsed > anvilCloses(a.beats) ? 'Quenching…' : a.word;
  }

  // --- The forge at rest ---

  private render(): void {
    const v = this.view;
    const header = (subtitle: string) => `
      <div class="forge-header">
        <div>
          <h2 class="forge-title">${escape(v?.place ?? 'The Great Forge')}</h2>
          <div class="forge-subtitle">${subtitle}</div>
        </div>
        <button class="forge-close" type="button">Close</button>
      </div>`;
    const noticeHtml = this.notice ? `<p class="forge-notice" role="status">${escape(this.notice)}</p>` : '';
    if (!v) {
      this.el.innerHTML = `<div class="forge-panel">${header('The fires are banked')}<div class="forge-body"><p class="forge-hint">Waiting for the forge.</p></div></div>`;
      this.bindClose();
      return;
    }
    if (v.guest) {
      this.el.innerHTML = `<div class="forge-panel">${header('Sindr')}<div class="forge-body"><p class="forge-notice">Sign in to work the forge: what you make is kept on your name.</p></div></div>`;
      this.bindClose();
      return;
    }
    const hush = v.role === 'Hush';
    const skill = v.skill!;
    const subtitle = hush
      ? `${escape(skill.name)} · ${skill.xp} craft${skill.next ? ` · ${skill.next.name} at ${skill.next.xp}` : ''}`
      : 'Shapers merge what the Hush make';
    const atForge = v.place !== null;

    const recipesHtml = hush ? `
      <section class="forge-section">
        <h3 class="forge-heading">Make</h3>
        ${!atForge ? '<p class="forge-hint">Stand at the forge to light the fire.</p>' : ''}
        <div class="forge-list">
          ${(v.recipes ?? []).map((r) => `
            <div class="forge-row ${r.open ? '' : 'forge-row-locked'}">
              <div class="forge-row-info">
                <span class="forge-row-name">${escape(r.name)} <span class="forge-tag">${r.kind === 'relic' ? `+${Math.round(r.might * 100)}% blows` : `${r.armour} armour`}</span></span>
                <span class="forge-row-sub">${escape(r.blurb)}</span>
                <span class="forge-cost">${Object.entries(r.cost).map(([k, n]) => `<span class="forge-chip">${n} ${escape(itemName(k, n))}</span>`).join('')}</span>
              </div>
              ${r.open
                ? `<button type="button" class="forge-btn" data-make="${escape(r.id)}" ${!atForge || !r.afford || this.waiting ? 'disabled' : ''}>Make</button>`
                : `<span class="forge-lock">Tier ${r.tier}</span>`}
            </div>`).join('')}
        </div>
        ${skill.next ? `
          <div class="forge-trial">
            <span>${skill.trialReady ? `The master smith will set you a test piece for ${skill.next.fee} CHROMA. Make it Fine or better to become ${escape(skill.next.name)}.`
              : `Forge ${skill.next.xp - skill.xp} more craft to sit the ${escape(skill.next.name)} test.`}</span>
            ${skill.trialReady ? `<select class="forge-select" data-trial-pick>${(v.recipes ?? []).filter((r) => r.open).map((r) => `<option value="${escape(r.id)}" ${r.afford ? '' : 'disabled'}>${escape(r.name)}</option>`).join('')}</select>
              <button type="button" class="forge-btn" data-trial ${!atForge || this.events.coin() < skill.next.fee || this.waiting ? 'disabled' : ''}>Sit the test</button>` : ''}
          </div>` : ''}
      </section>` : '';

    const pieces = v.pieces ?? [];
    const piecesHtml = `
      <section class="forge-section">
        <h3 class="forge-heading">Your pieces</h3>
        ${pieces.length === 0 ? `<p class="forge-hint">${hush ? 'Nothing forged yet.' : 'You carry nothing forged. Buy from a Hush, or trade for it.'}</p>` : ''}
        <div class="forge-list">
          ${pieces.map((p) => {
            const inUse = p.item === v.worn || p.item === v.relic;
            const mendPrice = hush ? p.mend.self : p.mend.smithy;
            const merging = this.mergePick === p.item;
            return `
            <div class="forge-row ${merging ? 'forge-row-picked' : ''}">
              <div class="forge-row-info">
                <span class="forge-row-name">${escape(p.name)} ${inUse ? `<span class="forge-tag forge-tag-on">${p.kind === 'relic' ? 'In hand' : 'Worn'}</span>` : ''}</span>
                <span class="forge-row-sub">${p.kind === 'relic' ? `+${Math.round(p.might * 1000) / 10}% to blows that land` : `${p.armour} armour`}${p.durability <= 0 ? ' · broken' : ''}</span>
                <span class="forge-wear"><span class="forge-wear-fill" style="width:${pct(p.durability, p.maxDurability)}%"></span></span>
              </div>
              <div class="forge-row-actions">
                ${p.kind === 'relic'
                  ? `<button type="button" class="forge-btn forge-btn-quiet" data-hold="${p.item === v.relic ? '' : escape(p.item)}">${p.item === v.relic ? 'Put away' : 'Hold'}</button>`
                  : `<button type="button" class="forge-btn forge-btn-quiet" data-wear="${p.item === v.worn ? '' : escape(p.item)}">${p.item === v.worn ? 'Take off' : 'Wear'}</button>`}
                ${mendPrice > 0 ? `<button type="button" class="forge-btn forge-btn-quiet" data-mend="${escape(p.item)}" data-mender="${hush ? 'self' : 'smithy'}" ${!atForge || this.events.coin() < mendPrice ? 'disabled' : ''}>Mend ${mendPrice}</button>` : ''}
                ${!hush && mendPrice > 0 && (v.smiths ?? []).length > 0 ? `<button type="button" class="forge-btn forge-btn-quiet" data-ask="${escape(p.item)}">Ask a Hush ${p.mend.hush}</button>` : ''}
                ${!hush ? `<button type="button" class="forge-btn forge-btn-quiet" data-merge="${escape(p.item)}" ${!atForge ? 'disabled' : ''}>${merging ? 'Cancel' : this.mergePick ? 'Merge into' : 'Merge'}</button>` : ''}
              </div>
            </div>`;
          }).join('')}
        </div>
        ${!hush && this.mergePick ? '<p class="forge-hint">Pick a second piece of the same kind. The first keeps the better make and every merge, mended to full.</p>' : ''}
      </section>`;

    const asks = v.asks ?? [];
    const asksHtml = hush && asks.length > 0 ? `
      <section class="forge-section">
        <h3 class="forge-heading">Asked to mend</h3>
        <div class="forge-list">
          ${asks.map((a) => `
            <div class="forge-row">
              <div class="forge-row-info">
                <span class="forge-row-name">${escape(a.name)}</span>
                <span class="forge-row-sub">${escape(this.events.nameOf(a.from))} offers ${a.fee} CHROMA for ${a.wear} points of wear. The Lord takes a tenth.</span>
              </div>
              <button type="button" class="forge-btn" data-take="${escape(a.from)}" ${!atForge ? 'disabled' : ''}>Mend it</button>
            </div>`).join('')}
        </div>
      </section>` : '';

    this.el.innerHTML = `<div class="forge-panel">${header(subtitle)}<div class="forge-body">${noticeHtml}${asksHtml}${recipesHtml}${piecesHtml}</div></div>`;
    this.bindClose();
    this.bindActions();
  }

  private bindClose(): void {
    this.el.querySelector('.forge-close')?.addEventListener('click', () => this.close());
  }

  private act(type: string, message: unknown): void {
    this.waiting = true;
    this.notice = '';
    this.events.send(type, message);
    this.render();
  }

  private bindActions(): void {
    const on = (sel: string, fn: (el: HTMLElement) => void) =>
      this.el.querySelectorAll<HTMLElement>(sel).forEach((el) => el.addEventListener('click', () => fn(el)));
    on('[data-make]', (el) => this.act('forge_begin', { recipe: el.dataset.make }));
    on('[data-trial]', () => {
      const pick = this.el.querySelector<HTMLSelectElement>('[data-trial-pick]')?.value;
      if (pick) this.act('forge_begin', { recipe: pick, trial: true });
    });
    on('[data-hold]', (el) => this.act('forge_hold', { item: el.dataset.hold || null }));
    on('[data-wear]', (el) => this.act('wear', { item: el.dataset.wear || null }));
    on('[data-mend]', (el) => this.act('forge_repair', { item: el.dataset.mend, mender: el.dataset.mender }));
    on('[data-ask]', (el) => {
      const hush = this.view?.smiths?.[0];
      if (hush) this.act('forge_repair', { item: el.dataset.ask, mender: 'hush', hush });
    });
    on('[data-take]', (el) => this.act('forge_mend', { from: el.dataset.take }));
    on('[data-merge]', (el) => {
      const item = el.dataset.merge!;
      if (this.mergePick === item) { this.mergePick = null; this.render(); return; }
      if (!this.mergePick) { this.mergePick = item; this.render(); return; }
      const a = this.mergePick;
      this.mergePick = null;
      this.act('forge_merge', { a, b: item });
    });
  }

  /** A forged piece wore down. A broken one is worth a word. */
  wear(msg: { item: string; name: string; durability: number; max: number; broken: boolean }): string | null {
    const p = this.view?.pieces?.find((x) => x.item === msg.item);
    if (p) p.durability = msg.durability;
    if (this.isOpen && !this.anvil) this.render();
    if (msg.broken) return `${msg.name} has broken. Mend it at the forge.`;
    if (msg.durability > 0 && msg.durability <= msg.max * 0.2 && msg.durability + 1 > msg.max * 0.2) return `${msg.name} is badly worn.`;
    return null;
  }
}
