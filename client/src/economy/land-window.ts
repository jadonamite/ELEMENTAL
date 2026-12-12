import { GUILD, isStructureKind, PLOT_GRID, plotSite, type StructureKind } from '../../../shared/src/economy/land.js';
import { itemName } from './items.js';
import {
  billLine, freePlots, gridCells, holderLine, plotNumber, placeRefusal, STATE_WORD,
  type GuildDetail, type LandView, type PlotDetail, type StructureRule,
} from './land-lines.js';
import type { PlotView } from '../world/plot-buildings.js';
import './forge-window.css';
import './land-window.css';

// The land window: the surveyor's sales by the field gate, and on a plot its purse and bill, its buildings and
// what they hold; on another's plot its stall and dojo. Its second page is the guild. The room decides every
// action; this only sends what the player picked and draws what the books say.

/** What the room says in `guild`. */
export interface GuildView {
  guest?: boolean;
  guild: GuildDetail | null;
  invited: { guild: string; name: string; from: string } | null;
  here: Array<{ id: string; mark: string }>;
  fee: number;
}

export interface LandWindowEvents {
  send(type: string, message: unknown): void;
  coin(): number;
  /** What the player carries, item by count, for stocking a stall. */
  satchel(): Record<string, number>;
  /** The field's plots as last told. */
  plots(): readonly PlotView[];
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const KIND_ORDER: StructureKind[] = ['forge', 'dojo', 'stall', 'mine', 'walls'];

export class LandWindow {
  private readonly el: HTMLDivElement;
  private land: LandView | null = null;
  private guild: GuildView | null = null;
  private page: 'land' | 'guild' = 'land';
  private notice = '';
  private waiting = false;
  /** The builder's pick: what to raise, which way round, and the cell chosen for its corner. */
  private pick: { kind: StructureKind; turned: boolean; i: number | null; j: number | null } | null = null;

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (this.pick) { this.pick = null; this.render(); } else this.close();
  };

  constructor(private readonly events: LandWindowEvents) {
    this.el = document.createElement('div');
    this.el.className = 'forge-window land-window';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'Land and guild');
    this.el.hidden = true;
    document.body.appendChild(this.el);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  get isOpen(): boolean { return !this.el.hidden; }
  get view(): LandView | null { return this.land; }

