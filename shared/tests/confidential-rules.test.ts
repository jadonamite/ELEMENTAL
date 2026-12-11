import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HAGGLE_BANDS,
  gateInspection,
  gateWaveThrough,
  haggleAnswerCode,
  haggleAnswerOf,
  judgeOffer,
  priceInBand,
  roadBand,
  rollKeeperPrices,
  rollPatience,
} from '../src/economy/index.js';
import { RuleDecider, createRobberGang, type OutlawLimits } from '../src/agents/index.js';

const book = { floor: 120, ceiling: 60, patience: 3, refused: 0, keeperHas: 10, playerHas: 1000 };

test('haggling answers as Market.sol does', () => {
  assert.equal(judgeOffer({ side: 'buy', price: 150, count: 1 }, book), 'deal');
  assert.equal(judgeOffer({ side: 'buy', price: 120, count: 1 }, book), 'deal', 'the floor itself is enough');
  assert.equal(judgeOffer({ side: 'buy', price: 110, count: 1 }, book), 'close', '110*100 >= 120*85');
  assert.equal(judgeOffer({ side: 'buy', price: 30, count: 1 }, book), 'far');
  assert.equal(judgeOffer({ side: 'buy', price: 150, count: 11 }, book), 'short', 'stock');
  assert.equal(judgeOffer({ side: 'buy', price: 150, count: 7 }, book), 'short', '1050 > 1000 coin');
  assert.equal(judgeOffer({ side: 'buy', price: 500, count: 1 }, { ...book, refused: 3 }), 'walked');
  const seller = { ...book, keeperHas: 500, playerHas: 3 };
  assert.equal(judgeOffer({ side: 'sell', price: 60, count: 2 }, seller), 'deal');
  assert.equal(judgeOffer({ side: 'sell', price: 68, count: 1 }, seller), 'close', '68*100 <= 60*115');
  assert.equal(judgeOffer({ side: 'sell', price: 500, count: 1 }, seller), 'far');
  assert.equal(judgeOffer({ side: 'sell', price: 60, count: 4 }, seller), 'short');
  for (const a of ['far', 'close', 'deal', 'walked', 'short'] as const) assert.equal(haggleAnswerOf(haggleAnswerCode(a)), a);
});

test('hidden prices fall in the contract bands', () => {
  assert.equal(priceInBand(100, 90, 60, 0), 90);
  assert.equal(priceInBand(100, 90, 60, 1023), 149);
  assert.equal(priceInBand(1, 40, 50, 0), 1, 'never below 1');
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 200; i++) {
    const { floor, ceiling } = rollKeeperPrices(100, rand);
    assert.ok(floor >= 90 && floor < 150, `floor ${floor}`);
    assert.ok(ceiling >= 40 && ceiling < 90, `ceiling ${ceiling}`);
    const p = rollPatience(rand);
    assert.ok(p >= HAGGLE_BANDS.patienceMin && p < HAGGLE_BANDS.patienceMin + HAGGLE_BANDS.patienceSpan);
  }
});

test('the road scan reads only a band', () => {
  assert.deepEqual([0, 49, 50, 299, 300, 10_000].map((v) => roadBand(v)), ['empty', 'empty', 'modest', 'modest', 'rich', 'rich']);
});

test('the gate fines the undeclared share and charges all or nothing', () => {
  assert.deepEqual(gateInspection(190, 200, 1000), { verdict: 'honest', owed: 9, paid: 9 });
  assert.deepEqual(gateInspection(50, 200, 991), { verdict: 'caught', owed: 227, paid: 227 });
  assert.deepEqual(gateInspection(0, 300, 10), { verdict: 'caught_unpaid', owed: 450, paid: 0 });
  assert.deepEqual(gateWaveThrough(200, 100), { owed: 10, paid: 10 });
  assert.deepEqual(gateWaveThrough(200, 5), { owed: 10, paid: 0 });
});

test('robbers judging a band never see the sum', () => {
  const limits: OutlawLimits = { minCarryThreshold: 20, highCarryThreshold: 300, sentrySafeDistance: 10, fleeHealthFraction: 0.3, nightAmbushOdds: 0, dayAmbushOdds: 0 } as OutlawLimits;
  const gang = createRobberGang('g', 'Ash Rats', { x: 0, z: 0, name: 'Cellar' });
  const senses = (band: 'empty' | 'modest' | 'rich') => ({
    playerCarry: { accountId: 'p', chroma: 0, satchelWeight: 0, band },
    playerLocation: { x: 0, z: 0, zoneType: 'alley' as const },
    timeOfDay: 'night' as const, hour: 23, sentriesNear: false, sentryDistance: 99,
  });
  const d = new RuleDecider();
  assert.equal(d.decide(gang, senses('empty'), limits).action, 'ignore');
  const rich = d.decide(gang, senses('rich'), limits);
  assert.equal(rich.action, 'shadow');
  assert.ok(!/\d+ CHROMA/.test(rich.reason), rich.reason);
});
