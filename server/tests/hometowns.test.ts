import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { advanceMission, ARRIVAL_GRANT, COACH_FARE, COACH_STOPS, homeRegistrar, homeTownOf, IGNIS_MISSION, TREASURY_ACCOUNT_ID } from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase, storeRising } from '../src/db.js';
import { getMission, missionChoice, missionGateCheckpoint, missionSnapshot, saveMission } from '../src/story/missionService.js';
import { getAccountBalance, recordTransaction } from '../src/economy/index.js';
import { residenceOf, townOf } from '../src/economy/coachService.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneEconomy } from '../src/net/zone-economy.js';
import { layoutFor } from '../src/net/zones.js';
import { ZoneRoom } from '../src/rooms/ZoneRoom.js';
import { setTokenVerifier } from '../src/auth.js';
import { resetPresence } from '../src/net/presence.js';

const who = (accountId: string, element = 'AQUES'): Identity => ({ accountId, role: 'Shaper', element, tier: 0 });

function fresh() {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

test('each home town is a quiet zone of its own, with its arrival as the respawn', () => {
  for (const nation of ['AQUES', 'TERRA', 'AURA'] as const) {
    const town = homeTownOf(nation)!;
    const layout = layoutFor(town.zone);
    assert.deepEqual(layout.respawn, { x: town.spawn.x, z: town.spawn.z });
    assert.equal(layout.enemies.length, 0);
  }
});

test('the post coach carries a newcomer from Varda to Sindr for nothing, and nobody to the capital', () => {
  const db = fresh();
  storeRising('newbie', { role: 'Shaper', element: 'AQUES' }, db);
  createOrGetAccount('newbie', db);
  const world = new ZoneWorld('varda', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => 1_000, () => 0.99);
  const p = world.join('N', who('newbie'), 0);
  p.x = COACH_STOPS.varda.x; p.z = COACH_STOPS.varda.z;
  const wrong = econ.boardCoach('N', 'chromara');
  assert.equal(wrong.ride, undefined, 'Varda\'s coach runs to Sindr only');
  const { ride } = econ.boardCoach('N', 'sindr');
  assert.deepEqual(ride, { from: 'varda', to: 'sindr', fare: 0 });
  assert.equal(getAccountBalance('newbie', db), 0);
  const g = world.join('G', who('guest:g'), 0);
  g.x = COACH_STOPS.varda.x; g.z = COACH_STOPS.varda.z;
  assert.equal(econ.boardCoach('G').ride?.to, 'sindr', 'a guest newcomer rides too');
  econ.dispose(); db.close();
});

test('a traveller signed in at the gate pays the fare from Sindr to a home town and back', () => {
  const db = fresh();
  createOrGetAccount('t', db);
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 't', amount: 20, reason: 'genesis' }, db);
  storeRising('t', { role: 'Shaper', element: 'IGNIS' }, db);
  let state = getMission('t', db);
  for (const e of ['training_complete', 'register', 'take_pouch'] as const) state = advanceMission(state, e, false);
  saveMission('t', state, db);
  const before = getAccountBalance('t', db);
  const world = new ZoneWorld('naust', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => 1_000, () => 0.99);
  const p = world.join('T', who('t', 'IGNIS'), 0);
  p.x = COACH_STOPS.naust.x; p.z = COACH_STOPS.naust.z;
  assert.deepEqual(econ.boardCoach('T').ride, { from: 'naust', to: 'sindr', fare: COACH_FARE });
  assert.equal(getAccountBalance('t', db), before - COACH_FARE);
  econ.dispose(); db.close();
});

test('training with your own master counts at home', () => {
  const db = fresh();
  storeRising('h', { role: 'Shaper', element: 'TERRA' }, db);
  const snap = missionChoice('h', 'training_complete', 'op-1', { zone: 'halda', x: 0, y: 0, z: 0 }, db);
  assert.equal(snap.state.flags.training_complete, true);
});

test('Room: a newcomer wakes at home, lives there, and the post coach sets them down at Sindr', async () => {
  const db = fresh();
  resetPresence();
  storeRising('aq', { role: 'Shaper', element: 'AQUES' }, db);
  storeRising('fire', { role: 'Shaper', element: 'IGNIS' }, db);
  createOrGetAccount('aq', db);
  let token = 'aq';
  setTokenVerifier(async () => ({ userId: token }));
  const sent: Array<{ type: string; body: unknown }> = [];
  const client = { sessionId: 'S', send(type: string, body: unknown) { sent.push({ type, body }); } } as unknown as Parameters<ZoneRoom['onJoin']>[0];
  const varda = new ZoneRoom();
  varda.world = new ZoneWorld('varda');
  varda.economy = new ZoneEconomy(varda.world, db);
  const halda = new ZoneRoom();
  halda.world = new ZoneWorld('halda');
  halda.economy = new ZoneEconomy(halda.world, db);
  try {
    await assert.rejects(halda.onAuth(client, { zone: 'halda' }, { token: 't' }), /post coach from Sindr/, 'not their nation\'s town');
    await varda.onAuth(client, { zone: 'varda' }, { token: 't' });
    varda.onJoin(client, {}, who('aq'));
    assert.equal(residenceOf('aq', db)?.town, 'varda');
    assert.equal(townOf('aq', db), 'varda');
    const p = varda.world.players.get('S')!;
    assert.equal(p.arrivalRegistered, true, 'no West Gate line holds a newcomer back at home');
    p.x = COACH_STOPS.varda.x; p.z = COACH_STOPS.varda.z;
    (varda as unknown as { rideCoach(c: typeof client, to?: unknown): void }).rideCoach(client, 'sindr');
    const depart = sent.find(m => m.type === 'coach_depart')?.body as { to: string; zone: string };
    assert.equal(depart.to, 'sindr');
    assert.equal(varda.world.players.has('S'), false);
    assert.equal(residenceOf('aq', db), null, 'abroad: Sindr is where they resume');
    await assert.rejects(varda.onAuth(client, { zone: 'varda' }, { token: 't' }), /post coach from Sindr/, 'no walking back home');
    token = 'fire';
    await assert.rejects(varda.onAuth(client, { zone: 'varda' }, { token: 't' }), /post coach from Sindr/);
  } finally {
    varda.economy.dispose(); halda.economy.dispose(); setTokenVerifier(null); resetPresence(); db.close();
  }
});

