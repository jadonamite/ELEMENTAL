import assert from 'node:assert/strict';
import test from 'node:test';
import { HOME_BASE, worldGround } from '../../shared/src/world/atlas/ground.ts';
import { ZONE_ORIGINS } from '../../shared/src/world/atlas/world.ts';
import { NATION_LANDS } from '../../shared/src/world/home/nation-world.ts';
import { IGNIS_OFFSET } from '../../shared/src/world/atlas/world.ts';
import { landHeight } from '../../shared/src/world/home/nation-lands.ts';
import { homeProxy } from '../src/world/wilds-home-job.ts';
import { homeLandDistance } from '../src/world/wilds-homes.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';

test('seen from the open world, a home town and its land stand where their own scene stands them', () => {
  const r = homeProxy({ kind: 'home', zone: 'halda' });
  assert.ok(r.meshes.length > 10, 'its surfaces');
  assert.ok(r.meshes.every((m) => m.attributes.position.array.length > 0));
  assert.ok(r.plants.length > 100, 'its trees');
  const land = NATION_LANDS.halda, o = ZONE_ORIGINS.halda;
  for (const s of land.settlements.slice(0, 5)) {
    // The land's own ground, lifted to the world, is the open world's ground there.
    assert.ok(Math.abs(worldGround(s.x + o.x, s.z + o.z).y - (landHeight(land, s.x, s.z) + HOME_BASE.halda)) < 0.05, `${s.id} meets the ground`);
  }
  assert.equal(homeLandDistance('halda', o.x, o.z), 0);
  assert.ok(homeLandDistance('halda', o.x + land.bounds.x1 + 1000, o.z) > 990);
});

test('IGNIS shows its own woods to the open world', () => {
  const ix = Math.floor((IGNIS_OFFSET.x + 3000) / 128), iz = Math.floor((IGNIS_OFFSET.z + 4000) / 128);
  let trees = 0;
  for (let a = 0; a < 3; a++) trees += countryResult({ kind: 'country', ix: ix + a, iz }).plants.filter((p) => p.kind !== 'weed' && p.kind !== 'fern').length;
  assert.ok(trees > 20, `IGNIS woods: ${trees}`);
});
