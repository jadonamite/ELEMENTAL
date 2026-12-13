import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildOchreWorks } from '../src/world/ochre-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { OCHRE_RADIUS, ochreWorksIn } from '../../shared/src/world/atlas/ochre-works.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = ochreWorksIn(-40000, -40000, 40000, 40000);

test('every ochre works builds: its bank, heap, pits and racks solid within the works, its people on their feet', () => {
  assert.ok(all.length >= 30, `${all.length} works`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildOchreWorks(b, t);
    assert.ok(b.colliders.length >= 5, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < OCHRE_RADIUS), 'all within the works');
    assert.equal(b.posts.length, 3, 'a digger, a washer and a carrier');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the ochre works whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.ochreWorks.some((o) => o.x === t.x && o.z === t.z));
});