test("a home nation's newcomer signs in with their own town's registrar, at the desk before the arch", () => {
  const db = fresh();
  for (const [id, nation] of [['aq', 'AQUES'], ['te', 'TERRA'], ['au', 'AURA']] as const) {
    storeRising(id, { role: 'Shaper', element: nation }, db);
    createOrGetAccount(id, db);
    const town = homeTownOf(nation)!;
    const desk = homeRegistrar(town).gate;
    const at = { zone: town.zone, ...desk };
    missionChoice(id, 'training_complete', `${id}:t`, at, db);
    assert.deepEqual(missionGateCheckpoint(id, db, town.zone), desk, 'a trained newcomer resumes at the home registrar');
    assert.equal(missionGateCheckpoint(id, db, town.zone === 'varda' ? 'halda' : 'varda'), null, "not at another nation's town");
    assert.deepEqual(missionGateCheckpoint(id, db), IGNIS_MISSION.gate, "Sindr's gate still signs them in, as before");
    assert.throws(() => missionChoice(id, 'register', `${id}:far`, { ...at, x: desk.x - 20 }, db), /Stand beside/);
    const other = town.zone === 'varda' ? homeTownOf('TERRA')! : homeTownOf('AQUES')!;
    assert.throws(() => missionChoice(id, 'register', `${id}:other`, { zone: other.zone, ...homeRegistrar(other).gate }, db), /town position/);
    missionChoice(id, 'register', `${id}:r`, at, db);
    const snap = missionChoice(id, 'take_pouch', `${id}:p`, at, db);
    assert.equal(snap.state.flags.mission_1_complete, true);
    assert.equal(snap.tier, 1, 'the first level is granted at the home registrar');
    assert.equal(snap.balance, ARRIVAL_GRANT);
    assert.equal(missionGateCheckpoint(id, db, town.zone), null);
  }
  db.close();
});

test('IGNIS cannot sign in at a home town\'s registrar', () => {
  const db = fresh();
  storeRising('fire', { role: 'Shaper', element: 'IGNIS' }, db);
  createOrGetAccount('fire', db);
  missionChoice('fire', 'training_complete', 'f:t', { zone: 'sindr', ...IGNIS_MISSION.gate }, db);
  const desk = homeRegistrar(homeTownOf('AQUES')!).gate;
  assert.throws(() => missionChoice('fire', 'register', 'f:r', { zone: 'varda', ...desk }, db), /town position/);
  assert.equal(missionGateCheckpoint('fire', db, 'varda'), null);
  db.close();
});

test('the post coach carries a newcomer signed in at home to Sindr for nothing the first time, then asks the fare', () => {
  const db = fresh();
  storeRising('reg', { role: 'Shaper', element: 'AQUES' }, db);
  createOrGetAccount('reg', db);
  const desk = { zone: 'varda', ...homeRegistrar(homeTownOf('AQUES')!).gate };
  for (const e of ['training_complete', 'register', 'take_pouch'] as const) missionChoice('reg', e, `reg:${e}`, desk, db);
  assert.equal(missionSnapshot('reg', db).state.flags.mission_1_complete, true);
  const world = new ZoneWorld('varda', () => 0.5);
  const econ = new ZoneEconomy(world, db, () => 1_000, () => 0.99);
  const p = world.join('R', who('reg'), 0);
  p.x = COACH_STOPS.varda.x; p.z = COACH_STOPS.varda.z;
  assert.deepEqual(econ.boardCoach('R', 'sindr').ride, { from: 'varda', to: 'sindr', fare: 0 });
  assert.equal(getAccountBalance('reg', db), ARRIVAL_GRANT);
  p.x = COACH_STOPS.varda.x; p.z = COACH_STOPS.varda.z;
  assert.deepEqual(econ.boardCoach('R', 'sindr').ride, { from: 'varda', to: 'sindr', fare: COACH_FARE }, 'the next ride pays');
  econ.dispose(); db.close();
});

test("a wallet account's mission snapshot says its coin is on chain, so the pouch is not read from the ledger", () => {
  const db = fresh();
  storeRising('ledger', { role: 'Shaper', element: 'TERRA' }, db);
  storeRising('wallet', { role: 'Shaper', element: 'TERRA' }, db);
  db.prepare('INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES (?, ?, 0, 0)').run('wallet', '0x00000000000000000000000000000000000000b7');
  assert.equal(missionSnapshot('ledger', db).onChain, false);
  assert.equal(missionSnapshot('wallet', db).onChain, true);
  assert.equal(missionSnapshot('wallet', db).balance, 0, 'the ledger holds nothing for a wallet player');
});
