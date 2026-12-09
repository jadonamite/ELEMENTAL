// The Drawing on chain, from the browser. A guest rolls on a throwaway key kept in this browser and
// reads the sealed result with it. Signing in moves that roll to the player's wallet (or the wallet
// rolls, if there was no guest roll), then opens it: from then on the nation is public and proven.
import { createWalletClient, getAddress, http, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { actionTypedData, drawingAbi, drawingResult, randomNonce, type RelayRequest } from '@elemental/holdings';
import { call } from '../economy/api.js';
import { postGuestRising, postRising } from '../auth/server-api.js';
import type { DrawingResult } from '../opening.js';
import { chainSession } from './chain.js';
import { chainBasics, fheFor, type ChainBasics } from './sdk.js';

export type ChainDrawing = ReturnType<typeof drawingResult>;

const GUEST_KEY = 'elemental_drawing_key';
const STAGE = { None: 0, Rolled: 1, Moved: 2, Opening: 3, Open: 4 } as const;
const riseMessage = (address: Address): string => `ELEMENTAL Drawing\nRise ${getAddress(address)}`;

/** True when this browser holds a guest Drawing (on chain) not yet given to an account. */
export function hasGuestDrawing(): boolean {
  return localStorage.getItem(GUEST_KEY) !== null;
}

/** True when the server rolls the Drawing on chain; the opening then uses this module. */
export async function drawingOnChain(): Promise<boolean> {
  return Boolean((await chainBasics())?.deployment.drawing);
}

/** A guest's Drawing: rolled for a key this browser holds, read with that key. */
export async function drawAsGuest(): Promise<ChainDrawing> {
  const basics = await need();
  let key = guestKey(true)!;
  let stage = await stageOf(basics, key.address);
  if (stage === STAGE.Moved) {
    // This browser's last guest roll already belongs to an account: a new guest starts fresh.
    localStorage.removeItem(GUEST_KEY);
    key = guestKey(true)!;
    stage = STAGE.None;
  }
  if (stage === STAGE.None) {
    const signature = await key.signMessage({ message: riseMessage(key.address) });
    await call('/api/zama/drawing/rise', { method: 'POST', body: JSON.stringify({ address: key.address, signature }) });
    await waitForStage(basics, key.address, STAGE.Rolled);
  }
  const drawing = basics.deployment.drawing!;
  const fhe = await fheFor(basics, createWalletClient({ account: key, chain: sepolia, transport: http(basics.rpcUrl) }));
  await fhe.grantPermit?.([drawing]);
  const handle = (await basics.publicClient.readContract({ address: drawing, abi: drawingAbi, functionName: 'resultOf', args: [key.address] })) as Hex;
  return drawingResult(Number(await retry(() => fhe.decrypt64(handle, drawing))));
}

/**
 * A signed-in player's Drawing: brings this browser's guest roll to their wallet (or rolls the wallet),
 * opens it, and answers with the nation the contract accepted and the server stored.
 */
export async function drawForAccount(): Promise<ChainDrawing> {
  const basics = await need();
  const session = await chainSession();
  if (!session) throw new Error('The chain session did not start');
  const wallet = session.address;
  let stage = await stageOf(basics, wallet);
  if (stage === STAGE.None) {
    const guest = guestKey(false);
    if (guest && (await stageOf(basics, guest.address)) === STAGE.Rolled) {
      await call('/api/zama/drawing/move', { method: 'POST', body: JSON.stringify(await signedMove(basics, guest, wallet)) });
    } else {
      await call('/api/zama/drawing/rise-mine', { method: 'POST' });
    }
    stage = await waitForStage(basics, wallet, STAGE.Rolled);
  }
  if (stage === STAGE.Rolled) await session.act('drawing.reveal', []);
  const { rising } = await call<{ rising: { role: 'Shaper' | 'Hush'; element: ChainDrawing['element'] } }>('/api/zama/drawing/open', { method: 'POST' });
  localStorage.removeItem(GUEST_KEY);
  return rising;
}

async function need(): Promise<ChainBasics> {
  const basics = await chainBasics();
  if (!basics?.deployment.drawing) throw new Error('The Drawing is not on chain');
  return basics;
}

function guestKey(make: boolean): PrivateKeyAccount | null {
  let raw = localStorage.getItem(GUEST_KEY);
  if (!raw) {
    if (!make) return null;
    raw = generatePrivateKey();
    localStorage.setItem(GUEST_KEY, raw);
  }
  return privateKeyToAccount(raw as Hex);
}

async function signedMove(basics: ChainBasics, guest: PrivateKeyAccount, to: Address): Promise<RelayRequest> {
  const nonce = randomNonce();
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 900);
  const signature = await guest.signTypedData(actionTypedData(basics.deployment, 'drawing.move', guest.address, [to], nonce, deadline) as any);
  return { action: 'drawing.move', player: guest.address, args: [to], auth: { nonce: String(nonce), deadline: String(deadline), signature } };
}

async function stageOf(basics: ChainBasics, address: Address): Promise<number> {
  return Number(await basics.publicClient.readContract({ address: basics.deployment.drawing!, abi: drawingAbi, functionName: 'stageOf', args: [address] }));
}

/** Waits until the address reaches `stage` (a roll lands a block or two after it is sent). */
async function waitForStage(basics: ChainBasics, address: Address, stage: number, timeoutMs = 180_000): Promise<number> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const now = await stageOf(basics, address);
    if (now >= stage) return now;
    if (Date.now() > until) throw new Error('The Drawing did not land in time');
    await new Promise((r) => setTimeout(r, 2000));
  }
}

/** A fresh handle can read as not yet allowed on a node a block behind; ask again a few times. */
async function retry<T>(fn: () => Promise<T>, tries = 10): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries || !/not (yet )?authori[sz]ed/i.test(String((e as Error)?.message ?? e))) throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

/** The Drawing before sign-in: on chain when the server rolls there, otherwise the server's guest ticket. */
export async function guestRising(): Promise<DrawingResult> {
  if (!(await drawingOnChain())) return postGuestRising();
  return keep(await drawAsGuest());
}

/** An account's Drawing: on chain when the server rolls there, otherwise the server's roll or ticket. */
export async function accountRising(token: string, ticket: string | null): Promise<DrawingResult> {
  if (!(await drawingOnChain())) return postRising(token, ticket);
  return keep(await drawForAccount());
}

function keep(result: DrawingResult): DrawingResult {
  try {
    localStorage.setItem('elements_drawing_result', JSON.stringify(result));
  } catch {
    // Storage access may be restricted
  }
  return result;
}
