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

test('light presses chain only inside the combo window', () => {
  const anim = fakeAnim();
  const combat = new Combat(anim);
  assert.ok(combat.press('light'));
  assert.equal(combat.current, 'light_1');
  combat.update(0.1);
  assert.equal(combat.press('light'), false, 'too early to chain');
  combat.update(0.6);
  assert.ok(combat.press('light'));
  combat.update(0.4);
  assert.equal(combat.current, 'light_2');
  assert.deepEqual(anim.played, ['light_1', 'light_2']);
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

/** Presses `action` in the combo window of the move playing, then lets the next one start. */
function chain(combat, action) {
  combat.update(0.7);
  assert.ok(combat.press(action), `${action} chains from ${combat.current}`);
  combat.update(0.5);
}

test('finishers: light-light-heavy, light-heavy and heavy-heavy each end in their own finisher', () => {
  for (const [presses, finisher] of [[['light', 'light', 'heavy'], 'finisher_llh'], [['light', 'heavy'], 'finisher_lh'], [['heavy', 'heavy'], 'finisher_hh']]) {
    const combat = new Combat(fakeAnim());
    assert.ok(combat.press(presses[0]));
    for (const p of presses.slice(1)) chain(combat, p);
    assert.equal(combat.current, finisher, presses.join('-'));
  }
});

test('finishers play the motion of what they do, by weapon', () => {
  const anim = fakeAnim();
  const combat = new Combat(anim);
  combat.kitWeapon = 'axe';
  combat.press('heavy');
  chain(combat, 'heavy');
  // The axe's heavy-heavy throws the foe up: the rising cut.
  assert.equal(combat.current, 'finisher_hh');
  assert.equal(anim.played.at(-1), balance.combat.finishClips[balance.combat.weapons.axe.finisher_hh.finish]);
  assert.equal(finisherOf('finisher_hh', 'axe').name, balance.combat.weapons.axe.finisher_hh.name);
  assert.equal(finisherOf('light_1', 'axe'), null);
});

test('a finisher the tier or cooldown refuses falls back to the old string', () => {
  const combat = new Combat(fakeAnim(), (move) => !move.startsWith('finisher_'));
  combat.press('heavy');
  chain(combat, 'heavy');
  assert.equal(combat.current, 'heavy_2');
  const light = new Combat(fakeAnim(), (move) => !move.startsWith('finisher_'));
  light.press('light');
  light.update(0.7);
  assert.equal(light.press('heavy'), false, 'light-heavy has no string without its finisher');
});

test('a second press in the same window waits its turn instead of replacing the first', () => {
  const combat = new Combat(fakeAnim());
  combat.press('light');
  combat.update(0.7);
  assert.ok(combat.press('light'));
  assert.equal(combat.press('heavy'), false, 'light_2 is already queued');
  combat.update(0.5);
  assert.equal(combat.current, 'light_2');
  combat.update(0.7);
  assert.ok(combat.press('heavy'));
  combat.update(0.5);
  assert.equal(combat.current, 'finisher_llh');
});
