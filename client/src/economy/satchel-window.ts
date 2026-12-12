import balance from '../../../shared/balance.json';
import { itemName } from './items.js';
import './satchel-window.css';

interface ArmourPieceInfo {
  name: string;
  outfit: string;
  armour: number;
  nation: string;
  set: string;
}

const armourPieces = ((balance as unknown as { economy?: { armour?: { pieces?: Record<string, ArmourPieceInfo> } } })
  ?.economy?.armour?.pieces ?? {}) as Record<string, ArmourPieceInfo>;

export interface SatchelWindowEvents {
  satchel(): Record<string, number>;
  /** Null while the purse is still being read (decrypted from the chain). */
  coin(): number | null;
  /** Chests picked up and still sealed. */
  chests(): Array<{ pileId: string; chest: string }>;
  /** Opens one; resolves with what it held, in words. */
  openChest(pileId: string): Promise<string>;
  worn(): { item: string | null; outfit: string; armour: number };
  wear(itemId: string | null): Promise<{ item: string | null; outfit: string; armour: number }>;
  changed(): Promise<void>;
  /** Papers for the gate: the declaration waiting there, if the gate takes them here. */
  declaration?(): Promise<number | null>;
  /** Hands the watch a value for the taxable goods carried; answers in words. */
  declare?(value: number): Promise<string>;
}

