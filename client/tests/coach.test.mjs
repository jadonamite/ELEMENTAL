import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSindr } from '../src/world/sindr.ts';
import { buildWildLands } from '../src/world/wild-lands.ts';
import { coachCarriage } from '../src/world/coach-carriage.ts';
import { coachUrl } from '../src/travel/coach.ts';
import { speakerName } from '../src/ui/chat-box.ts';
import { COACH_STOPS, atCoach } from '../../shared/src/net/coach.js';

const sindr = (() => { const b = new WorldBuilder({ low: false }); buildSindr(b); buildWildLands(b); coachCarriage(b, 235, -5.2); return b; })();

function blocked(x, y, z, r = 0.35) {
  return sindr.colliders.some((c) => {
    if (c.q) return false;
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
    const lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    return Math.abs(y - c.y) <= c.hy && Math.abs(lx) <= c.hx + r && Math.abs(lz) <= c.hz + r;
  });
}

test("Sindr's coach stop is open street inside the East Gate, with the coach on the road beyond it", () => {
  const stop = COACH_STOPS.sindr;
  assert.equal(blocked(stop.x, 1, stop.z), false, 'the stop is clear');
  assert.equal(blocked(stop.alight.x, 1, stop.alight.z), false, 'a rider steps down onto open street');
  assert.ok(stop.x < 225 && stop.alight.x < 225, 'both inside the gate watch line');
  assert.ok(atCoach('sindr', stop.alight.x, stop.alight.z), 'a rider who just stepped down stands at the stop');
  // The road out through the gate past the coach stays open.
  for (let x = stop.x; x <= 250; x += 0.5) assert.equal(blocked(x, 1, 0), false, `the road at x=${x}`);
  assert.ok(sindr.colliders.some((c) => Math.abs(c.x - 235.6) < 0.1 && Math.abs(c.z + 5.2) < 0.1 && c.hy >= 1.4), 'the coach stands on the road');
});

test('a coach ride reloads the page in the other town, at the stop', () => {
  const toCity = new URL(coachUrl('chromara', 'http://x.test/?town&zone=sindr', false));
  assert.equal(toCity.searchParams.get('zone'), 'chromara');
  assert.equal(toCity.searchParams.get('arrive'), 'coach');
  assert.equal(toCity.searchParams.has('skipIntro'), false, 'online the account resumes past the opening by itself');
  const home = new URL(coachUrl('sindr', 'http://x.test/?town&zone=chromara', true));
  assert.equal(home.searchParams.has('zone'), false);
  assert.equal(home.searchParams.has('town'), true);
  assert.equal(home.searchParams.has('skipIntro'), true, 'offline the film is not shown again');
});

test('the chat log names this player as You and anyone else as a traveller', () => {
  assert.equal(speakerName('abcd1234', 'abcd1234'), 'You');
  assert.equal(speakerName('wxyz9876', 'abcd1234'), 'Traveller wxyz');
});
