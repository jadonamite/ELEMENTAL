import path from 'node:path';
import { matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { applyCorsPolicy, setupApi } from './api.js';
import { setTokenVerifier } from './auth.js';
import { startEconomyLoop } from './economy/index.js';
import { startZama } from './zama/index.js';
import { recordWin } from './economy/climbService.js';
import { onKill } from './net/kill-hook.js';
import { isGuest } from './net/money.js';
import { EmptyRoom } from './rooms/EmptyRoom.js';
import { tickRumours } from './story/rumourService.js';
import { ZoneRoom } from './rooms/ZoneRoom.js';
import { RoomShape } from './net/world-shape.js';
import { NavTiles } from './net/nav-tiles.js';

try {
  process.loadEnvFile(path.resolve(process.cwd(), '.env'));
} catch {
  try {
    process.loadEnvFile(path.resolve(process.cwd(), '../.env'));
  } catch {
    // Environment variables already populated
  }
}

// Local play without the login service: tokens of the form "dev:<name>" sign in as that name.
// Needs ELEMENTS_DEV_AUTH=1 and is never active in production.
if (process.env.ELEMENTS_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production') {
  setTokenVerifier(async (token) => {
    if (!token.startsWith('dev:') || token.length < 5) throw new Error('Invalid auth token');
    return { userId: `dev_${token.slice(4)}` };
  });
  console.warn('Development sign-in is on: any "dev:<name>" token is accepted.');
}

const rawPort = process.env.PORT;
const port = rawPort ? parseInt(rawPort, 10) : 2567;

export function buildServer(): { server: Server; transport: WebSocketTransport } {
  const transport = new WebSocketTransport();
  const app = transport.getExpressApp();
  applyCorsPolicy(matchMaker.controller);
  setupApi(app);
  // Every kill the game server judges counts toward the killer's next tier.
  onKill((k) => { if (!isGuest(k.killerAccountId)) recordWin(k.killerAccountId); });

  const server = new Server({
    greet: false,
    transport,
  });
  server.define('empty', EmptyRoom);
  server.define('zone', ZoneRoom).filterBy(['zone']);
  return { server, transport };
}

const { server, transport } = buildServer();

const host = process.env.HOST || '127.0.0.1';
// The world's shape and the walk map load before anyone plays, so no room waits on them later.
await RoomShape.warm();
await NavTiles.warm();
await server.listen(port, host);
startEconomyLoop();
startZama();
// The world director seals, opens and applies the notice boards' rumours.
setInterval(() => { try { tickRumours(); } catch (e) { console.log(`[rumours] ${e}`); } }, 60_000).unref();
console.log(`ELEMENTS server listening on http://${host}:${port}`);

export { server, transport, port };
