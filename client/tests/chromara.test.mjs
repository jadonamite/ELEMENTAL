import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildChromara } from '../src/world/chromara-city.ts';
import { CHROMARA_SPAWN, chromaraAnchor } from '../../shared/src/world/chromara/chromara.js';
import { COACH_STOPS } from '../../shared/src/net/coach.js';
import { placesFor } from '../../shared/src/net/places.js';
import { CHROMARA_MISSION } from '../../shared/src/story/missions.js';

const built = (() => { const b = new WorldBuilder({ low: false }); buildChromara(b); return b; })();

/** True when a body of radius r standing at (x, y, z) is inside a solid. */
function blocked(x, y, z, r = 0.35) {
  return built.colliders.some((c) => {
    if (c.q) return false;
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
    const lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    return Math.abs(y - c.y) <= c.hy && Math.abs(lx) <= c.hx + r && Math.abs(lz) <= c.hz + r;
  });
}

/** Walks a polyline at chest height in 0.5 m steps; returns the first blocked point. */
function walk(points) {
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1], [bx, bz] = points[i];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5);
    for (let s = 0; s <= n; s++) {
      const x = ax + ((bx - ax) * s) / n, z = az + ((bz - az) * s) / n;
      if (blocked(x, 1, z)) return [x, z];
    }
  }
  return null;
}

test('Chromara stands on a floor, and the coach waits in the yard by where a rider steps down', () => {
  assert.ok(built.colliders.length > 80, `a whole city of solids (${built.colliders.length})`);
  assert.ok(blocked(CHROMARA_SPAWN.x, -0.2, CHROMARA_SPAWN.z, 0), 'floor under the spawn');
  assert.equal(blocked(CHROMARA_SPAWN.x, 1, CHROMARA_SPAWN.z), false, 'the spawn is clear');
  const stop = COACH_STOPS.chromara;
  assert.ok(built.colliders.some((c) => Math.hypot(c.x - stop.x, c.z - stop.z) < 7 && c.hy >= 1.4), 'the coach stands by its stop');
  assert.ok(Math.hypot(CHROMARA_SPAWN.x - stop.x, CHROMARA_SPAWN.z - stop.z) <= 7.5, 'a rider steps down within reach of the coach');
});

test('From the coach yard a traveller can walk to every place the city serves', () => {
  const s = CHROMARA_SPAWN;
  const stall = placesFor('chromara').stalls[0];
  const bank = placesFor('chromara').countingHouses[0];
  const board = placesFor('chromara').noticeBoard;
  const treasury = chromaraAnchor('treasury').door;
  const arena = chromaraAnchor('arena').door;
  const statue = chromaraAnchor('allborn_statue');
  const gate = chromaraAnchor('boss_gate');
  const routes = {
    coach: [[s.x, s.z], [COACH_STOPS.chromara.x, COACH_STOPS.chromara.z]],
    plaza: [[s.x, s.z], [-26, 0], [-12, -18]],
    treasury: [[-12, -18], [treasury.x, -30], [treasury.x, treasury.z]],
    board: [[-12, -18], [board.x, board.z + 2.5]],
    bank: [[treasury.x, -30], [bank.x, -26], [bank.x, bank.z]],
    stall: [[bank.x, -26], [30, 4], [stall.x, stall.z]],
    arena: [[bank.x, -26], [60, -20], [arena.x, arena.z]],
    statue: [[30, 4], [10, 22], [statue.x + 8, statue.z]],
    gate: [[statue.x + 8, statue.z], [8, 60], [gate.x, gate.z]],
    // Mission 2: the Sentry at the Edict stone and the front of the Arena registrar's desk.
    sentry: [[s.x, s.z], [-26, 0], [CHROMARA_MISSION.sentry.x, CHROMARA_MISSION.sentry.z]],
    registrar: [[bank.x, -26], [60, -20], [CHROMARA_MISSION.desk.x, CHROMARA_MISSION.desk.z]],
  };
  for (const [name, points] of Object.entries(routes)) assert.equal(walk(points), null, `${name} is walkable`);
});

test('The sealed statue, the shut Arena and the chain on the road keep the traveller out', () => {
  const statue = chromaraAnchor('allborn_statue');
  assert.ok(blocked(statue.x, 1, statue.z), 'the statue is fenced and walled');
  const arena = chromaraAnchor('arena').door;
  assert.notEqual(walk([[arena.x, arena.z], [arena.x + 6, arena.z]]), null, 'the Arena grate is down');
  const gate = chromaraAnchor('boss_gate');
  // The portcullis in the arch rises and falls in play (see the Hollow's tests); past it, the Sentries' chain
  // closes the head of the stair, and the road itself takes a fighter down.
  assert.notEqual(walk([[gate.x, gate.z], [gate.x, gate.z + 30]]), null, 'the chain closes the stair');
});

test("The Arena registrar's desk stands before the grate, with her seat behind it", () => {
  const desk = chromaraAnchor('arena_desk');
  assert.ok(blocked(desk.x, 0.5, desk.z), 'the desk is solid');
  assert.equal(blocked(CHROMARA_MISSION.desk.x, 1, CHROMARA_MISSION.desk.z), false, 'a traveller stands in front of it');
  assert.ok(Math.hypot(desk.x - chromaraAnchor('arena').door.x, desk.z - chromaraAnchor('arena').door.z) < 10, 'by the Arena door');
});

test('The capital has people: Sentries at every post, keepers at the stalls, open street for a crowd', async () => {
  const { CHROMARA_STREETS } = await import('../src/life/town-manager.ts');
  const sentries = built.posts.filter((p) => p.kind === 'sentry');
  assert.equal(sentries.length, 6, 'one Sentry for each sentry post in the manifest');
  for (const p of sentries) assert.equal(blocked(p.x, 1, p.z), false, `the Sentry at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) stands clear`);
  const keepers = built.posts.filter((p) => p.kind === 'keeper');
  assert.ok(keepers.length >= 7, `the market's stalls are kept (${keepers.length})`);
  const stall = chromaraAnchor('stall_chromara');
  assert.ok(keepers.some((p) => Math.hypot(p.x - stall.keeper.x, p.z - stall.keeper.z) < 0.5), "someone keeps the Lord's stall where its keeper stands");
  for (const a of CHROMARA_STREETS) {
    let open = 0;
    for (let x = a.x0; x <= a.x1; x += 2.5) for (let z = a.z0; z <= a.z1; z += 2.5) if (!blocked(x, 1, z)) open++;
    assert.ok(open >= 6, `street area (${a.x0}..${a.x1}, ${a.z0}..${a.z1}) has room to walk (${open})`);
  }
});