  open(page: 'land' | 'guild' = 'land'): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hidden = false;
    document.body.classList.add('land-open');
    this.page = page;
    this.notice = '';
    this.pick = null;
    this.render();
    this.events.send(page === 'land' ? 'land_open' : 'guild_open', {});
  }

  close(): void {
    this.el.hidden = true;
    document.body.classList.remove('land-open');
    document.querySelector<HTMLCanvasElement>('canvas')?.focus();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.el.remove();
  }

  // --- What the room says ---

  showLand(view: LandView): void {
    this.land = view;
    this.waiting = false;
    // A pick on a plot no longer underfoot (or no longer one's own) is dropped.
    if (this.pick && !view.here?.manage) this.pick = null;
    if (this.isOpen && this.page === 'land') this.render();
  }

  showGuild(view: GuildView): void {
    this.guild = view;
    this.waiting = false;
    if (this.isOpen && this.page === 'guild') this.render();
  }

  reply(msg: { ok: boolean; action?: string; error?: string; price?: number; plot?: string; kind?: string; cost?: number; quantity?: number; paid?: number; fee?: number; item?: string }): void {
    this.waiting = false;
    if (!msg.ok) this.notice = msg.error ?? 'Refused';
    else {
      switch (msg.action) {
        case 'buy': this.notice = `Plot ${plotNumber(msg.plot ?? '')} is yours for ${msg.price ?? 0} CHROMA. Put coin in its purse to pay its tax.`; break;
        case 'build': this.notice = 'It is up.'; this.pick = null; break;
        case 'demolish': this.notice = 'Pulled down.'; break;
        case 'repair': this.notice = `Mended for ${msg.cost ?? 0} CHROMA from the purse.`; break;
        case 'collect': this.notice = `You took ${msg.quantity ?? 0} ${itemName(msg.item ?? 'shard', msg.quantity ?? 0)} from the mine.`; break;
        case 'train': this.notice = `You trained a bout at the dojo${msg.fee ? ` for ${msg.fee} CHROMA` : ''}: it counts toward your next trial.`; break;
        case 'shop': this.notice = `You bought ${itemName(msg.item ?? '', msg.quantity ?? 1)} for ${msg.paid ?? 0} CHROMA.`; break;
        case 'list': this.notice = 'Set out on your stall.'; break;
        case 'unlist': this.notice = 'Taken back off the stall.'; break;
        case 'fee': this.notice = `The dojo's fee is now ${msg.fee ?? 0} CHROMA.`; break;
        case 'deposit': case 'withdraw': this.notice = 'The purse is counted.'; break;
        case 'found': this.notice = 'Your guild is founded.'; break;
        case 'invite': this.notice = 'Invitation sent.'; break;
        case 'accept': this.notice = 'You joined the guild.'; break;
        case 'leave': this.notice = 'You left the guild.'; break;
        case 'dismiss': this.notice = 'Dismissed.'; break;
        default: this.notice = '';
      }
    }
    if (this.isOpen) this.render();
  }

  /** An invitation came: the guild page opens on it. */
  invited(): void {
    if (this.isOpen && this.page === 'guild') this.events.send('guild_open', {});
  }

  private act(type: string, message: Record<string, unknown> = {}): void {
    if (this.waiting) return;
    this.waiting = true;
    this.notice = '';
    this.events.send(type, message);
    this.render();
  }

  // --- Drawing ---

  private header(title: string, subtitle: string): string {
    return `
      <div class="forge-header">
        <div>
          <h2 class="forge-title">${escape(title)}</h2>
          <div class="forge-subtitle">${subtitle}</div>
        </div>
        <div class="land-tabs">
          <button type="button" class="forge-btn forge-btn-quiet ${this.page === 'land' ? 'land-tab-on' : ''}" data-page="land">Land</button>
          <button type="button" class="forge-btn forge-btn-quiet ${this.page === 'guild' ? 'land-tab-on' : ''}" data-page="guild">Guild</button>
          <button class="forge-close" type="button">Close</button>
        </div>
      </div>`;
  }

  private render(): void {
    const noticeHtml = this.notice ? `<p class="forge-notice" role="status">${escape(this.notice)}</p>` : '';
    const body = this.page === 'guild' ? this.guildBody() : this.landBody();
    const title = this.page === 'guild' ? (this.guild?.guild?.name ?? 'Guilds') : (this.land?.field?.name ?? 'The fields');
    const sub = `${this.events.coin().toLocaleString()} CHROMA carried`;
    this.el.innerHTML = `<div class="forge-panel land-panel">${this.header(title, sub)}<div class="forge-body">${noticeHtml}${body}</div></div>`;
    this.bind();
  }

  private landBody(): string {
    const v = this.land;
    if (!v) return '<p class="forge-hint">The surveyor is reading his register.</p>';
    if (v.guest) return '<p class="forge-notice">Sign in to hold land: plots and buildings are kept on your name.</p>';
    if (!v.field) return '<p class="forge-hint">Land is bought and built in the fields outside town. Take the field road from the post inside the East Gate.</p>';
    const parts: string[] = [];
    // The surveyor's sales.
    if (v.atSurveyor) parts.push(this.surveyorSection(v));
    // The plot underfoot, unless it is one of the player's own (drawn below with the rest of theirs).
    const here = v.here;
    const mineIds = new Set((v.yours ?? []).map((p) => p.id));
    if (here && !mineIds.has(here.id)) parts.push(this.visitSection(here));
    for (const p of v.yours ?? []) parts.push(this.yourSection(p, here?.id === p.id, v));
    if (!v.atSurveyor && !here && (v.yours ?? []).length === 0) {
      parts.push(`<p class="forge-hint">The surveyor sells plots at his table by the field gate. ${v.free ?? 0} of the field's plots are free.</p>`);
    }
    return parts.join('');
  }

  private surveyorSection(v: LandView): string {
    const free = freePlots(this.events.plots());
    const holds = (v.yours ?? []).some((p) => p.yours && !p.guild);
    const founder = v.guild?.founder ?? false;
    const guildHolds = (v.yours ?? []).some((p) => p.guild && p.guild === v.guild?.name);
    const price = v.price ?? 0;
    const home = v.nation === 'IGNIS';
    return `
      <section class="forge-section">
        <h3 class="forge-heading">The surveyor</h3>
        <p class="forge-hint">A plot costs you ${price.toLocaleString()} CHROMA${home ? '' : ', an outsider\'s price'}. Each plot sold makes the next dearer. It pays the Lord ${v.rules?.landTax ?? 0} CHROMA a day from its own purse, and goes back to him after ${v.rules?.forfeitDays ?? 0} days unpaid.</p>
        ${free.length === 0 ? '<p class="forge-hint">Every plot in the field is held.</p>' : `
        <div class="land-plots">
          ${free.map((id) => `<button type="button" class="forge-btn forge-btn-quiet" data-buy="${escape(id)}" ${holds || this.events.coin() < price || this.waiting ? 'disabled' : ''}>Plot ${plotNumber(id)}</button>`).join('')}
        </div>`}
        ${holds ? '<p class="forge-hint">You hold a plot already. A holder keeps one.</p>' : ''}
        ${founder && !guildHolds && free.length ? `<label class="land-check"><input type="checkbox" data-for-guild> Buy it for ${escape(v.guild!.name)}, from the guild's purse (${v.guild!.purse.toLocaleString()} CHROMA)</label>` : ''}
      </section>`;
  }

  private visitSection(p: PlotDetail): string {
    if (!p.held && !p.mark) {
      return `<section class="forge-section"><h3 class="forge-heading">Plot ${plotNumber(p.id)}</h3><p class="forge-hint">Free. The surveyor sells it at his table by the gate.</p></section>`;
    }
    const structures = p.structures ?? [];
    const listings = p.listings ?? [];
    const dojo = structures.find((s) => s.kind === 'dojo');
    const stalls = structures.some((s) => s.kind === 'stall' && s.state !== 'ruined');
    const shaper = this.land?.role === 'Shaper';
    return `
      <section class="forge-section">
        <h3 class="forge-heading">Plot ${plotNumber(p.id)}, ${escape(holderLine(p))}</h3>
        ${structures.length === 0 ? '<p class="forge-hint">Nothing built yet.</p>' : `<p class="forge-hint">${structures.map((s) => `${escape(s.name)} (${STATE_WORD[s.state].toLowerCase()})`).join(', ')}</p>`}
        ${stalls ? `
          <h3 class="forge-heading">Its stall</h3>
          ${listings.length === 0 ? '<p class="forge-hint">Nothing on the stall.</p>' : `
          <div class="forge-list">
            ${listings.map((l) => `
              <div class="forge-row">
                <div class="forge-row-info"><span class="forge-row-name">${escape(itemName(l.item, l.quantity))}</span><span class="forge-row-sub">${l.quantity} left at ${l.price.toLocaleString()} CHROMA each</span></div>
                <button type="button" class="forge-btn" data-shop="${escape(l.id)}" data-plot="${escape(p.id)}" ${this.events.coin() < l.price || this.waiting ? 'disabled' : ''}>Buy one</button>
              </div>`).join('')}
          </div>`}` : ''}
        ${dojo && dojo.state !== 'ruined' ? `
          <div class="forge-trial">
            <span>${shaper ? `Train a bout at the dojo for ${p.dojoFee ?? 0} CHROMA. It counts as a fight toward your next trial, once a day.` : 'The dojo trains Shapers.'}</span>
            ${shaper ? `<button type="button" class="forge-btn" data-train="${escape(p.id)}" ${this.events.coin() < (p.dojoFee ?? 0) || this.waiting ? 'disabled' : ''}>Train</button>` : ''}
          </div>` : ''}
      </section>`;
  }

  private yourSection(p: PlotDetail, standing: boolean, v: LandView): string {
    const structures = p.structures ?? [];
    const purse = p.purse ?? 0;
    const manage = p.manage ?? false;
    const rules = v.rules?.structures ?? [];
    const head = `Plot ${plotNumber(p.id)}${p.guild ? `, ${escape(p.guild)}'s` : ', yours'}`;
    const bill = p.bill ? `<p class="forge-hint ${p.unpaidDays ? 'land-warn' : ''}">${escape(billLine(purse, p.bill, p.unpaidDays ?? 0))}</p>` : '';
    const purseRow = `
      <div class="forge-trial">
        <span>The plot's purse holds <b>${purse.toLocaleString()}</b> CHROMA.</span>
        <input class="land-amount" type="number" min="1" step="1" value="50" data-amount="${escape(p.id)}" aria-label="Amount">
        <button type="button" class="forge-btn" data-deposit="${escape(p.id)}" ${this.waiting ? 'disabled' : ''}>Put in</button>
        ${manage ? `<button type="button" class="forge-btn forge-btn-quiet" data-withdraw="${escape(p.id)}" ${this.waiting || purse <= 0 ? 'disabled' : ''}>Take out</button>` : ''}
      </div>`;
    const rows = structures.map((s) => `
      <div class="forge-row">
        <div class="forge-row-info">
          <span class="forge-row-name">${escape(s.name)} <span class="forge-tag ${s.state === 'sound' ? 'forge-tag-on' : ''}">${escape(STATE_WORD[s.state])}</span></span>
          <span class="forge-row-sub">${s.upkeep} CHROMA a day upkeep${s.kind === 'mine' ? ` · ${s.stock} shards waiting` : ''}</span>
          <span class="forge-wear"><span class="forge-wear-fill" style="width:${Math.max(0, Math.min(100, s.condition))}%"></span></span>
        </div>
        <div class="forge-row-actions">
          ${s.kind === 'mine' && s.stock > 0 ? `<button type="button" class="forge-btn" data-collect="${escape(p.id)}" ${!standing || this.waiting ? 'disabled' : ''}>Take shards</button>` : ''}
          ${manage && s.repair > 0 ? `<button type="button" class="forge-btn forge-btn-quiet" data-repair="${escape(s.id)}" data-plot="${escape(p.id)}" ${!standing || purse < s.repair || this.waiting ? 'disabled' : ''}>Mend ${s.repair}</button>` : ''}
          ${manage ? `<button type="button" class="forge-btn forge-btn-quiet" data-demolish="${escape(s.id)}" data-plot="${escape(p.id)}" ${!standing || this.waiting ? 'disabled' : ''}>Pull down</button>` : ''}
        </div>
      </div>`).join('');
    const dojo = structures.find((s) => s.kind === 'dojo');
    const dojoRow = dojo && manage ? `
      <div class="forge-trial">
        <span>Your dojo charges Shapers ${p.dojoFee ?? 0} CHROMA a bout; those who work the plot train free.</span>
        <input class="land-amount" type="number" min="0" max="${v.rules?.dojoMax ?? 60}" step="1" value="${p.dojoFee ?? 0}" data-fee-amount="${escape(p.id)}" aria-label="Dojo fee">
        <button type="button" class="forge-btn forge-btn-quiet" data-fee="${escape(p.id)}" ${this.waiting ? 'disabled' : ''}>Set fee</button>
      </div>` : '';
    const stallOpen = structures.some((s) => s.kind === 'stall' && s.state !== 'ruined');
    const stall = stallOpen ? this.stallSection(p, standing, v) : '';
    const build = manage ? this.buildSection(p, standing, rules, purse) : '';
    return `
      <section class="forge-section">
        <h3 class="forge-heading">${head}</h3>
        ${!standing ? '<p class="forge-hint">Stand on the plot to build, mend or take from it.</p>' : ''}
        ${bill}${purseRow}
        ${structures.length ? `<div class="forge-list">${rows}</div>` : '<p class="forge-hint">Nothing built yet.</p>'}
        ${dojoRow}${stall}${build}
      </section>`;
  }

  private stallSection(p: PlotDetail, standing: boolean, v: LandView): string {
    const listings = p.listings ?? [];
    const carried = Object.entries(this.events.satchel()).filter(([, n]) => n > 0);
    const full = listings.length >= (v.rules?.stallLots ?? 6);
    return `
      <h3 class="forge-heading">Your stall</h3>
      <p class="forge-hint">Buyers pay the plot's purse; the Lord takes ${Math.round((v.rules?.stallTax ?? 0) * 100)}% of each sale.</p>
      ${listings.length ? `<div class="forge-list">${listings.map((l) => `
        <div class="forge-row">
          <div class="forge-row-info"><span class="forge-row-name">${escape(itemName(l.item, l.quantity))}</span><span class="forge-row-sub">${l.quantity} at ${l.price.toLocaleString()} CHROMA each</span></div>
          <button type="button" class="forge-btn forge-btn-quiet" data-unlist="${escape(l.id)}" data-plot="${escape(p.id)}" ${!standing || this.waiting ? 'disabled' : ''}>Take back</button>
        </div>`).join('')}</div>` : ''}
      ${carried.length && !full ? `
      <div class="forge-trial">
        <select class="forge-select" data-list-item>${carried.map(([item, n]) => `<option value="${escape(item)}">${escape(itemName(item, n))} (${n})</option>`).join('')}</select>
        <input class="land-amount" type="number" min="1" step="1" value="1" data-list-qty aria-label="How many">
        <input class="land-amount" type="number" min="1" step="1" value="20" data-list-price aria-label="Price each">
        <button type="button" class="forge-btn" data-list="${escape(p.id)}" ${!standing || this.waiting ? 'disabled' : ''}>Set out</button>
      </div>` : full ? '<p class="forge-hint">The stall is full.</p>' : '<p class="forge-hint">You carry nothing to sell.</p>'}`;
  }

  private buildSection(p: PlotDetail, standing: boolean, rules: readonly StructureRule[], purse: number): string {
    const structures = (p.structures ?? []).map((s) => ({ kind: s.kind, i: s.i, j: s.j, turned: s.turned }));
    const pick = this.pick;
    const kinds = KIND_ORDER.map((k) => rules.find((r) => r.kind === k)).filter((r): r is NonNullable<typeof r> => !!r);
    const choose = `
      <div class="forge-list">
        ${kinds.map((r) => {
          const count = structures.filter((s) => s.kind === r.kind).length;
          const full = count >= r.most;
          return `
          <div class="forge-row ${pick?.kind === r.kind ? 'forge-row-picked' : ''} ${full ? 'forge-row-locked' : ''}">
            <div class="forge-row-info">
              <span class="forge-row-name">${escape(r.name)} <span class="forge-tag">${r.cost} CHROMA</span></span>
              <span class="forge-row-sub">${escape(r.blurb)} ${r.upkeep} a day upkeep.${r.kind !== 'walls' ? ` Takes ${r.w} by ${r.d} of the plot's ${PLOT_GRID} by ${PLOT_GRID}.` : ''}</span>
            </div>
            <button type="button" class="forge-btn forge-btn-quiet" data-pick="${r.kind}" ${full || !standing || purse < r.cost ? 'disabled' : ''}>${pick?.kind === r.kind ? 'Cancel' : 'Build'}</button>
          </div>`;
        }).join('')}
      </div>`;
    let placer = '';
    if (pick && pick.kind !== 'walls') {
      const rows = gridCells(structures, pick.kind, pick.turned);
      const refusal = pick.i !== null && pick.j !== null ? placeRefusal(structures, pick.kind, pick.i, pick.j, pick.turned) : 'Pick the corner it stands from';
      placer = `
        <div class="land-placer">
          <p class="forge-hint">The road is to the ${(plotSite(p.id)?.face ?? 1) > 0 ? 'right' : 'left'}, and it faces the road. Pick the cell its lower left corner stands on.</p>
          <div class="land-grid" style="grid-template-columns: repeat(${PLOT_GRID}, 1fr)">
            ${rows.flat().map((c) => {
              const chosen = pick.i === c.i && pick.j === c.j;
              return `<button type="button" class="land-cell ${c.taken ? `land-cell-${c.taken}` : ''} ${c.fits ? 'land-cell-fits' : ''} ${chosen ? 'land-cell-chosen' : ''}" data-cell="${c.i},${c.j}" aria-label="Cell ${c.i + 1}, ${c.j + 1}" ${c.taken ? 'disabled' : ''}></button>`;
            }).join('')}
          </div>
          <div class="forge-trial">
            <button type="button" class="forge-btn forge-btn-quiet" data-turn>${pick.turned ? 'Turned' : 'Turn'} it</button>
            <span>${escape(refusal ?? 'It fits.')}</span>
            <button type="button" class="forge-btn" data-build ${refusal || this.waiting ? 'disabled' : ''}>Raise it</button>
          </div>
        </div>`;
    } else if (pick?.kind === 'walls') {
      placer = `<div class="forge-trial"><span>Walls go round the plot's edge with a gate to the road.</span><button type="button" class="forge-btn" data-build ${this.waiting ? 'disabled' : ''}>Raise them</button></div>`;
    }
    return `<h3 class="forge-heading">Build</h3><p class="forge-hint">Building is paid from the plot's purse.</p>${choose}${placer}`;
  }

  private guildBody(): string {
    const v = this.guild;
    if (!v) return '<p class="forge-hint">Reading the guild rolls.</p>';
    if (v.guest) return '<p class="forge-notice">Sign in to join a guild.</p>';
    const invite = v.invited ? `
      <div class="forge-trial">
        <span>${escape(v.invited.from)} invites you to join ${escape(v.invited.name)}.</span>
        <button type="button" class="forge-btn" data-accept="${escape(v.invited.guild)}" ${this.waiting ? 'disabled' : ''}>Join</button>
      </div>` : '';
    const g = v.guild;
    if (!g) {
      return `${invite}
        <section class="forge-section">
          <h3 class="forge-heading">Found a guild</h3>
          <p class="forge-hint">A guild shares a purse and may hold a plot of its own. Its members race for the Unnamed's last blow together: the share goes to the guild's purse. Founding costs ${v.fee} CHROMA, paid to the Lord.</p>
          <div class="forge-trial">
            <input class="land-name" type="text" minlength="${GUILD.nameMin}" maxlength="${GUILD.nameMax}" placeholder="Guild name" data-guild-name aria-label="Guild name">
            <button type="button" class="forge-btn" data-found ${this.events.coin() < v.fee || this.waiting ? 'disabled' : ''}>Found it</button>
          </div>
        </section>`;
    }
    const members = g.members.map((m) => `
      <div class="forge-row">
        <div class="forge-row-info"><span class="forge-row-name">${escape(m.mark)} ${m.founder ? '<span class="forge-tag forge-tag-on">Founder</span>' : ''} ${m.you ? '<span class="forge-tag">You</span>' : ''}</span></div>
        ${g.founder && !m.you && m.account ? `<button type="button" class="forge-btn forge-btn-quiet" data-dismiss="${escape(m.account)}" ${this.waiting ? 'disabled' : ''}>Dismiss</button>` : ''}
      </div>`).join('');
    const memberMarks = new Set(g.members.map((m) => m.mark));
    const strangers = v.here.filter((o) => !memberMarks.has(o.mark));
    const invites = g.founder && g.size < g.most ? `
      <h3 class="forge-heading">Invite</h3>
      ${strangers.length ? `<div class="land-plots">${strangers.map((o) => `<button type="button" class="forge-btn forge-btn-quiet" data-invite="${escape(o.id)}" ${this.waiting ? 'disabled' : ''}>${escape(o.mark)}</button>`).join('')}</div>`
        : '<p class="forge-hint">No one here to invite. Invite those who stand near you.</p>'}` : '';
    return `${invite}
      <section class="forge-section">
        <h3 class="forge-heading">${escape(g.name)}, ${g.size} of ${g.most}</h3>
        <div class="forge-trial">
          <span>The guild's purse holds <b>${g.purse.toLocaleString()}</b> CHROMA.</span>
          <input class="land-amount" type="number" min="1" step="1" value="50" data-guild-amount aria-label="Amount">
          <button type="button" class="forge-btn" data-give ${this.waiting ? 'disabled' : ''}>Put in</button>
          ${g.founder ? `<button type="button" class="forge-btn forge-btn-quiet" data-draw ${this.waiting || g.purse <= 0 ? 'disabled' : ''}>Take out</button>` : ''}
        </div>
        <div class="forge-list">${members}</div>
        ${invites}
        <button type="button" class="forge-btn forge-btn-quiet land-leave" data-leave ${this.waiting ? 'disabled' : ''}>Leave ${escape(g.name)}</button>
      </section>`;
  }

  // --- Clicks ---

  private bind(): void {
    const q = <T extends HTMLElement>(sel: string) => [...this.el.querySelectorAll<T>(sel)];
    const amount = (sel: string): number => Number(this.el.querySelector<HTMLInputElement>(sel)?.value);
    this.el.querySelector('.forge-close')?.addEventListener('click', () => this.close());
    for (const b of q('[data-page]')) b.addEventListener('click', () => {
      const page = b.dataset.page === 'guild' ? 'guild' : 'land';
      if (page === this.page) return;
      this.page = page; this.notice = ''; this.pick = null;
      this.render();
      this.events.send(page === 'land' ? 'land_open' : 'guild_open', {});
    });
    for (const b of q('[data-buy]')) b.addEventListener('click', () => {
      const guild = this.el.querySelector<HTMLInputElement>('[data-for-guild]')?.checked === true;
      this.act('land_buy', { plot: b.dataset.buy, guild });
    });
    for (const b of q('[data-deposit]')) b.addEventListener('click', () => this.act('land_deposit', { plot: b.dataset.deposit, amount: amount(`[data-amount="${b.dataset.deposit}"]`) }));
    for (const b of q('[data-withdraw]')) b.addEventListener('click', () => this.act('land_withdraw', { plot: b.dataset.withdraw, amount: amount(`[data-amount="${b.dataset.withdraw}"]`) }));
    for (const b of q('[data-collect]')) b.addEventListener('click', () => this.act('land_collect', { plot: b.dataset.collect }));
    for (const b of q('[data-repair]')) b.addEventListener('click', () => this.act('land_repair', { plot: b.dataset.plot, structure: b.dataset.repair }));
    for (const b of q('[data-demolish]')) b.addEventListener('click', () => this.act('land_demolish', { plot: b.dataset.plot, structure: b.dataset.demolish }));
    for (const b of q('[data-fee]')) b.addEventListener('click', () => this.act('land_fee', { plot: b.dataset.fee, fee: amount(`[data-fee-amount="${b.dataset.fee}"]`) }));
    for (const b of q('[data-train]')) b.addEventListener('click', () => this.act('land_train', { plot: b.dataset.train }));
    for (const b of q('[data-shop]')) b.addEventListener('click', () => this.act('land_shop', { plot: b.dataset.plot, listing: b.dataset.shop, quantity: 1 }));
    for (const b of q('[data-unlist]')) b.addEventListener('click', () => this.act('land_unlist', { plot: b.dataset.plot, listing: b.dataset.unlist }));
    for (const b of q('[data-list]')) b.addEventListener('click', () => this.act('land_list', {
      plot: b.dataset.list, item: this.el.querySelector<HTMLSelectElement>('[data-list-item]')?.value ?? '',
      quantity: amount('[data-list-qty]'), price: amount('[data-list-price]'),
    }));
    for (const b of q('[data-pick]')) b.addEventListener('click', () => {
      const kind = b.dataset.pick;
      if (!isStructureKind(kind)) return;
      this.pick = this.pick?.kind === kind ? null : { kind, turned: false, i: null, j: null };
      this.render();
    });
    for (const b of q('[data-cell]')) b.addEventListener('click', () => {
      if (!this.pick) return;
      const [i, j] = (b.dataset.cell ?? '').split(',').map(Number);
      this.pick = { ...this.pick, i: i ?? null, j: j ?? null };
      this.render();
    });
    this.el.querySelector('[data-turn]')?.addEventListener('click', () => {
      if (!this.pick) return;
      this.pick = { ...this.pick, turned: !this.pick.turned };
      this.render();
    });
    this.el.querySelector('[data-build]')?.addEventListener('click', () => {
      const here = this.land?.here;
      const pick = this.pick;
      if (!here || !pick) return;
      this.act('land_build', { plot: here.id, kind: pick.kind, i: pick.i ?? 0, j: pick.j ?? 0, turned: pick.turned });
    });
    // The guild page.
    this.el.querySelector('[data-found]')?.addEventListener('click', () => this.act('guild_found', { name: this.el.querySelector<HTMLInputElement>('[data-guild-name]')?.value ?? '' }));
    for (const b of q('[data-accept]')) b.addEventListener('click', () => this.act('guild_accept', { guild: b.dataset.accept }));
    for (const b of q('[data-invite]')) b.addEventListener('click', () => this.act('guild_invite', { player: b.dataset.invite }));
    for (const b of q('[data-dismiss]')) b.addEventListener('click', () => this.act('guild_dismiss', { account: b.dataset.dismiss }));
    this.el.querySelector('[data-give]')?.addEventListener('click', () => this.act('guild_deposit', { amount: amount('[data-guild-amount]') }));
    this.el.querySelector('[data-draw]')?.addEventListener('click', () => this.act('guild_withdraw', { amount: amount('[data-guild-amount]') }));
    this.el.querySelector('[data-leave]')?.addEventListener('click', () => this.act('guild_leave', {}));
    // Typing in the window's fields does not walk the hero.
    for (const input of q<HTMLInputElement>('input, select')) input.addEventListener('keydown', (e) => e.stopPropagation());
  }
}
