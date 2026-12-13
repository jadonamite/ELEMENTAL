import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COACH_STOPS, coachBoarding, coachRoutes, getNationIntroConfig, HOME_TOWNS, HOME_ZONES, homeAnchor, homeRegistrar, homeTownByZone,
  homeTownOf, inHomeTown, isHomeZone, placesFor,
} from '../src/index.js';
import { IGNIS_MISSION } from '../src/story/missions.js';

const rider = { alive: true, inFight: false, bounty: false, coin: 50, guest: false };

test('AQUES, TERRA and AURA each have a home town with a master, a market, a bank and an arrival', () => {
  assert.deepEqual([...HOME_ZONES].sort(), ['halda', 'naust', 'varda']);
  for (const nation of ['AQUES', 'TERRA', 'AURA'] as const) {
    const town = homeTownOf(nation)!;
    assert.equal(town.nation, nation);
    assert.equal(homeTownByZone(town.zone), town);
    assert.ok(isHomeZone(town.zone));
    assert.ok(inHomeTown(town, town.spawn.x, town.spawn.z), 'the arrival is inside the walls');
    for (const id of ['arrival', 'master_post', 'market', 'stall_home', 'counting_house', 'registrar_desk', 'east_arch', 'coach_stop']) {
      assert.ok(homeAnchor(town, id), `${town.name} has ${id}`);
    }
    const places = placesFor(town.zone);
    assert.equal(places.stalls.length, 1);
    assert.equal(places.countingHouses.length, 1);
    assert.ok(places.noticeBoard);
  }
  assert.equal(homeTownOf('IGNIS'), null, 'IGNIS wakes in Sindr');
  assert.equal(homeTownOf(undefined), null);
  assert.equal(isHomeZone('sindr'), false);
});

test("a home nation's first walk ends at its own registrar, before the arch, on the open street", () => {
  for (const nation of ['AQUES', 'TERRA', 'AURA'] as const) {
    const config = getNationIntroConfig(nation);
    const town = homeTownOf(nation)!;
    const arch = homeAnchor(town, 'east_arch');
    const { desk, gate, registrar } = homeRegistrar(town);
    assert.ok(config.homeMission, `${nation} has a walk at home`);
    assert.ok(Math.hypot(config.homeMission!.target.x - gate.x, config.homeMission!.target.z - gate.z) < 0.01);
    assert.ok(desk.x < arch.x - 6 && arch.x - desk.x < 20, 'the desk stands on the street just short of the arch');
    assert.ok(town.streets.some(st => gate.x > st.x0 && gate.x < st.x1 && gate.z > st.z0 - 0.5 && gate.z < st.z1 + 0.5), 'the traveller stands on the street');
    assert.ok(Math.hypot(registrar.x - desk.x, registrar.z - desk.z) < 1.2, 'the registrar sits behind the desk');
    assert.ok(Math.hypot(gate.x - registrar.x, gate.z - registrar.z) > 1.5, 'and faces the traveller across it');
    assert.equal(config.firstMission.target.x, IGNIS_MISSION.gate.x);
    assert.equal(config.firstMission.target.z, IGNIS_MISSION.gate.z);
  }
  assert.equal(getNationIntroConfig('IGNIS').homeMission, undefined);
});

test('the post coach links Sindr with the capital and each home town, and nowhere else', () => {
  assert.deepEqual(coachRoutes('sindr'), ['chromara', 'varda', 'halda', 'naust']);
  assert.deepEqual(coachRoutes('varda'), ['sindr']);
  assert.deepEqual(coachRoutes('chromara'), ['sindr']);
  const s = COACH_STOPS.sindr;
  const ok = coachBoarding('sindr', s.x, s.z, rider, undefined, 'halda');
  assert.ok(!('error' in ok) && ok.to === 'halda');
  const home = COACH_STOPS.naust;
  const back = coachBoarding('naust', home.x, home.z, rider);
  assert.ok(!('error' in back) && back.to === 'sindr');
  const wrong = coachBoarding('varda', COACH_STOPS.varda.x, COACH_STOPS.varda.z, rider, undefined, 'chromara');
  assert.ok('error' in wrong, 'no coach runs from Varda to the capital');
  const far = coachBoarding('halda', 0, 0, rider);
  assert.ok('error' in far, 'boarding is at the stop');
});
