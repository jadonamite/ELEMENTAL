import { DIG_SQUARES, SETTLEMENTS, TREASURE, digSquare, groundAt, landHeight, nationLandOf, rumourKind, rumourTarget, rumourWhen, rumourWords, squareAt, type DigSquare } from '../../../shared/src/index.js';
import type { BoardRumours, SealedRumour } from '../economy/api.js';
import type { NoticeBoardRumours } from '../economy/notice-board-window.js';
import { Vector3 } from 'three';
import type { ContextOffer } from '../ui/context-action.js';

/**
 * A map the player carries, as the room sends it: the square and the spot it marks. A map on chain
 * comes with no spot: the player's wallet reads it from cache `cacheId` here in the browser.
 */
export interface HeldMap {
  id: number; cacheId?: number; square: string; name: string; near: string;
  cornerX: number; cornerZ: number; size: number; spot: { x: number; z: number } | null; drawnAt: number;
  onChain?: boolean; pending?: boolean;
  /** When the mark washes out if the cache is still in the ground. */
  fadesAt?: number;
}

/** What the treasure maps need from the player's chain session, when the world is on chain. */
export interface MapsChain {
  buyRumour(id: number): Promise<{ kind: number; target: number; at: number }>;
  readMapSpot(cacheId: number): Promise<{ x: number; z: number }>;
  /** Hands a map under wax to another player's wallet. */
  handMap(mapId: number, to: string): Promise<void>;
}

/** A rumour's words from its decrypted roll, as the board shows a ledger rumour that was paid for. */
export function chainRumourRead(roll: { kind: number; target: number; at: number }, now: number): { words: string; at: number; when: string } {
  const kind = rumourKind(roll.kind)?.id;
  const target = rumourTarget(roll.target)?.id;
  if (!kind || !target) throw new Error('The rumour read back as nothing the board knows');
  return { words: rumourWords(kind, target), at: roll.at, when: rumourWhen(roll.at, now) };
}

interface Room { send(type: string, message: unknown): void; on(type: string, fn: (m: any) => void): void }

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Which way and how far, in plain words, from one nation-global point to another (north is -z). */
export function bearing(from: { x: number; z: number }, to: { x: number; z: number }): string {
  const dx = to.x - from.x, dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 6) return 'right here';
  const a = (Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2);
  const way = COMPASS[Math.round(a / (Math.PI / 4)) % 8]!;
  return d < 1000 ? `${Math.round(d / 10) * 10} m ${way}` : `${(d / 1000).toFixed(1)} km ${way}`;
}

/**
 * The map as drawn: the ground of its square shaded by height, `cells` a side, each cell 0 (low) to 1
 * (high), with the mark's cell. A pure function, so the drawing can be checked without a page.
 */
