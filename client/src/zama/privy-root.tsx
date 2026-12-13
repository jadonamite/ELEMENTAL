import { Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { PrivyProvider } from '@privy-io/react-auth';
import { privyAppId, privyConfig } from './privy.js';

/**
 * The page's one Privy. Privy keeps its pending requests to the embedded-wallet frame in a table shared by
 * the whole page, so a second PrivyProvider (and with it a second wallet frame) answers and drops the
 * first one's requests ("cannot dequeue ... no event found"), and sign-in crawls until both have retried.
 * Everything that needs Privy (the sign-in card, the wallet that signs chain actions) is rendered here,
 * inside this single provider, which stays mounted for as long as the page is open.
 */

interface Slot { key: number; node: ReactNode }

let slots: readonly Slot[] = [];
let nextKey = 0;
let mounted = false;
const listeners = new Set<() => void>();

const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const emit = (): void => {
  for (const fn of listeners) fn();
};

function Slots() {
  const list = useSyncExternalStore(subscribe, () => slots);
  return <>{list.map((s) => <Fragment key={s.key}>{s.node}</Fragment>)}</>;
}

function mount(appId: string): void {
  if (mounted) return;
  mounted = true;
  // Privy's own windows open in a portal on the page body, so the provider itself can live out of sight.
  const holder = document.createElement('div');
  holder.hidden = true;
  holder.dataset.role = 'privy';
  document.body.appendChild(holder);
  createRoot(holder).render(
    <PrivyProvider appId={appId} config={privyConfig}>
      <Slots />
    </PrivyProvider>,
  );
}

/**
 * Renders `node` inside the page's Privy provider until the returned function is called. Use a portal
 * to show it elsewhere on the page. Throws when sign-in is not configured.
 */
export function inPrivy(node: ReactNode): () => void {
  const appId = privyAppId();
  if (!appId) throw new Error('Sign-in is not configured');
  mount(appId);
  const key = nextKey++;
  slots = [...slots, { key, node }];
  emit();
  return () => {
    slots = slots.filter((s) => s.key !== key);
    emit();
  };
}
