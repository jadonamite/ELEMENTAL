import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOSS_MOVES, HOLLOW, HOLLOW_GATE, overThePit, PHASE_HAZARDS, RIVAL_GUILD, riseWindow,
} from '../../shared/src/economy/world-boss.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildHollow, CAUSEWAY_HALF, discShell } from '../src/world/hollow-ground.ts';
import { buildChromara, PORTCULLIS } from '../src/world/chromara-city.ts';
import { FLOOD_LEVEL, floodLevel, floodSlow, offlineElement, SHOVE_SECONDS, shoveVelocity } from '../src/world/hollow-fx.ts';
import { clockTime, HollowRoad, hollowUrl } from '../src/travel/hollow-road.ts';
import { BossPoseClock, poseOf, SINK_SECONDS } from '../src/net/boss-puppet.ts';
import { fellLine, hazardLine, rivalLine } from '../src/ui/boss-lines.ts';

/** Whether (x, y, z) is inside any of the builder's box solids. */
function blocked(colliders, x, y, z) {
  return colliders.some((c) => {
    const dx = x - c.x, dz = z - c.z;
    const cos = Math.cos(-c.yaw), sin = Math.sin(-c.yaw);
    const lx = dx * cos + dz * sin, lz = -dx * sin + dz * cos;
    return !c.q && Math.abs(lx) <= c.hx && Math.abs(y - c.y) <= c.hy && Math.abs(lz) <= c.hz;
  });
}

test('the Hollow is built: a solid round floor, a causeway in from the road, and an open way to the boss', () => {
  const b = new WorldBuilder();
  buildHollow(b);
  // The round floor is one triangle shell at y 0 reaching the floor's edge.
  const floor = b.shells.find((s) => s.vertices.length > 90 * 3);
  assert.ok(floor, 'the floor has a solid shell');
  let far = 0;
  for (let i = 0; i < floor.vertices.length; i += 3) {
    assert.equal(floor.vertices[i + 1], 0);
    far = Math.max(far, Math.hypot(floor.vertices[i], floor.vertices[i + 2]));
  }
  assert.ok(Math.abs(far - HOLLOW.floor) < 1e-3);
  // Walk the line from the causeway's exit to the dais: nothing solid stands in the way at body height, though the
  // barricades and lamps leave the deck narrower in places.
  for (let z = HOLLOW.exit.z; z <= -9; z += 0.5) {
    const open = [-1.2, -0.6, 0, 0.6, 1.2].some((x) => !blocked(b.colliders, x, 1, z));
    assert.ok(open, `the way is open at z ${z}`);
  }
  // The causeway's parapets keep a fighter off the pit; within them, the server agrees it is not the pit.
  assert.ok(CAUSEWAY_HALF <= 5);
  for (let z = HOLLOW.exit.z - 5; z <= -HOLLOW.floor; z += 2) assert.equal(overThePit(CAUSEWAY_HALF - 0.3, z), false);
  assert.ok(blocked(b.colliders, CAUSEWAY_HALF, 0.6, -45), 'a parapet stands along the causeway');
  // The stair up the cliff is closed by its ward-gate.
  assert.ok(blocked(b.colliders, 0, 2.5, HOLLOW.exit.z - 12.4), 'the ward-gate closes the stair');
  // Fires, lights and braziers dress it.
  assert.ok(b.fires.length >= 8, 'braziers burn round the floor and at the causeway');
  assert.ok(b.emitters.length >= 12);
  assert.ok(b.props.some((p) => p.id === 'iron_brazier') && b.props.some((p) => p.id === 'dead_burnt_tree'));
});

test('a disc shell faces up and closes', () => {
  const d = discShell(10, 0, 8);
  assert.equal(d.positions.length, (8 + 1) * 3);
  assert.equal(d.indices.length, 8 * 3);
  // Cross product of the first triangle's edges points up.
  const p = (i) => d.positions.slice(i * 3, i * 3 + 3);
  const [a, b, c] = [p(d.indices[0]), p(d.indices[1]), p(d.indices[2])];
  const u = [b[0] - a[0], b[2] - a[2]], v = [c[0] - a[0], c[2] - a[2]];
  const crossY = u[1] * v[0] - u[0] * v[1];
  assert.ok(crossY > 0);
});

