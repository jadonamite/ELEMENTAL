import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomDoor } from '../src/economy/door.ts';
import { gateNotice } from '../src/economy/gate-news.ts';

class FakeRoom {
  handlers = new Map();
  sent = [];
  on(type, handler) {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
  }
  send(type, message) {
    this.sent.push({ type, message });
  }
  emit(type, body) {
    for (const handler of this.handlers.get(type) ?? []) handler(body);
  }
}

test('RoomDoor sends a haggle offer and hands back the keeper\'s words', async () => {
  const room = new FakeRoom();
  const door = new RoomDoor(room);
  const refused = door.haggle('buy', 'sindr_shards', 'shard', 1, 4);
  assert.deepEqual(room.sent[0], { type: 'haggle', message: { req: 1, side: 'buy', merchant: 'sindr_shards', item: 'shard', qty: 1, price: 4 } });
  room.emit('econ_reply', { req: 1, ok: true, answer: 'far', words: 'That is an insult to the forge that made it.' });
  const r = await refused;
  assert.equal(r.answer, 'far');
  assert.equal(r.deal, undefined);

  const deal = door.haggle('sell', 'sindr_shards', 'shard_ignis', 1, 5);
  room.emit('econ_reply', { req: 2, ok: true, answer: 'deal', words: 'Done.', deal: { unitPrice: 5, totalPrice: 5 } });
  assert.deepEqual((await deal).deal, { unitPrice: 5, totalPrice: 5 });

  const shut = door.haggle('buy', 'sindr_shards', 'shard', 1, 9);
  room.emit('econ_reply', { req: 3, ok: false, error: 'Stand at the stall to trade' });
  await assert.rejects(shut, /Stand at the stall/);
});

test('Gate news: verdicts and road bands in words, sums only when the server knows them', () => {
  assert.equal(
    gateNotice({ gate: 'east_gate', action: 'inspect', verdict: 'caught', owed: 300, paid: 300, band: 'rich' }),
    'The watch at the East Gate found goods left off your papers and took the fine. You paid 300 CHROMA. Word on the road is that you carry plenty. Watch the hills.',
  );
  assert.equal(gateNotice({ gate: 'west_gate', action: 'wave', paid: 0, owed: 0, band: 'empty' }), 'The watch at the West Gate waved you through. The road takes you for an empty purse.');
  const sealed = gateNotice({ gate: 'east_gate', action: 'inspect', verdict: 'honest', band: 'modest', onChain: true });
  assert.match(sealed, /found your papers true/);
  assert.doesNotMatch(sealed, /\d/);
  assert.equal(gateNotice({ gate: 'east_gate', action: 'wave', onChain: true, pending: true }), null);
  assert.match(gateNotice({ gate: 'east_gate', error: 'refused' }), /could not settle/);
  assert.match(gateNotice({ gate: 'east_gate', action: 'inspect', verdict: 'caught_unpaid', flagged: true, onChain: true }), /could not cover the fine, so they set a red flag against your name\./);
  assert.match(gateNotice({ gate: 'east_gate', action: 'inspect', verdict: null, unopened: true, onChain: true }), /kept your papers\. Its word on them is still to come\./);
});
