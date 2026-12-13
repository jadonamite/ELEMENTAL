import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildRefuge } from '../src/world/refuge-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { REFUGE_RADIUS, refugesIn } from '../../shared/src/world/atlas/refuges.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = refugesIn(-40000, -40000, 40000, 40000);

test('every refuge builds: its hut, bell and pole solid on its ground, its keeper and a walker on their feet', () => {
  assert.ok(all.length >= 12, `${all.length} refuges`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildRefuge(b, t);
    assert.ok(b.colliders.length >= 4, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < REFUGE_RADIUS), 'all on its ground');
    assert.ok(b.emitters.length >= 1, 'its lantern is lit');
    assert.equal(b.posts.length, 2, 'the keeper and a walker');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the refuges whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.refuges.some((o) => o.x === t.x && o.z === t.z));
});
