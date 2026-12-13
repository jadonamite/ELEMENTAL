import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const tick = () => new Promise((r) => setImmediate(r));

function jobsServer(...answers) {
  const seen = [];
  return {
    seen,
    jobs: async () => {
      const next = answers.length > 1 ? answers.shift() : answers[0];
      seen.push(next);
      return next;
    },
  };
}

function manualTimers() {
  const queue = [];
  return { queue, schedule: (fn) => { queue.push(fn); return queue.length; }, fire: () => queue.shift()?.() };
}

test("a wallet player's pouch shows on its way until it lands, then is read into the purse once", async () => {
  const { IncomingPayments } = await import('../src/zama/incoming.ts');
  const server = jobsServer(
    [{ id: 'a', kind: 'arrival_pouch', status: 'queued', amount: '1000' }],
    [{ id: 'a', kind: 'arrival_pouch', status: 'sent', amount: '1000' }],
    [{ id: 'a', kind: 'arrival_pouch', status: 'done', amount: '1000' }],
  );
  const timers = manualTimers();
  const pay = new IncomingPayments(server.jobs, timers.schedule);
  let landed = 0;
  pay.onLanded(() => landed++);

  await pay.check();
  assert.equal(pay.amount, 1000n);
  assert.equal(timers.queue.length, 1, 'polls again while the pouch is on its way');
  timers.fire(); await tick();
  assert.equal(pay.amount, 1000n);
  assert.equal(landed, 0);
  timers.fire(); await tick();
  assert.equal(landed, 1, 'the purse is told to read once the payment is mined');
  assert.equal(pay.amount, 1000n, 'still shown on its way until the purse has been read with it');
  assert.deepEqual(pay.read(), [{ kind: 'arrival_pouch', amount: 1000n }]);
  assert.equal(pay.amount, 0n);
  assert.equal(timers.queue.length, 0, 'stops asking once nothing is on its way');
});

test('a payment already mined when first seen is in the purse already, and player-signed calls are not coin', async () => {
  const { IncomingPayments } = await import('../src/zama/incoming.ts');
  const server = jobsServer([
    { id: 'old', kind: 'arrival_pouch', status: 'done', amount: '1000' },
    { id: 'move', kind: 'drawing.move', status: 'sent', amount: null },
    { id: 'gone', kind: 'loot_claim', status: 'failed', amount: '40' },
  ]);
  const timers = manualTimers();
  const pay = new IncomingPayments(server.jobs, timers.schedule);
  let landed = 0;
  pay.onLanded(() => landed++);
  await pay.check();
  assert.equal(pay.amount, 0n);
  assert.equal(landed, 0);
  assert.equal(timers.queue.length, 0);
});

test('a payment that fails for good stops showing, and the server being out keeps what is known', async () => {
  const { IncomingPayments } = await import('../src/zama/incoming.ts');
  let out = false;
  const answers = [
    [{ id: 'p', kind: 'town_payout', status: 'queued', amount: '25' }],
    [{ id: 'p', kind: 'town_payout', status: 'failed', amount: '25' }],
  ];
  const timers = manualTimers();
  const pay = new IncomingPayments(async () => { if (out) throw new Error('down'); return answers.shift(); }, timers.schedule);
  await pay.check();
  assert.equal(pay.amount, 25n);
  out = true;
  timers.fire(); await tick();
  assert.equal(pay.amount, 25n);
  assert.equal(timers.queue.length, 1, 'asks again later');
  out = false;
  timers.fire(); await tick();
  assert.equal(pay.amount, 0n);
  assert.deepEqual(pay.read(), []);
});

test('the purse decrypts only after the read permit, and encrypting never waits for it', async () => {
  const { backgroundFhe } = await import('../src/zama/chain.ts');
  const order = [];
  let permit;
  const permitted = new Promise((r) => (permit = r));
  const lib = {
    encrypt64: async () => { order.push('encrypt'); return { handle: '0x1', inputProof: '0x2' }; },
    decrypt64: async () => { order.push('decrypt'); return 7n; },
    grantPermit: async (contracts) => { order.push(`permit:${contracts.length}`); await permitted; order.push('permitted'); },
  };
  let loads = 0;
  const fhe = backgroundFhe(async () => { loads++; return lib; }, ['0xa', '0xb', '0xc']);
  const read = fhe.decrypt64('0x9', '0xa');
  await fhe.encrypt64(1n, '0xa', '0xb');
  assert.deepEqual(order, ['permit:3', 'encrypt']);
  permit();
  assert.equal(await read, 7n);
  assert.deepEqual(order, ['permit:3', 'encrypt', 'permitted', 'decrypt']);
  assert.equal(loads, 1, 'the library loads once');
});

test('a failed load is tried again on the next use', async () => {
  const { backgroundFhe } = await import('../src/zama/chain.ts');
  let loads = 0;
  const fhe = backgroundFhe(async () => {
    loads++;
    if (loads === 1) throw new Error('wasm');
    return { encrypt64: async () => ({ handle: '0x1', inputProof: '0x2' }), decrypt64: async () => 3n };
  }, []);
  await tick();
  assert.equal(await fhe.decrypt64('0x1', '0xa'), 3n);
  assert.ok(loads >= 2);
});

test('sign-in and the wallet share one Privy on the page', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const providers = ['../src/auth/LoginIsland.tsx', '../src/zama/wallet-host.tsx', '../src/zama/privy-root.tsx']
    .filter((p) => /<PrivyProvider\b/.test(read(p)));
  assert.deepEqual(providers, ['../src/zama/privy-root.tsx']);
});

test("the registrar's pouch words read the chain purse for a wallet player and the ledger for others", async () => {
  const { tookPouch, carriedAfter } = await import('../src/story/purse-words.ts');
  const { incoming } = await import('../src/zama/chain.ts');
  incoming.stop();
  assert.equal(tookPouch({ balance: 1000, onChain: false }), 'Pouch received. 1,000 CHROMA carried.');
  assert.equal(carriedAfter({ balance: 995 }), ' 995 CHROMA carried.');
  assert.equal(carriedAfter({ balance: 0, onChain: true }), '');
  // A wallet player's ledger balance is 0: the words must not read it.
  const words = tookPouch({ balance: 0, onChain: true });
  assert.match(words, /1,000 CHROMA, on its way to your purse/);
  assert.doesNotMatch(words, /\b0 CHROMA/);
});
