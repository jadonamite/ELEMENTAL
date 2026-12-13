import type RAPIER from '@dimforge/rapier3d-compat';
import { type Scene, Vector3 } from 'three';
import type { ContextOffer } from '../ui/context-action.js';
import {
  economyAvailable,
  fetchBalance,
  fetchSatchel,
  fetchOpenBounties,
  fetchStanding,
  fetchWornArmour,
  isGuestSession,
  reportBrawlSeen,
  reportSentrySaw,
  reportDeath,
  reportKill,
  fetchMerchantMind,
  fetchDailyChronicle,
  fetchDeclaration,
  declareAtGate,
  EconomyError,
} from './api.js';
import type { HaggleReply, LootPile, Merchant, Quote, SentryFine, Standing } from './api.js';
import { CountingHouseWindow } from './counting-house-window.js';
import { httpDoor, RoomDoor, type DrinkResult, type MoneyDoor, type RoomChannel, type TradeState } from './door.js';
import { describeLoot, itemName } from './items.js';
import { NoticeBoardWindow, type NoticeBoardRumours } from './notice-board-window.js';
import { SatchelWindow } from './satchel-window.js';
import { ShopWindow, type ShopWindowEvents } from './shop-window.js';
import { TradeWindow } from './trade-window.js';
import { isOutlawHolder, onGround, placesFor, PLACE_REACH, TRADE_REACH, SINDR_MERCHANTS } from '../../../shared/src/index.js';
import { stallsShut } from '../../../shared/src/net/clock.js';
import { WorldLoot } from './world-loot.js';
import { chainSession, incoming, type ChainNews, type ChainSession } from '../zama/chain.js';
import { gateNotice, type GateNews } from './gate-news.js';

// The money loop in the town: loot that falls where enemies die, picked up by walking over it, sold at
// the market stalls, banked at counting houses, read on the notice board, and traded hand to hand with
// other players.

// What each kind of fighter in the town counts as for the loot rules.
const LOOT_KIND: Record<string, string> = {
  brawler: 'miscreant',
  armed: 'robber',
  bender: 'soldier',
  husk: 'monster',
};

export interface NearbyPlayerInfo {
  id: string;
  name: string;
  position: Vector3;
}

export interface TownEconomyEvents {
  notice(text: string): void;
  standingChanged(standing: Standing): void;
  wornChanged?(worn: { item: string | null; outfit: string; armour: number }): void;
  /** How dark the world is, 0 by day, 1 at night. The market closes at night. */
  nightness(): number;
  /** A fallen enemy dropped what it carried at (x, z). */
  lootDropped?(x: number, z: number): void;
  /** Opens a talk with a shop's keeper, from the shop window. */
  talkToKeeper?(merchantId: string): void;
  /** The player opened a stall that is trading: its state and a buy quote per shelf. */
  stallOpened?(merchant: Merchant, buyQuotes: readonly (Quote | null)[]): void;
  /** The player bought from a stall. */
  stallBought?(merchant: Merchant): void;
  /** A stall bought from the player. */
  stallSold?(merchant: Merchant): void;
  /** A loot pile was claimed. */
  lootClaimed?(pileId: string): void;
  /** The hero's death left a pile: on the ground, or held by the outlaw who killed them. */
  deathDropped?(pile: LootPile): void;
  /** The outlaw holding the hero's drop was killed; it now lies where he fell. */
  dropReleased?(pile: LootPile): void;
  /** The notice board's rumours and pinned maps, when the world is online. */
  board?: NoticeBoardRumours;
  /** The map seller's surveyor's maps, when the world is online. */
  surveyor?: ShopWindowEvents['surveyor'];
}

