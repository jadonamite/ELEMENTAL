import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { advanceMission, BOSS_ZONE, HOLLOW_GATE, CHROMARA_MISSION, COACH_FARE, COACH_STOPS, EDICT_SPEECH_FINE, CHROMARA_SPAWN, IGNIS_MISSION, TREASURY_ACCOUNT_ID, type MissionEvent } from '@elements/shared';
import { createOrGetAccount, createOrGetRising, migrateDatabase, setDatabase } from '../src/db.js';
import { getMission, saveMission } from '../src/story/missionService.js';
import { getAccountBalance, getActiveRedFlags, grantPlayerStartingPurse, recordTransaction } from '../src/economy/index.js';
import { residenceOf, settle } from '../src/economy/coachService.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneEconomy, type EconEvent } from '../src/net/zone-economy.js';
import { layoutFor } from '../src/net/zones.js';
import { ZoneRoom } from '../src/rooms/ZoneRoom.js';
import { setTokenVerifier } from '../src/auth.js';
import { resetPresence } from '../src/net/presence.js';
import { resetHollows } from '../src/net/boss-hub.js';

const who = (accountId: string): Identity => ({ accountId, role: 'Shaper', element: 'IGNIS', tier: 5 });
const ofType = (events: EconEvent[], type: string) => events.filter(e => e.type === type);

/** A traveller signed in at the gate: mission 1 done, as the coach requires. */
function registered(accountId: string, db: DatabaseSync, more: readonly MissionEvent[] = []): void {
  if (!db.prepare('SELECT 1 FROM risings WHERE account_id = ?').get(accountId)) createOrGetRising(accountId, () => 0.99, db);
  let state = getMission(accountId, db);
  const events = state.flags.mission_1_complete ? more : [...(['training_complete', 'register', 'take_pouch'] as const), ...more];
  for (const event of events) state = advanceMission(state, event, false);
  saveMission(accountId, state, db);
}

function setup(zone: string) {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const world = new ZoneWorld(zone, () => 0.5);
  const econ = new ZoneEconomy(world, db, () => 1_000, () => 0.99);
  const pay = (accountId: string, amount: number) => {
    createOrGetAccount(accountId, db);
    recordTransaction({ from: TREASURY_ACCOUNT_ID, to: accountId, amount, reason: 'genesis' }, db);
    registered(accountId, db);
  };
  return { db, world, econ, pay };
}

test('Chromara is a zone of its own: the coach yard is where you wake, and nothing hunts its streets', () => {
  const layout = layoutFor('chromara');
  assert.deepEqual(layout.respawn, { x: CHROMARA_SPAWN.x, z: CHROMARA_SPAWN.z });
  assert.equal(layout.enemies.length, 0);
});

test('Coach: boarding at Sindr pays the fare to the treasury after the East Gate watch looks you over', () => {
  const { db, world, econ, pay } = setup('sindr');
  pay('rider', 50);
  const p = world.join('R', who('rider'), 0);
  p.x = COACH_STOPS.sindr.x; p.z = COACH_STOPS.sindr.z;
  const treasury = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  const { events, ride } = econ.boardCoach('R');
  assert.deepEqual(ride, { from: 'sindr', to: 'chromara', fare: COACH_FARE });
  const gate = ofType(events, 'gate')[0]?.body as { gate: string; paid: number } | undefined;
  assert.equal(gate?.gate, 'east_gate', 'the coach leaves by the East Gate, past its watch');
  assert.equal(getAccountBalance('rider', db), 50 - COACH_FARE - (gate?.paid ?? 0));
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), treasury + COACH_FARE + (gate?.paid ?? 0));
  assert.equal((ofType(events, 'coach')[0]!.body as { ok: boolean }).ok, true);
  assert.equal((db.prepare('SELECT count(*) AS n FROM coach_rides').get() as { n: number }).n, 1);
  econ.dispose(); db.close();
});

