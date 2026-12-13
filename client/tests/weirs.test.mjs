import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildWeir } from '../src/world/weir-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { WEIR_RADIUS, weirs } from '../../shared/src/world/atlas/weirs.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

test('every fish weir builds: its fence and trap solid out over the water, the lean-to and rack ashore, the fisher on dry ground', () => {
  for (const w of weirs()) {
    const b = new WorldBuilder({ low: false });
    buildWeir(b, w);
    assert.ok(b.colliders.length >= 5, `${b.colliders.length} solids`);
    const far = WEIR_RADIUS + w.shore + w.reach;
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - w.x, c.z - w.z) < far), 'all on the weir');
    const crew = b.posts.filter((p) => p.kind === 'crew'), porters = b.posts.filter((p) => p.kind === 'porter');
    assert.equal(crew.length, 1, 'a fisher');
    assert.equal(porters.length, 1, 'a hand at the rack');
    for (const p of b.posts) {
      const g = worldGround(p.x, p.z);
      assert.ok(g.water === null || g.water <= g.y + 0.05, 'standing on dry ground');
      assert.ok(Math.abs(p.y - g.y) < 0.01, 'on the ground');
    }
  }
});

test('the open country brings the weirs whose bank point is in a cell', () => {
  const w = weirs()[3];
  const cell = countryResult({ kind: 'country', ix: Math.floor(w.x / COUNTRY_CELL), iz: Math.floor(w.z / COUNTRY_CELL) });
  assert.ok(cell.weirs.some((o) => o.x === w.x && o.z === w.z));
});
