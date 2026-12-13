import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CELL, countryCell, hamlets } from '../src/world/atlas/country.js';
import { openRoadAt, walkSceneAt, worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { RUIN_PLAN } from '../src/world/atlas/ruin-plan.js';
import { RUIN_RADIUS, onRuin, ruinsIn } from '../src/world/atlas/ruins.js';
import { planRuins } from '../src/world/atlas/old-ruins.js';
import { worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written ruin plan matches the ruins worked out from the country (re-run scripts/old-ruins.ts if not)', () => {
  assert.deepEqual(RUIN_PLAN.map(r => ({ ...r })), planRuins());
});

test('ruins from before the Edict stand out in every land and on the isles, away from roads and hamlets, on the map by name', () => {
  for (const land of ['IGNIS', 'AQUES', 'TERRA', 'AURA', 'WILD'] as const) assert.ok(RUIN_PLAN.some(r => r.land === land), `${land} keeps a ruin`);
  const towns = hamlets();
  for (const r of RUIN_PLAN) {
    assert.ok(!speaksBanished(r.name), `${r.name} speaks no banished name`);
    assert.equal(new Set(RUIN_PLAN.map(x => x.name)).size, RUIN_PLAN.length, 'every ruin has its own name');
    assert.ok(towns.every(h => Math.hypot(h.x - r.x, h.z - r.z) >= 500), `${r.id} is away from the hamlets`);
    const road = openRoadAt(r.x, r.z);
    assert.ok(!road || road.distance >= 140, `${r.id} is off the road`);
    const g = worldGround(r.x, r.z);
    assert.ok(g.water === null && g.kind === 'land' && !zoneOwned(r.x, r.z) && walkSceneAt(r.x, r.z) === 'wilds', `${r.id} stands on dry open ground`);
    assert.equal(worldPlace(r.id)?.name, r.name, `${r.id} is on the map`);
    assert.equal(whereabouts(r.x, r.z).name, r.name, `walking in names ${r.name}`);
    assert.ok(ruinsIn(r.x - 1, r.z - 1, r.x + 1, r.z + 1).includes(r) && onRuin(r.x, r.z));
    const cell = countryCell(Math.floor(r.x / COUNTRY_CELL), Math.floor(r.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - r.x, p.z - r.z) >= RUIN_RADIUS, `nothing wild grows on ${r.id}`);
  }
});
