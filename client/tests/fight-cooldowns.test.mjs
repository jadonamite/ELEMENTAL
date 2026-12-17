import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Scene, Vector3 } from 'three';
import balance from '../../shared/balance.json' with { type: 'json' };
import { Combat } from '../src/combat.ts';
import { Fight } from '../src/fight.ts';

function fakeAnim() {
  const played = [];
  return {
    played,
    playOnce(name) { played.push(name); return true; },
    play(name) { played.push(name); return true; },
    setSpeed() {},
    duration() { return 1; },
    hasClip() { return true; },
  };
}

function createMockEnemy(spawnPoint, maxHealth = 90) {
  let alive = true;
  let gone = false;
  const model = new Group();
  model.position.set(spawnPoint.x, 0, spawnPoint.z);
  return {
    get alive() { return alive; },
    get gone() { return gone; },
    hittable: true,
    attacking: false,
    lastSwing: -1,
    body: { feet: new Vector3(spawnPoint.x, 0, spawnPoint.z), height: 1.8, radius: 0.3 },
    controller: { position: new Vector3(spawnPoint.x, 0, spawnPoint.z), facing: 0 },
    model,
    health: { current: maxHealth, maximum: maxHealth },
    step() { return false; },
    draw() {},
    hurt() {
      alive = false;
      return true;
    },
    dispose() {
      gone = true;
    },
  };
}

test('cooldowns start on move accept and show timers even on a miss', () => {
  const scene = new Scene();
  const anim = fakeAnim();

  const fight = new Fight(
    {},
    {},
    scene,
    { heroHit() {}, heroDied() {}, enemyHit() {} },
    (_tmpl, _world, point, maxHealth) => createMockEnemy(point, maxHealth),
  );

  const combat = new Combat(
    anim,
    (move) => fight.ready(move),
    (move, swingAt) => fight.startMove(move, swingAt),
  );

  const heroView = {
    position: new Vector3(0, 0, 0),
    facing: 0,
    bladeBase: new Vector3(0, 0, 0),
    bladeTip: new Vector3(0, 0, 1),
  };

  // Initially off cooldown
  assert.equal(fight.ready('uppercut'), true);
  assert.equal(fight.cooldownRemaining('uppercut'), 0);

  // Press Q (uppercut)
  assert.equal(combat.press('uppercut'), true);
  assert.equal(combat.current, 'uppercut');

  // Cooldown immediately begins!
  assert.equal(fight.ready('uppercut'), false);
  const remaining = fight.cooldownRemaining('uppercut');
  assert.ok(remaining > 5.0 && remaining <= 6.0, `Cooldown remaining should be ~6s, got ${remaining}`);

  // Step fight forward by 0.5s - blade touches nothing (complete miss!)
  for (let i = 0; i < 30; i++) {
    combat.update(1 / 60);
    fight.step(heroView, combat);
  }

  // After 0.5s of animation, the move is still cooling down
  assert.equal(fight.ready('uppercut'), false);
  const remainingMid = fight.cooldownRemaining('uppercut');
  assert.ok(remainingMid > 4.5 && remainingMid < 6.0, `Cooldown ticks down on miss, got ${remainingMid}`);

  // Test ground_pound (E) and dash_strike (F)
  combat.reset();
  assert.equal(combat.press('ground_pound'), true);
  assert.equal(fight.ready('ground_pound'), false);
  assert.ok(fight.cooldownRemaining('ground_pound') > 8.0);

  combat.reset();
  assert.equal(combat.press('dash'), true);
  assert.equal(fight.ready('dash_strike'), false);
  assert.ok(fight.cooldownRemaining('dash_strike') > 4.0);
});

test('every foe that joins the fight is drawn: spawnVillain and foes brought by others', () => {
  const scene = new Scene();
  const fight = new Fight({}, {}, scene, { heroHit() {}, heroDied() {}, enemyHit() {} },
    (_tmpl, _world, point, maxHealth) => createMockEnemy(point, maxHealth));
  const challenger = fight.spawnVillain({ x: 120, z: 3 }, 'robber', 100);
  assert.equal(challenger.model.parent, scene, 'a street challenger is in the scene');
  const brought = createMockEnemy({ x: 260, z: 5 });
  fight.add(brought);
  fight.add(brought);
  assert.equal(brought.model.parent, scene, 'an outlaw band member is in the scene');
  assert.equal(fight.enemies.filter(e => e === brought).length, 1, 'added once');
  for (const e of fight.enemies) assert.equal(e.model.parent, scene);
});
