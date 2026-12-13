import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildBellStair } from '../src/world/bell-stair-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { BELL_RADIUS, bellStairsIn } from '../../shared/src/world/atlas/bell-stairs.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = bellStairsIn(-40000, -40000, 40000, 40000);

test('every bell stair builds: its bell-house floor, walls and poles solid within it, its lantern lit, its keeper and sweeper on their feet', () => {
  assert.ok(all.length >= 40, `${all.length} stairs`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildBellStair(b, t);
    assert.ok(b.colliders.length >= 14, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < BELL_RADIUS), 'all within the stair');
    assert.ok(b.emitters.length >= 1, 'its lantern is lit');
    assert.equal(b.posts.length, 2, 'the keeper and the sweeper');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the bell stairs whose middle is in a cell', () => {
  const t = all[4];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.bellStairs.some((o) => o.x === t.x && o.z === t.z));
});
