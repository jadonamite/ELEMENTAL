import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHROMARA_SPAWN, CHROMARA_STALLS, CHROMARA_COUNTING_HOUSES, CHROMARA_NOTICE_BOARD, CHROMARA_SENTRY_POSTS,
  COACH_FARE, COACH_STOPS, coachBoarding, edictRuling, EDICT_SPEECH_FINE, inChromara, placesFor, redactBanished,
  COUNTING_HOUSES, SINDR_STREET_BOUNDS,
} from '../src/index.js';
import { CHROMARA_ANCHORS } from '../src/world/chromara/chromara.js';

const rider = { alive: true, inFight: false, bounty: false, coin: 50, guest: false };

test('Chromara has its market stall, its bank, its board and its Sentries', () => {
  assert.deepEqual(CHROMARA_STALLS.map(s => s.id), ['merchant_chromara']);
  assert.deepEqual(CHROMARA_COUNTING_HOUSES.map(h => h.id), ['bank_chromara_main']);
  assert.ok(COUNTING_HOUSES.some(h => h.id === 'bank_chromara_main' && h.nation === 'CHROMARA'));
  assert.equal(CHROMARA_NOTICE_BOARD.id, 'notice_board');
  assert.ok(CHROMARA_SENTRY_POSTS.length >= 4);
  assert.deepEqual(placesFor('chromara').stalls, CHROMARA_STALLS);
  for (const kind of ['coach_stop', 'edict_stone', 'treasury', 'statue', 'boss_gate', 'arena']) {
    assert.ok(CHROMARA_ANCHORS.some(a => a.kind === kind), kind);
  }
  for (const a of CHROMARA_ANCHORS) assert.ok(inChromara(a.x, a.z), a.id);
  assert.ok(inChromara(CHROMARA_SPAWN.x, CHROMARA_SPAWN.z));
});

test('the coach boards at its stop and carries a rider to the other town for the fare', () => {
  const s = COACH_STOPS.sindr;
  assert.ok(s.x > SINDR_STREET_BOUNDS.east && s.x < 225, 'inside the East Gate, past the street fights');
  const ok = coachBoarding('sindr', s.x + 2, s.z, rider);
  assert.ok(ok.ok);
  if (ok.ok) { assert.equal(ok.to, 'chromara'); assert.equal(ok.fare, COACH_FARE); assert.equal(ok.stop, COACH_STOPS.chromara); }
  const back = coachBoarding('chromara', COACH_STOPS.chromara.x, COACH_STOPS.chromara.z, rider);
  assert.ok(back.ok && back.to === 'sindr');
  assert.ok(inChromara(COACH_STOPS.chromara.alight.x, COACH_STOPS.chromara.alight.z));
});

test('the coachman refuses the far, the fighting, the hunted, the broke and the nameless', () => {
  const s = COACH_STOPS.sindr;
  const refuse = (town: 'sindr' | 'chromara', x: number, z: number, r: typeof rider): string =>
    (coachBoarding(town, x, z, r) as { error: string }).error;
  assert.match(refuse('sindr', s.x + 30, s.z, rider), /Stand by the coach/);
  assert.match(refuse('sindr', s.x, s.z, { ...rider, inFight: true }), /fight/);
  assert.match(refuse('sindr', s.x, s.z, { ...rider, bounty: true }), /hunting/);
  assert.match(refuse('sindr', s.x, s.z, { ...rider, coin: COACH_FARE - 1 }), /fare/);
  assert.match(refuse('sindr', s.x, s.z, { ...rider, guest: true }), /Sign in/);
  assert.match(refuse('sindr', s.x, s.z, { ...rider, alive: false }), /cannot travel/);
});

test('in Chromara a banished name is fined; elsewhere it is only struck out', () => {
  const here = edictRuling('chromara', 'the fire of the old days');
  assert.equal(here.violation, true);
  assert.equal(here.fine, EDICT_SPEECH_FINE);
  assert.equal(here.text, 'the [REDACTED BY EDICT] of the old days');
  const sindr = edictRuling('ignis:0:0', 'water, water everywhere');
  assert.equal(sindr.violation, true);
  assert.equal(sindr.fine, 0);
  assert.equal(edictRuling('chromara', 'an affair by the window').violation, false);
  assert.equal(redactBanished('w a t e r'), '[REDACTED BY EDICT]');
});
