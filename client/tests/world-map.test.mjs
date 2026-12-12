import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('the world map draws every nation, the capital and the roads, with no stale "not in this build" texts', async () => {
  const { globalMapMarkup } = await import('../src/ui/global-map.ts');
  for (const html of [globalMapMarkup(true, 'sindr'), globalMapMarkup(true, 'varda'), globalMapMarkup(false)]) {
    assert.ok(html.includes('class="world-map"'));
    assert.ok(html.includes('world-ground'));
    for (const name of ['IGNIS', 'AQUES', 'TERRA', 'AURA', 'CHROMARA', 'Sindr', 'Varda', 'Halda', 'Naust', "The Lord's Spire"])
      assert.ok(html.includes(name), `${name} is on the map`);
    assert.ok(!/not in this build|not available yet|not playable/i.test(html), 'no stale texts');
    assert.ok((html.match(/class="world-road /g) ?? []).length > 40, 'the roads are drawn');
    assert.ok(html.includes('world-coach'), 'the coach lines are drawn');
  }
});

test('the map opens on the region the player stands in', async () => {
  const { globalMapMarkup } = await import('../src/ui/global-map.ts');
  assert.match(globalMapMarkup(true, 'halda'), /atlas-region is-current" data-region="TERRA"/);
  assert.match(globalMapMarkup(true, 'chromara'), /atlas-region is-current" data-region="CHROMARA"/);
  assert.match(globalMapMarkup(true, 'sindr'), /atlas-region is-current" data-region="IGNIS"/);
});

test('a position in any zone lands at its place on the world map', async () => {
  const { zonePointToWorld, worldPercent } = await import('../src/ui/world-map.ts');
  const { worldPlace } = await import('../../shared/src/world/atlas/places.ts');
  const varda = worldPlace('varda');
  const p = zonePointToWorld('varda', 0, 0);
  assert.ok(Math.hypot(p.x - varda.x, p.z - varda.z) < 200);
  assert.equal(zonePointToWorld('arena', 0, 0), null);
  const c = worldPercent(0, 0);
  assert.equal(c.left, 50); assert.equal(c.top, 50);
});

test('names come in as the map zooms: towns first, digs last', async () => {
  const { placeMinZoom } = await import('../src/ui/world-map.ts');
  const { WORLD_PLACES } = await import('../../shared/src/world/atlas/places.ts');
  for (const p of WORLD_PLACES) {
    const z = placeMinZoom(p);
    assert.ok(z >= 1 && z <= 14, p.id);
    if (p.tier === 1) assert.equal(z, 1, p.name);
    if (p.kind === 'dig') assert.ok(z >= 8, p.name);
  }
});

test('the painted world map ships with the game', () => {
  const file = fileURLToPath(new URL('../public/assets/world/world-map.webp', import.meta.url));
  assert.ok(existsSync(file), 'run node --import tsx scripts/world-map.mjs');
  assert.ok(statSync(file).size > 100_000);
});
