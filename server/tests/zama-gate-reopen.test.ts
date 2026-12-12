import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { getAddress, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { GATE_UNPAID_FLAG } from '../src/economy/gateService.js';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { getActiveRedFlags } from '../src/economy/index.js';
import { ChainQueue } from '../src/zama/queue.js';
import { GateDesk } from '../src/zama/gate.js';

const GATE = '0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B';
const WALLET = '0x00000000000000000000000000000000000000a1';
const H = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const CAUGHT_UNPAID = 2;

/** A gate whose inspection is mined as number 7; its verdict opens only when `decrypting` is on. */
class FixedGate extends GateDesk {
  protected override event(): any { return { inspectionId: 7n, traveller: WALLET, verdict: H(77) }; }
}

test('a gate inspection whose verdict cannot be read is written down at once, and read and applied later', async () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('w', WALLET);
  let decrypting = false;
  let openedOnChain = false;
  const client = {
    readContract: async ({ functionName }: { functionName: string }) => {
      assert.equal(functionName, 'inspectionOf');
      return [WALLET, H(77), openedOnChain, openedOnChain ? CAUGHT_UNPAID : 0];
    },
    waitForTransactionReceipt: async () => ({ status: 'success', logs: [] }) as any,
  };
  let n = 0;
  const sent: string[] = [];
  const queue = new ChainQueue({ db, client, log: () => {}, send: async (_s, call) => { sent.push(call.data.slice(0, 10)); return H(++n); } });
  const settings = { relayers: [privateKeyToAccount(generatePrivateKey())], deployment: { chainId: 11155111, gate: GATE } } as any;
  const fhe = () => ({ publicDecrypt: async () => { if (!decrypting) throw new Error('relayer 503'); return { value: BigInt(CAUGHT_UNPAID), proof: '0xab' as Hex }; } });
  const desk = new FixedGate({ settings, queue, client: client as any, fhe } as any, db,
    { of: (a: string) => (a === 'w' ? { accountId: a, address: getAddress(WALLET), relayer: 0 } : null) } as any);

  const report = await desk.pass('w', 'east_gate', true, 1000);
  assert.equal(report.verdict, null);
  assert.equal(report.unopened, true, 'the player hears the watch kept the papers');
  const row = () => db.prepare("SELECT verdict, on_chain FROM gate_passages WHERE id = 'chain:inspect:7'").get() as { verdict: string | null; on_chain: number } | undefined;
  assert.deepEqual({ ...row() }, { verdict: null, on_chain: 1 }, 'the passage is on the books though its verdict is not');
  assert.deepEqual(getActiveRedFlags('w', db), []);

  assert.equal(await desk.reopen(), 0, 'still unreadable: left for the next run');
  decrypting = true;
  assert.equal(await desk.reopen(), 1);
  assert.equal(row()!.verdict, 'caught_unpaid');
  assert.deepEqual(getActiveRedFlags('w', db).map((f) => f.reason), [GATE_UNPAID_FLAG]);
  assert.equal(await desk.reopen(), 0, 'nothing left to read');

  // A verdict someone else already proved on chain is read as it stands, with nothing sent.
  db.prepare("INSERT INTO gate_passages (id, account_id, gate, action, verdict, paid, on_chain, at) VALUES ('chain:inspect:8', 'w', 'west_gate', 'inspect', NULL, NULL, 1, 2000)").run();
  openedOnChain = true;
  const before = sent.length;
  assert.equal(await desk.reopen(), 1);
  assert.equal(sent.length, before);
  db.close();
});
