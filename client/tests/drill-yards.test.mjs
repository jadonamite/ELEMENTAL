import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildDrillYard } from '../src/world/drill-yard-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { DRILL_RADIUS, drillYardsIn } from '../../shared/src/world/atlas/drill-yards.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = drillYardsIn(-40000, -40000, 40000, 40000);

test('every drill yard builds: its tents, standard, rack, trough and straw men solid within the yard, its company on their feet', () => {
  assert.ok(all.length >= 15, `${all.length} yards`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildDrillYard(b, t);
    assert.ok(b.colliders.length >= 10, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < DRILL_RADIUS), 'all within the yard');
    assert.ok(b.emitters.length >= 1, 'its brazier is lit');
    assert.equal(b.posts.length, 5, 'the sergeant, three levies and a sentry');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the drill yards whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.drillYards.some((o) => o.x === t.x && o.z === t.z));
});