export function sketch(map: Pick<HeldMap, 'cornerX' | 'cornerZ' | 'size' | 'spot'> & { square?: string }, cells = 32): { shade: number[]; mark: { i: number; j: number } | null } {
  const step = map.size / cells;
  const h: number[] = [];
  // A square out on another nation's land is inked from that land's ground.
  const land = nationLandOf(map.square ? digSquare(map.square)?.zone : null);
  const height = (x: number, z: number) => (land ? landHeight(land, x, z) : groundAt(x, z).height);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) h.push(height(map.cornerX + (i + 0.5) * step, map.cornerZ + (j + 0.5) * step));
  const lo = Math.min(...h), hi = Math.max(...h);
  return {
    shade: h.map((v) => (hi - lo < 0.5 ? 0.5 : (v - lo) / (hi - lo))),
    mark: map.spot ? { i: Math.min(cells - 1, Math.floor(map.spot.x / step)), j: Math.min(cells - 1, Math.floor(map.spot.z / step)) } : null,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Words for a map whose ink is running out (within three days), or null while it is fresh. */
export function fadeWords(fadesAt: number | undefined, now: number): string | null {
  if (fadesAt === undefined) return null;
  const left = fadesAt - now;
  if (left > 3 * DAY_MS) return null;
  if (left <= 0) return 'The ink has all but gone.';
  const days = Math.ceil(left / DAY_MS);
  return days <= 1 ? 'The ink is fading: dig it up today.' : `The ink is fading: dig it up within ${days} days.`;
}

/** The settlement a square lies beside, for the words under the map. */
const nearest = (s: DigSquare) => SETTLEMENTS.reduce((a, b) =>
  Math.hypot(b.x + b.dx - s.cornerX, b.z + b.dz - s.cornerZ) < Math.hypot(a.x + a.dx - s.cornerX, a.z + a.dz - s.cornerZ) ? b : a);

/** Whether the hero stands on the land that holds a square, so a bearing between the two makes sense. */
const sameLand = (s: DigSquare | undefined, at: { zone?: string | null }): boolean => (s?.zone ?? null) === (at.zone ?? null);

/** Shown offline (`?maps=sample`), so a screenshot can show the window. */
export function sampleMaps(): HeldMap[] {
  return DIG_SQUARES.slice(0, 2).map((s, i) => ({ id: i + 1, square: s.id, name: s.name, near: s.near, cornerX: s.cornerX, cornerZ: s.cornerZ, size: s.size, spot: { x: 40 + i * 30, z: 70 - i * 20 }, drawnAt: 0 }));
}

export interface TreasureMapsOptions {
  notice(text: string): void;
  /**
   * Where the hero stands: nation-global on the IGNIS land (no `zone`), or in a home town's metres with that
   * town's `zone` out on AQUES, TERRA or AURA land; null elsewhere.
   */
  here(): { x: number; z: number; zone?: string | null } | null;
  /** A chest the dig turned up is lying at the hero's feet. */
  dug?(): void;
  /** The player's chain session, started only when a rumour or map is on chain. */
  chain?(): Promise<MapsChain | null>;
  /** The player standing close enough to take a map from the hero, if any. */
  nearby?(): { id: string; name: string } | null;
}

/**
 * Treasure maps in the player's hands (BUILD-LIST 7): read them with M, walk to the marked square, and
 * dig with E inside it. The room judges every dig where it has the player standing.
 */
export class TreasureMaps {
  maps: HeldMap[] = [];
  private room: Room | null = null;
  private readonly root: HTMLDivElement;
  private readonly onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape' && this.isOpen) { e.preventDefault(); this.close(); } };
  private digging = false;

  constructor(private readonly o: TreasureMapsOptions, maps: HeldMap[] = []) {
    this.maps = maps;
    this.root = document.createElement('div');
    this.root.className = 'treasure-maps';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Treasure maps');
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey, { capture: true });
  }

  get isOpen(): boolean { return !this.root.hidden; }

  goOnline(room: Room): void {
    this.room = room;
    room.on('maps', (m) => { this.take(m.maps ?? []); });
    room.on('map_found', (m) => {
      this.take(m.maps ?? this.maps);
      this.o.notice(`A treasure map was folded inside the chest: ${m.name}. Press M to read it.`);
    });
    room.on('map_reply', (m) => {
      if (!m.ok) { this.o.notice(m.error ?? 'The board could not be read'); return; }
      this.o.notice(`You take the map from the board: ${m.name}. Press M to read it.`);
    });
    room.on('dig_result', (m) => {
      this.digging = false;
      if (!m.ok) { this.o.notice(m.error ?? 'You cannot dig here'); return; }
      this.o.notice(m.line);
      // A dig on chain is answered twice: now, and when the contract's verdict is proven.
      if (m.pending) { this.digging = true; return; }
      if (m.found) this.o.dug?.();
    });
    room.on('map_handed', (m) => { void this.handed(m); });
    room.on('map_given', (m) => {
      this.o.notice(`The traveller beside you hands you a map: ${m.name}. Press M to read it.`);
    });
    room.on('rumour_reply', (m) => this.rumourAnswers.shift()?.(m));
    room.on('map_bought', (m) => this.mapAnswers.shift()?.(m));
    room.send('maps', {});
  }

  /** Spots read from the wallet, by cache, so a map on chain is read once. */
  private readonly spots = new Map<number, { x: number; z: number }>();
  private reading = new Set<number>();

  /** The room's list of maps: those on chain get their spot from the wallet, in the background. */
  private take(maps: HeldMap[]): void {
    this.maps = maps.map((m) => (m.spot || m.cacheId === undefined ? m : { ...m, spot: this.spots.get(m.cacheId) ?? null }));
    if (this.isOpen) this.render();
    for (const m of this.maps) if (!m.spot && m.onChain && !m.pending && m.cacheId !== undefined) void this.readSpot(m.cacheId);
  }

  private async readSpot(cacheId: number): Promise<void> {
    if (this.reading.has(cacheId)) return;
    this.reading.add(cacheId);
    try {
      const chain = await this.o.chain?.();
      if (!chain) return;
      const spot = await chain.readMapSpot(cacheId);
      this.spots.set(cacheId, spot);
      this.maps = this.maps.map((m) => (m.cacheId === cacheId ? { ...m, spot } : m));
      if (this.isOpen) this.render();
    } catch (e) {
      this.o.notice(e instanceof Error ? `The map's seal would not open: ${e.message}` : 'The map\'s seal would not open');
    } finally {
      this.reading.delete(cacheId);
    }
  }

  private handing = false;

  /** Hands map `mapId` to the player standing beside the hero. */
  handOn(mapId: number, to: { id: string; name: string }): void {
    if (!this.room || this.handing) return;
    this.handing = true;
    this.room.send('map_hand', { map: mapId, with: to.id });
    setTimeout(() => { this.handing = false; }, 8000);
  }

  /** The room's answer: done, refused, or "your wallet hands it on" for a map under wax. */
  private async handed(m: { ok: boolean; error?: string; name?: string; map?: number; with?: string; sign?: { mapId: number; to: string } }): Promise<void> {
    if (!m.ok) { this.handing = false; this.o.notice(m.error ?? 'The map stayed with you'); return; }
    if (!m.sign) {
      this.handing = false;
      this.o.notice(`You hand the map over: ${m.name}.`);
      return;
    }
    try {
      const chain = await this.o.chain?.();
      if (!chain) throw new Error('Your purse is still waking. Try again in a moment');
      this.o.notice('You break the wax and hand the map over…');
      await chain.handMap(m.sign.mapId, m.sign.to);
      this.room?.send('map_hand_sealed', { map: m.map, with: m.with });
    } catch (e) {
      this.handing = false;
      this.o.notice(e instanceof Error ? `The map stayed with you: ${e.message}` : 'The map stayed with you');
    }
  }

  private mapAnswers: Array<(m: { ok: boolean; error?: string; name?: string }) => void> = [];

  /** Buys a surveyor's map at the map seller's stall; the room checks the player stands at it. */
  buyMap(): Promise<string> {
    if (!this.room) return Promise.reject(new Error('Maps need the world online'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('The keeper did not answer')), 8000);
      this.mapAnswers.push((m) => {
        clearTimeout(t);
        if (m.ok) resolve(`The keeper inks you a map: ${m.name}. Press M to read it.`);
        else reject(new Error(m.error ?? 'The keeper could not draw you a map'));
      });
      this.room!.send('buy_map', {});
    });
  }

  /** The map seller's row at her stall. */
  surveyor(): { stall: string; price: number; buy(): Promise<string> } {
    return { stall: TREASURE.mapSeller, price: TREASURE.mapPrice, buy: () => this.buyMap() };
  }

  /** Takes the map pinned to the notice board (the board's own button). */
  takePinned(): void { this.room?.send('take_map', {}); }

  private rumourAnswers: Array<(m: { ok: boolean; error?: string; rumour?: SealedRumour }) => void> = [];

  /** Pays at the board to read a sealed rumour early; the room checks the player stands at it. */
  buyRumour(id: number): Promise<SealedRumour> {
    if (!this.room) return Promise.reject(new Error('Rumours need the world online'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('The board did not answer')), 8000);
      this.rumourAnswers.push((m) => { clearTimeout(t); if (m.ok && m.rumour) resolve(m.rumour); else reject(new Error(m.error ?? 'The rumour could not be bought')); });
      this.room!.send('buy_rumour', { id });
    });
  }

  /** Rumours that Rumours.sol holds, as the board last listed them: paid for from the wallet. */
  private chainRumours = new Set<number>();
  /** Rumours this wallet paid for, read back here, by id. */
  private readonly chainReads = new Map<number, { kind: number; target: number; at: number }>();

  /** Pays for a rumour on chain from the wallet and reads it in the browser. */
  private async buyOnChain(id: number): Promise<SealedRumour> {
    const chain = await this.o.chain?.();
    if (!chain) throw new Error('Your purse is still waking. Try the board again in a moment');
    const roll = await chain.buyRumour(id);
    this.chainReads.set(id, roll);
    return { id, seal: '', sealedAt: 0, price: 0, read: chainRumourRead(roll, Date.now()) };
  }

  /** The notice board's rumour section: read over HTTP, bought and taken through the room. */
  board(read: () => Promise<BoardRumours | null>): NoticeBoardRumours {
    return {
      read: async () => {
        if (!this.room) return null;
        const board = await read();
        if (!board) return board;
        this.chainRumours = new Set(board.sealed.filter((r) => r.onChain).map((r) => r.id));
        // A rumour this wallet paid for shows its words, as a ledger rumour does.
        const now = Date.now();
        return { ...board, sealed: board.sealed.map((r) => { const roll = this.chainReads.get(r.id); return roll && !r.read ? { ...r, read: chainRumourRead(roll, now) } : r; }) };
      },
      buy: (id) => (this.chainRumours.has(id) ? this.buyOnChain(id) : this.buyRumour(id)),
      takeMap: () => this.takePinned(),
    };
  }

  /** The map whose square the hero stands in, if they hold one. */
  mapHere(): HeldMap | null {
    const at = this.o.here();
    if (!at) return null;
    const s = squareAt(at.x, at.z, at.zone ?? null);
    return s ? this.maps.find((m) => m.square === s.id) ?? null : null;
  }

  private readonly offerAt = new Vector3();

  /** Over the hero's head (scene position) when they stand in a square one of their maps marks. */
  contextOffer(hero: { x: number; y: number; z: number }): ContextOffer | null {
    if (this.isOpen || !this.mapHere()) return null;
    return { verb: 'Dig for the cache', at: this.offerAt.set(hero.x, hero.y + 2.2, hero.z), act: () => this.dig() };
  }

  dig(): void {
    if (!this.room) { this.o.notice('Digging needs the world online.'); return; }
    if (this.digging) return;
    this.digging = true;
    this.room.send('dig', {});
    setTimeout(() => { this.digging = false; }, 4000);
  }

  toggle(): void { if (this.isOpen) this.close(); else this.open(); }

  open(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    document.querySelector<HTMLCanvasElement>('canvas')?.focus();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, { capture: true });
    this.root.remove();
  }

  private render(): void {
    this.root.replaceChildren();
    const panel = document.createElement('div');
    panel.className = 'treasure-maps-panel';
    const head = document.createElement('div');
    head.className = 'treasure-maps-head';
    const title = document.createElement('h2');
    title.textContent = 'Treasure maps';
    const close = document.createElement('button');
    close.type = 'button'; close.textContent = 'Close';
    close.addEventListener('click', () => this.close());
    head.append(title, close);
    panel.appendChild(head);
    if (this.maps.length === 0) {
      const p = document.createElement('p');
      p.className = 'treasure-maps-empty';
      p.textContent = 'You carry no maps. Now and then a fallen foe\'s chest holds one, and a cache rumour pins one to the notice board.';
      panel.appendChild(p);
    }
    const here = this.o.here();
    const list = document.createElement('div');
    list.className = 'treasure-maps-list';
    for (const m of this.maps) list.appendChild(this.card(m, here));
    panel.appendChild(list);
    this.root.appendChild(panel);
  }

  private card(m: HeldMap, standing: { x: number; z: number; zone?: string | null } | null): HTMLElement {
    const here = standing && sameLand(digSquare(m.square), standing) ? standing : null;
    const card = document.createElement('figure');
    card.className = 'treasure-map';
    const canvas = document.createElement('canvas');
    const px = 192;
    canvas.width = px; canvas.height = px;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const cells = 32, c = px / cells;
      const { shade, mark } = sketch(m, cells);
      for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
        const v = shade[j * cells + i]!;
        // Parchment, darker where the ground is low, as an old surveyor inks hollows.
        const r = Math.round(214 - (1 - v) * 54), g = Math.round(190 - (1 - v) * 58), b = Math.round(140 - (1 - v) * 50);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(i * c, j * c, c + 0.5, c + 0.5);
      }
      ctx.strokeStyle = 'rgba(70, 40, 20, 0.55)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, px - 2, px - 2);
      if (mark) {
        const x = (mark.i + 0.5) * c, y = (mark.j + 0.5) * c;
        ctx.strokeStyle = '#8f1d14';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x - 9, y - 9); ctx.lineTo(x + 9, y + 9); ctx.moveTo(x + 9, y - 9); ctx.lineTo(x - 9, y + 9); ctx.stroke();
      } else {
        // Sealed: a wax disc over the square until the wallet has read the mark.
        ctx.fillStyle = 'rgba(143, 29, 20, 0.85)';
        ctx.beginPath(); ctx.arc(px / 2, px / 2, 22, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(90, 15, 10, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(px / 2, px / 2, 15, 0, Math.PI * 2); ctx.stroke();
      }
      // North at the top, as every map in IGNIS is drawn.
      ctx.fillStyle = 'rgba(70, 40, 20, 0.8)';
      ctx.font = 'bold 13px serif';
      ctx.fillText('N', px / 2 - 4, 16);
      if (here && here.x >= m.cornerX && here.x < m.cornerX + m.size && here.z >= m.cornerZ && here.z < m.cornerZ + m.size) {
        ctx.fillStyle = '#1d4f8f';
        ctx.beginPath(); ctx.arc((here.x - m.cornerX) / m.size * px, (here.z - m.cornerZ) / m.size * px, 5, 0, Math.PI * 2); ctx.fill();
      }
    }
    const cap = document.createElement('figcaption');
    const name = document.createElement('strong');
    name.textContent = m.name;
    const where = document.createElement('span');
    const s = digSquare(m.square);
    const centre = { x: m.cornerX + m.size / 2, z: m.cornerZ + m.size / 2 };
    const near = s && !s.zone ? nearest(s) : null;
    where.textContent = here
      ? `The square lies ${bearing(here, centre)} of you.`
      : near ? `Out past ${near.name}, ${bearing({ x: near.x + near.dx, z: near.z + near.dz }, centre)} of it.`
      : s?.zone ? `Out past ${s.near}.` : '';
    const how = document.createElement('span');
    how.className = 'treasure-map-how';
    how.textContent = m.spot ? 'Stand on the mark and press E to dig.'
      : m.pending ? 'The surveyor\'s ink is still drying on this map.'
      : 'The mark is under wax. It shows once the wax gives way.';
    cap.append(name, where, how);
    const fading = fadeWords(m.fadesAt, Date.now());
    if (fading) {
      const fade = document.createElement('span');
      fade.className = 'treasure-map-fading';
      fade.textContent = fading;
      cap.appendChild(fade);
    }
    const beside = this.o.nearby?.();
    if (beside && this.room && !m.pending) {
      const give = document.createElement('button');
      give.type = 'button';
      give.className = 'treasure-map-hand';
      give.textContent = 'Hand to the traveller beside you';
      give.addEventListener('click', () => { this.handOn(m.id, beside); this.close(); });
      cap.appendChild(give);
    }
    card.append(canvas, cap);
    return card;
  }
}
