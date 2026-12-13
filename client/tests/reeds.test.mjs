import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildReeds } from '../src/world/reeds-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { REED_RADIUS, reedGroundsIn } from '../../shared/src/world/atlas/reeds.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = reedGroundsIn(-40000, -40000, 40000, 40000);

test("every reed cutters' ground builds: its stooks, rack, frame and punt solid within it, its cutters on their feet", () => {
  assert.ok(all.length >= 40, `${all.length} grounds`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildReeds(b, t);
    assert.ok(b.colliders.length >= 9, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < REED_RADIUS), 'all within the ground');
    assert.equal(b.posts.length, 3, 'a cutter, a weaver and a carrier');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test("the open country brings the reed cutters' grounds whose middle is in a cell", () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.reeds.some((o) => o.x === t.x && o.z === t.z));
});
