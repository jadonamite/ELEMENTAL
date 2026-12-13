// Every server-sent transaction goes through here: written down before it is sent, sent one at a
// time per sending key (one key, one nonce sequence), and picked up again after a restart.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Account, Address, Hex, PublicClient } from 'viem';
import { FeeCeilingError } from './chain.js';

export type JobStatus = 'queued' | 'sent' | 'done' | 'failed';

/** A payment the ledger already owes is tried this many times before it is given up and raised as an alert. */
export const PAYMENT_TRIES = 6;

export interface JobView {
  id: string;
  kind: string;
  status: JobStatus;
  hash: string | null;
  error: string | null;
  createdAt: number;
  /** For a payment from a server key to the player (the treasury's), the amount on its way; null for a call. */
  amount: string | null;
}

export interface JobInput {
  accountId: string;
  sender: Account;
  kind: string;
  /** A call ready to send (a player's signed action) ... */
  call?: { to: Hex; data: Hex };
  /** ... or a payment from the sender's own coin, encrypted only when it is about to be sent. */
  pay?: { to: Address; amount: bigint };
  /** Unix seconds after which a still-unsent job is dropped (the player's signature has expired). */
  deadline?: bigint;
  /** A job that may run once only, ever (an arrival pouch); a second enqueue returns the first job. */
  onceKey?: string;
}

export interface QueueDeps {
  db: DatabaseSync;
  client: Pick<PublicClient, 'waitForTransactionReceipt'>;
  send: (sender: Account, call: { to: Hex; data: Hex }) => Promise<Hex>;
  /** Turns a recorded payment into its call (encrypts the amount). Failures are retried, never dropped. */
  preparePay?: (sender: Account, pay: { to: Address; amount: bigint }) => Promise<{ to: Hex; data: Hex }>;
  now?: () => number;
  /** Wait between retries while fees are above the ceiling. */
  retryMs?: number;
  /** Wait before checking a revert at estimation again, about one block. */
  recheckMs?: number;
  log?: (line: string) => void;
}

interface Row { id: string; account_id: string; sender: string; kind: string; call_to: string; call_data: string; pay_to: string | null; pay_amount: string | null; deadline: number | null; status: JobStatus; hash: string | null; error: string | null; created_at: number; tries?: number }

export class ChainQueue {
  private readonly lanes = new Map<string, Promise<unknown>>();
  private readonly senders = new Map<string, Account>();
  private readonly settled = new Set<(job: JobView & { accountId: string }) => void>();
  private readonly now: () => number;
  private readonly log: (line: string) => void;

  constructor(private readonly deps: QueueDeps) {
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? ((l) => console.log(`[chain] ${l}`));
  }

  /**
   * Records the job inside whatever transaction the caller has open (a savepoint), so a job exists
   * only if the game change it belongs to was kept. Sending starts once that work has finished.
   * Resolves when the job is sent (status "sent", with its hash) or has failed.
   */
  enqueue(input: JobInput): Promise<JobView> {
    const db = this.deps.db;
    if (!input.call === !input.pay) throw new Error('A job is either a call or a payment');
    if (input.onceKey) {
      const prior = db.prepare('SELECT job_id FROM zama_once WHERE key = ?').get(input.onceKey) as { job_id: string } | undefined;
      if (prior) return Promise.resolve(this.view(prior.job_id)!);
    }
    const id = randomUUID();
    const at = this.now();
    db.exec('SAVEPOINT zama_enqueue');
    try {
      db.prepare('INSERT INTO zama_jobs (id, account_id, sender, kind, call_to, call_data, pay_to, pay_amount, deadline, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, input.accountId, input.sender.address, input.kind, input.call?.to ?? '', input.call?.data ?? '', input.pay?.to ?? null, input.pay?.amount.toString() ?? null,
          input.deadline === undefined ? null : Number(input.deadline), 'queued', at, at);
      if (input.onceKey) db.prepare('INSERT INTO zama_once (key, job_id, at) VALUES (?, ?, ?)').run(input.onceKey, id, at);
      db.exec('RELEASE zama_enqueue');
    } catch (e) {
      db.exec('ROLLBACK TO zama_enqueue');
      db.exec('RELEASE zama_enqueue');
      throw e;
    }
    this.senders.set(input.sender.address.toLowerCase(), input.sender);
    return new Promise((resolve, reject) => {
      setImmediate(() => {
        // The caller's transaction rolled back: the job was never kept.
        if (!this.row(id)) return reject(new Error('The change this job belonged to was not kept'));
        this.schedule(id).then(resolve, reject);
      });
    });
  }

