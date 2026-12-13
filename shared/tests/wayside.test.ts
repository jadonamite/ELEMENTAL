import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CELL, countryCell, hamlets, offRoad } from '../src/world/atlas/country.js';
import { gradedRoads, walkSceneAt, worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { fieldAt } from '../src/world/atlas/fields.js';
import { onLanding } from '../src/world/atlas/landings.js';
import { wildEncounters } from '../src/world/atlas/wild-encounters.js';
import { WAYSIDE_PLAN } from '../src/world/atlas/wayside-plan.js';
import { onWayside, stopClear, waysideIn } from '../src/world/atlas/wayside.js';
import { planWayside, WATCH_RISE } from '../src/world/atlas/wayside-stops.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { worldLand } from '../src/world/atlas/world.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written wayside plan matches the stops worked out from the roads (re-run scripts/wayside-stops.ts if not)', () => {
  assert.deepEqual(WAYSIDE_PLAN.map(w => ({ ...w })), planWayside());
});

test('the long roads keep stops between the hamlets: set back off the road, facing it, on firm level ground, clear of everything else', () => {
  assert.ok(WAYSIDE_PLAN.length >= 25, `${WAYSIDE_PLAN.length} stops`);
  for (const land of ['AQUES', 'TERRA', 'AURA'] as const) assert.ok(WAYSIDE_PLAN.some(w => w.land === land), `${land}'s roads have stops`);
  const towns = hamlets(), foes = wildEncounters(), roads = gradedRoads();
  for (const w of WAYSIDE_PLAN) {
    const watch = w.kind === 'watch';
    // A border watch stands where the road comes ashore, even with a hamlet up the road; any other stop between them.
    assert.ok(towns.every(h => Math.hypot(h.x - w.x, h.z - w.z) > (watch ? 110 : 400)), `${w.id} lies between hamlets`);
    assert.ok(foes.every(f => Math.hypot(f.x - w.x, f.z - w.z) > (watch ? 150 : 180)), `${w.id} is away from the road foes`);
    let near = Infinity;
    for (const g of roads) for (const s of g.samples) near = Math.min(near, Math.hypot(s.x - w.x, s.z - w.z));
    assert.ok(near < 40, `${w.id} stands by its road`);
    const ahead = worldGround(w.x + Math.sin(w.yaw) * 30, w.z + Math.cos(w.yaw) * 30);
    assert.ok(Number.isFinite(ahead.y));
    for (const [u, v] of [[0, 0], [5, -3], [-5, -3], [4.6, -0.4]]) {
      const x = w.x + u * Math.cos(w.yaw) + v * Math.sin(w.yaw), z = w.z - u * Math.sin(w.yaw) + v * Math.cos(w.yaw), g = worldGround(x, z);
      assert.ok(g.water === null || g.water < g.y, `${w.id} is dry`);
      assert.ok(Math.abs(g.y - w.y) < (watch ? WATCH_RISE + 0.1 : 2), `${w.id} is level`);
      assert.ok(offRoad(x, z, 1) && !zoneOwned(x, z) && walkSceneAt(x, z) === 'wilds' && !fieldAt(x, z) && !onLanding(x, z), `${w.id} is clear of roads, zones, fields and landings`);
    }
    assert.ok(waysideIn(w.x - 1, w.z - 1, w.x + 1, w.z + 1).includes(w));
    assert.ok(onWayside(w.x, w.z));
    const cell = countryCell(Math.floor(w.x / COUNTRY_CELL), Math.floor(w.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - w.x, p.z - w.z) >= stopClear(w), `nothing wild grows on ${w.id}`);
  }
  for (let i = 0; i < WAYSIDE_PLAN.length; i++) for (let j = i + 1; j < WAYSIDE_PLAN.length; j++) {
    const a = WAYSIDE_PLAN[i]!, b = WAYSIDE_PLAN[j]!;
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 500, `${a.id} and ${b.id} are spread along the roads`);
  }
});

test('each nation keeps a border watch where an open road comes ashore into it, named and in its own land', () => {
  const watches = WAYSIDE_PLAN.filter(w => w.kind === 'watch');
  for (const land of ['IGNIS', 'AQUES', 'TERRA', 'AURA'] as const) assert.ok(watches.some(w => w.land === land), `${land} keeps a watch`);
  assert.equal(new Set(watches.map(w => w.name)).size, watches.length, 'every watch has its own name');
  assert.equal(new Set(watches.map(w => w.id)).size, watches.length);
  for (const w of watches) {
    assert.ok(w.name && !speaksBanished(w.name), `${w.id} is named`);
    assert.equal(worldLand(w.x, w.z).nation, w.land, `${w.name} stands in its own nation`);
    assert.equal(whereabouts(w.x, w.z).name, w.name, `a walker at ${w.name} is told so`);
  }
  for (const w of WAYSIDE_PLAN.filter(o => o.kind !== 'watch')) assert.equal(w.name, undefined, `${w.id} is a plain stop`);
});