test('Coach: the coachman turns away a rider who is far off, broke or a guest, and takes nothing', () => {
  const { db, world, econ, pay } = setup('sindr');
  pay('poor', COACH_FARE - 1);
  const p = world.join('P', who('poor'), 0);
  p.x = COACH_STOPS.sindr.x; p.z = COACH_STOPS.sindr.z;
  const broke = econ.boardCoach('P');
  assert.equal(broke.ride, undefined);
  assert.match((broke.events[0]!.body as { error: string }).error, /fare/);
  assert.equal(getAccountBalance('poor', db), COACH_FARE - 1);
  pay('far', 50);
  const f = world.join('F', who('far'), 0);
  f.x = 120; f.z = 0;
  assert.match((econ.boardCoach('F').events[0]!.body as { error: string }).error, /Stand by the coach/);
  const g = world.join('G', who('guest:g'), 0);
  g.x = COACH_STOPS.sindr.x; g.z = COACH_STOPS.sindr.z;
  assert.match((econ.boardCoach('G').events[0]!.body as { error: string }).error, /Sign in/);
  econ.dispose(); db.close();
});

test('Coach: from Chromara the coach goes back without a gate, from the coach yard', () => {
  const { db, world, econ, pay } = setup('chromara');
  pay('rider', 20);
  const p = world.join('R', who('rider'), 0);
  assert.equal(p.x, CHROMARA_SPAWN.x);
  const { events, ride } = econ.boardCoach('R');
  assert.equal(ride?.to, 'sindr');
  assert.equal(ofType(events, 'gate').length, 0);
  assert.equal(getAccountBalance('rider', db), 20 - COACH_FARE);
  econ.dispose(); db.close();
});

test('Edict: in Chromara a banished name costs the fine; one who cannot pay takes a red flag', () => {
  const { db, world, econ, pay } = setup('chromara');
  pay('loud', 30);
  world.join('L', who('loud'), 0);
  const fined = econ.speak('L', 'I miss the fire of the old days');
  assert.equal((ofType(fined, 'chat')[0]!.body as { text: string }).text, 'I miss the [REDACTED BY EDICT] of the old days');
  assert.equal((ofType(fined, 'edict')[0]!.body as { fined: number }).fined, EDICT_SPEECH_FINE);
  assert.equal(getAccountBalance('loud', db), 30 - EDICT_SPEECH_FINE);
  const fine = db.prepare("SELECT amount FROM ledger_entries WHERE sender = 'loud' AND reason = 'edict_fine'").get() as { amount: number };
  assert.equal(fine.amount, EDICT_SPEECH_FINE);

  createOrGetAccount('broke', db);
  world.join('B', who('broke'), 0);
  const flagged = econ.speak('B', 'water water');
  assert.equal((ofType(flagged, 'edict')[0]!.body as { flagged: boolean }).flagged, true);
  assert.equal(getActiveRedFlags('broke', db).length, 1);

  const clean = econ.speak('L', 'a fine morning by the window');
  assert.deepEqual(clean.map(e => e.type), ['chat']);
  econ.dispose(); db.close();
});

test('Edict: in Sindr the word is only struck out', () => {
  const { db, world, econ, pay } = setup('sindr');
  pay('loud', 30);
  world.join('L', who('loud'), 0);
  const out = econ.speak('L', 'earth and wind');
  assert.equal(ofType(out, 'edict').length, 0);
  assert.equal(getAccountBalance('loud', db), 30);
  assert.equal((ofType(out, 'chat')[0]!.body as { violation: boolean }).violation, true);
  econ.dispose(); db.close();
});