/** A sealed chest as the satchel names it, from the kind of fight it came out of. */
export function chestName(chest: string): string {
  if (chest === 'seized') return 'A fallen traveller\'s bundle';
  const [source, kind, nation] = chest.split('.');
  if (source === 'cache') return `A buried cache, ${kind}`;
  if (source === 'monster') return kind === 'chromara' ? 'A Chromara beast\'s hoard' : `A beast's hoard, ${kind}`;
  const who = kind === 'other' ? 'foe' : kind;
  return `A ${who}'s chest, ${nation}`;
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export class SatchelWindow {
  private readonly el: HTMLDivElement;
  private busy = false;
  private note = '';
  /** The chest just picked up, shown first with the choice to open it or keep it sealed. */
  private found: string | null = null;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.close();
      return;
    }
    if ((e.key === 'i' || e.key === 'I') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.toggle();
    }
  };

  constructor(private readonly events: SatchelWindowEvents) {
    this.el = document.createElement('div');
    this.el.className = 'satchel-window';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'Satchel');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  get isOpen(): boolean {
    return !this.el.hidden;
  }

  async open(): Promise<void> {
    if (document.pointerLockElement) document.exitPointerLock();
    this.note = '';
    this.el.hidden = false;
    document.body.classList.add('satchel-open');
    if (this.events.declaration) this.papers = await this.events.declaration().catch(() => this.papers);
    await this.render();
  }

  close(): void {
    this.el.hidden = true;
    this.note = '';
    this.found = null;
    document.body.classList.remove('satchel-open');
    document.querySelector<HTMLCanvasElement>('canvas')?.focus();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else void this.open();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.el.remove();
  }

  /** A sealed chest was just picked up: open the satchel on it. */
  async showChest(pileId: string): Promise<void> {
    if (document.pointerLockElement) document.exitPointerLock();
    this.found = pileId;
    this.note = '';
    this.el.hidden = false;
    document.body.classList.add('satchel-open');
    await this.render();
  }

  /** The purse changed while the satchel is open. */
  purseChanged(): void {
    if (this.isOpen) void this.render();
  }

  private async render(): Promise<void> {
    const coin = this.events.coin();
    const satchel = this.events.satchel();
    const worn = this.events.worn();

    const wornPiece = worn.item ? armourPieces[worn.item] : null;
    const wornHtml = `
      <div class="satchel-worn-section">
        <div class="satchel-worn-head">
          <span class="satchel-section-label">Worn Armour</span>
        </div>
        <div class="satchel-worn-detail">
          <div>
            <div class="satchel-worn-name">${wornPiece ? escape(wornPiece.name) : 'Plain clothes (rags)'}</div>
            <div class="satchel-worn-stat">${wornPiece ? `+${wornPiece.armour} armour` : 'No armour bonus'}</div>
          </div>
          ${worn.item ? `<button type="button" class="satchel-btn satchel-btn-subtle satchel-takeoff-btn" ${this.busy ? 'disabled' : ''}>Take off</button>` : ''}
        </div>
      </div>
    `;

    const carried = Object.entries(satchel).filter(([, count]) => count > 0);
    const listHtml = carried.length === 0
      ? '<p class="satchel-empty">Your satchel is empty.</p>'
      : `<ul class="satchel-items">${carried.map(([itemId, count]) => {
          const piece = armourPieces[itemId];
          const isWorn = worn.item === itemId;
          let detail = `Carrying ${count}`;
          let actionBtn = '';
          if (piece) {
            detail = `+${piece.armour} armour · ${escape(piece.nation)} ${escape(piece.set)}`;
            if (isWorn) {
              actionBtn = `
                <span class="satchel-badge">Worn</span>
                <button type="button" class="satchel-btn satchel-btn-subtle" data-wear="takeoff" ${this.busy ? 'disabled' : ''}>Take off</button>
              `;
            } else {
              actionBtn = `
                <button type="button" class="satchel-btn satchel-btn-action" data-wear="${escape(itemId)}" ${this.busy ? 'disabled' : ''}>Put on</button>
              `;
            }
          }
          return `
            <li class="satchel-row ${isWorn ? 'is-worn' : ''}">
              <div class="satchel-item-info">
                <span class="satchel-item-name">${escape(itemName(itemId, count))}</span>
                <span class="satchel-item-detail">${detail}</span>
              </div>
              <div class="satchel-item-actions">
                ${actionBtn}
              </div>
            </li>
          `;
        }).join('')}</ul>`;

    const noteHtml = this.note ? `<p class="satchel-note">${escape(this.note)}</p>` : '';

    // The chest just picked up may not be the player's on chain yet; it is listed until it is.
    const chests = [...this.events.chests()];
    if (this.found && !chests.some((c) => c.pileId === this.found)) chests.unshift({ pileId: this.found, chest: '' });
    chests.sort((a, b) => Number(b.pileId === this.found) - Number(a.pileId === this.found));
    const chestsHtml = chests.length === 0 ? '' : `
      <div class="satchel-list-section">
        <span class="satchel-section-label">Sealed Chests</span>
        <ul class="satchel-items">${chests.map((c) => `
          <li class="satchel-row ${c.pileId === this.found ? 'is-found' : ''}">
            <div class="satchel-item-info">
              <span class="satchel-item-name">${escape(c.chest ? chestName(c.chest) : 'The chest you just picked up')}</span>
              <span class="satchel-item-detail">${c.pileId === this.found ? 'Nobody knows what is inside, you included, until you open it' : 'Sealed'}</span>
            </div>
            <div class="satchel-item-actions">
              ${c.pileId === this.found ? `<button type="button" class="satchel-btn satchel-btn-subtle" data-keep ${this.busy ? 'disabled' : ''}>Keep sealed</button>` : ''}
              <button type="button" class="satchel-btn satchel-btn-action" data-open-chest="${escape(c.pileId)}" ${this.busy ? 'disabled' : ''}>${this.busy && this.opening === c.pileId ? 'Opening' : 'Open'}</button>
            </div>
          </li>`).join('')}</ul>
      </div>`;

    this.el.innerHTML = `
      <div class="satchel-panel">
        <header class="satchel-header">
          <div>
            <h2 class="satchel-title">Satchel</h2>
            <div class="satchel-subtitle">What you carry on the road</div>
            <div class="satchel-money">
              <span class="satchel-purse">Purse <strong>${coin === null ? 'reading' : coin.toLocaleString()}</strong>${coin === null ? '' : ' CHROMA'}</span>
            </div>
          </div>
          <button type="button" class="satchel-close" aria-label="Close satchel">Close</button>
        </header>
        <div class="satchel-body">
          ${noteHtml}
          ${chestsHtml}
          ${this.papersHtml()}
          ${wornHtml}
          <div class="satchel-list-section">
            <span class="satchel-section-label">Carried Items</span>
            ${listHtml}
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  /** The papers last handed in; read when the satchel opens. */
  private papers: number | null = null;

  private papersHtml(): string {
    if (!this.events.declare) return '';
    const current = this.papers === null ? 'You carry no papers for the gate.' : `Your papers say ${this.papers.toLocaleString()} CHROMA of taxable goods.`;
    return `
      <div class="satchel-list-section">
        <span class="satchel-section-label">Papers for the gate</span>
        <p class="satchel-item-detail">Shards, ores and glass are taxed at the gate. The watch charges duty on what your papers say, and fines what they leave out.</p>
        <p class="satchel-item-detail">${escape(current)}</p>
        <div class="satchel-item-actions">
          <input type="number" min="0" step="1" class="satchel-declare-value" aria-label="Value of your taxable goods" value="${this.papers ?? ''}">
          <button type="button" class="satchel-btn satchel-btn-action" data-declare ${this.busy ? 'disabled' : ''}>Hand in papers</button>
        </div>
      </div>`;
  }

  private async handleDeclare(): Promise<void> {
    if (this.busy || !this.events.declare) return;
    const value = Math.floor(Number(this.el.querySelector<HTMLInputElement>('.satchel-declare-value')?.value));
    if (!(value >= 0)) {
      this.note = 'Write a whole number of CHROMA.';
      await this.render();
      return;
    }
    this.busy = true;
    this.note = '';
    await this.render();
    try {
      this.note = await this.events.declare(value);
      this.papers = value;
    } catch (err) {
      this.note = err instanceof Error ? err.message : 'The papers were not taken';
    } finally {
      this.busy = false;
      await this.render();
    }
  }

  private bindEvents(): void {
    this.el.querySelector('.satchel-close')?.addEventListener('click', () => this.close());
    this.el.addEventListener('click', (e) => {
      if (e.target === this.el) this.close();
    });

    this.el.querySelector('.satchel-takeoff-btn')?.addEventListener('click', () => {
      void this.handleWear(null);
    });

    this.el.querySelector('[data-keep]')?.addEventListener('click', () => {
      this.found = null;
      this.close();
    });

    this.el.querySelector('[data-declare]')?.addEventListener('click', () => void this.handleDeclare());

    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('[data-open-chest]')) {
      btn.addEventListener('click', () => void this.handleOpen(btn.dataset.openChest!));
    }

    for (const btn of this.el.querySelectorAll<HTMLButtonElement>('[data-wear]')) {
      btn.addEventListener('click', () => {
        const target = btn.dataset.wear;
        void this.handleWear(target === 'takeoff' ? null : target ?? null);
      });
    }
  }

  private opening: string | null = null;

  private async handleOpen(pileId: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.opening = pileId;
    this.note = '';
    await this.render();
    try {
      this.note = await this.events.openChest(pileId);
      if (this.found === pileId) this.found = null;
    } catch (err) {
      this.note = err instanceof Error ? err.message : 'The chest would not open';
    } finally {
      this.busy = false;
      this.opening = null;
      await this.render();
    }
  }

  private async handleWear(itemId: string | null): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.note = '';
    await this.render();
    try {
      await this.events.wear(itemId);
      await this.events.changed();
    } catch (err) {
      this.note = err instanceof Error ? err.message : 'Could not change armour';
    } finally {
      this.busy = false;
      await this.render();
    }
  }
}
