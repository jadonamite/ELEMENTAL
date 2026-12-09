// Watches the holdings contracts and tells each player, through their room, when something moved
// for them. It carries only public facts (which contract, which event, the transaction and the
// handle); the player decrypts the amount in their own browser.
import type { DatabaseSync } from 'node:sqlite';
import { getAddress, parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';
import { chromaAbi, itemsAbi, notesAbi } from '@elemental/holdings';
import type { WalletBook } from './wallets.js';
import type { ZamaSettings } from './settings.js';

export interface ChainNews {
  contract: 'chroma' | 'items' | 'notes';
  event: string;
  tx: Hex;
  block: string;
  /** The encrypted amount that moved, when the event carries one. */
  handle?: Hex;
  itemId?: string;
  noteId?: string;
}

type Listener = (news: ChainNews) => void;

const CURSOR = 'indexer.block';
const MAX_RANGE = 500n;

export class Indexer {
  private readonly listeners = new Map<string, Set<Listener>>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly s: ZamaSettings,
    private readonly db: DatabaseSync,
    private readonly wallets: WalletBook,
    private readonly client: Pick<PublicClient, 'getBlockNumber' | 'getLogs'>,
    private readonly log: (line: string) => void = (l) => console.log(`[indexer] ${l}`),
  ) {
  }

  /** Registers a player's room connection; returns the function that removes it. */
  listen(accountId: string, fn: Listener): () => void {
    let set = this.listeners.get(accountId);
    if (!set) this.listeners.set(accountId, (set = new Set()));
    set.add(fn);
    return () => { set!.delete(fn); if (!set!.size) this.listeners.delete(accountId); };
  }

  start(everyMs = 4000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.step(), everyMs);
    void this.step();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Reads every new block's holdings events once. Exposed for tests. */
  async step(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const head = await this.client.getBlockNumber();
      const stored = this.db.prepare('SELECT value FROM zama_state WHERE key = ?').get(CURSOR) as { value: string } | undefined;
      let from = stored ? BigInt(stored.value) + 1n : head;
      while (from <= head) {
        const to = from + MAX_RANGE - 1n < head ? from + MAX_RANGE - 1n : head;
        const d = this.s.deployment;
        const logs = await this.client.getLogs({ address: [d.chroma, d.items, d.notes], fromBlock: from, toBlock: to });
        for (const news of this.read(logs as any[])) this.deliver(news);
        this.db.prepare('INSERT INTO zama_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(CURSOR, to.toString());
        from = to + 1n;
      }
    } catch (e) {
      this.log(`step failed: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
    } finally {
      this.running = false;
    }
  }

  private read(logs: any[]): Array<{ who: Address[]; news: ChainNews }> {
    const d = this.s.deployment;
    const at = (a: Address) => (b: any) => getAddress(b.address) === a;
    const out: Array<{ who: Address[]; news: ChainNews }> = [];
    const base = (l: any) => ({ tx: l.transactionHash as Hex, block: String(l.blockNumber) });
    for (const l of parseEventLogs({ abi: chromaAbi, logs: logs.filter(at(d.chroma)), strict: false }) as any[]) {
      if (l.eventName === 'ConfidentialTransfer') out.push({ who: [l.args.from, l.args.to], news: { contract: 'chroma', event: l.eventName, handle: l.args.amount, ...base(l) } });
    }
    for (const l of parseEventLogs({ abi: itemsAbi, logs: logs.filter(at(d.items)), strict: false }) as any[]) {
      if (l.eventName === 'ConfidentialTransfer') out.push({ who: [l.args.from, l.args.to], news: { contract: 'items', event: l.eventName, handle: l.args.amount, itemId: String(l.args.id), ...base(l) } });
    }
    for (const l of parseEventLogs({ abi: notesAbi, logs: logs.filter(at(d.notes)), strict: false }) as any[]) {
      const a = l.args;
      if (l.eventName === 'Banked' || l.eventName === 'Withdrawn') out.push({ who: [a.player], news: { contract: 'notes', event: l.eventName, handle: a.moved, ...base(l) } });
      else if (l.eventName === 'NoteIssued') out.push({ who: [a.owner], news: { contract: 'notes', event: l.eventName, handle: a.value, noteId: String(a.noteId), ...base(l) } });
      else if (l.eventName === 'NoteMoved') out.push({ who: [a.from, a.to], news: { contract: 'notes', event: l.eventName, noteId: String(a.noteId), ...base(l) } });
      else if (l.eventName === 'NoteRedeemed') out.push({ who: [a.by], news: { contract: 'notes', event: l.eventName, handle: a.value, noteId: String(a.noteId), ...base(l) } });
    }
    return out;
  }

  private deliver({ who, news }: { who: Address[]; news: ChainNews }): void {
    for (const address of new Set(who.filter(Boolean).map((a) => getAddress(a)))) {
      const owner = this.wallets.byAddress(address);
      if (!owner) continue;
      for (const fn of this.listeners.get(owner.accountId) ?? []) fn(news);
    }
  }
}