test("Chromara's road gate: its portcullis is no longer built in, and the way to it stays open", () => {
  const b = new WorldBuilder();
  buildChromara(b);
  assert.equal(blocked(b.colliders, 0, 3, PORTCULLIS.z), false, 'the arch itself is open; the portcullis is raised in play');
  assert.equal(blocked(b.colliders, HOLLOW_GATE.inside.x, 1, HOLLOW_GATE.inside.z), false);
  assert.equal(blocked(b.colliders, HOLLOW_GATE.x, 1, HOLLOW_GATE.z), false);
  // The Sentries' chain closes the head of the stair beyond the arch.
  assert.ok(blocked(b.colliders, 0, 1, PORTCULLIS.z + 1.5 + 10.6));
});

test('the road reloads the page at its other end', () => {
  const down = new URL(hollowUrl('hollow', 'http://x/?zone=chromara&arrive=coach&view=1,2', true));
  assert.equal(down.searchParams.get('zone'), 'hollow');
  assert.equal(down.searchParams.has('arrive'), false);
  assert.equal(down.searchParams.has('view'), false);
  assert.equal(down.searchParams.has('skipIntro'), true);
  const up = new URL(hollowUrl('chromara', 'http://x/?zone=hollow', false));
  assert.equal(up.searchParams.get('zone'), 'chromara');
  assert.equal(up.searchParams.get('arrive'), 'hollow');
  assert.equal(up.searchParams.has('skipIntro'), false);
});

test('at the road gate the key offers the way down only while the Unnamed is up, and the portcullis follows', () => {
  const day = Date.UTC(2026, 11, 12);
  let now = day + 3 * 3600_000;
  const shut = riseWindow(now);
  assert.equal(shut.risen, false);
  const gates = [];
  const went = [];
  const notices = [];
  let at = { x: HOLLOW_GATE.x, z: HOLLOW_GATE.z };
  const road = new HollowRoad({
    end: 'chromara', position: () => at, notice: (m) => notices.push(m), free: () => true,
    go: (url) => went.push(url), href: () => 'http://x/?zone=chromara', gate: { setOpen: (o) => gates.push(o) }, now: () => now,
  });
  road.update();
  assert.deepEqual(gates, [false]);
  const closed = road.contextOffer();
  assert.match(closed.verb, /shut until/);
  assert.ok(closed.verb.includes(clockTime(shut.opensAt)));
  closed.act();
  assert.equal(went.length, 0);
  // It rises: the gate opens with a word to the avenue, and the way down is offered.
  now = shut.opensAt + 1000;
  road.update();
  assert.deepEqual(gates, [false, true]);
  assert.match(notices.at(-1), /opening/);
  const open = road.contextOffer();
  assert.equal(open.verb, 'Go down to the Hollow');
  open.act();
  assert.equal(new URL(went[0]).searchParams.get('zone'), 'hollow');
  // Too far from the gate: nothing.
  at = { x: 0, z: 80 };
  assert.equal(new HollowRoad({ end: 'chromara', position: () => at, notice() {}, free: () => true, go() {}, href: () => 'http://x/', now: () => now }).contextOffer(), null);
});

test('online the road asks the room, and goes where the room says', () => {
  const handlers = new Map();
  const sent = [];
  const went = [];
  const notices = [];
  const road = new HollowRoad({
    end: 'hollow', position: () => ({ x: HOLLOW.exit.x, z: HOLLOW.exit.z }), notice: (m) => notices.push(m), free: () => true,
    go: (url) => went.push(url), href: () => 'http://x/?zone=hollow',
  });
  road.goOnline({ on: (t, h) => handlers.set(t, h), send: (t, m) => sent.push([t, m]) });
  const offer = road.contextOffer();
  assert.equal(offer.verb, 'Climb back up to Chromara');
  offer.act();
  assert.deepEqual(sent, [['hollow_leave', {}]]);
  assert.equal(road.contextOffer(), null, 'no second offer while the room answers');
  handlers.get('hollow_refused')({ error: 'Walk back up the causeway to the road' });
  assert.equal(notices.at(-1), 'Walk back up the causeway to the road');
  handlers.get('hollow_depart')({ zone: 'chromara' });
  assert.equal(new URL(went[0]).searchParams.get('arrive'), 'hollow');
});

