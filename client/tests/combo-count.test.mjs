import assert from 'node:assert/strict';
import test from 'node:test';
import { ComboCount } from '../src/combo-count.ts';

test('hits inside the window add up; a quiet spell or a blow taken ends the string', () => {
  const c = new ComboCount(2);
  c.land();
  assert.equal(c.showing, false, 'one hit is not a string');
  c.tick(1); c.land();
  c.tick(1.5); c.land();
  assert.equal(c.count, 3);
  assert.equal(c.showing, true);
  c.tick(2.1);
  assert.equal(c.count, 0);
  c.land(); c.land();
  c.broken();
  assert.equal(c.count, 0);
  c.land(); c.land(); c.land(); c.land();
  assert.equal(c.best, 4);
});

test('a named blow shows even on its own and leaves with the string', () => {
  const c = new ComboCount(2);
  c.land();
  c.name('burst', 'Freeze burst', 'AQUES');
  assert.equal(c.showing, true);
  assert.equal(c.named.name, 'Freeze burst');
  c.tick(2.5);
  assert.equal(c.named, null);
});