export class TownEconomy {
  readonly enabled: boolean;
  private items: Record<string, number> = {};
  private coin = 0;
  private accountId: string | null = null;
  private worn: { item: string | null; outfit: string; armour: number } = { item: null, outfit: 'rags', armour: 0 };
  readonly loot: WorldLoot | null = null;
  private readonly shop: ShopWindow | null = null;
  private readonly countingHouse: CountingHouseWindow | null = null;
  private readonly noticeBoard: NoticeBoardWindow | null = null;
  private readonly tradeWindow: TradeWindow | null = null;
  private readonly satchelWindow: SatchelWindow | null = null;
  private nearStall: string | null = null;
  private readonly lastBarkTimeByStall = new Map<string, number>();
  private stallAt: Vector3 | null = null;
  private nearHouse: string | null = null;
  private houseAt: Vector3 | null = null;
  private nearBoard = false;
  private boardAt: Vector3 | null = null;
  private nearPlayer: NearbyPlayerInfo | null = null;
  private playerAt: Vector3 | null = null;
  private incomingTrade: { id: string; name: string; at: Vector3 } | null = null;
  private getNearbyPlayers: (() => NearbyPlayerInfo[]) | null = null;
  private readonly offerAt = new Vector3();
  private readonly houseOfferAt = new Vector3();
  private readonly boardOfferAt = new Vector3();
  private readonly playerOfferAt = new Vector3();
  private standingNow: Standing = { redFlags: 0, hasBounty: false };
  private door: MoneyDoor = httpDoor;
  /** True once the server has told us the purse at least once. */
  private known = false;
  /** A signed-in player's coin lives on chain once this is set; the server ledger no longer holds it. */
  private chain: ChainSession | null = null;
  private chainOff: (() => void) | null = null;
  private landedOff: (() => void) | null = null;
  /** The room said this player's coin lives on chain (their wallet's), before the wallet itself has started. */
  private onChain = false;
  /** The pile an outlaw took from the hero, while he holds it. */
  private heldDrop: string | null = null;

  constructor(
    scene: Scene,
    world: RAPIER.World,
    private readonly zone: string,
    private readonly nation: string,
    private readonly events: TownEconomyEvents,
  ) {
    this.enabled = economyAvailable();
    if (!this.enabled) return;

    this.loot = new WorldLoot(scene, world, zone, {
      picked: (text) => events.notice(text),
      satchelChanged: () => void this.refresh(),
      // A refusal reaches WorldLoot, which shows the server's reason and keeps the pile: nothing is taken that the server kept.
      claim: async (pileId, x, z) => {
        const res = await this.door.claim(pileId, x, z);
        this.events.lootClaimed?.(pileId);
        return res;
      },
      chestFound: (pileId) => {
        void this.chain?.refresh();
        void this.satchelWindow?.showChest(pileId);
      },
    });
    this.shop = new ShopWindow({
      satchel: () => this.items,
      coin: () => this.purseCoin,
      changed: () => this.refresh(),
      trade: (action, merchantId, item) => this.shuttered
        ? Promise.reject(new Error('The stalls are shuttered for the night'))
        : this.door.trade(action, merchantId, item, 1),
      haggle: (side, merchantId, item, price) => this.haggle(side, merchantId, item, price),
      talk: (merchantId) => this.events.talkToKeeper?.(merchantId),
      opened: (merchant, quotes) => this.events.stallOpened?.(merchant, quotes),
      bought: (merchant) => this.events.stallBought?.(merchant),
      sold: (merchant) => this.events.stallSold?.(merchant),
      ...(events.surveyor ? { surveyor: events.surveyor } : {}),
    });
    this.countingHouse = new CountingHouseWindow({
      coin: () => this.purseCoin,
      accountId: () => this.accountId,
      changed: () => this.refresh(),
      deposit: (houseId, amount) => this.door.deposit(houseId, amount),
      withdraw: (houseId, noteId) => this.door.withdraw(houseId, noteId),
      notes: (houseId) => this.door.notes(houseId, this.accountId ?? undefined),
      isGuest: () => isGuestSession(),
      chain: () => this.chain,
    });
    this.noticeBoard = new NoticeBoardWindow({
      standing: () => this.standingNow,
      accountId: () => this.accountId,
      bounties: () => fetchOpenBounties(),
      chronicle: () => fetchDailyChronicle(),
      ...(events.board ? { rumours: events.board } : {}),
      isGuest: () => isGuestSession(),
    });
    this.tradeWindow = new TradeWindow({
      coin: () => this.purseCoin,
      satchel: () => this.items,
      changed: () => this.refresh(),
      offer: (partnerId, chroma, items) => this.door.offerTrade(partnerId, chroma, items),
      accept: () => this.door.acceptTrade(),
      cancel: () => this.door.cancelTrade(),
      listen: (handler) => this.door.listenTrade(handler),
      isGuest: () => isGuestSession(),
    });
    this.satchelWindow = new SatchelWindow({
      satchel: () => this.satchelView,
      coin: () => (this.chain && this.chain.view.purse === null ? null : this.purseCoin),
      chests: () => this.chain?.view.chests ?? [],
      openChest: (pileId) => this.openChest(pileId),
      worn: () => this.worn,
      wear: (item) => this.wear(item),
      changed: () => this.refresh(),
      declaration: () => (this.chain?.declares ? Promise.reject(new Error('sealed')) : fetchDeclaration().then((d) => d?.value ?? null)),
      declare: (value) => this.declare(value),
    });
    void this.start();
  }

