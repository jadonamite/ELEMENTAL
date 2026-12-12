import test from 'node:test';
import assert from 'node:assert/strict';
import { Packr } from 'msgpackr';
import { errorText } from '../src/net/wire.ts';

test('a room refusal reads as its own words, whatever the length of its code and text', () => {
  const p = new Packr({ useRecords: false });
  const frame = (code, text) => new Uint8Array([...p.pack(code), ...p.pack(text)]);
  assert.equal(errorText(frame(4212, "Sign in and take the coach from Sindr's East Gate to reach Chromara")), "Sign in and take the coach from Sindr's East Gate to reach Chromara");
  assert.equal(errorText(frame(5, 'Short')), 'Short');
  assert.equal(errorText(new Uint8Array([0xc1])), 'Join refused');
});