  /** After a restart: wait for every sent job and send every queued one again. */
  resume(senders: Account[]): void {
    for (const a of senders) this.senders.set(a.address.toLowerCase(), a);
    const open = this.deps.db.prepare("SELECT id FROM zama_jobs WHERE status IN ('queued', 'sent') ORDER BY created_at").all() as Array<{ id: string }>;
    for (const { id } of open) void this.schedule(id).catch(() => undefined);
    if (open.length) this.log(`resumed ${open.length} jobs`);
  }

  jobsFor(accountId: string, limit = 20): JobView[] {
    const rows = this.deps.db.prepare('SELECT * FROM zama_jobs WHERE account_id = ? ORDER BY created_at DESC LIMIT ?').all(accountId, limit) as unknown as Row[];
    return rows.map(toView);
  }

  view(id: string): JobView | null {
    const row = this.deps.db.prepare('SELECT * FROM zama_jobs WHERE id = ?').get(id) as unknown as Row | undefined;
    return row ? toView(row) : null;
  }

  onSettled(fn: (job: JobView & { accountId: string }) => void): () => void {
    this.settled.add(fn);
    return () => this.settled.delete(fn);
  }

  /**
   * A key sends its next job only once the last one has settled (mined or failed): a job may depend
   * on the one before it (a chest claimed after it is rolled), and gas is estimated against mined state.
   * Resolves when this job is sent.
   */
  private schedule(id: string): Promise<JobView> {
    const row = this.row(id)!;
    const lane = row.sender.toLowerCase();
    const tail = this.lanes.get(lane) ?? Promise.resolve();
    const step = tail.then(() => this.sendOne(id));
    this.lanes.set(lane, step.then((r) => r.settled, () => undefined));
    return step.then((r) => r.view);
  }

  private async sendOne(id: string): Promise<{ view: JobView; settled: Promise<unknown> }> {
    const done = (view: JobView) => ({ view, settled: Promise.resolve() });
    let row = this.row(id)!;
    if (row.status === 'queued') {
      const sender = this.senders.get(row.sender.toLowerCase());
      if (!sender) return done(this.finish(row, 'failed', null, 'no key for this sender'));
      let rechecked = false;
      for (;;) {
        if (row.deadline !== null && Math.floor(this.now() / 1000) > row.deadline) return done(this.finish(row, 'failed', null, 'signature expired before it could be sent'));
        if (!row.call_data) {
          try {
            const call = await this.deps.preparePay!(sender, { to: row.pay_to as Address, amount: BigInt(row.pay_amount!) });
            this.deps.db.prepare('UPDATE zama_jobs SET call_to = ?, call_data = ?, error = NULL, updated_at = ? WHERE id = ?').run(call.to, call.data, this.now(), id);
            row = this.row(id)!;
          } catch (e) {
            // The encryption service is out: the payment stays owed and is tried again.
            this.deps.db.prepare('UPDATE zama_jobs SET error = ?, updated_at = ? WHERE id = ?').run(`waiting: ${short(e)}`, this.now(), id);
            await new Promise((r) => setTimeout(r, this.deps.retryMs ?? 30_000));
            continue;
          }
        }
        try {
          const hash = await this.deps.send(sender, { to: row.call_to as Hex, data: row.call_data as Hex });
          this.update(id, 'sent', hash, null);
          row = this.row(id)!;
          break;
        } catch (e) {
          if (e instanceof FeeCeilingError) {
            await new Promise((r) => setTimeout(r, this.deps.retryMs ?? 30_000));
            continue;
          }
          // The node that estimated may be a block behind the one the player read: one more look.
          if (!rechecked && /revert/i.test(short(e))) {
            rechecked = true;
            await new Promise((r) => setTimeout(r, this.deps.recheckMs ?? 12_000));
            continue;
          }
          // A payment the ledger already owes is not dropped on one failure: it is encrypted afresh and tried again.
          if (row.pay_to && this.tryAgain(row, short(e))) {
            await new Promise((r) => setTimeout(r, (this.deps.retryMs ?? 30_000) * (row.tries ?? 1)));
            row = this.row(id)!;
            rechecked = false;
            continue;
          }
          return done(this.finish(row, 'failed', null, short(e)));
        }
      }
    }
    return { view: toView(row), settled: row.status === 'sent' ? this.watch(row) : Promise.resolve() };
  }

