import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildFlock } from '../src/world/flock-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { FLOCK_RADIUS, flocksIn } from '../../shared/src/world/atlas/flocks.ts';

test('every kind of flock builds: the land’s stock at grass, solid where they stand, a herder with them, all within the flock’s ground', () => {
  const all = flocksIn(-40000, -40000, 40000, 40000);
  for (const land of ['AURA', 'TERRA', 'IGNIS', 'AQUES']) {
    for (const f of all.filter((o) => o.land === land).slice(0, 6)) {
      const b = new WorldBuilder({ low: false });
      buildFlock(b, f);
      assert.equal(b.posts.filter((p) => p.kind === 'porter').length, 1, `${land}: a herder`);
      assert.ok(b.colliders.length >= 3, `${land}: beasts at grass (${b.colliders.length} solids)`);
      assert.ok(b.colliders.every((c) => Math.hypot(c.x - f.x, c.z - f.z) < FLOCK_RADIUS), `${land}: within the flock's ground`);
    }
  }
});

test('the open country brings the flocks whose middle is in a cell', () => {
  const f = flocksIn(-40000, -40000, 40000, 40000)[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(f.x / COUNTRY_CELL), iz: Math.floor(f.z / COUNTRY_CELL) });
  assert.ok(cell.flocks.some((o) => o.x === f.x && o.z === f.z));
});