  /** What the player carries, as robbers judge it: coin, plus the number of items as weight. */
  get carried(): { chroma: number; weight: number } | null {
    if (!this.enabled || !this.known) return null;
    const weight = Object.values(this.items).reduce((sum, n) => sum + n, 0);
    return { chroma: this.purseCoin, weight };
  }

  get satchelItems(): Record<string, number> {
    return { ...this.items };
  }

  /** Red flags and bounty as the server last told us. */
  get standing(): Standing {
    return this.standingNow;
  }

  get shopOpen(): boolean {
    return this.shop?.isOpen ?? false;
  }

  get countingHouseOpen(): boolean {
    return this.countingHouse?.isOpen ?? false;
  }

  get tradeOpen(): boolean {
    return this.tradeWindow?.isOpen ?? false;
  }

  get noticeBoardOpen(): boolean {
    return this.noticeBoard?.isOpen ?? false;
  }

  get satchelOpen(): boolean {
    return this.satchelWindow?.isOpen ?? false;
  }

  get wornArmour(): { item: string | null; outfit: string; armour: number } {
    return this.worn;
  }

  openSatchel(): void {
    void this.satchelWindow?.open();
  }

  closeSatchel(): void {
    this.satchelWindow?.close();
  }

  toggleSatchel(): void {
    this.satchelWindow?.toggle();
  }

  /** Drinks a potion from the satchel; says why not when there is none. */
  async drink(): Promise<DrinkResult> {
    if (!this.enabled || (this.items.potion ?? 0) < 1) throw new EconomyError('You carry no potion', 400);
    const result = await this.door.drink();
    await this.refresh();
    return result;
  }

  async wear(itemId: string | null): Promise<{ item: string | null; outfit: string; armour: number }> {
    const result = await this.door.wear(itemId);
    this.worn = result;
    this.events.wornChanged?.(result);
    this.events.notice(result.item ? `Put on ${itemName(result.item)}` : 'Took off armour');
    await this.refresh();
    return result;
  }

  /** The market is shut once the world is dark enough; the stalls' shutters are already down. */
  private get shuttered(): boolean {
    return stallsShut(this.events.nightness());
  }

  openShop(merchantId?: string): void {
    const id = merchantId ?? this.nearStall ?? placesFor(this.zone).stalls[0]?.id;
    if (id) void this.shop?.open(id);
  }

  closeShop(): void {
    this.shop?.close();
  }

  openCountingHouse(houseId?: string): void {
    const id = houseId ?? this.nearHouse ?? placesFor(this.zone).countingHouses[0]?.id;
    if (id) void this.countingHouse?.open(id);
  }