test('Room: the coach carries a rider to Chromara, who then lives there until riding back', async () => {
  const { db, pay } = setup('sindr');
  resetPresence();
  pay('rider', 60);
  setTokenVerifier(async () => ({ userId: 'rider' }));
  const sent: Array<{ type: string; body: unknown }> = [];
  const client = { sessionId: 'S', send(type: string, body: unknown) { sent.push({ type, body }); } } as unknown as Parameters<ZoneRoom['onJoin']>[0];
  const sindr = new ZoneRoom();
  sindr.world = new ZoneWorld('sindr');
  sindr.economy = new ZoneEconomy(sindr.world, db);
  const chromara = new ZoneRoom();
  chromara.world = new ZoneWorld('chromara');
  chromara.economy = new ZoneEconomy(chromara.world, db);
  try {
    await assert.rejects(chromara.onAuth(client, { zone: 'chromara' }, { token: 't' }), /coach from Sindr/);
    sindr.onJoin(client, {}, who('rider'));
    const p = sindr.world.players.get('S')!;
    p.x = COACH_STOPS.sindr.x; p.z = COACH_STOPS.sindr.z;
    (sindr as unknown as { rideCoach(c: typeof client): void }).rideCoach(client);
    const depart = sent.find(m => m.type === 'coach_depart')?.body as { to: string; zone: string };
    assert.deepEqual({ to: depart.to, zone: depart.zone }, { to: 'chromara', zone: 'chromara' });
    assert.equal(sindr.world.players.has('S'), false, 'the rider has left Sindr');
    assert.equal(residenceOf('rider', db)?.town, 'chromara');
    await assert.rejects(sindr.onAuth(client, { zone: 'sindr' }, { token: 't' }), /Resume in chromara/);
    await chromara.onAuth(client, { zone: 'chromara' }, { token: 't' });

    sent.length = 0;
    chromara.onJoin(client, {}, who('rider'));
    (chromara as unknown as { rideCoach(c: typeof client): void }).rideCoach(client);
    const back = sent.find(m => m.type === 'coach_depart')?.body as { to: string; zone: string };
    assert.deepEqual({ to: back.to, zone: back.zone }, { to: 'sindr', zone: 'sindr' });
    assert.equal(residenceOf('rider', db)?.town, 'sindr', 'set to step down at the coach stop');
    sent.length = 0;
    sindr.onJoin(client, {}, who('rider'));
    const home = sindr.world.players.get('S')!;
    assert.deepEqual({ x: home.x, z: home.z }, { x: COACH_STOPS.sindr.alight.x, z: COACH_STOPS.sindr.alight.z });
    assert.equal(residenceOf('rider', db), null);
  } finally {
    sindr.economy.dispose(); chromara.economy.dispose(); setTokenVerifier(null); resetPresence(); db.close();
  }
});

test('Residence: a ride from the nation returns the rider to the nation', () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  settle('x', 'chromara', 'ignis:3:4', db, 5);
  assert.deepEqual(residenceOf('x', db), { town: 'chromara', fromZone: 'ignis:3:4', at: 5 });
  db.close();
});

test('Mission 2: Kellan sends you on, hunters at the coach, the ride, the Edict and the Arena book', () => {
  const { db, world, econ, pay } = setup('sindr');
  pay('hero', 100);
  registered('hero', db, ['buy_meal', 'eat_meal', 'meet_neri', 'accept_search', 'start_ambush', 'survive_ambush', 'collect_ticket',
    'inspect_invitation', 'kellan_lead', 'hall_briefing', 'start_spar', 'survive_spar', 'identify_invitation']);
  const p = world.join('H', who('hero'), 0);
  const say = (event: string) => econ.story('H', { event, operationId: `op:${event}` })[0]?.body as { error?: string; result?: { state: { flags: Record<string, boolean> } } };
  const flags = () => getMission('hero', db).flags;

  // Kellan, at his post by the Hall, names the Arena in Chromara.
  assert.match(String(say('chromara_lead').error), /Stand beside/);
  Object.assign(p, IGNIS_MISSION.kellan);
  assert.equal(say('chromara_lead').error, undefined);
  assert.equal(flags().chromara_lead, true);

  // The coach waits while the hunters watch its road.
  Object.assign(p, { x: COACH_STOPS.sindr.x, y: 0, z: COACH_STOPS.sindr.z });
  assert.match(String((ofType(econ.boardCoach('H').events, 'coach')[0]!.body as { error: string }).error), /Hunters/);
  assert.equal(say('start_hunt').error, undefined);
  const hunters = [...world.enemies.values()].filter(e => e.id.startsWith('mission:'));
  assert.equal(hunters.length, 2);
  for (const h of hunters) assert.ok(Math.hypot(h.x - CHROMARA_MISSION.hunt.x, h.z - CHROMARA_MISSION.hunt.z) < 7, 'out of the East Gate, by the coach');
  assert.match(String((ofType(econ.boardCoach('H').events, 'coach')[0]!.body as { error: string }).error), /hunters are on the road/);
  for (const h of hunters) {
    econ.missionEncounter.killed({ zone: 'sindr', worldId: world.id, enemyId: h.id, kind: h.kind, x: h.x, z: h.z, killerAccountId: 'hero', damageBy: { hero: 100 }, at: 20 }, null);
  }
  assert.equal(flags().hunters_survived, true);

  // The first ride to the capital with the invitation.
  const { ride } = econ.boardCoach('H');
  assert.equal(ride?.to, 'chromara');
  assert.equal(flags().reached_chromara, true);
  econ.dispose();

  // In Chromara: the Sentry at the Edict stone, then the Arena's registrar and her book.
  const city = new ZoneWorld('chromara', () => 0.5);
  const cityEcon = new ZoneEconomy(city, db, () => 2_000, () => 0.99);
  const q = city.join('H', who('hero'), 0);
  const ask = (event: string) => cityEcon.story('H', { event, operationId: `city:${event}` })[0]?.body as { error?: string };
  assert.match(String(ask('register_arena').error), /Stand beside|requires/);
  Object.assign(q, CHROMARA_MISSION.sentry);
  assert.equal(ask('hear_edict').error, undefined);
  Object.assign(q, CHROMARA_MISSION.desk);
  assert.equal(ask('register_arena').error, undefined);
  assert.equal(ask('read_arena_book').error, undefined);
  assert.equal(flags().tarin_trace, true);
  assert.equal(flags().mission_2_complete, true);
  cityEcon.dispose(); db.close();
});

