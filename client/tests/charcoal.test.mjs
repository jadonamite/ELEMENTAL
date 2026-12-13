import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildClamp } from '../src/world/charcoal-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { CLAMP_RADIUS, clampsIn } from '../../shared/src/world/atlas/charcoal.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = clampsIn(-40000, -40000, 40000, 40000);

test('every charcoal burners’ camp builds: its clamps, hut and stacks solid within the camp, its colliers on their feet', () => {
  assert.ok(all.length >= 20, `${all.length} camps`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildClamp(b, t);
    assert.ok(b.colliders.length >= 5, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < CLAMP_RADIUS), 'all within the camp');
    assert.ok(b.emitters.length >= 1, 'the clamp glows');
    assert.equal(b.posts.length, 2, 'two colliers');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the camps whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.clamps.some((o) => o.x === t.x && o.z === t.z));
});
