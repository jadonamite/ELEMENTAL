import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { getAccessToken, useLogin, usePrivy } from '@privy-io/react-auth';
import type { DrawingResult } from '../opening.js';
import { privyAppId } from '../zama/privy.js';
import { inPrivy } from '../zama/privy-root.js';
import {
  postSession,
  hasGameServer,
  localSession,
  setStoredAccountId,
  setStoredAuthToken,
} from './server-api.js';

export interface LoginSuccessPayload {
  accountId: string;
  token: string;
  rising: DrawingResult | null;
}

export interface LoginIslandProps {
  onSuccess: (payload: LoginSuccessPayload) => void;
  onOffline: () => void;
  /** Words for where the sign-in is asked; the opening's own words otherwise. */
  copy?: { title: string; subtitle: string; offline: string; offlineNotice: string; working?: string };
}

function LoginCard({ onSuccess, onOffline, copy }: LoginIslandProps) {
  const { ready, authenticated, user } = usePrivy();
  const sessionStarted = useRef(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Signed in and handed over: what follows (the Drawing sealed to the account) is the caller's.
  const [handedOver, setHandedOver] = useState(false);

  const handleSession = useCallback(async () => {
    if (sessionStarted.current) return;
    if (!hasGameServer() && !user?.id) return;
    sessionStarted.current = true;
    try {
      setIsVerifying(true);
      setError(null);
      const token = hasGameServer() ? await getAccessToken() : '';
      if (hasGameServer() && !token) {
        sessionStarted.current = false;
        setIsVerifying(false);
        return;
      }
      const session = hasGameServer() ? await postSession(token!) : localSession(user!.id);
      setStoredAuthToken(token);
      setStoredAccountId(session.accountId);
      setHandedOver(true);
      onSuccess({
        accountId: session.accountId,
        token: token ?? '',
        rising: session.rising,
      });
    } catch {
      sessionStarted.current = false;
      setError(hasGameServer()
        ? (copy ? 'Sign-in could not be verified. Try again or return to the gate.' : 'Unable to reach authentication server. You can continue offline.')
        : 'Sign-in could not be completed. Try again or continue offline.');
      setIsVerifying(false);
    }
  }, [onSuccess, user]);

  const { login } = useLogin({
    onComplete: () => {
      void handleSession();
    },
    onError: () => {
      setError('Login could not be completed.');
    },
  });

  useEffect(() => {
    if (ready && authenticated) {
      void handleSession();
    }
  }, [ready, authenticated, handleSession]);

  if (!ready || isVerifying) {
    return (
      <div className="opening-modal login-modal">
        <h2>Enter ELEMENTS</h2>
        <p className="opening-subtitle">{handedOver && copy?.working ? copy.working : 'Connecting...'}</p>
        <div className="login-loading-spinner" />
      </div>
    );
  }

  return (
    <div className="opening-modal login-modal">
      <h2>{copy?.title ?? 'Enter the Realm'}</h2>
      <p className="opening-subtitle">
        {copy?.subtitle ?? (hasGameServer()
          ? 'Sign in so your character and your rising are saved to your account. You rise only once.'
          : 'Sign in to enter. Your character and rising are saved in this browser.')}
      </p>

      {error && (
        <p className="opening-error" role="alert">
          {error}
        </p>
      )}

      <div className="login-actions">
        <button
          type="button"
          className="opening-button primary"
          onClick={() => login()}
        >
          Sign In with Google or Email
        </button>
        <button
          type="button"
          className="opening-button secondary"
          onClick={onOffline}
        >
          {copy?.offline ?? 'Continue Offline'}
        </button>
      </div>

      <p className="login-offline-notice">
        {copy?.offlineNotice ?? 'Offline play is not saved.'}
      </p>

      <div className="opening-footer">
        <a href="/legal/terms.html" target="_blank" rel="noreferrer">
          Terms
        </a>
        <a href="/legal/privacy.html" target="_blank" rel="noreferrer">
          Privacy
        </a>
      </div>
    </div>
  );
}

function MissingConfigCard({ onOffline, copy }: { onOffline: () => void; copy?: LoginIslandProps['copy'] }) {
  return (
    <div className="opening-modal login-modal">
      <h2>Enter ELEMENTS</h2>
      <p className="opening-subtitle">
        {copy ? 'Sign-in is unavailable. Return to the gate and try again later.' : 'Authentication configuration is not set. You can continue in offline mode.'}
      </p>
      <div className="login-actions">
        <button
          type="button"
          className="opening-button primary"
          onClick={onOffline}
        >
          {copy?.offline ?? 'Continue Offline'}
        </button>
      </div>
    </div>
  );
}

export function mountLoginIsland(
  container: HTMLElement,
  props: LoginIslandProps,
): { unmount: () => void } {
  // The card is drawn here, but it lives inside the page's one Privy (the same one the wallet signs with):
  // a second Privy on the page fights the first over the wallet frame and stalls sign-in.
  if (privyAppId()) {
    const remove = inPrivy(createPortal(<StrictMode><LoginCard {...props} /></StrictMode>, container));
    let removed = false;
    return {
      unmount: () => {
        if (removed) return;
        removed = true;
        remove();
      },
    };
  }

  const root: Root = createRoot(container);
  root.render(
    <StrictMode>
      <MissingConfigCard onOffline={props.onOffline} copy={props.copy} />
    </StrictMode>,
  );
  return {
    unmount: () => {
      try {
        root.unmount();
      } catch {
        // Container may have been unmounted already
      }
    },
  };
}
