import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../../shared/src/world/atlas/country.ts';
import { FIELD_PLAN } from '../../shared/src/world/atlas/field-plan.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';
import { WorldBuilder, seeded } from '../src/world/builder.ts';
import { buildHamlet } from '../src/world/wilds-country.ts';
import { buildField } from '../src/world/field-build.ts';
import { beast, LAND_STOCK } from '../src/world/livestock.ts';

// Each kind's solid is its own size, so a builder's colliders tell its beasts apart from everything else.
const SIZE = { sheep: [0.33, 0.6, 0.65], goat: [0.25, 0.65, 0.6], buffalo: [0.525, 0.95, 1.3] };
const near = (a, b) => Math.abs(a - b) < 1e-6;
const count = (b, kind) => b.colliders.filter((c) => near(c.hx, SIZE[kind][0]) && near(c.hy, SIZE[kind][1]) && near(c.hz, SIZE[kind][2])).length;

test('a beast stands where it is put, solid, and hands the frame back to the world', () => {
  for (const kind of ['sheep', 'goat', 'buffalo']) {
    const b = new WorldBuilder({ low: false });
    beast(b, kind, 100, -40, 1.2, 7, seeded(3));
    assert.equal(count(b, kind), 1, `${kind}: one solid`);
    const c = b.colliders[0];
    assert.ok(Math.hypot(c.x - 100, c.z + 40) < 0.5 && c.y > 7 && c.y < 9, `${kind}: at its spot, on its ground`);
    b.solid(0, 0, 0, 1, 1, 1);
    assert.ok(Math.hypot(b.colliders[1].x, b.colliders[1].z) < 1e-6, `${kind}: frame back at the world origin`);
  }
});

test('every land keeps stock at its steadings, of its own kind, standing in the yard on its ground', () => {
  for (const land of ['AQUES', 'TERRA', 'AURA', 'IGNIS']) {
    const farms = steadings().filter((s) => s.land === land).slice(0, 6);
    assert.ok(farms.length > 0, `${land}: has steadings`);
    let stock = 0;
    for (const h of farms) {
      const b = new WorldBuilder({ low: false });
      buildHamlet(b, h);
      const kind = LAND_STOCK[land];
      stock += count(b, kind);
      for (const c of b.colliders.filter((c) => near(c.hx, SIZE[kind][0]) && near(c.hz, SIZE[kind][2]))) {
        assert.ok(Math.hypot(c.x - h.x, c.z - h.z) < 30, `${land}: ${h.name}'s stock stays by the farm`);
        const g = worldGround(c.x, c.z);
        assert.ok(c.y - c.hy > g.y - 1.6 && c.y - c.hy < Math.max(g.y, g.water ?? -Infinity) + 1.2, `${land}: ${h.name}'s stock stands on the ground`);
      }
    }
    assert.ok(stock >= farms.length, `${land}: stock at its farms (${stock})`);
  }
});

test("AURA's grazing has a flock in it, inside its walls", () => {
  const pastures = FIELD_PLAN.filter((f) => f.crop === 'pasture');
  assert.ok(pastures.length > 0);
  for (const f of pastures) {
    const b = new WorldBuilder({ low: false });
    buildField(b, f);
    const sheep = b.colliders.filter((c) => near(c.hx, SIZE.sheep[0]) && near(c.hz, SIZE.sheep[2]));
    assert.ok(sheep.length >= 6, `${f.id}: a flock (${sheep.length})`);
    for (const c of sheep) {
      const cs = Math.cos(f.yaw), sn = Math.sin(f.yaw), dx = c.x - f.x, dz = c.z - f.z;
      const u = dx * cs - dz * sn, v = dx * sn + dz * cs;
      assert.ok(Math.abs(u) < f.w / 2 && Math.abs(v) < f.d / 2, `${f.id}: sheep inside the walls`);
    }
  }
});

test("a hamlet's beasts graze behind its houses, clear of the houses and the road", async () => {
  const { offRoad } = await import('../../shared/src/world/atlas/country.ts');
  let total = 0;
  for (const land of ['AQUES', 'TERRA', 'AURA', 'IGNIS']) {
    for (const h of hamlets().filter((x) => x.land === land).slice(0, 4)) {
      const b = new WorldBuilder({ low: false });
      buildHamlet(b, h);
      const kind = LAND_STOCK[land];
      const stock = b.colliders.filter((c) => near(c.hx, SIZE[kind][0]) && near(c.hz, SIZE[kind][2]));
      total += stock.length;
      for (const c of stock) {
        assert.ok(Math.hypot(c.x - h.x, c.z - h.z) < 34, `${h.name}: by the hamlet`);
        assert.ok(offRoad(c.x, c.z, 2), `${h.name}: off the road`);
        for (const o of h.houses) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) > Math.max(o.w, o.d) / 2 + 1.5, `${h.name}: clear of its houses`);
      }
    }
  }
  assert.ok(total > 12, `hamlets keep beasts (${total})`);
});

test("the home lands' farming settlements keep their land's stock on their level ground, off the roads", async () => {
  const { buildNationLand } = await import('../src/world/nation-land-build.ts');
  const { NATION_LANDS } = await import('../../shared/src/world/home/nation-world.ts');
  const { landMask, settlementY } = await import('../../shared/src/world/home/nation-lands.ts');
  for (const land of Object.values(NATION_LANDS)) {
    const b = new WorldBuilder({ low: false });
    buildNationLand(b, land);
    const kind = LAND_STOCK[land.nation];
    const beasts = b.colliders.filter((c) => near(c.hx, SIZE[kind][0]) && near(c.hz, SIZE[kind][2]));
    assert.ok(beasts.length >= 6, `${land.name}: ${beasts.length} ${kind}`);
    for (const c of beasts) {
      const s = land.settlements.find((q) => Math.hypot(c.x - q.x, c.z - q.z) <= q.radius);
      assert.ok(s, `${land.name}: a beast at ${c.x.toFixed(0)},${c.z.toFixed(0)} stands on a settlement's ground`);
      assert.ok(landMask(land, 'road', c.x, c.z) <= 0.01, `${land.name}: ${s.name}'s stock keeps off the road`);
      assert.ok(Math.abs(c.y - c.hy - settlementY(land, s.id)) < 0.05, `${land.name}: ${s.name}'s stock stands on its ground`);
    }
  }
});