  openNoticeBoard(): void {
    void this.noticeBoard?.open();
  }

  openTrade(partnerId: string, partnerName?: string): void {
    if (this.incomingTrade?.id === partnerId) this.incomingTrade = null;
    this.tradeWindow?.open(partnerId, partnerName);
  }

  /** `standing` is false while the hero lies fallen: a body picks nothing up, not even its own drop beneath it. */
  update(dt: number, hero: Vector3, standing: boolean): void {
    if (!this.enabled) return;
    this.loot?.update(dt, hero, standing);

    const places = placesFor(this.zone);
    const stall = places.stalls.find((s) => Math.hypot(hero.x - s.x, hero.z - s.z) < PLACE_REACH);
    const prevStall = this.nearStall;
    this.nearStall = stall?.id ?? null;
    this.stallAt = stall ? this.offerAt.set(stall.x, hero.y + 1.6, stall.z) : null;
    if (stall && stall.id !== prevStall) {
      void this.checkStallBark(stall.id);
    }

    const house = places.countingHouses.find((h) => Math.hypot(hero.x - h.x, hero.z - h.z) < PLACE_REACH);
    this.nearHouse = house?.id ?? null;
    this.houseAt = house ? this.houseOfferAt.set(house.x, hero.y + 1.6, house.z) : null;

    const board = places.noticeBoard;
    this.nearBoard = board ? Math.hypot(hero.x - board.x, hero.z - board.z) < PLACE_REACH : false;
    this.boardAt = board && this.nearBoard ? this.boardOfferAt.set(board.x, hero.y + 2.2, board.z) : null;

    if (this.getNearbyPlayers) {
      const players = this.getNearbyPlayers();
      const p = players.find((other) => Math.hypot(hero.x - other.position.x, hero.z - other.position.z) <= TRADE_REACH);
      this.nearPlayer = p ?? null;
      this.playerAt = p ? this.playerOfferAt.set(p.position.x, p.position.y + 2.1, p.position.z) : null;
    } else {
      this.nearPlayer = null;
      this.playerAt = null;
    }
  }

  private async checkStallBark(merchantId: string): Promise<void> {
    if (this.shuttered) return;
    const now = Date.now();
    const last = this.lastBarkTimeByStall.get(merchantId) ?? 0;
    if (now - last < 30_000) return;

    try {
      const mind = await fetchMerchantMind(merchantId);
      if (!mind) return;

      const hasRestock = mind.actions?.some((a) => (a.action as any)?.type === 'restock') ?? false;
      const hasTribute = mind.actions?.some((a) => (a.action as any)?.type === 'tribute') ?? false;
      const decisionMentions = /restock|tribute|replenish|ship/i.test(mind.lastDecision ?? '');
      if (!hasRestock && !hasTribute && !decisionMentions) {
        return;
      }

      this.lastBarkTimeByStall.set(merchantId, now);
      const config = SINDR_MERCHANTS.find((m) => m.id === merchantId);
      const merchantName = config?.name ?? merchantId;
      this.events.notice(`${merchantName}: "${mind.latestThought}"`);
    } catch {
      // Ignore network errors for ambient barks
    }
  }

