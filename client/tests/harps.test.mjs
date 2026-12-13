import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildHarp } from '../src/world/harp-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { HARP_RADIUS, harpsIn } from '../../shared/src/world/atlas/harps.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = harpsIn(-40000, -40000, 40000, 40000);

test('every wind harp builds: its sill, deck, rails and frame solid within its ground, the keeper on the deck and a walker on the landing', () => {
  assert.ok(all.length >= 30, `${all.length} harps`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildHarp(b, t);
    assert.ok(b.colliders.length >= 5, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < HARP_RADIUS), 'all within its ground');
    assert.ok(b.emitters.length >= 1, 'its lantern is lit');
    assert.equal(b.posts.length, 2, 'the keeper and a walker');
    const [keeper, walker] = b.posts;
    assert.ok(Math.abs(keeper.y - (t.y + 0.35)) < 0.01, 'the keeper on the deck');
    assert.ok(keeper.y > worldGround(keeper.x, keeper.z).y + 0.3, 'the deck stands above the falling ground');
    assert.ok(Math.abs(walker.y - worldGround(walker.x, walker.z).y) < 0.01, 'the walker on the landing');
  }
});

test('the open country brings the harps whose root is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.harps.some((o) => o.x === t.x && o.z === t.z));
});
