import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSeep } from '../src/world/seep-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { SEEP_RADIUS, seepsIn } from '../../shared/src/world/atlas/seeps.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = seepsIn(-40000, -40000, 40000, 40000);

test('every lava seep builds: its slabs, stakes and heap solid within the seep, its cracks steaming and glowing, its two people on their feet', () => {
  assert.ok(all.length >= 30, `${all.length} seeps`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildSeep(b, t);
    assert.ok(b.colliders.length >= 8, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < SEEP_RADIUS), 'all within the seep');
    assert.ok(b.steam.length >= 3, `${b.steam.length} steam`);
    assert.ok(b.emitters.length >= 1, 'its fire glows');
    assert.equal(b.posts.length, 2, 'the slag-picker and the carrier');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the lava seeps whose middle is in a cell', () => {
  const t = all[3];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.seeps.some((o) => o.x === t.x && o.z === t.z));
});