  /** Trading, banking, reading the board or a player trade is what the context key does. */
  contextOffer(): ContextOffer | null {
    if (!this.enabled || this.shopOpen || this.countingHouseOpen || this.tradeOpen || this.noticeBoardOpen || this.satchelOpen) return null;

    if (this.incomingTrade) {
      return {
        verb: `Trade with ${this.incomingTrade.name}`,
        at: this.incomingTrade.at,
        act: () => {
          const inc = this.incomingTrade;
          if (inc) this.openTrade(inc.id, inc.name);
        },
      };
    }

    if (this.nearStall && this.stallAt) {
      return this.shuttered
        ? { verb: 'Shuttered for the night', at: this.stallAt, act: () => { this.events.notice('The stalls are shuttered until dawn.'); } }
        : { verb: 'Trade', at: this.stallAt, act: () => { this.interact(); } };
    }

    if (this.nearHouse && this.houseAt) {
      return { verb: 'Counting house', at: this.houseAt, act: () => { this.openCountingHouse(this.nearHouse!); } };
    }

    if (this.nearBoard && this.boardAt) {
      return { verb: 'Read the notice board', at: this.boardAt, act: () => { this.openNoticeBoard(); } };
    }

    if (this.nearPlayer && this.playerAt) {
      return { verb: `Trade with ${this.nearPlayer.name}`, at: this.playerAt, act: () => { this.openTrade(this.nearPlayer!.id, this.nearPlayer!.name); } };
    }

    return null;
  }

  // The interact key. Returns true when it opened a shop.
  interact(): boolean {
    if (!this.enabled || !this.shop || !this.nearStall || this.shop.isOpen) return false;
    if (this.shuttered) {
      this.events.notice('The stalls are shuttered until dawn.');
      return true;
    }
    void this.shop.open(this.nearStall);
    return true;
  }

  /**
   * The zone room is joined: from now on it holds this player's money. It pushes the purse and
   * the zone's piles; kills and falls drop on the server without a word from us.
   */
  goOnline(room: RoomChannel, getNearbyPlayers?: () => NearbyPlayerInfo[]): void {
    if (!this.enabled) return;
    this.getNearbyPlayers = getNearbyPlayers ?? null;
    this.door = new RoomDoor(room);
    if (this.loot) this.loot.pollServer = false;
    room.on('purse', (m) => {
      const p = m as { chroma: number; items: Record<string, number>; onChain?: boolean };
      this.coin = p.chroma;
      this.items = p.items;
      this.known = true;
      if (p.onChain && !this.onChain) {
        this.onChain = true;
        void incoming.check();
      }
    });
    room.on('chain', (m) => this.chain?.news(m as ChainNews));
    room.on('gate', (m) => {
      const text = gateNotice(m as GateNews);
      if (text) this.events.notice(text);
      void this.chain?.refresh();
    });
    room.on('loot', (m) => this.loot?.replace((m as { piles: LootPile[] }).piles));
    room.on('loot_new', (m) => {
      const pile = (m as { pile: LootPile }).pile;
      this.loot?.add(pile);
      this.events.lootDropped?.(pile.x, pile.z);
      // The outlaw holding our drop was killed in the room: the same pile now lies where he fell.
      if (pile.id === this.heldDrop && onGround(pile)) this.ownRelease(pile);
    });
    room.on('death_drop', (m) => this.ownDeath((m as { pile: LootPile }).pile));
    room.on('loot_gone', (m) => this.loot?.remove((m as { id: string }).id));
    room.on('outfit', (m) => {
      const body = m as { item?: string | null; outfit?: string; armour?: number; error?: string };
      if (!body.error) {
        this.worn = {
          item: body.item ?? null,
          outfit: body.outfit ?? 'rags',
          armour: body.armour ?? 0,
        };
        this.events.wornChanged?.(this.worn);
        void this.refresh();
      }
    });
    room.on('trade', (m) => {
      const s = m as TradeState;
      if (s.incoming && !this.tradeOpen) {
        const partnerName = s.incoming.slice(0, 8);
        const player = this.getNearbyPlayers?.().find((p) => p.id === s.incoming);
        const at = player ? player.position.clone().setY(player.position.y + 2.1) : this.offerAt.clone();
        this.incomingTrade = { id: s.incoming, name: partnerName, at };
        this.events.notice(`Trade offer from ${partnerName}. Press E to trade.`);
      }
    });
    room.send('econ_sync', {});
  }

