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

test('IGNIS towns show to the open world where the IGNIS scene stands them', async () => {
  const { homeProxy, ignisPlans, IGNIS_PROXY_IDS } = await import('../src/world/wilds-home-job.ts');
  const { IGNIS_TOWNS, IGNIS_SCENE_IN_WORLD, farPlansOf } = await import('../src/world/wilds-homes.ts');
  const { zoneOwned } = await import('../../shared/src/world/atlas/ground.ts');
  const { SETTLEMENT_PRECINCTS } = await import('../../shared/src/world/ignis/settlements.ts');
  assert.deepEqual(IGNIS_TOWNS.map((t) => t.id), IGNIS_PROXY_IDS, 'one far plan and one near build for each town');
  // Every town is on IGNIS's own ground: the open world only ever sees them, it never walks them.
  for (const t of IGNIS_TOWNS) assert.ok(zoneOwned(t.x, t.z), `${t.id} is IGNIS's own ground`);
  // A settlement built whole stands on the open world's ground at its middle.
  const quay = SETTLEMENT_PRECINCTS.find((p) => p.id === 'ignis:settlement:salt-quay');
  const r = homeProxy({ kind: 'ignis', id: quay.id });
  assert.equal(r.kind, 'ignis');
  assert.ok(r.meshes.length > 5);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const m of r.meshes) {
    const a = m.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); z0 = Math.min(z0, a[i + 2]); z1 = Math.max(z1, a[i + 2]); }
  }
  const town = IGNIS_TOWNS.find((t) => t.id === quay.id);
  assert.ok(x0 + IGNIS_SCENE_IN_WORLD.x < town.x && town.x < x1 + IGNIS_SCENE_IN_WORLD.x, 'around its middle east to west');
  assert.ok(z0 + IGNIS_SCENE_IN_WORLD.z < town.z && town.z < z1 + IGNIS_SCENE_IN_WORLD.z, 'around its middle north to south');
  assert.ok(Math.abs(worldGround(town.x, town.z).y - quay.height) < 1, 'its floor is the world\'s ground');
  // The far plans make the trip out of the worker whole.
  const plans = ignisPlans();
  const back = farPlansOf(plans);
  const sindr = back.find((p) => p.id === 'sindr');
  assert.ok(sindr.pieces.length > 5000, 'Sindr is planned whole');
  assert.ok(sindr.chimneys.length > 0 && sindr.emitters.length > 100, 'its chimneys and lights');
  const p = sindr.pieces[100];
  assert.ok(p.max.x >= p.min.x && Number.isFinite(p.matrix.elements[12]));
});
