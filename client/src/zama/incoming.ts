// Coin on its way to a wallet player's purse: the server's payments to them on chain (the arrival pouch,
// coin carried over from the ledger, a chest's coin, a payout), from the moment the town owes it until the
// purse has been read with it in. The purse itself stays sealed; what is shown is only what the town sent.

export type JobStatus = 'queued' | 'sent' | 'done' | 'failed';

/** A chain job as /api/zama/jobs lists it; `amount` is set only for a payment to the player. */
export interface IncomingJob {
  id: string;
  kind: string;
  status: JobStatus;
  amount: string | null;
}

export interface Landed {
  kind: string;
  amount: bigint;
}

interface Owed { kind: string; amount: bigint }

/** How often the jobs are asked again while a payment is still on its way. */
const POLL_MS = 4000;

export class IncomingPayments {
  /** Sent or about to be: not mined yet. */
  private readonly pending = new Map<string, Owed>();
  /** Mined since we saw them pending, not yet read into the purse. */
  private readonly landed = new Map<string, Owed>();
  private readonly landedListeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private checking: Promise<void> | null = null;

  constructor(
    private readonly jobs: () => Promise<IncomingJob[]>,
    private readonly schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) => setTimeout(fn, ms),
  ) {}

  /** What the town has sent that the purse as last read does not hold yet. */
  get amount(): bigint {
    let sum = 0n;
    for (const o of this.pending.values()) sum += o.amount;
    for (const o of this.landed.values()) sum += o.amount;
    return sum;
  }

  /** Called when a payment lands: read the purse, then call `read()`. */
  onLanded(fn: () => void): () => void {
    this.landedListeners.add(fn);
    return () => this.landedListeners.delete(fn);
  }

  /**
   * Asks the server for this player's payments. A payment first seen already mined is in the purse the next
   * read will show, so only payments seen on their way are counted. Polls again while any are on their way.
   */
  check(): Promise<void> {
    this.checking ??= this.look().finally(() => (this.checking = null));
    return this.checking;
  }

  /** The purse was read: the payments that had landed are in it now. Answers what they were. */
  read(): Landed[] {
    const out = [...this.landed.values()].map(({ kind, amount }) => ({ kind, amount }));
    this.landed.clear();
    return out;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async look(): Promise<void> {
    let jobs: IncomingJob[];
    try {
      jobs = await this.jobs();
    } catch {
      // The server is out of reach: keep what we know and ask again if anything was on its way.
      this.again();
      return;
    }
    let landedNow = false;
    for (const job of jobs) {
      if (job.amount === null || !/^\d+$/.test(job.amount)) continue;
      const amount = BigInt(job.amount);
      if (amount <= 0n) continue;
      if (job.status === 'queued' || job.status === 'sent') {
        if (!this.landed.has(job.id)) this.pending.set(job.id, { kind: job.kind, amount });
      } else if (this.pending.delete(job.id) && job.status === 'done') {
        this.landed.set(job.id, { kind: job.kind, amount });
        landedNow = true;
      }
    }
    // A payment that dropped off the server's recent list has settled one way or the other: read the purse.
    const listed = new Set(jobs.map((j) => j.id));
    for (const [id, owed] of this.pending) {
      if (listed.has(id)) continue;
      this.pending.delete(id);
      this.landed.set(id, owed);
      landedNow = true;
    }
    if (landedNow) for (const fn of this.landedListeners) fn();
    this.again();
  }

  private again(): void {
    if (this.timer || this.pending.size === 0) return;
    this.timer = this.schedule(() => {
      this.timer = null;
      void this.check();
    }, POLL_MS);
  }
}