  enemyKilled(kind: string, at: Vector3, nation?: string, enemyId?: string): void {
    if (!this.enabled || this.door.online) return;
    reportKill(LOOT_KIND[kind] ?? kind, at.x, at.z, this.zone, nation ?? this.nation, enemyId)
      .then((res) => {
        if (res.pile) {
          this.loot?.add(res.pile);
          this.events.lootDropped?.(res.pile.x, res.pile.z);
        }
        for (const p of res.releasedPiles ?? []) {
          this.loot?.add(p);
          this.events.lootDropped?.(p.x, p.z);
          this.ownRelease(p);
        }
      })
      .catch(() => {
        // No drop: the server refused (production, or too many kills too fast).
      });
  }

  heroDied(at: Vector3, killer?: { id?: string; kind: string }): void {
    if (!this.enabled || this.door.online) return;
    reportDeath(at.x, at.z, this.zone, killer)
      .then((pile) => {
        if (pile) this.ownDeath(pile);
        return this.refresh();
      })
      .catch(() => undefined);
  }

  /** The hero's death drop, from the death API offline or the room online: on the ground, or in an outlaw's hands. */
  private ownDeath(pile: LootPile): void {
    if (onGround(pile)) this.loot?.add(pile);
    else this.heldDrop = pile.id;
    const lost = pile.contents.chroma + Object.values(pile.contents.shards).reduce((a, b) => a + b, 0);
    if (lost <= 0) return;
    this.events.deathDropped?.(pile);
    this.events.notice(isOutlawHolder(pile.ownerId)
      ? 'Your killer took what you carried: hunt him down'
      : 'What you carried lies where you fell');
  }

  /** The outlaw holding the hero's drop fell: it lies where he died. */
  private ownRelease(pile: LootPile): void {
    if (this.heldDrop === pile.id) this.heldDrop = null;
    this.events.dropReleased?.(pile);
  }

  /** A guard saw the player brawl. The server records the flag; we show what it says. */
  brawlSeen(): void {
    if (!this.enabled) return;
    reportBrawlSeen()
      .then((result) => {
        if (result.convertedToBounty) this.events.notice('Three red flags: the watch has put a bounty on you.');
        this.setStanding(result);
      })
      .catch(() => undefined);
  }

