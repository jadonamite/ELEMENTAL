import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CELL, countryCell, countryStands, hamlets, offRoad, steadings, waystones } from '../src/world/atlas/country.js';
import { openRoadAt, walkSceneAt, worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { wildEncounters } from '../src/world/atlas/wild-encounters.js';
import { CHROMARA_CITY } from '../src/world/atlas/world.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { STEADING_PLACES } from '../src/world/atlas/steading-places.js';
import { worldPlace } from '../src/world/atlas/places.js';
import { speaksBanished } from '../src/story/banished.js';

const cellOf = (x: number, z: number): [number, number] => [Math.floor(x / COUNTRY_CELL), Math.floor(z / COUNTRY_CELL)];

test('the country is worked out the same way every time it is asked for', () => {
  const h = hamlets()[0]!;
  const [ix, iz] = cellOf(h.x + 300, h.z);
  assert.deepEqual(countryCell(ix, iz), countryCell(ix, iz));
  assert.deepEqual(countryStands(Math.floor(h.x / 512), Math.floor(h.z / 512)), countryStands(Math.floor(h.x / 512), Math.floor(h.z / 512)));
});

test('every nation keeps hamlets in its country, by the roads, on firm ground and clear of the road foes', () => {
  const list = hamlets();
  const foes = wildEncounters();
  for (const land of ['IGNIS', 'AQUES', 'TERRA', 'AURA'] as const) assert.ok(list.some(h => h.land === land), `${land} has a hamlet`);
  for (const h of list) {
    assert.ok(h.houses.length >= 3, `${h.id} has houses`);
    assert.equal(walkSceneAt(h.x, h.z), 'wilds');
    assert.ok(!zoneOwned(h.x, h.z), `${h.id} stands outside the towns' own ground`);
    assert.ok(Math.hypot(h.x, h.z) > CHROMARA_CITY.moat + 800, `${h.id} is out in the country`);
    assert.ok(foes.every(f => Math.hypot(f.x - h.x, f.z - h.z) >= 220), `${h.id} is clear of the road foes`);
    assert.equal(h.tower, h.land === 'AURA');
    for (const house of h.houses) {
      assert.ok(offRoad(house.x, house.z, 3), `${h.id}: a house stands off the road`);
      const g = worldGround(house.x, house.z);
      assert.ok(house.y >= g.y - 0.01, `${h.id}: a house floor is not under the ground`);
      if (g.water !== null && g.water > g.y) assert.ok(house.stilts && house.y > g.water, `${h.id}: a house over water stands on piles above it`);
      if (house.stilts) assert.equal(h.land, 'AQUES');
    }
  }
});

test('waystones stand at the road side, never on a bridge or in the city', () => {
  const list = waystones();
  assert.ok(list.length > 100);
  for (const w of list.filter((_, i) => i % 7 === 0)) {
    const road = openRoadAt(w.x, w.z);
    assert.ok(road && !road.bridge, 'beside a road on the ground');
    assert.ok(road.distance > road.road.width / 2 - 0.2 && road.distance < road.road.width / 2 + 3, 'at its edge');
    assert.ok(Math.hypot(w.x, w.z) > CHROMARA_CITY.moat);
    const g = worldGround(w.x, w.z);
    assert.ok(g.water === null || g.water < g.y, 'on dry ground');
  }
});

test('each land grows its own country, and nothing grows on the roads, in deep water or in the city', () => {
  const kinds: Record<string, Set<string>> = {};
  let rocks = 0;
  for (const land of ['IGNIS', 'AQUES', 'TERRA', 'AURA'] as const) {
    const h = hamlets().find(x => x.land === land)!;
    const [ix, iz] = cellOf(h.x, h.z);
    const seen = kinds[land] = new Set();
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
      const cell = countryCell(ix + a, iz + b);
      rocks += cell.rocks.length;
      for (const p of cell.plants) {
        seen.add(p.kind);
        assert.ok(offRoad(p.x, p.z, 1), `${land}: a ${p.kind} is off the road`);
        const g = worldGround(p.x, p.z);
        if (p.kind !== 'weed') assert.ok(g.water === null || g.water <= g.y, `${land}: a ${p.kind} grows on dry ground`);
        else assert.ok(g.water === null || g.water - g.y < 1, `${land}: reeds only in the shallows`);
        assert.ok(h.houses.every(house => Math.hypot(house.x - p.x, house.z - p.z) > 2), `${land}: nothing grows inside a house`);
      }
      for (const r of cell.rocks) assert.ok(offRoad(r.x, r.z, 1), `${land}: a boulder is off the road`);
    }
    assert.ok(seen.size >= 2, `${land} grows trees and brush: ${[...seen]}`);
  }
  assert.ok(rocks > 50, 'boulders lie about');
  assert.ok(kinds.AQUES!.has('maple') && kinds.AURA!.has('pine') && kinds.IGNIS!.has('snag'), 'each land its own trees');
  assert.equal(countryCell(0, 0).plants.length, 0, 'the city grows none');
  assert.equal(countryStands(0, 0).length, 0);
});

test('every hamlet has its own name, none of them banished, and the map list matches the country (re-run scripts/hamlet-places.ts if not)', () => {
  const list = hamlets();
  assert.deepEqual(HAMLET_PLACES.map(h => ({ ...h })), list.map(h => ({ id: h.id, name: h.name, land: h.land, x: Math.round(h.x), z: Math.round(h.z) })));
  assert.equal(new Set(list.map(h => h.name)).size, list.length, 'no two hamlets share a name');
  for (const h of list) {
    assert.ok(!speaksBanished(h.name), `${h.name} speaks no banished name`);
    assert.equal(worldPlace(h.id)?.name, h.name, `${h.name} is a place on the map`);
  }
});

test('every lone farm has its own name, none banished, and the place list matches the country (re-run scripts/hamlet-places.ts if not)', () => {
  const list = steadings();
  assert.deepEqual(STEADING_PLACES.map(h => ({ ...h })), list.map(h => ({ id: h.id, name: h.name, land: h.land, x: Math.round(h.x), z: Math.round(h.z) })));
  const names = [...hamlets(), ...list].map(h => h.name);
  assert.equal(new Set(names).size, names.length, 'no farm shares a name with another farm or a hamlet');
  for (const h of list) {
    assert.ok(!speaksBanished(h.name), `${h.name} speaks no banished name`);
    assert.ok(h.lone && h.houses.length >= 1 && h.houses.length <= 3, `${h.name}: one to three houses`);
    assert.ok(offRoad(h.x, h.z, 60) && !zoneOwned(h.x, h.z) && walkSceneAt(h.x, h.z) === 'wilds', `${h.name} stands in the open country, off the road`);
    assert.ok(wildEncounters().every(f => Math.hypot(f.x - h.x, f.z - h.z) >= 200), `${h.name} is clear of the beasts and outlaws`);
  }
  for (const land of ['AQUES', 'TERRA', 'AURA'] as const) assert.ok(list.filter(h => h.land === land).length >= 30, `${land} has lone farms`);
});
