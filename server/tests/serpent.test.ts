import test from 'node:test';
import assert from 'node:assert/strict';
import { SERPENT_TUNING, serpentSwims, wildEncounters, worldGround } from '@elements/shared';
import { ServerSerpent } from '../src/net/serpent.js';
import { serpentHitScale } from '../src/net/hit-check.js';
import { ServerRoadEncounters } from '../src/net/road-encounters.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';

const who = (accountId: string): Identity => ({ accountId, role: 'Shaper', element: 'TERRA', tier: 0 });
const lairSpot = () => wildEncounters().find(s => s.kind === 'serpent' && s.lair)!;

test('a serpent road encounter raises a server-owned serpent at its lair in the open world', () => {
  const spot = lairSpot();
  assert.ok(spot, 'the open world has serpent lairs');
  const world = new ZoneWorld('wilds', () => 0.5);
  const p = world.join('W', who('w'), 0);
  p.x = spot.x; p.z = spot.z; p.y = worldGround(spot.x, spot.z).y;
  const roads = new ServerRoadEncounters('wilds');
  const notices = roads.update(0.1, 10, world, 600, undefined, () => 0);
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /river serpent/);
  const serpents = [...world.enemies.values()].filter(e => e instanceof ServerSerpent);
  assert.equal(serpents.length, 1);
  const s = serpents[0]!;
  assert.equal(s.kind, 'serpent');
  assert.ok(serpentSwims(s.x, s.z), 'it lies in deep water');
  assert.equal(s.maxHp, SERPENT_TUNING.maxHealth);
});

test('it swims toward a walker on its bank, never leaves the water, rears, strikes and lies stunned', () => {
  const spot = lairSpot();
  const lair = spot.lair!;
  const s = new ServerSerpent({ id: 'sp', x: lair.x, z: lair.z }, lair.y, serpentSwims, () => 0.5);
  // A walker on the bank, near the water's level.
  const quarry = { id: 'W', x: spot.x, z: spot.z, y: lair.y + 1, alive: true };
  const seen = new Set<string>();
  let strikes = 0;
  for (let t = 0; t < 30; t += 0.05) {
    strikes += s.step(0.05, t, [quarry]).length;
    seen.add(s.phase);
    assert.ok(serpentSwims(s.x, s.z), 'still in deep water');
    assert.ok(Math.hypot(s.x - lair.x, s.z - lair.z) <= SERPENT_TUNING.range + 1.01, 'within its range of the lair');
    // The walker steps to the water's edge nearest it, as one fighting it would.
    const dx = s.x - quarry.x, dz = s.z - quarry.z, d = Math.hypot(dx, dz);
    if (d > 5) { quarry.x += (dx / d) * 0.3; quarry.z += (dz / d) * 0.3; }
  }
  assert.ok(seen.has('rise') || seen.has('lash-windup'), 'it came up for the walker');
  assert.ok(seen.has('recover'), 'it lay stunned after a blow');
  assert.ok(strikes > 0, 'its blows reached the walker');
});

test('a walker well above its water is out of its reach', () => {
  const lair = lairSpot().lair!;
  const s = new ServerSerpent({ id: 'sp', x: lair.x, z: lair.z }, lair.y, serpentSwims, () => 0.5);
  const quarry = { id: 'W', x: lair.x + 3, z: lair.z, y: lair.y + 20, alive: true };
  let strikes = 0;
  for (let t = 0; t < 10; t += 0.05) strikes += s.step(0.05, t, [quarry]).length;
  assert.equal(strikes, 0);
});

test('a blow does little under the water and most at its open gills; stone hurts it, water barely', () => {
  const lair = lairSpot().lair!;
  const s = new ServerSerpent({ id: 'sp', x: lair.x, z: lair.z }, lair.y, serpentSwims, () => 0.5);
  s.facing = 0;
  const front = { x: s.x, z: s.z + 3 };
  s.phase = 'lurk';
  const under = serpentHitScale(s, front.x, front.z, 'IGNIS', 'light');
  s.phase = 'recover';
  const gills = serpentHitScale(s, front.x, front.z, 'IGNIS', 'light');
  assert.ok(gills > under * 5);
  const stone = serpentHitScale(s, front.x, front.z, 'TERRA', 'bend_palm');
  const water = serpentHitScale(s, front.x, front.z, 'AQUES', 'bend_palm');
  assert.ok(stone > water);
  // A kill leaves it dead for the encounter to clear; it does not come back.
  assert.equal(s.wound(10_000, 'W'), true);
  assert.equal(s.shownState, 'dead');
  for (let t = 0; t < 60; t += 1) s.step(1, t, []);
  assert.equal(s.alive, false);
});

test('it swims round an island to a walker on the far bank, where the straight line from its lair meets land', () => {
  // A ring of deep water round an island: the lair on its east side, a walker on the far bank to the west.
  const swims = (x: number, z: number): boolean => { const r = Math.hypot(x, z); return r >= 8 && r <= 14; };
  const s = new ServerSerpent({ id: 'ring', x: 11, z: 0 }, 0, swims, () => 0.5);
  const quarry = { id: 'W', x: -16, z: 0, y: 0, alive: true };
  let strikes = 0, nearest = Infinity, corners = 0;
  for (let t = 0; t < 25 && !strikes; t += 0.05) {
    strikes += s.step(0.05, t, [quarry]).length;
    corners = Math.max(corners, s.swimMap.corners.length);
    nearest = Math.min(nearest, Math.hypot(s.x - quarry.x, s.z - quarry.z));
    assert.ok(swims(s.x, s.z), `it stays in the water (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
  }
  assert.ok(corners >= 2, `it took a way with corners round the island (${corners})`);
  assert.ok(nearest < SERPENT_TUNING.riseReach, `it came within reach of the walker (${nearest.toFixed(1)} m)`);
  assert.ok(strikes > 0, 'and struck them from the far side');
});
