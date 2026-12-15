import { saveMissionTraining, missionSnapshot } from './story/missionService.js';
import { wildsResumeOf, WILDS } from './net/walk.js';
import { ChainShort } from './economy/ledgerService.js';
import express, { type Application, type Request, type Response } from 'express';
import { ARMOUR } from './economy/armourService.js';
import { getDatabase } from './db.js';
import { currentZone, isOutlawKind, localOutlawKey, type Killer, type LootPile } from '@elements/shared';
import { verifyToken } from './auth.js';
import { registerZamaRoutes } from './zama/routes.js';
import { zama } from './zama/index.js';
import { createGuestRising, createOrGetAccount, createOrGetRising, getRising, getControlProgress, saveControlProgress } from './db.js';
import { isAccountAllowed, isIpAllowed } from './rate-limit.js';
import { isOutsider } from './net/money.js';
import { isInRoom, isZoneOnline } from './net/presence.js';
import { litShrinesOf, reachShrine } from './net/shrines.js';
import {
  getAccountBalance,
  getAllMerchants,
  getMerchant,
  quoteMerchantTrade,
  buyFromMerchant,
  sellToMerchant,
  depositToCountingHouse,
  withdrawFromCountingHouse,
  getAccountNotes,
  getOpenBounties,
  pardonBounty,
  addRedFlag,
  fineOnSight,
  getStanding,
  listLootPiles,
  claimLootPile,
  getLootPileById,
  getMerchantMind,
  getShopsForSale,
  getShopOwnership,
  buyShop,
  setShopPrices,
  stockShop,
  withdrawShopProfit,
  getSatchel,
  removeItems,
  clientKillsAllowed,
  dropFromClientKill,
  releaseOutlawHold,
  createLootPileFromFight,
  takeOffArmour,
  wearArmour,
  wornLook,
  getLatestDailyJudgeReport,
  createDeterministicJudgeReport,
  getTownsfolkMindState,
  getAgentRuntime,
} from './economy/index.js';
import { climbTerms, enrol, recordWin, trialWon } from './economy/climbService.js';
import { allbornFound, readAllborn } from './story/allbornService.js';
import { makeOffer } from './economy/haggleService.js';
import { declarationOf, declareAtGate } from './economy/gateService.js';
import { boardRumours } from './story/rumourService.js';
import { townOf } from './economy/coachService.js';

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const candidate = authHeader.slice(7).trim();
    if (candidate) return candidate;
  }
  const bodyToken = req.body?.token ?? req.body?.authToken;
  if (typeof bodyToken === 'string' && bodyToken.trim()) {
    return bodyToken.trim();
  }
  return null;
}

/** The signed-in account behind a request, or null after answering 401. */
async function requireAccount(req: Request, res: Response): Promise<string | null> {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing auth token' });
    return null;
  }
  try {
    return (await verifyToken(token)).userId;
  } catch {
    res.status(401).json({ error: 'Invalid auth token' });
    return null;
  }
}

/**
 * While the account stands in a zone room, the room holds its money: anything that needs a
 * place or a fight goes through the room's messages. Answers 409 and returns true when refused.
 */
function heldByRoom(accountId: string, res: Response): boolean {
  if (!isInRoom(accountId)) return false;
  res.status(409).json({ error: 'You are in an online zone: do this in the world' });
  return true;
}

