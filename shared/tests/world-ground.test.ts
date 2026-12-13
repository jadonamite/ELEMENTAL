import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CITY_Y, gradedRoads, roadGrade, openRoadAt, walkSceneAt, worldGround, worldPointToZone, zonePointToWorld,
  isleCentres, HOME_EXIT, IGNIS_EXIT, baseWorldGround,
} from '../src/world/atlas/ground.js';
import { cityFree, housesIn, wardAt } from '../src/world/atlas/city-plan.js';
import { CHROMARA_CITY, ZONE_ORIGINS } from '../src/world/atlas/world.js';
import { NATION_LANDS } from '../src/world/home/nation-world.js';

test('every open road climbs no steeper than its limit', () => {
  for (const g of gradedRoads()) {
    for (let i = 1; i < g.samples.length; i++) {
      const a = g.samples[i - 1]!, b = g.samples[i]!;
      // Through a zone's own ground the road keeps to the ground the zone draws.
      if (a.owned && b.owned) continue;
      const grade = Math.abs(b.y - a.y) / Math.max(1e-6, b.s - a.s);
      assert.ok(grade <= roadGrade(g.road) + 1e-6, `${g.road.id} climbs ${(grade * 100).toFixed(1)}% at ${a.s.toFixed(0)} m`);
    }
  }
});

test('a road from the city leaves at the city height and crosses water on a bridge above it', () => {
  const east = gradedRoads().find(g => g.road.id === 'world:east_march');
  assert.ok(east, 'the east march road is graded');
  assert.equal(Math.round(east.samples[0]!.y), CITY_Y);
  let bridged = 0;
  for (const s of east.samples) {
    const g = worldGround(s.x, s.z);
    if (g.water !== null && g.water > g.y) { assert.ok(s.bridge, `wet ground at ${s.s.toFixed(0)} m is bridged`); assert.ok(s.y > g.water + 5); bridged++; }
  }
  assert.ok(bridged > 0, 'the east march road crosses the strait');
});

test("at the edge of a zone the open world draws the zone's own ground", () => {
  // Out over IGNIS's border and back, along the east march road where Sindr's walker is handed over.
  const east = gradedRoads().find(g => g.road.id === 'world:east_march')!;
  for (const s of east.samples.filter(p => p.owned)) assert.ok(Math.abs(worldGround(s.x, s.z).y - baseWorldGround(s.x, s.z).y) < 1e-6);
  assert.ok(east.samples.some(p => p.owned), "the march road reaches IGNIS's own ground");
});

test('a walker on a road stands on its graded height', () => {
  const east = gradedRoads().find(g => g.road.id === 'world:east_march')!;
  for (const s of east.samples.filter(x => !x.bridge && !x.owned).slice(5, 40)) {
    const at = openRoadAt(s.x, s.z);
    assert.ok(at && Math.abs(worldGround(s.x, s.z).y - at.y) < 0.5);
  }
});

test('the city stands on its rock, the moat and the sea are water', () => {
  assert.equal(worldGround(0, 3000).kind, 'city');
  assert.equal(worldGround(0, 3000).y, CITY_Y);
  assert.equal(worldGround(0, (CHROMARA_CITY.radius + CHROMARA_CITY.moat) / 2).kind, 'moat');
  assert.equal(worldGround(0, 15000).kind === 'sea' || worldGround(0, 15000).water !== null, true);
});

test('every wild isle has dry ground at its middle', () => {
  for (const isle of isleCentres()) {
    const g = worldGround(isle.x, isle.z);
    assert.ok(g.water === null || g.y > g.water, `${isle.id} is dry at its middle`);
  }
});

test('zone points go to the world and back unchanged', () => {
  for (const zone of ['sindr', 'chromara', 'varda', 'halda', 'naust'] as const) {
    const w = zonePointToWorld(zone, 120, 4, -80), back = worldPointToZone(zone, w.x, w.y, w.z);
    assert.ok(Math.abs(back.x - 120) < 1e-6 && Math.abs(back.y - 4) < 1e-6 && Math.abs(back.z + 80) < 1e-6, zone);
  }
});

test('the scene a walker is in holds on the line, and hands over past it', () => {
  // The Edict Quarter.
  const q = CHROMARA_CITY.quarter;
  assert.equal(walkSceneAt(0, 0), 'chromara');
  assert.equal(walkSceneAt(q.x1 + 10, 0, 'chromara'), 'chromara');
  assert.equal(walkSceneAt(q.x1 + 10, 0, 'wilds'), 'wilds');
  assert.equal(walkSceneAt(q.x1 + 60, 0, 'chromara'), 'wilds');
  // A home land.
  for (const zone of ['varda', 'halda', 'naust'] as const) {
    const o = ZONE_ORIGINS[zone], b = NATION_LANDS[zone].bounds;
    assert.equal(walkSceneAt(o.x, o.z + (b.z0 + b.z1) / 2), zone);
    assert.equal(walkSceneAt(o.x + b.x1 + HOME_EXIT / 2, o.z, zone), zone);
    assert.equal(walkSceneAt(o.x + b.x1 + HOME_EXIT / 2, o.z, 'wilds'), 'wilds');
    assert.equal(walkSceneAt(o.x + b.x1 + HOME_EXIT + 20, o.z, zone), 'wilds');
  }
  // IGNIS: Sindr's road out, then the strait.
  assert.equal(walkSceneAt(16300, 0), 'sindr');
  assert.ok(IGNIS_EXIT > 0);
  assert.equal(walkSceneAt(14000, 0, 'sindr'), 'wilds');
});

test('the city wards run from the Edict Ward out to the Outer Wards', () => {
  assert.equal(wardAt(500), 0);
  assert.equal(wardAt(CHROMARA_CITY.radius - 200), 3);
});

test('city houses stand clear of streets, canals and each other', () => {
  const houses = housesIn(2000, -1000, 3200, 200);
  assert.ok(houses.length > 200, `only ${houses.length} houses in a square kilometre of city`);
  for (const h of houses) assert.ok(cityFree(h.x, h.z), `a house at ${h.x.toFixed(0)},${h.z.toFixed(0)} stands in a street or canal`);
  for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
    const a = houses[i]!, b = houses[j]!;
    const r = Math.max(a.w, a.d) / 2 + Math.max(b.w, b.d) / 2;
    if (Math.hypot(a.x - b.x, a.z - b.z) < r * 0.55) assert.fail(`houses ${i} and ${j} overlap`);
  }
  // The same ground gives the same houses, for every player.
  assert.deepEqual(housesIn(2000, -1000, 2300, -700), housesIn(2000, -1000, 2300, -700));
});
