import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TREASURE } from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import { buryCache, confirmHandedMap, fadeCaches, FADED, handMap, mapChainSettled, mapsOf, useMapChain, type MapChain } from '../src/story/treasureService.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneEconomy, type EconEvent } from '../src/net/zone-economy.js';

const T0 = 1_700_000_000_000;
const who = (accountId: string): Identity => ({ accountId, role: 'Shaper', element: 'IGNIS', tier: 5 });
const ofType = (events: EconEvent[], type: string) => events.filter((e) => e.type === type);
const fixed = (n: number) => () => n;

function fresh(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

test('a ledger map is handed to the player standing beside you, who can then read its mark', () => {
  const db = fresh();
  for (const a of ['giver', 'taker']) createOrGetAccount(a, db);
  const out = buryCache({ source: 'chest', holder: 'giver', now: T0 }, db, fixed(3))!;
  const world = new ZoneWorld('sindr', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => T0 + 1000, () => 0.99);
  const a = world.join('A', who('giver'), 0);
  const b = world.join('B', who('taker'), 0);
  try {
    b.x = a.x + 50;
    assert.match(String(ofType(econ.handMap('A', { map: out.mapId, with: 'B' }), 'map_handed')[0]!.body.error), /Stand together/);
    b.x = a.x + 1; b.z = a.z;
    const events = econ.handMap('A', { map: out.mapId, with: 'B' });
    assert.equal((ofType(events, 'map_handed')[0]!.body as { ok: boolean }).ok, true);
    const given = ofType(events, 'map_given')[0]!;
    assert.equal(given.to, 'B');
    assert.equal(mapsOf('giver', db).length, 0, 'the giver loses the mark');
    const [held] = mapsOf('taker', db);
    assert.equal(held!.id, out.mapId);
    assert.ok(held!.spot, 'the taker reads the mark');
    const again = econ.handMap('A', { map: out.mapId, with: 'B' });
    assert.match(String(again[0]!.body.error), /no longer carry/);
    assert.match(String(econ.handMap('A', { map: out.mapId, with: 'A' })[0]!.body.error), /not here/);
  } finally { econ.dispose(); db.close(); }
});

test('a map cannot be pressed on a player whose hands are full, or on a guest', () => {
  const db = fresh();
  const mine = buryCache({ source: 'chest', holder: 'giver', now: T0 }, db, fixed(0))!;
  for (let i = 0; i < TREASURE.mapsHeld; i++) buryCache({ source: 'board', now: T0 }, db, fixed(i));
  db.prepare("UPDATE treasure_maps SET holder = 'full' WHERE holder IS NULL").run();
  assert.throws(() => handMap('giver', mine.mapId, 'full', db), /carry \d+ maps already/);
  const world = new ZoneWorld('sindr', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => T0, () => 0.99);
  world.join('A', who('giver'), 0);
  world.join('G', who('guest:123'), 0);
  try {
    const out = econ.handMap('A', { map: mine.mapId, with: 'G' });
    assert.equal((out[0]!.body as { ok: boolean }).ok, false);
    assert.equal(mapsOf('giver', db).length, 1);
  } finally { econ.dispose(); db.close(); }
});

test('a map under wax is handed on by the giver\'s wallet; the ledger follows the contract', async () => {
  const db = fresh();
  const holders = new Map<number, string>();
  const fake: MapChain = {
    canHold: (a) => a === 'giver' || a === 'taker',
    bury: async () => {},
    drawMap: async (mapId, _cache, a) => { holders.set(mapId, a); },
    dig: async () => ({ found: false, claimed: false }),
    walletOf: (a) => (a === 'taker' ? '0xTAKER' : a === 'giver' ? '0xGIVER' : null),
    holderIs: async (mapId, a) => holders.get(mapId) === a,
  };
  useMapChain(fake, db);
  try {
    const out = buryCache({ source: 'chest', holder: 'giver', now: T0 }, db, fixed(2))!;
    assert.throws(() => handMap('giver', out.mapId, 'taker', db), /ink is still drying/);
    await mapChainSettled();
    assert.throws(() => handMap('giver', out.mapId, 'nowallet', db), /under wax/);
    const asked = handMap('giver', out.mapId, 'taker', db);
    assert.deepEqual(asked.sign, { mapId: out.mapId, to: '0xTAKER' });
    assert.equal(mapsOf('giver', db).length, 1, 'nothing moves until the contract says so');
    await assert.rejects(confirmHandedMap('giver', out.mapId, 'taker', db, 2, 1), /not changed hands/);
    // A read a block behind still catches up.
    let reads = 0;
    const behind = fake.holderIs!;
    fake.holderIs = async (m, a) => (++reads < 3 ? false : behind(m, a));
    holders.set(out.mapId, 'taker');
    await confirmHandedMap('giver', out.mapId, 'taker', db, 5, 1);
    assert.equal(reads, 3);
    assert.equal(mapsOf('giver', db).length, 0);
    assert.equal(mapsOf('taker', db)[0]!.onChain, true);
  } finally { useMapChain(null); db.close(); }
});

test('a ledger map handed to a player with a wallet is sealed for them', async () => {
  const db = fresh();
  const log: string[] = [];
  const out = buryCache({ source: 'chest', holder: 'giver', now: T0 }, db, fixed(1))!;
  useMapChain({ canHold: (a) => a === 'taker', bury: async (id) => { log.push(`bury ${id}`); }, drawMap: async (m, c, a) => { log.push(`draw ${m} ${c} ${a}`); }, dig: async () => ({ found: false, claimed: false }) }, db);
  try {
    handMap('giver', out.mapId, 'taker', db);
    await mapChainSettled();
    assert.deepEqual(log, [`bury ${out.cacheId}`, `draw ${out.mapId} ${out.cacheId} taker`]);
    assert.equal(mapsOf('taker', db)[0]!.onChain, true);
  } finally { useMapChain(null); db.close(); }
});

test('a board map nobody takes in a day comes down, and a cache nobody digs in two weeks washes out', () => {
  const db = fresh();
  const pinned = buryCache({ source: 'board', now: T0 }, db, fixed(0))!;
  const held = buryCache({ source: 'chest', holder: 'keeper', now: T0 }, db, fixed(1))!;
  assert.equal(mapsOf('keeper', db)[0]!.fadesAt, T0 + TREASURE.heldForMs);
  assert.equal(fadeCaches(T0 + TREASURE.pinnedForMs - 1, db), 0);
  assert.equal(fadeCaches(T0 + TREASURE.pinnedForMs, db), 1, 'only the pinned one');
  const row = (id: number) => db.prepare('SELECT claimed_by FROM caches WHERE id = ?').get(id) as { claimed_by: string | null };
  assert.equal(row(pinned.cacheId).claimed_by, FADED);
  assert.equal(row(held.cacheId).claimed_by, null);
  assert.equal(mapsOf('keeper', db).length, 1);
  assert.equal(fadeCaches(T0 + TREASURE.heldForMs, db), 1);
  assert.equal(mapsOf('keeper', db).length, 0, 'the washed-out map leaves the satchel');
  db.close();
});