/** The caller's address as the one proxy in front of the server saw it (see `trust proxy` in setupApi). */
function extractIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || '127.0.0.1';
}

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// ALLOWED_ORIGINS is a comma-separated list; unset means local development only.
// An entry may hold `*`, which stands for letters, digits and hyphens inside one part of the
// host name, so `https://elemental-*-jadon.vercel.app` lets that project's preview builds in.
export function isOriginAllowed(origin: string, list = process.env.ALLOWED_ORIGINS): boolean {
  const allowed = (list ?? '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  if (allowed.length === 0) return LOCAL_ORIGIN.test(origin);
  return allowed.some((entry) => entry === origin || (entry.includes('*') && originPattern(entry).test(origin)));
}

/**
 * Colyseus answers every request first with its own CORS headers, which by default echo any
 * origin back. These replace them, so only the origins in ALLOWED_ORIGINS can call the server
 * from a browser. Sign-in travels as a Bearer token, never a cookie, so no credentials header.
 */
export function applyCorsPolicy(controller: {
  DEFAULT_CORS_HEADERS: Record<string, string>;
  getCorsHeaders: (headers: Headers) => Record<string, string>;
}): void {
  controller.DEFAULT_CORS_HEADERS = {
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  controller.getCorsHeaders = (headers: Headers) => {
    const origin = headers.get('origin');
    return origin && isOriginAllowed(origin) ? { 'Access-Control-Allow-Origin': origin } : {};
  };
}

function originPattern(entry: string): RegExp {
  const escaped = entry.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${escaped.join('[a-z0-9-]+')}$`, 'i');
}

export function setupApi(app: Application): void {
  // One proxy (the host's edge) sits in front: req.ip is the address it saw, not one the browser wrote.
  app.set('trust proxy', 1);
  app.use(express.json());

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    res.setHeader('Vary', 'Origin');
    if (typeof origin === 'string' && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // For the host's health check: answers once the server is up, and says whether the chain is on.
  app.get('/healthz', (_req: Request, res: Response) => {
    let chain = false;
    try { chain = zama() !== null; } catch { /* a broken chain setting still leaves the game up */ }
    res.json({ ok: true, chain, uptime: Math.round(process.uptime()) });
  });

  app.post('/api/session', async (req: Request, res: Response) => {
    const ip = extractIp(req);
    if (!isIpAllowed(ip)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (!isAccountAllowed(accountId)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    createOrGetAccount(accountId);
    const stored = getRising(accountId);

    res.json({
      accountId: accountId,
      rising: stored
        ? {
            role: stored.role,
            element: stored.element ?? null,
          }
        : null,
    });
  });

  // The Drawing for a player who has not signed in: the server keeps the result behind a ticket, and
  // signing in with that ticket makes it the account's. The browser never chooses its own result.
  app.post('/api/rising/guest', (req: Request, res: Response) => {
    const ip = extractIp(req);
    if (!isIpAllowed(ip)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    // With the Drawing on chain, a guest rolls there instead (POST /api/zama/drawing/rise).
    if (zama()?.drawing) {
      res.status(409).json({ error: 'The Drawing is on chain' });
      return;
    }
    const guest = createGuestRising(ip);
    if (!guest) {
      res.status(429).json({ error: 'Too many Drawings from this address today' });
      return;
    }
    res.json({ guestTicket: guest.ticket, rising: { role: guest.role, element: guest.element } });
  });

  app.post('/api/rising', async (req: Request, res: Response) => {
    const ip = extractIp(req);
    if (!isIpAllowed(ip)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (!isAccountAllowed(accountId)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    // With the Drawing on chain the server never rolls for an account: the result comes from the chain.
    const onChain = zama()?.drawing;
    const ticket = typeof req.body?.guestTicket === 'string' ? req.body.guestTicket : undefined;
    const rising = onChain ? getRising(accountId) : createOrGetRising(accountId, undefined, undefined, ticket);
    if (!rising) {
      res.status(409).json({ error: 'The Drawing is on chain' });
      return;
    }

    res.json({
      accountId: accountId,
      role: rising.role,
      element: rising.element ?? null,
      rising: {
        role: rising.role,
        element: rising.element ?? null,
      },
    });
  });

  app.get('/api/character/controls', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    const rising = getRising(accountId);
    if (!rising) { res.status(409).json({ error: 'Create your character first' }); return; }
    res.json({ progress: getControlProgress(accountId), tier: missionSnapshot(accountId).tier });
  });
  app.post('/api/character/controls', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    if (!getRising(accountId)) { res.status(409).json({ error: 'Create your character first' }); return; }
    if (!req.body?.progress || typeof req.body.progress !== 'object' || Array.isArray(req.body.progress)) {
      res.status(400).json({ error: 'A control learning record is required' }); return;
    }
    res.json({ progress: saveControlProgress(accountId, req.body.progress) });
  });

  registerZamaRoutes(app, requireAccount, extractIp);

  app.get('/api/story/mission', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    try { res.json(missionSnapshot(accountId)); }
    catch (err) { res.status(409).json({ error: err instanceof Error ? err.message : 'Mission unavailable' }); }
  });
  app.post('/api/story/mission', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId || heldByRoom(accountId, res)) return;
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    try {
      if (req.body?.event !== 'training_complete') {
        res.status(409).json({ error: 'Connect to the shared world to continue this mission' }); return;
      }
      res.json(saveMissionTraining(accountId, req.body?.operationId));
    } catch (err) { res.status(409).json({ error: err instanceof Error ? err.message : 'Mission could not continue' }); }
  });

  // --- Economy endpoints (M5) ---

  // Your own balance only. Robbers and Sentries read the ledger on the server, not through here.
  app.get('/api/economy/balance/:accountId', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (String(req.params.accountId ?? '') !== accountId) {
      res.status(403).json({ error: 'Only your own balance' });
      return;
    }
    res.json({ accountId, balance: getAccountBalance(accountId) });
  });

  app.post('/api/economy/grant-starting-purse', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    res.status(410).json({ error: 'Take your arrival pouch from the registrar' });
  });

  app.get('/api/economy/merchants', (_req: Request, res: Response) => {
    const merchants = getAllMerchants();
    res.json({ merchants });
  });

  app.get('/api/economy/merchants/:merchantId', (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    const merchant = getMerchant(merchantId);
    if (!merchant) {
      res.status(404).json({ error: 'Merchant not found' });
      return;
    }
    res.json({ merchant });
  });

  // A price for the signed-in player (outsider worked out here), or the plain price without a login.
  app.get('/api/economy/merchants/:merchantId/quote', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    const itemType = String(req.query.itemType || '');
    const action = req.query.action === 'sell' ? 'sell' : 'buy';
    const quantity = Math.max(1, parseInt(String(req.query.quantity || '1'), 10) || 1);
    const token = extractToken(req);
    const buyerAccountId = token ? await requireAccount(req, res) : undefined;
    if (buyerAccountId === null) return;
    const merchant = getMerchant(merchantId);
    const outsider = !!(buyerAccountId && merchant && isOutsider(buyerAccountId, merchant.nation));

    const quoteParams: {
      merchantId: string;
      itemType: string;
      action: 'buy' | 'sell';
      quantity: number;
      isOutsider?: boolean;
      buyerAccountId?: string;
    } = {
      merchantId,
      itemType,
      action,
      quantity,
    };
    if (outsider) quoteParams.isOutsider = true;
    if (buyerAccountId) quoteParams.buyerAccountId = buyerAccountId;

    const quote = quoteMerchantTrade(quoteParams);
    res.json({ quote });
  });

  app.post('/api/economy/merchants/buy', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (heldByRoom(accountId, res)) return;
    const { merchantId, itemType, quantity } = req.body || {};
    const merchant = getMerchant(String(merchantId ?? ''));
    try {
      const buyParams: {
        merchantId: string;
        buyerAccountId: string;
        itemType: string;
        quantity: number;
        isOutsider?: boolean;
      } = {
        merchantId,
        buyerAccountId: accountId,
        itemType,
        quantity: quantity ?? 1,
      };
      if (merchant && isOutsider(accountId, merchant.nation)) buyParams.isOutsider = true;

      const result = buyFromMerchant(buyParams);
      res.json({ success: true, result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Buy failed' });
    }
  });

  app.post('/api/economy/merchants/sell', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (heldByRoom(accountId, res)) return;
    const { merchantId, itemType, quantity } = req.body || {};
    const merchant = getMerchant(String(merchantId ?? ''));
    try {
      const sellParams: {
        merchantId: string;
        sellerAccountId: string;
        itemType: string;
        quantity: number;
        isOutsider?: boolean;
      } = {
        merchantId,
        sellerAccountId: accountId,
        itemType,
        quantity: quantity ?? 1,
      };
      if (merchant && isOutsider(accountId, merchant.nation)) sellParams.isOutsider = true;

      const result = sellToMerchant(sellParams);
      res.json({ success: true, result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Sell failed' });
    }
  });

  // Haggling: the player names a price and the keeper answers in words. The keeper's floor, ceiling
  // and patience stay hidden; a deal moves goods at the agreed price. On chain the browser signs the
  // same offer for Market.sol instead and the server settles it through /api/zama/market/settle.
  app.post('/api/economy/merchants/offer', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (heldByRoom(accountId, res)) return;
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    const { merchantId, itemType, quantity, price, side } = req.body || {};
    const merchant = getMerchant(String(merchantId ?? ''));
    try {
      const offer = makeOffer({
        merchantId: String(merchantId ?? ''),
        accountId,
        itemType: String(itemType ?? ''),
        side: side === 'sell' ? 'sell' : 'buy',
        count: Math.max(1, parseInt(String(quantity ?? '1'), 10) || 1),
        price: Number(price),
        ...(merchant && isOutsider(accountId, merchant.nation) ? { isOutsider: true } : {}),
      });
      res.json(offer);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Offer failed' });
    }
  });

  // The gate: what the traveller says their taxable goods are worth. The watch reads it when they leave.
  app.post('/api/economy/gate/declare', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    try {
      declareAtGate(accountId, Number(req.body?.value));
      res.json({ declared: declarationOf(accountId) });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Not declared' });
    }
  });

  // Where the account's last coach ride left them: Chromara, or nowhere special (the nation resumes as usual).
  app.get('/api/travel/where', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    // Out in the open world on foot: there, at the point they left it.
    const wilds = wildsResumeOf(accountId);
    if (wilds) { res.json({ zone: WILDS, at: wilds }); return; }
    res.json({ zone: townOf(accountId) });
  });

  app.get('/api/economy/gate/declaration', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    res.json({ declared: declarationOf(accountId) });
  });

  app.post('/api/economy/counting-house/deposit', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (heldByRoom(accountId, res)) return;
    const { amount, countingHouseId } = req.body || {};
    try {
      const note = depositToCountingHouse({
        accountId: accountId,
        amount,
        countingHouseId,
      });
      res.json({ success: true, note });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Deposit failed' });
    }
  });

  app.post('/api/economy/counting-house/withdraw', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (heldByRoom(accountId, res)) return;
    const { noteId, countingHouseId } = req.body || {};
    try {
      const result = withdrawFromCountingHouse({
        accountId: accountId,
        noteId,
        countingHouseId,
      });
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Withdrawal failed' });
    }
  });

  app.get('/api/economy/counting-house/notes/:accountId', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (String(req.params.accountId ?? '') !== accountId) {
      res.status(403).json({ error: 'Only your own notes' });
      return;
    }
    res.json({ notes: getAccountNotes(accountId) });
  });

  app.get('/api/economy/bounties', (_req: Request, res: Response) => {
    const bounties = getOpenBounties();
    res.json({ bounties });
  });

  app.post('/api/economy/bounties/pardon', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    const { bountyId } = req.body || {};
    try {
      const bounty = pardonBounty({ bountyId, payerId: accountId });
      res.json({ success: true, bounty });
    } catch (err: unknown) {
      // A wallet player short of what they've paid in is told how much to pay from the wallet, then asks again.
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bounty pardon failed', ...(err instanceof ChainShort ? { pay: err.owed } : {}) });
    }
  });

  // The player's own standing with the town watch. The account comes from the token.
  app.get('/api/economy/crime/standing', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (accountId) res.json({ accountId, ...getStanding(accountId) });
  });

  // The town watch saw this player brawling in the street. The account comes from the token, never the body.
  app.post('/api/economy/crime/brawl-seen', async (req: Request, res: Response) => {
    if (!clientKillsAllowed()) {
      res.status(403).json({ error: 'Fights are judged by the game server here' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const result = addRedFlag(accountId, 'Brawling in the street, seen by the town watch');
    res.json({ accountId, convertedToBounty: result.convertedToBounty, ...getStanding(accountId) });
  });

  // The rumours on the notice board: sealed ones (and what this player paid to read), and the latest opened.
  app.get('/api/rumours', async (req: Request, res: Response) => {
    let accountId: string | null = null;
    const token = extractToken(req);
    if (token) { try { accountId = (await verifyToken(token)).userId; } catch { accountId = null; } }
    try {
      res.json(boardRumours(accountId));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'The board could not be read' });
    }
  });

  // The Allborn's trail: which records the player has read, and reading one. Nothing rides on it but the story.
  app.get('/api/allborn', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (accountId) res.json({ found: allbornFound(accountId) });
  });
  app.post('/api/allborn/read', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    try {
      res.json({ found: readAllborn(accountId, id) });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'No such record' });
    }
  });

  // The tier climb with the player's own master: where they stand, paying the fee, and the trial won.
  app.get('/api/climb', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (accountId) res.json(climbTerms(accountId));
  });
  app.post('/api/climb/enrol', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (accountId) res.json(enrol(accountId, clientKillsAllowed()));
  });
  app.post('/api/climb/trial-won', async (req: Request, res: Response) => {
    if (!clientKillsAllowed()) {
      res.status(403).json({ error: 'Trials are judged by the game server here' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    try {
      res.json(trialWon(accountId));
    } catch (err: unknown) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'No trial to win' });
    }
  });

  // A Sentry at a post saw this player: each red flag not yet fined is fined once. The account comes from the token.
  app.post('/api/economy/crime/sentry-fine', async (req: Request, res: Response) => {
    if (!clientKillsAllowed()) {
      res.status(403).json({ error: 'The game server judges what the Sentries see here' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const { zone, x, z } = req.body || {};
    if (typeof zone !== 'string' || !Number.isFinite(x) || !Number.isFinite(z)) {
      res.status(400).json({ error: 'Need zone, x and z' });
      return;
    }
    const fine = fineOnSight(accountId, zone, x, z);
    res.json({ accountId, ...fine, ...getStanding(accountId) });
  });

  app.get('/api/economy/loot', (req: Request, res: Response) => {
    const zone = typeof req.query.zone === 'string' ? currentZone(req.query.zone) : '';
    if (!zone) {
      res.status(400).json({ error: 'Missing zone parameter' });
      return;
    }

    const x = req.query.x !== undefined ? Number(req.query.x) : undefined;
    const z = req.query.z !== undefined ? Number(req.query.z) : undefined;
    const r = req.query.r !== undefined ? Number(req.query.r) : undefined;

    if (x !== undefined && Number.isNaN(x)) {
      res.status(400).json({ error: 'Invalid coordinate x' });
      return;
    }
    if (z !== undefined && Number.isNaN(z)) {
      res.status(400).json({ error: 'Invalid coordinate z' });
      return;
    }
    if (r !== undefined && Number.isNaN(r)) {
      res.status(400).json({ error: 'Invalid radius r' });
      return;
    }

    try {
      const piles = listLootPiles({ zone, x, z, radius: r });
      res.json({ piles });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query loot piles' });
    }
  });

  // A browser-run enemy fell. It gives back what it held of this player's own drop, so only the caller's
  // goods can move; new loot drops only in development builds, where browser kills are trusted.
  app.post('/api/economy/loot/fight', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (heldByRoom(accountId, res)) return;
    const { kind, x, z, zone, nation, enemyId } = req.body || {};
    if (typeof zone === 'string' && isZoneOnline(zone)) {
      res.status(409).json({ error: 'This zone is played online: its kills are judged by the game server' });
      return;
    }
    const numX = Number(x);
    const numZ = Number(z);
    if (typeof kind !== 'string' || typeof zone !== 'string' || !Number.isFinite(numX) || !Number.isFinite(numZ)) {
      res.status(400).json({ error: 'Missing kind, zone, x or z' });
      return;
    }
    try {
      const releasedPiles: LootPile[] = typeof enemyId === 'string' && enemyId
        ? releaseOutlawHold(localOutlawKey(accountId, enemyId), { x: numX, z: numZ }, accountId)
        : [];
      if (!clientKillsAllowed()) {
        res.json({ pile: null, releasedPiles });
        return;
      }
      recordWin(accountId);
      const pile = dropFromClientKill({
        accountId,
        kind,
        x: numX,
        z: numZ,
        zone,
        nation: typeof nation === 'string' ? nation : undefined,
      });
      res.json({ pile, releasedPiles });
    } catch (err: unknown) {
      res.status(429).json({ error: err instanceof Error ? err.message : 'Drop failed' });
    }
  });

  // The signed-in player died: what they carried (per the server) falls where they fell.
  app.post('/api/economy/death', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (heldByRoom(accountId, res)) return;
    const { x, z, zone, killer } = req.body || {};
    if (typeof zone === 'string' && isZoneOnline(zone)) {
      res.status(409).json({ error: 'This zone is played online: a fall there is judged by the game server' });
      return;
    }
    const numX = Number(x);
    const numZ = Number(z);
    if (typeof zone !== 'string' || !Number.isFinite(numX) || !Number.isFinite(numZ)) {
      res.status(400).json({ error: 'Missing zone, x or z' });
      return;
    }
    try {
      const rising = getRising(accountId);
      // An outlaw the browser names holds only this player's own drop, so a made-up killer gains nothing.
      const deathKiller: Killer = killer && typeof killer === 'object' && typeof killer.kind === 'string' && isOutlawKind(killer.kind)
        && typeof killer.id === 'string' && killer.id
        ? { kind: 'outlaw', id: localOutlawKey(accountId, killer.id) }
        : { kind: 'none' };
      const pile = createLootPileFromFight({
        x: numX,
        z: numZ,
        zone,
        source: 'player_death',
        sourceAccountId: accountId,
        nation: rising?.element ?? undefined,
        killer: deathKiller,
      });
      res.json({ pile });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Death drop failed' });
    }
  });

  // Shrines: which shrines an account has lit.
  app.get('/api/shrines', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const lit = litShrinesOf(accountId);
    res.json({ lit: [...lit] });
  });

  // Reaching a shrine outside a fight lights it for good.
  app.post('/api/shrines/reach', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const { x, z, inFight } = req.body || {};
    const numX = Number(x);
    const numZ = Number(z);
    if (!Number.isFinite(numX) || !Number.isFinite(numZ)) {
      res.status(400).json({ error: 'Missing x or z' });
      return;
    }
    const lit = litShrinesOf(accountId);
    const shrine = reachShrine(accountId, lit, numX, numZ, Boolean(inFight));
    res.json({ shrine: shrine ? shrine.id : null, lit: [...lit] });
  });

  app.post('/api/economy/loot/:pileId/claim', async (req: Request, res: Response) => {
    const pileId = String(req.params.pileId ?? '');
    if (!pileId) {
      res.status(400).json({ error: 'Missing pileId' });
      return;
    }

    // The claimer is always the signed-in player, never a name sent in the body.
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    if (heldByRoom(accountId, res)) return;
    const { x, z } = req.body || {};
    if (x === undefined || z === undefined) {
      res.status(400).json({ error: 'Missing x or z' });
      return;
    }

    const numX = Number(x);
    const numZ = Number(z);
    if (Number.isNaN(numX) || Number.isNaN(numZ)) {
      res.status(400).json({ error: 'Invalid coordinates x or z' });
      return;
    }

    // A pile in a zone someone is playing online belongs to that room: it is picked up there, in the world.
    const lying = getLootPileById(pileId);
    if (lying && isZoneOnline(lying.zone)) {
      res.status(409).json({ error: 'That pile lies in an online zone: pick it up in the world' });
      return;
    }

    try {
      const result = claimLootPile({
        pileId,
        accountId: String(accountId),
        x: numX,
        z: numZ,
      });
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Claim failed' });
    }
  });

  app.get('/api/economy/merchants/:merchantId/mind', (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    if (!merchantId) {
      res.status(400).json({ error: 'Missing merchantId' });
      return;
    }

    try {
      const mind = getMerchantMind(merchantId);
      if (!mind) {
        res.status(404).json({ error: 'Merchant not found' });
        return;
      }
      res.json(mind);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query merchant mind' });
    }
  });

  app.get('/api/economy/director/today', (_req: Request, res: Response) => {
    try {
      res.json(getLatestDailyJudgeReport() ?? createDeterministicJudgeReport(1, Date.now(), 0, 0));
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query director report' });
    }
  });

  app.get('/api/economy/townsfolk/:npcId/mind', (req: Request, res: Response) => {
    const npcId = String(req.params.npcId ?? '');
    try {
      const state = getTownsfolkMindState(npcId);
      if (!state) {
        res.status(404).json({ error: 'Nobody by that name here' });
        return;
      }
      res.json(state);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query townsfolk mind' });
    }
  });

  // The minds' working: which provider served each recent call and how fast, the budget pressure, the event queue.
  app.get('/api/economy/minds/telemetry', (_req: Request, res: Response) => {
    const { router, queue } = getAgentRuntime();
    res.json({
      calls: router.getRecentTelemetry().slice(-200),
      pressure: router.governor.getPressureLevel(),
      usage: router.governor.getUsageStats(),
      judge: router.judgeAvailable() ? 'on' : 'off',
      events: queue.stats,
    });
  });

  // Face to face: a player speaks to a keeper, a named townsperson or someone in the crowd.
  app.post('/api/economy/agents/:agentId/talk', async (req: Request, res: Response) => {
    const agentId = String(req.params.agentId ?? '').slice(0, 64);
    const token = extractToken(req);
    let accountId = `guest:${extractIp(req)}`;
    if (token) {
      const verified = await requireAccount(req, res);
      if (!verified) return;
      accountId = verified;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const crowd = body.crowd && typeof body.crowd === 'object' ? (body.crowd as Record<string, unknown>) : null;
    try {
      const result = await getAgentRuntime().conversations.talk({
        accountId,
        agentId,
        message: typeof body.message === 'string' ? body.message : '',
        intent: body.intent === 'haggle' ? 'haggle' : body.intent === 'gossip' ? 'gossip' : 'ask',
        itemType: typeof body.itemType === 'string' ? body.itemType.slice(0, 64) : undefined,
        offeredPrice: typeof body.offeredPrice === 'number' && Number.isFinite(body.offeredPrice) ? body.offeredPrice : undefined,
        crowd: crowd && typeof crowd.role === 'string' && typeof crowd.name === 'string' && typeof crowd.place === 'string'
          ? { role: crowd.role, name: crowd.name, place: crowd.place }
          : undefined,
      });
      if (!result) {
        res.status(404).json({ error: 'Nobody by that name here' });
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Conversation failed' });
    }
  });

  // --- Shop Ownership endpoints (E4) ---

  app.get('/api/economy/shops/for-sale', (_req: Request, res: Response) => {
    try {
      const shops = getShopsForSale();
      res.json({ shops });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to query shops for sale',
      });
    }
  });

  // Who holds this shop, and what its purse holds. The account comes from the token.
  app.get('/api/economy/shops/:merchantId/ownership', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const ownership = getShopOwnership(merchantId);
    const merchant = getMerchant(merchantId);
    res.json({
      merchantId,
      mine: ownership?.ownerId === accountId,
      ownerHandle: ownership ? ownership.ownerId.slice(0, 8) : null,
      purse: merchant?.balance ?? 0,
      priceMultipliers: ownership?.priceMultipliers ?? {},
      unpaidUpkeepDays: ownership?.unpaidUpkeepDays ?? 0,
    });
  });

  app.post('/api/economy/shops/:merchantId/buy', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    if (!merchantId) {
      res.status(400).json({ error: 'Missing merchantId' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    try {
      const result = buyShop({
        merchantId,
        buyerAccountId: accountId,
      });
      res.json(result);
    } catch (err: unknown) {
      // A wallet buyer short of what they've paid in is told how much to pay from the wallet, then asks again.
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to purchase shop',
        ...(err instanceof ChainShort ? { pay: err.owed } : {}),
      });
    }
  });

  app.post('/api/economy/shops/:merchantId/prices', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    if (!merchantId) {
      res.status(400).json({ error: 'Missing merchantId' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    const multipliers = req.body?.multipliers ?? req.body?.prices;
    if (!multipliers || typeof multipliers !== 'object') {
      res.status(400).json({ error: 'Missing multipliers dictionary' });
      return;
    }

    try {
      const result = setShopPrices({
        merchantId,
        ownerAccountId: accountId,
        multipliers,
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to set shop prices',
      });
    }
  });

  app.post('/api/economy/shops/:merchantId/stock', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    if (!merchantId) {
      res.status(400).json({ error: 'Missing merchantId' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    const { itemType, quantity } = req.body || {};
    if (!itemType || typeof quantity !== 'number') {
      res.status(400).json({ error: 'Missing itemType or quantity' });
      return;
    }

    try {
      const result = stockShop({
        merchantId,
        ownerAccountId: accountId,
        itemType: String(itemType),
        quantity: Number(quantity),
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to stock shop',
      });
    }
  });

  // What the signed-in character wears. Read at boot, before the room holds the account, so the
  // hero is built in the right outfit; the room takes over once the player is in a zone.
  app.get('/api/economy/armour', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    res.json(wornLook(accountId));
  });

  app.post('/api/economy/armour', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    if (heldByRoom(accountId, res)) return;
    const raw = (req.body ?? {}) as { item?: unknown };
    const item = raw.item === null || raw.item === undefined ? null : typeof raw.item === 'string' ? raw.item : undefined;
    if (item === undefined) {
      res.status(400).json({ error: 'invalid_input' });
      return;
    }
    try {
      const worn = item === null
        ? takeOffArmour({ accountId })
        : wearArmour({ accountId, itemId: item });
      res.json(worn);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Refused' });
    }
  });

  app.get('/api/economy/satchel', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (accountId) res.json({ accountId, items: getSatchel(accountId) });
  });

  app.post('/api/economy/items/use', async (req: Request, res: Response) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId : '';
    if (itemId !== 'potion') { res.status(400).json({ error: 'This item cannot be consumed' }); return; }
    try {
      removeItems({ accountId, to: 'world', stacks: [{ itemId, quantity: 1 }], reason: 'item_use' });
      res.json({ consumed: itemId, items: getSatchel(accountId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Item could not be consumed' });
    }
  });

  app.post('/api/economy/shops/:merchantId/withdraw', async (req: Request, res: Response) => {
    const merchantId = String(req.params.merchantId ?? '');
    if (!merchantId) {
      res.status(400).json({ error: 'Missing merchantId' });
      return;
    }
    const accountId = await requireAccount(req, res);
    if (!accountId) return;

    const amount =
      req.body?.amount !== undefined ? Number(req.body.amount) : undefined;

    try {
      const result = withdrawShopProfit({
        merchantId,
        ownerAccountId: accountId,
        amount,
      });
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to withdraw shop profit',
      });
    }
  });
}
