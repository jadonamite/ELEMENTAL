import assert from 'node:assert/strict';
import test from 'node:test';
import { Combat, finisherOf } from '../src/combat.ts';
import balance from '../../shared/balance.json' with { type: 'json' };

function fakeAnim() {
  const played = [];
  return {
    played,
    playOnce(name) { played.push(name); return true; },
    setSpeed() {},
    duration() { return 1; },
    hasClip() { return true; },
  };
}

test('an early press is held and plays once the blow has landed, cutting the recovery', () => {
  const anim = fakeAnim();
  const combat = new Combat(anim);
  combat.hitTimes = new Map(Object.values(balance.combat.weapons.sword).map(m => [m.clip, 0.3]));
  assert.ok(combat.press('light'));
  combat.update(0.05);
  assert.ok(combat.press('light'), 'pressed before the hit: held');
  // The held press opens just after the hit, in real seconds at the move's playback speed.
  const opens = (0.3 + balance.combat.chainAfterHit) / balance.combat.moves.light_1.speed;
  combat.update(opens - 0.05 - 0.02);
  assert.equal(combat.current, 'light_1', 'still swinging: the blow has not landed');
  combat.update(0.04);
  assert.equal(combat.current, 'light_2', 'just after the hit, the next blow starts');
  assert.deepEqual(anim.played, ['chain_sword_light_1', 'chain_sword_light_2']);
});

test('a move ends back in free movement, and dodge cancels a recovery', () => {
  const combat = new Combat(fakeAnim());
  combat.press('heavy');
  combat.update(1.2);
  assert.equal(combat.current, null);
  combat.press('uppercut');
  combat.update(0.8);
  assert.ok(combat.press('dodge'));
  combat.update(0.1);
  assert.equal(combat.current, 'dodge');
  assert.ok(combat.lunge > 0, 'dodge carries the hero');
});

test('blocking refuses attacks', () => {
  const combat = new Combat(fakeAnim());
  combat.blocking = true;
  assert.equal(combat.press('light'), false);
  assert.equal(combat.current, null);
});

test('dodge starts at once from an attack, a flinch or the guard, and never stacks', () => {
  const combat = new Combat(fakeAnim());
  combat.press('light');
  combat.update(0.05);
  assert.ok(combat.press('dodge'), 'cancels the start of a swing');
  assert.equal(combat.current, 'dodge');
  assert.equal(combat.press('dodge'), false, 'no second roll mid-roll');
  combat.update(2);
  combat.react('hit');
  assert.ok(combat.press('dodge'), 'cancels a flinch');
  combat.update(2);
  combat.blocking = true;
  assert.ok(combat.press('dodge'), 'leaves the guard');
  assert.equal(combat.blocking, false);
  combat.update(0.05);
  assert.ok(combat.invulnerable, 'early roll frames are invulnerable');
});

/** Presses `action` during the move playing, then lets the next one start. */
function chain(combat, action) {
  combat.update(0.3);
  assert.ok(combat.press(action), `${action} chains from ${combat.current}`);
  combat.update(0.7);
}

test('chains: each press of one button plays the next, different blow, five light and four heavy, for every weapon', () => {
  for (const weapon of ['sword', 'spear', 'axe', 'twin', 'staff']) {
    for (const [action, count] of [['light', 5], ['heavy', 4]]) {
      const anim = fakeAnim();
      const combat = new Combat(anim);
      combat.kitWeapon = weapon;
      assert.ok(combat.press(action));
      for (let i = 1; i < count; i++) chain(combat, action);
      assert.equal(combat.current, `${action}_${count}`, `${weapon} ${action}`);
      assert.deepEqual(anim.played, Array.from({ length: count }, (_, i) => balance.combat.weapons[weapon][`${action}_${i + 1}`].clip));
      combat.update(0.3);
      assert.equal(combat.press(action), false, 'the chain is spent after its last blow');
    }
  }
  assert.equal(finisherOf('light_5', 'axe').kind, 'knockback');
  assert.equal(finisherOf('heavy_4', 'axe').kind, balance.combat.weapons.axe.heavy_4.finish);
  assert.equal(finisherOf('light_1', 'axe'), null);
});

test('stopping resets the chain to its first press', () => {
  const combat = new Combat(fakeAnim());
  combat.press('light');
  chain(combat, 'light');
  combat.update(2);
  assert.equal(combat.current, null);
  combat.press('light');
  assert.equal(combat.current, 'light_1');
});

test('the guard cancels a blow at any point, and with it the chain', () => {
  const combat = new Combat(fakeAnim());
  combat.press('heavy');
  combat.update(0.1);
  combat.press('heavy');
  combat.blocking = true;
  assert.equal(combat.current, null);
  combat.update(1);
  assert.equal(combat.current, null, 'the held press went with it');
});

test('a blow the tier or cooldown refuses ends the chain there', () => {
  const combat = new Combat(fakeAnim(), (move) => move !== 'light_4');
  combat.press('light');
  chain(combat, 'light');
  chain(combat, 'light');
  assert.equal(combat.current, 'light_3');
  combat.update(0.3);
  assert.equal(combat.press('light'), false);
});

test('a second press during one blow waits its turn instead of replacing the first', () => {
  const combat = new Combat(fakeAnim());
  combat.press('light');
  combat.update(0.3);
  assert.ok(combat.press('light'));
  assert.equal(combat.press('heavy'), false, 'light_2 is already held');
  combat.update(0.7);
  assert.equal(combat.current, 'light_2');
  combat.update(0.3);
  assert.ok(combat.press('heavy'), 'the other button starts its own chain after this blow');
  combat.update(0.7);
  assert.equal(combat.current, 'heavy_1');
});

test('throw chain: repeated bending presses build from the first throw to the blast, each its own clip', () => {
  for (const element of ['IGNIS', 'AQUES', 'TERRA', 'AURA']) {
    const anim = fakeAnim();
    const combat = new Combat(anim);
    combat.setStyle('bending');
    combat.element = element;
    combat.press('light');
    for (let i = 1; i < 4; i++) chain(combat, 'light');
    assert.equal(combat.current, 'bend_palm_4', element);
    const t = balance.combat.elements[element];
    assert.deepEqual(anim.played, [t.bend_palm.clip, t.bend_palm_2.clip, t.bend_palm_3.clip, t.bend_palm_4.clip]);
  }
});
