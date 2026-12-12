// The browser's chain endpoints: config, wallet binding, relaying a signed action, and the
// account's recent chain jobs (the pending inbox).
import type { Application, Request, Response } from 'express';
import type { RelayRequest } from '@elemental/holdings';
import { ChainRefused } from './desk.js';
import { DrawingRefused } from './drawing.js';
import { isAccountAllowed } from '../rate-limit.js';
import { zama } from './index.js';
import { holdsMap } from '../story/treasureService.js';

type RequireAccount = (req: Request, res: Response) => Promise<string | null>;

const refusal = (res: Response, e: unknown) => {
  res.status(e instanceof DrawingRefused || e instanceof ChainRefused ? 409 : 502).json({ error: e instanceof Error ? e.message : 'Refused' });
};

export function registerZamaRoutes(app: Application, requireAccount: RequireAccount, ipOf: (req: Request) => string): void {
  // The Drawing. A guest rolls on a key their browser holds; signed in, that roll moves to their wallet
  // (or their wallet rolls), and opening it stores their nation.
  app.post('/api/zama/drawing/rise', async (req, res) => {
    const desk = zama()?.drawing;
    if (!desk) { res.status(503).json({ error: 'The Drawing is not on chain' }); return; }
    try {
      const job = await desk.riseGuest(String(req.body?.address ?? ''), req.body?.signature, ipOf(req));
      res.json({ job });
    } catch (e) { refusal(res, e); }
  });

  app.post('/api/zama/drawing/rise-mine', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.drawing;
    if (!desk) { res.status(503).json({ error: 'The Drawing is not on chain' }); return; }
    try { res.json({ job: await desk.riseMine(accountId) }); } catch (e) { refusal(res, e); }
  });

  app.post('/api/zama/drawing/move', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.drawing;
    if (!desk) { res.status(503).json({ error: 'The Drawing is not on chain' }); return; }
    try { res.json({ job: await desk.moveGuest(accountId, req.body as RelayRequest) }); } catch (e) { refusal(res, e); }
  });

  app.post('/api/zama/drawing/open', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.drawing;
    if (!desk) { res.status(503).json({ error: 'The Drawing is not on chain' }); return; }
    try {
      const r = await desk.open(accountId);
      res.json({ rising: { role: r.role, element: r.element ?? null } });
    } catch (e) { refusal(res, e); }
  });

  // Rumours on chain: after a player's relayed `rumours.buy` is mined, the proof that it paid in full is
  // posted (which grants them the read), and the browser fetches the sealed handles to decrypt itself.
  app.post('/api/zama/rumours/confirm', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.rumours;
    if (!desk) { res.status(503).json({ error: 'Rumours are not on chain' }); return; }
    const purchaseId = String(req.body?.purchaseId ?? '');
    const paid = String(req.body?.paid ?? '');
    if (!/^\d{1,30}$/.test(purchaseId) || !/^0x[0-9a-fA-F]{64}$/.test(paid)) { res.status(400).json({ error: 'A purchase id and its paid handle are needed' }); return; }
    try { res.json({ paid: await desk.confirmPurchase(accountId, BigInt(purchaseId), paid as `0x${string}`) }); } catch (e) { refusal(res, e); }
  });

  // A wallet player paid the treasury for a town charge (the coach, a meal, a fine): count it as their credit.
  app.post('/api/zama/fees/confirm', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    if (!z) { res.status(503).json({ error: 'The chain is not running' }); return; }
    const hash = String(req.body?.hash ?? '');
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) { res.status(400).json({ error: 'A transaction hash is needed' }); return; }
    try { res.json(await z.fees.confirm(accountId, hash as `0x${string}`)); } catch (e) { refusal(res, e); }
  });

  app.get('/api/zama/rumours/:id/sealed', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    const desk = z?.rumours;
    if (!desk) { res.status(503).json({ error: 'Rumours are not on chain' }); return; }
    const wallet = z.wallets.of(accountId)?.address;
    if (!wallet) { res.status(409).json({ error: 'Link your wallet first' }); return; }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).json({ error: 'No such rumour' }); return; }
    try { res.json(await desk.sealedFor(id, wallet)); } catch (e) { refusal(res, e); }
  });

  // A map on chain: the sealed spot its holder's wallet decrypts in the browser.
  app.get('/api/zama/maps/:cacheId/sealed', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.maps;
    if (!desk) { res.status(503).json({ error: 'Maps are not on chain' }); return; }
    const cacheId = Number(req.params.cacheId);
    if (!Number.isSafeInteger(cacheId) || cacheId <= 0 || !holdsMap(accountId, cacheId)) { res.status(404).json({ error: 'You hold no map to that cache' }); return; }
    try { res.json(await desk.sealedFor(cacheId)); } catch (e) { refusal(res, e); }
  });

  // A keeper on chain: readied for an item before the browser signs an offer, then the mined offer
  // is settled (its answer opened with proof, and a deal mirrored on the shelf).
  app.post('/api/zama/market/prepare', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.market;
    if (!desk) { res.status(503).json({ error: 'The market is not on chain' }); return; }
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    try { res.json(await desk.prepare(String(req.body?.merchantId ?? ''), String(req.body?.itemType ?? ''))); } catch (e) { refusal(res, e); }
  });

  app.post('/api/zama/market/settle', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.market;
    if (!desk) { res.status(503).json({ error: 'The market is not on chain' }); return; }
    try {
      res.json(await desk.settle(accountId, String(req.body?.merchantId ?? ''), String(req.body?.itemType ?? ''), String(req.body?.hash ?? '') as `0x${string}`));
    } catch (e) { refusal(res, e); }
  });

  app.get('/api/zama/public', (_req, res) => {
    res.json(zama()?.chainFacts() ?? { enabled: false });
  });

  app.get('/api/zama/config', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    res.json(z ? z.publicConfig(accountId) : { enabled: false });
  });

  app.post('/api/zama/wallet', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    if (!z) { res.status(503).json({ error: 'The chain is not open' }); return; }
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    try {
      await z.bindWallet(accountId, String(req.body?.address ?? ''));
      res.json(z.publicConfig(accountId));
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Wallet not linked' });
    }
  });

  app.post('/api/zama/relay', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    if (!z) { res.status(503).json({ error: 'The chain is not open' }); return; }
    if (!isAccountAllowed(accountId)) { res.status(429).json({ error: 'Too many requests' }); return; }
    try {
      const job = await z.relay(accountId, req.body as RelayRequest);
      if (job.status === 'failed') { res.status(502).json({ error: job.error ?? 'Not sent', job }); return; }
      res.json({ hash: job.hash, job });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Refused' });
    }
  });

  app.get('/api/zama/jobs', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const z = zama();
    res.json({ jobs: z ? z.queue.jobsFor(accountId) : [] });
  });

  // Chests this account picked up; the browser asks the contract which are still sealed.
  app.get('/api/zama/chests', async (req, res) => {
    const accountId = await requireAccount(req, res);
    if (!accountId) return;
    const desk = zama()?.loot;
    res.json({ chests: desk ? desk.chestsOf(accountId) : [] });
  });
}
