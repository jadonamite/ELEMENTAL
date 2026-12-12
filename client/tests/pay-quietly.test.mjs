import assert from 'node:assert/strict';
import test from 'node:test';
import { PAY_QUIETLY, payWithAsk } from '../src/ui/pay-quietly.ts';

test('small charges are paid quietly; a larger one is asked in the game first, and "keep it" pays nothing', async () => {
  const paid = [], asked = [];
  let answer = false;
  const pay = payWithAsk(async (n) => { paid.push(n); }, async (n) => { asked.push(n); return answer; });
  await pay(4);
  await pay(PAY_QUIETLY);
  assert.deepEqual(asked, [], 'the coach, a meal, a fine: no question');
  await assert.rejects(pay(500), /kept your coin/);
  assert.deepEqual(paid, [4, PAY_QUIETLY], 'nothing moved when the player kept it');
  answer = true;
  await pay(500);
  assert.deepEqual(asked, [500, 500]);
  assert.deepEqual(paid, [4, PAY_QUIETLY, 500]);
  await assert.rejects(pay(Number.POSITIVE_INFINITY), /makes no sense/);
  await assert.rejects(pay(2.5), /makes no sense/);
});

test('a payment the town has not counted stays on this device until it is', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const { unconfirmed } = await import('../src/zama/chain.ts');
  const A = '0x00000000000000000000000000000000000000A1';
  const h1 = `0x${'1'.repeat(64)}`, h2 = `0x${'2'.repeat(64)}`;
  unconfirmed.add(A, h1);
  unconfirmed.add(A, h1);
  unconfirmed.add(A, h2);
  assert.deepEqual(unconfirmed.list(A.toLowerCase()), [h1, h2], 'kept once each, by wallet');
  assert.deepEqual(unconfirmed.list('0x00000000000000000000000000000000000000b2'), []);
  unconfirmed.drop(A, h1);
  assert.deepEqual(unconfirmed.list(A), [h2]);
  unconfirmed.drop(A, h2);
  assert.equal(store.size, 0);
  store.set(unconfirmed.key(A), '["not a hash", 7]');
  assert.deepEqual(unconfirmed.list(A), [], 'anything else in storage is ignored');
  delete globalThis.localStorage;
});
