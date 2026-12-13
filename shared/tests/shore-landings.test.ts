import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CELL, countryCell, hamlets, offRoad } from '../src/world/atlas/country.js';
import { walkSceneAt, worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { fieldAt } from '../src/world/atlas/fields.js';
import { LANDING_PLAN } from '../src/world/atlas/landing-plan.js';
import { LANDING_RADIUS, landingsIn, onLanding } from '../src/world/atlas/landings.js';
import { planLandings } from '../src/world/atlas/shore-landings.js';
import { worldPlace } from '../src/world/atlas/places.js';

test('the written landing plan matches the landings worked out from the hamlets and the coast (re-run scripts/shore-landings.ts if not)', () => {
  assert.deepEqual(LANDING_PLAN.map(l => ({ ...l })), planLandings());
});

test('hamlets near the sea keep a landing on a gentle shore, its jetty reaching water deep enough for boats', () => {
  assert.ok(LANDING_PLAN.length >= 6, `${LANDING_PLAN.length} landings`);
  for (const land of ['AQUES', 'TERRA', 'AURA'] as const) assert.ok(LANDING_PLAN.some(l => l.land === land), `${land} fishes`);
  const list = hamlets();
  for (const l of LANDING_PLAN) {
    const h = list.find(x => x.id === l.hamlet)!;
    assert.equal(h.land, l.land);
    assert.ok(Math.hypot(h.x - l.x, h.z - l.z) < 1000, `${l.id} lies below its hamlet`);
    const s = Math.sin(l.yaw), c = Math.cos(l.yaw);
    assert.ok(Math.abs(l.y) < 2, `${l.id} is at the waterline`);
    assert.equal(worldGround(l.x + s * (l.jetty + 6), l.z + c * (l.jetty + 6)).kind, 'sea', `${l.id}'s jetty ends over the sea`);
    assert.ok(worldGround(l.x + s * l.jetty, l.z + c * l.jetty).y < -1, `${l.id}'s boats float at the jetty's end`);
    const back = worldGround(l.x - s * 24, l.z - c * 24);
    assert.ok(back.y < l.y + 6 && back.water === null, `${l.id} has a dry, gentle beach behind it`);
    for (const [u, v] of [[0, -20], [-11, -20], [8, -17]]) {
      const x = l.x + u * c + v * s, z = l.z - u * s + v * c;
      assert.ok(offRoad(x, z, 3) && !zoneOwned(x, z) && walkSceneAt(x, z) === 'wilds' && !fieldAt(x, z), `${l.id}'s gear stands in the open, off the roads and fields`);
    }
    assert.equal(worldPlace(l.id)?.name, `${h.name} Landing`, `${l.id} is on the map`);
    assert.ok(landingsIn(l.x - 1, l.z - 1, l.x + 1, l.z + 1).includes(l));
    const cell = countryCell(Math.floor(l.x / COUNTRY_CELL), Math.floor(l.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - l.x, p.z - l.z) >= LANDING_RADIUS, `nothing wild grows on ${l.id}`);
    assert.ok(onLanding(l.x, l.z));
  }
});
