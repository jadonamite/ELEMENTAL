import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPlayOnline } from '../src/auth/server-api.js';

test('shouldPlayOnline: online by default, signed in or not', () => {
  assert.equal(shouldPlayOnline(new URLSearchParams('element=IGNIS&town')), true);
});

test('shouldPlayOnline: ?offline forces offline play', () => {
  assert.equal(shouldPlayOnline(new URLSearchParams('element=IGNIS&town&offline')), false);
  assert.equal(shouldPlayOnline(new URLSearchParams('online&offline')), false);
});
