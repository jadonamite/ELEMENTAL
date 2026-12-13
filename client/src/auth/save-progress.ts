import type { DrawingResult } from '../opening.js';
import { mountLoginIsland } from './LoginIsland.js';
import { passAgeCheck } from './age-check.js';
import { accountRising } from '../zama/drawing.js';
import {
  clearGuestTicket,
  getGuestTicket,
  getStoredAuthToken,
  hasGameServer,
  isOfflineMode,
  postSession,
  setStoredAuthToken,
  setStoredAccountId,
} from './server-api.js';

const STORAGE_DRAWING_KEY = 'elements_drawing_result';

const GATE_COPY = {
  title: 'Register at the gate',
  subtitle: 'Sign in or create an account to enter town and keep your character.',
  offline: 'Return to the gate',
  offlineNotice: 'You can return later. The gate stays closed until you sign in.',
  working: 'Signed in. Your Drawing is moving to your name on chain...',
};

/**
 * The registrar's desk: the age check, then sign-in, then this browser's guest Drawing becomes the
 * account's (on chain, the guest's sealed roll moves to the player's wallet). An existing token is
 * verified rather than asked again. Closing either step leaves the gate shut.
 */
export async function saveProgressAtGate(): Promise<DrawingResult | null> {
  if (!hasGameServer() || isOfflineMode()) throw new Error('A connection to the game server is required to enter town.');
  if (document.pointerLockElement) document.exitPointerLock();

  const overlay = document.createElement('div');
  overlay.id = 'opening-overlay';
  overlay.className = 'save-progress';
  document.body.appendChild(overlay);
  const finish = (result: DrawingResult | null): DrawingResult | null => {
    overlay.classList.add('fade-out');
    setTimeout(() => overlay.remove(), 400);
    return result;
  };

  if (!(await passAgeCheck(overlay))) return finish(null);

  const token = getStoredAuthToken();
  if (token) {
    try {
      const session = await postSession(token);
      setStoredAccountId(session.accountId);
      return finish(keep(await accountRising(token, getGuestTicket())));
    } catch {
      setStoredAuthToken(null);
    }
  }

  return new Promise((resolve) => {
    const host = document.createElement('div');
    overlay.appendChild(host);
    let island: { unmount: () => void } | null = null;
    const done = (result: DrawingResult | null): void => {
      island?.unmount();
      island = null;
      resolve(finish(result));
    };

    island = mountLoginIsland(host, {
      copy: GATE_COPY,
      onOffline: () => done(null),
      onSuccess: (payload) => {
        const claim = payload.rising ? Promise.resolve(payload.rising) : accountRising(payload.token, getGuestTicket());
        void claim.then((result) => done(keep(result))).catch(() => done(null));
      },
    });
  });
}

/** The account now holds the Drawing: the guest ticket is spent and the result is kept to show. */
function keep(result: DrawingResult): DrawingResult {
  clearGuestTicket();
  try {
    localStorage.setItem(STORAGE_DRAWING_KEY, JSON.stringify(result));
  } catch {
    // Storage access may be restricted
  }
  return result;
}
