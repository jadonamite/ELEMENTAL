import test from 'node:test';
import assert from 'node:assert/strict';
import { DIG_SQUARES, digFinds, offsetIn, squareAt } from '../src/world/treasure.js';
import { RUMOUR_KINDS, RUMOUR_ROLL, RUMOUR_TARGETS, RUMOURS, pickRange, rumourWords } from '../src/world/rumours.js';
import { chainLootTables, rollLootTable } from '../src/economy/chainLoot.js';
import { groundAt } from '../src/world/ignis/ground.js';
import { SETTLEMENTS } from '../src/world/ignis/pins.js';
import { nationalRoadAt } from '../src/world/ignis/routes.js';

test("every IGNIS dig square is dry land off the roads and outside every settlement", () => {
  for (const s of DIG_SQUARES.filter((d) => !d.zone)) {
    assert.equal(s.size & (s.size - 1), 0, `${s.id} is a power of two`);
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const x = s.cornerX + (i * s.size) / 8, z = s.cornerZ + (j * s.size) / 8;
      assert.equal(groundAt(x, z).water, null, `${s.id} is dry at ${x},${z}`);
      const road = nationalRoadAt(x, z);
      assert.ok(!road || road.distance >= 20, `${s.id} keeps off the road at ${x},${z}`);
      for (const p of SETTLEMENTS) assert.ok(Math.hypot(x - (p.x + p.dx), z - (p.z + p.dz)) > Math.max(p.radius, 110) + 40, `${s.id} is outside ${p.name}`);
    }
  }
  const a = DIG_SQUARES[0]!;
  assert.equal(squareAt(a.cornerX + 3, a.cornerZ + 3)?.id, a.id);
  assert.equal(squareAt(0, 0), null);
  assert.deepEqual(offsetIn(a, a.cornerX + 10.9, a.cornerZ + 0.2), { x: 10, z: 0 });
  assert.equal(digFinds({ x: 10, z: 10 }, { x: 12, z: 8 }), true);
  assert.equal(digFinds({ x: 10, z: 10 }, { x: 13, z: 10 }), false);
});

test("the rumour table covers the roll as the contract's does, and every rumour reads", () => {
  for (const ranges of [RUMOUR_KINDS, RUMOUR_TARGETS] as const) {
    let next = 0;
    for (const r of ranges) { assert.equal(r.from, next); assert.ok(r.to > r.from); next = r.to; }
    assert.equal(next, RUMOUR_ROLL);
  }
  assert.equal(pickRange(RUMOUR_KINDS, 0).id, 'firestorm');
  assert.equal(pickRange(RUMOUR_KINDS, 1023).id, 'cache');
  assert.equal(RUMOURS.windowSeconds & (RUMOURS.windowSeconds - 1), 0);
  for (const k of RUMOUR_KINDS) for (const t of RUMOUR_TARGETS) assert.ok(rumourWords(k.id, t.id).length > 40);
});

test('a buried cache rolls its coin and a shard most times, the same table on chain and off', () => {
  const table = chainLootTables({ pieces: {} } as never).find((t) => t.key === 'cache.IGNIS')!;
  assert.ok(table);
  assert.equal(rollLootTable(table, () => 0).items.shard_ignis, 1);
  assert.deepEqual(rollLootTable(table, () => 0.99).items, {});
  assert.equal(rollLootTable(table, () => 0.5).coin, 90);
});
