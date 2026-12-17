import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { advanceMission, CHROMARA_CITY, CITY_Y, IGNIS_OFFSET, wildEncounters } from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase, storeRising } from '../src/db.js';
import { getMission, saveMission } from '../src/story/missionService.js';
import { residenceOf, settle } from '../src/economy/coachService.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneEconomy } from '../src/net/zone-economy.js';
import { ZoneRoom } from '../src/rooms/ZoneRoom.js';
import { setTokenVerifier } from '../src/auth.js';
import { resetPresence } from '../src/net/presence.js';
import { roomToWorld, sceneOfRoom, walkCheck, wildsResumeOf, worldToIgnis } from '../src/net/walk.js';
import { ServerRoadEncounters } from '../src/net/road-encounters.js';
import { layoutFor } from '../src/net/zones.js';

const who = (accountId: string, element = 'IGNIS'): Identity => ({ accountId, role: 'Shaper', element, tier: 0 });
const ok = { alive: true, inFight: false, guest: false, registered: true, huntersWatching: false };

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

function registered(accountId: string, db: DatabaseSync): void {
  createOrGetAccount(accountId, db);
  storeRising(accountId, { role: 'Shaper', element: 'IGNIS' }, db);
  let state = getMission(accountId, db);
  for (const e of ['training_complete', 'register', 'take_pouch'] as const) state = advanceMission(state, e, false);
  saveMission(accountId, state, db);
}

test('the room, not the browser, says where a walker has crossed to, and who may walk on', () => {
  const outside = { x: CHROMARA_CITY.quarter.x1 + 40, y: CITY_Y, z: 0 };
  assert.deepEqual(walkCheck('chromara', outside, 'wilds', ok), { ok: true, to: 'wilds' });
  assert.equal(walkCheck('chromara', { x: 0, y: CITY_Y, z: 0 }, 'wilds', ok).ok, false, 'still inside the Quarter');
  assert.equal(walkCheck('chromara', outside, 'hjall', ok).ok, false, 'not the way they are walking');
  assert.match((walkCheck('chromara', outside, 'wilds', { ...ok, guest: true }) as { error: string }).error, /Sign in/);
  assert.match((walkCheck('chromara', outside, 'wilds', { ...ok, registered: false }) as { error: string }).error, /gate/);
  assert.match((walkCheck('chromara', outside, 'wilds', { ...ok, inFight: true }) as { error: string }).error, /fight/);
  assert.equal(walkCheck('chromara', outside, 'wilds', { ...ok, huntersWatching: true }).ok, true, 'the hunters watch the roads out of IGNIS only');
});

test('every place a walker can be in maps to and from world metres', () => {
  assert.equal(sceneOfRoom('wilds'), 'wilds');
  assert.equal(sceneOfRoom('ignis:region:3:4:0'), 'sindr');
  assert.equal(sceneOfRoom('chromara'), 'chromara');
  assert.equal(sceneOfRoom('keld'), 'keld');
  assert.equal(sceneOfRoom('hollow'), null);
  const world = roomToWorld('ignis:region:3:4:0', { x: 10, y: 5, z: -20 })!;
  const ignis = worldToIgnis(world);
  assert.deepEqual(ignis, { x: 3.5 * 2000 + 10, y: 0.5 * 800 + 5, z: 4.5 * 2000 - 20 });
  assert.equal(world.x - ignis.x, IGNIS_OFFSET.x);
  assert.deepEqual(roomToWorld('chromara', { x: 1, y: 0, z: 2 }), { x: 1, y: CITY_Y, z: 2 });
});

test('the open world takes reports anywhere on the map, and wakes a fallen walker where they came onto it', () => {
  const world = new ZoneWorld('wilds', () => 0.5);
  const p = world.join('W', who('w'), 0);
  p.x = 20000; p.y = 300; p.z = 0;
  assert.equal(world.move('W', { x: 20000.5, y: 300, z: 0, vx: 0, vz: 0, f: 0, t: 0.1, r: 1 }, 0.1), true);
  assert.equal(layoutFor('wilds').respawn.y, CITY_Y);
});