  /**
   * Counts one more try of a payment and readies it to be sent again (a fresh encryption); false once it has had
   * all its tries, when it is left to fail with an alert.
   */
  private tryAgain(row: Row, error: string): boolean {
    const tries = (row.tries ?? 0) + 1;
    if (tries >= PAYMENT_TRIES) return false;
    this.deps.db.prepare("UPDATE zama_jobs SET status = 'queued', call_to = '', call_data = '', tries = ?, error = ?, updated_at = ? WHERE id = ?")
      .run(tries, `retrying: ${error}`, this.now(), row.id);
    row.tries = tries;
    return true;
  }

  private async watch(row: Row): Promise<void> {
    let error: string | null = null;
    try {
      const receipt = await this.deps.client.waitForTransactionReceipt({ hash: row.hash as Hex });
      if (receipt.status === 'success') { this.finish(row, 'done', row.hash, null); return; }
      error = 'reverted';
    } catch (e) {
      error = short(e);
    }
    // A payment that reverted or was lost is sent again, after the lane's next jobs.
    if (row.pay_to && this.tryAgain(row, error)) {
      const wait = (this.deps.retryMs ?? 30_000) * (row.tries ?? 1);
      setTimeout(() => { void this.schedule(row.id).catch(() => undefined); }, wait);
      return;
    }
    this.finish(row, 'failed', row.hash, error);
  }

  private finish(row: Row, status: JobStatus, hash: string | null, error: string | null): JobView {
    this.update(row.id, status, hash, error);
    const view = toView(this.row(row.id)!);
    if (status === 'failed') this.log(row.pay_to
      ? `ALERT: ${row.kind} ${row.id} owed ${row.pay_amount} to ${row.pay_to} for ${row.account_id} and failed after ${(row.tries ?? 0) + 1} tries: ${error}`
      : `${row.kind} ${row.id} failed: ${error}`);
    for (const fn of this.settled) fn({ ...view, accountId: row.account_id });
    return view;
  }

  private row(id: string): Row | undefined {
    return this.deps.db.prepare('SELECT * FROM zama_jobs WHERE id = ?').get(id) as unknown as Row | undefined;
  }

  private update(id: string, status: JobStatus, hash: string | null, error: string | null): void {
    this.deps.db.prepare('UPDATE zama_jobs SET status = ?, hash = COALESCE(?, hash), error = ?, updated_at = ? WHERE id = ?').run(status, hash, error, this.now(), id);
  }
}

const toView = (r: Row): JobView => ({ id: r.id, kind: r.kind, status: r.status, hash: r.hash, error: r.error, createdAt: r.created_at, amount: r.pay_amount });
const short = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e)).slice(0, 300);