test("the boss's pose follows the server: a strike winds up, lands once, and settles; a fall sinks it", () => {
  assert.equal(poseOf('strike:slam'), 'slam');
  assert.equal(poseOf('strike:sweep'), 'sweep');
  assert.equal(poseOf('dead'), 'dead');
  assert.equal(poseOf('idle'), 'idle');
  const c = new BossPoseClock();
  const dt = 0.05;
  c.step('strike:slam', dt);
  assert.equal(c.pose, 'slam');
  let lands = 0;
  let t = dt;
  // The server goes back to idle the moment the blow lands; the pose plays on.
  for (; t < BOSS_MOVES.slam.windup + 1; t += dt) {
    c.step(t < BOSS_MOVES.slam.windup ? 'strike:slam' : 'idle', dt);
    if (c.landed) { lands++; c.landed = null; }
  }
  assert.equal(lands, 1);
  assert.equal(c.pose, 'slam');
  for (let i = 0; i < 40; i++) c.step('idle', dt);
  assert.equal(c.pose, 'idle');
  c.step('dead', dt);
  for (let i = 0; i < (SINK_SECONDS / dt) + 2; i++) c.step('dead', dt);
  assert.equal(c.sink, 1);
  c.step('idle', dt);
  assert.equal(c.pose, 'idle', 'it rises again when it wakes');
  assert.equal(c.sink, 0);
});

test('the flood rises under its warning, slows all but the Aques, and drains', () => {
  const hz = PHASE_HAZARDS.AQUES;
  const warnStart = { kind: 'flood', phase: 'warn', spots: [], left: hz.warn };
  const warnEnd = { ...warnStart, left: 0 };
  assert.ok(floodLevel(warnStart) < floodLevel(warnEnd));
  assert.equal(floodLevel(warnEnd), FLOOD_LEVEL);
  const active = { kind: 'flood', phase: 'active', spots: [], left: 5 };
  assert.equal(floodLevel(active), FLOOD_LEVEL);
  assert.ok(floodLevel({ ...active, left: 0.2 }) < FLOOD_LEVEL);
  assert.ok(floodSlow(active, 'IGNIS') < 1);
  assert.equal(floodSlow(active, 'AQUES'), 1);
  assert.ok(floodSlow(active, null) < 1, 'the Hush wade too');
  assert.equal(floodSlow(warnStart, 'IGNIS'), 1);
  assert.equal(floodSlow({ kind: 'burning', phase: 'active', spots: [], left: 1 }, 'IGNIS'), 1);
});

test("a shove carries the hero the server's distance; offline the phase can be chosen", () => {
  const v = shoveVelocity(3, -4);
  assert.ok(Math.abs(Math.hypot(v.x, v.z) * SHOVE_SECONDS - 5) < 1e-9);
  assert.equal(offlineElement(new URLSearchParams('bossElement=terra'), 0), 'TERRA');
  assert.ok(['IGNIS', 'AQUES', 'TERRA', 'AURA'].includes(offlineElement(new URLSearchParams(''), Date.UTC(2026, 11, 12))));
});

test('the boss bar speaks plainly of the hazard, the rival guild and the fall', () => {
  assert.equal(hazardLine({ kind: 'burning', phase: 'calm', spots: [], left: 0 }), '');
  assert.match(hazardLine({ kind: 'burning', phase: 'warn', spots: [], left: 1 }), /step off/);
  assert.match(hazardLine({ kind: 'stone', phase: 'active', spots: [], left: 1 }), /behind one/);
  assert.match(hazardLine({ kind: 'gale', phase: 'warn', spots: [], left: 1 }), /wind/);
  assert.equal(rivalLine([]), '');
  const rivals = RIVAL_GUILD.members.map((m) => ({ id: m.id, name: m.name, element: m.element, stance: m.element === 'AQUES' ? 'front' : 'support' }));
  assert.match(rivalLine(rivals), /Maro leads/);
  assert.match(rivalLine(rivals.map((r) => ({ ...r, stance: 'push' }))), /pressing for the last blow/);
  const mine = fellLine({ generation: 0, purse: 6000, rival: false, you: true, guild: RIVAL_GUILD.name, reward: 1700, damage: 4000 });
  assert.match(mine, /Your blow brought it down/);
  assert.match(mine, /1,700 CHROMA/);
  assert.match(fellLine({ generation: 0, purse: 6000, rival: true, you: false, guild: RIVAL_GUILD.name, reward: 0, damage: 0 }), /Ashen Hand took the last blow/);
  // A guild's member took it: the share goes to the guild's purse.
  assert.match(fellLine({ generation: 1, purse: 6000, rival: false, you: true, guild: RIVAL_GUILD.name, blowGuild: 'Ember Oath', reward: 900, damage: 4000 }), /share goes to Ember Oath's purse/);
  assert.match(fellLine({ generation: 1, purse: 6000, rival: false, you: false, guild: RIVAL_GUILD.name, blowGuild: 'Ember Oath', reward: 0, damage: 0 }), /A fighter of Ember Oath took the last blow/);
});