test('the open world\'s road foes rise from its own spots, in world metres', () => {
  const world = new ZoneWorld('wilds', () => 0.5);
  const spot = wildEncounters().find(s => s.kind !== 'serpent')!;
  const p = world.join('W', who('w'), 0);
  p.x = spot.x; p.z = spot.z;
  const roads = new ServerRoadEncounters('wilds');
  const notices = roads.update(0.1, 10, world, 600, undefined, () => 0);
  assert.equal(notices.length, 1);
  assert.ok(world.enemies.size > 0);
  for (const e of world.enemies.values()) assert.ok(Math.hypot(e.x - spot.x, e.z - spot.z) < 80, 'foes stand at the spot');
  assert.deepEqual(roads.lastAt, { x: spot.x, z: spot.z });
});

test('Room: a resident walks out of the Avenue Gate onto the open road, and back in to the Quarter', async () => {
  const db = fresh();
  resetPresence();
  registered('walker', db);
  settle('walker', 'chromara', 'sindr', db);
  setTokenVerifier(async () => ({ userId: 'walker' }));
  const sent: Array<{ type: string; body: unknown }> = [];
  const client = { sessionId: 'S', send(type: string, body: unknown) { sent.push({ type, body }); } } as unknown as Parameters<ZoneRoom['onJoin']>[0];
  const room = (zone: string): ZoneRoom => { const r = new ZoneRoom(); r.world = new ZoneWorld(zone); r.economy = new ZoneEconomy(r.world, db); return r; };
  const city = room('chromara'), wilds = room('wilds');
  const walkOut = (r: ZoneRoom, to?: string): void => (r as unknown as { walkOut(c: typeof client, to?: unknown): void }).walkOut(client, to);
  try {
    await assert.rejects(wilds.onAuth(client, { zone: 'wilds' }, { token: 't' }), /Resume in chromara/);
    await city.onAuth(client, { zone: 'chromara' }, { token: 't' });
    city.onJoin(client, {}, who('walker'));
    const p = city.world.players.get('S')!;
    p.x = 60; p.z = 0;
    walkOut(city, 'wilds');
    assert.match(String((sent.at(-1)!.body as { error?: string }).error), /edge/, 'still inside the walls');
    p.x = CHROMARA_CITY.quarter.x1 + 40; p.z = 0;
    walkOut(city, 'wilds');
    const depart = sent.find(m => m.type === 'walk_depart')!.body as { zone: string; at: { x: number; y: number; z: number } };
    assert.equal(depart.zone, 'wilds');
    assert.equal(depart.at.y, CITY_Y);
    assert.equal(city.world.players.has('S'), false);
    assert.equal(residenceOf('walker', db), null, 'no longer lives in the capital');
    assert.ok(wildsResumeOf('walker', db));
    await assert.rejects(city.onAuth(client, { zone: 'chromara' }, { token: 't' }), /Resume in wilds/);

    await wilds.onAuth(client, { zone: 'wilds' }, { token: 't' });
    wilds.onJoin(client, {}, who('walker'));
    const w = wilds.world.players.get('S')!;
    assert.deepEqual({ x: w.x, y: w.y, z: w.z }, depart.at, 'stood where they stepped out');
    const welcome = sent.filter(m => m.type === 'welcome').at(-1)!.body as { zone: string; position: { x: number } };
    assert.equal(welcome.zone, 'wilds');

    // Back in through the gate.
    w.x = CHROMARA_CITY.quarter.x1 - 30; w.z = 0;
    walkOut(wilds, 'chromara');
    const back = sent.filter(m => m.type === 'walk_depart').at(-1)!.body as { zone: string };
    assert.equal(back.zone, 'chromara');
    assert.equal(residenceOf('walker', db)?.town, 'chromara');
    assert.equal(wildsResumeOf('walker', db), null);
    await city.onAuth(client, { zone: 'chromara' }, { token: 't' });
    city.onJoin(client, {}, who('walker'));
    const q = city.world.players.get('S')!;
    assert.ok(Math.abs(q.x - (CHROMARA_CITY.quarter.x1 - 30)) < 1e-6 && Math.abs(q.z) < 1e-6, 'inside the gate where they crossed');
  } finally {
    city.economy.dispose(); wilds.economy.dispose(); setTokenVerifier(null); resetPresence(); db.close();
  }
});
