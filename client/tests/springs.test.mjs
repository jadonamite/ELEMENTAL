import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSpring } from '../src/world/spring-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { SPRING_RADIUS, springsIn } from '../../shared/src/world/atlas/springs.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = springsIn(-40000, -40000, 40000, 40000);

test('every healing spring builds: its pool, pavilion and herb rack solid within its ground, steam over the pool, its people on their feet', () => {
  assert.ok(all.length >= 20, `${all.length} springs`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildSpring(b, t);
    assert.ok(b.colliders.length >= 4, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < SPRING_RADIUS), 'all within its ground');
    assert.ok(b.steam.length >= 3, 'steam over the pool');
    assert.ok(b.emitters.length >= 1, 'its lantern is lit');
    assert.equal(b.posts.length, 3, 'the healer, an attendant and a visitor');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the springs whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.springs.some((o) => o.x === t.x && o.z === t.z));
});