test('Coach: a traveller who never signed in at the gate is not carried', () => {
  const { db, world, econ } = setup('sindr');
  createOrGetAccount('newcomer', db);
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'newcomer', amount: 50, reason: 'genesis' }, db);
  createOrGetRising('newcomer', () => 0.99, db);
  const p = world.join('N', who('newcomer'), 0);
  p.x = COACH_STOPS.sindr.x; p.z = COACH_STOPS.sindr.z;
  const { events, ride } = econ.boardCoach('N');
  assert.equal(ride, undefined);
  assert.match(String((ofType(events, 'coach')[0]!.body as { error: string }).error), /signed in at the gate/);
  assert.equal(getAccountBalance('newcomer', db), 50);
  econ.dispose(); db.close();
});

test('Room: nobody walks into Chromara as a guest, and the Hollow is joined only through the road gate', async () => {
  const { db, pay } = setup('chromara');
  resetPresence();
  resetHollows();
  process.env.ELEMENTS_BOSS_RISEN = 'always';
  pay('diver', 60);
  settle('diver', 'chromara', 'sindr', db, 1);
  setTokenVerifier(async () => ({ userId: 'diver' }));
  const sent: Array<{ type: string; body: unknown }> = [];
  const client = { sessionId: 'D', send(type: string, body: unknown) { sent.push({ type, body }); } } as unknown as Parameters<ZoneRoom['onJoin']>[0];
  const chromara = new ZoneRoom();
  chromara.world = new ZoneWorld('chromara');
  chromara.economy = new ZoneEconomy(chromara.world, db);
  const hollow = new ZoneRoom();
  hollow.world = new ZoneWorld(BOSS_ZONE);
  try {
    await assert.rejects(chromara.onAuth(client, { zone: 'chromara' }, {}), /Sign in and take the coach/);
    await assert.rejects(hollow.onAuth(client, { zone: BOSS_ZONE }, { token: 't' }), /road gate/);
    chromara.onJoin(client, {}, who('diver'));
    const p = chromara.world.players.get('D')!;
    p.x = HOLLOW_GATE.x; p.z = HOLLOW_GATE.z;
    (chromara as unknown as { toHollow(c: typeof client): void }).toHollow(client);
    assert.ok(sent.some(m => m.type === 'hollow_depart'));
    await hollow.onAuth(client, { zone: BOSS_ZONE }, { token: 't' });
  } finally {
    delete process.env.ELEMENTS_BOSS_RISEN;
    chromara.economy.dispose(); setTokenVerifier(null); resetPresence(); resetHollows(); db.close();
  }
});