  /** A Sentry sees the player at `at`: any red flag not yet fined is fined, and the purse and standing refresh. */
  async sentrySaw(at: Vector3): Promise<SentryFine | null> {
    if (!this.enabled || isGuestSession()) return null;
    try {
      const result = await reportSentrySaw(this.zone, at.x, at.z);
      this.setStanding(result);
      if (result.action === 'fine') {
        this.events.notice(result.amount > 0 ? `A Sentry fined you ${result.amount} CHROMA for the treasury` : 'A Sentry fined you, but you had nothing to pay');
        await this.refresh();
      }
      return { action: result.action, amount: result.amount, flags: result.flags };
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.chainOff?.();
    this.landedOff?.();
    this.loot?.dispose();
    this.shop?.dispose();
    this.countingHouse?.dispose();
    this.noticeBoard?.dispose();
    this.tradeWindow?.dispose();
    this.satchelWindow?.dispose();
  }

  private async start(): Promise<void> {
    if (isGuestSession()) {
      this.coin = 0;
      this.items = {};
      this.known = true;
      return;
    }
    try {
      const initialWorn = await fetchWornArmour();
      this.worn = initialWorn;
      if (this.worn.outfit !== 'rags') this.events.wornChanged?.(this.worn);
    } catch {
      // Default is rags
    }
    await this.refresh();
    const chain = await chainSession();
    if (chain && this.enabled) {
      this.chain = chain;
      this.chainOff = chain.subscribe(() => {
        this.countingHouse?.chainChanged();
        this.satchelWindow?.purseChanged();
      });
      // A payment from the town landed: read the purse with it in, then say so for the arrival pouch.
      const settle = (): void => {
        void chain.refresh().then(() => {
          for (const { kind, amount } of incoming.read()) {
            if (kind === 'arrival_pouch') this.events.notice(`Your pouch's ${amount.toLocaleString()} CHROMA is in your purse.`);
          }
        }).catch(() => undefined);
      };
      this.landedOff = incoming.onLanded(settle);
      // Something may have landed while the wallet was starting.
      if (incoming.amount > 0n) settle();
      void incoming.check();
      // In the world now: the game's contracts get their one-time allowances, out of the way of play.
      void chain.warmOperators();
    }
  }

  /**
   * The purse as the corner shows it. For a wallet player: `reading` until their sealed purse has been
   * decrypted in this browser, and `incoming`, coin the town has sent that the purse does not show yet.
   */
  get purseNote(): { reading: boolean; incoming: number } {
    const wallet = this.onChain || !!this.chain;
    if (!wallet) return { reading: false, incoming: 0 };
    return { reading: !this.chain || this.chain.view.purse === null, incoming: Number(incoming.amount) };
  }

  /** An offer at the player's price: sealed on chain when the market is there, else the server's keeper. */
  private haggle(side: 'buy' | 'sell', merchantId: string, item: string, price: number): Promise<HaggleReply> {
    if (this.shuttered) return Promise.reject(new Error('The stalls are shuttered for the night'));
    if (this.chain?.haggles) return this.chain.haggle(side, merchantId, item, 1, price) as Promise<HaggleReply>;
    return this.door.haggle(side, merchantId, item, 1, price);
  }

  /** Papers for the gate. On chain the value is sealed in this browser and only the gate's sums see it. */
  private async declare(value: number): Promise<string> {
    if (isGuestSession()) throw new Error('Sign in to carry papers');
    if (this.chain?.declares) {
      await this.chain.declare(value);
      return 'Your papers are sealed and with the watch. Nobody reads the figure but the gate\'s own sums.';
    }
    await declareAtGate(value);
    return `Your papers say ${value.toLocaleString()} CHROMA. The watch reads them when you leave town.`;
  }

  /** What the satchel shows: items the server holds, plus items held on chain from opened chests. */
  private get satchelView(): Record<string, number> {
    const all = { ...this.items };
    for (const [item, n] of Object.entries(this.chain?.view.items ?? {})) all[item] = (all[item] ?? 0) + n;
    return all;
  }

  private async openChest(pileId: string): Promise<string> {
    if (!this.chain) throw new Error('Sign in to open chests');
    const { coin, items } = await this.chain.openChest(pileId);
    const text = coin > 0n || Object.keys(items).length > 0 ? `The chest held ${describeLoot(Number(coin), items)}` : 'The chest was empty';
    this.events.notice(text);
    return text;
  }

  /** The purse as the player sees it: decrypted from the chain when their coin lives there. */
  private get purseCoin(): number {
    return this.chain ? Number(this.chain.view.purse ?? 0n) : this.coin;
  }

  async refresh(): Promise<void> {
    if (isGuestSession()) return;
    if (this.door instanceof RoomDoor) {
      // The room pushes the purse after every change; standing still comes from HTTP.
      fetchStanding().then((s) => this.setStanding(s)).catch(() => undefined);
      return;
    }
    try {
      const satchel = await fetchSatchel();
      this.accountId = satchel.accountId;
      this.items = satchel.items;
      this.coin = await fetchBalance(this.accountId);
      this.known = true;
      this.setStanding(await fetchStanding());
      const worn = await fetchWornArmour().catch(() => null);
      if (worn && (worn.item !== this.worn.item || worn.outfit !== this.worn.outfit)) {
        this.worn = worn;
        this.events.wornChanged?.(worn);
      }
    } catch {
      // Keep the last known view.
    }
  }

  private setStanding(next: Standing): void {
    if (next.accountId) this.accountId = next.accountId;
    this.standingNow = { redFlags: next.redFlags, hasBounty: next.hasBounty };
    this.events.standingChanged(this.standingNow);
  }
}

