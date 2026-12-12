import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COACH_STOPS, coachBoarding, coachRoutes, getNationIntroConfig, HOME_TOWNS, HOME_ZONES, homeAnchor, homeTownByZone,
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
    for (const id of ['arrival', 'master_post', 'market', 'stall_home', 'counting_house', 'east_arch', 'coach_stop']) {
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

test("a home nation's first walk ends at its own arch; its first mission is still Sindr's gate", () => {
  for (const nation of ['AQUES', 'TERRA', 'AURA'] as const) {
    const config = getNationIntroConfig(nation);
    const town = homeTownOf(nation)!;
    const arch = homeAnchor(town, 'east_arch');
    assert.ok(config.homeMission, `${nation} has a walk at home`);
    assert.ok(Math.hypot(config.homeMission!.target.x - arch.x, config.homeMission!.target.z - arch.z) < 1);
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
