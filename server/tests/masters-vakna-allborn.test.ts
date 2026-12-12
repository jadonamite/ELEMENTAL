import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  ALLBORN_RECORDS, AWAKENING, BURNED_ACCOUNT_ID, CLIMB, awakeningChance, seasonOf, seasonShrine, statueLine, vaknaRoom,
} from '@elements/shared';
import { createOrGetRising, getRising, migrateDatabase, setDatabase } from '../src/db.js';
import { getAccountBalance, grantPlayerStartingPurse, recordTransaction } from '../src/economy/ledgerService.js';
import { climbTerms, enrol, recordWin, STUDENT_LAPSE_MS, studentsOf, trialWon } from '../src/economy/climbService.js';
import { getMasterStudentCount } from '../src/economy/masterService.js';
import { awakeningTerms, tryAwakening } from '../src/economy/awakeningService.js';
import { addFeeCredit, FeeShort } from '../src/economy/feeCredit.js';
import { allbornFound, readAllborn } from '../src/story/allbornService.js';
import { TREASURY_ACCOUNT_ID } from '@elements/shared';

function fresh(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

function riser(db: DatabaseSync, id: string, role: 'Shaper' | 'Hush', element = 'IGNIS'): void {
  createOrGetRising(id, () => 0, db);
  db.prepare('UPDATE risings SET role = ?, element = ? WHERE account_id = ?').run(role, element, id);
  grantPlayerStartingPurse(id, db);
}

const ready = (db: DatabaseSync, id: string): void => { for (let i = 0; i < CLIMB.winsToQualify['2']!; i++) recordWin(id, db); };

test("A master keeps the fighters they take on as students, and the roll lapses for those who stop coming", () => {
  const db = fresh();
  const now = 50 * STUDENT_LAPSE_MS;
  riser(db, 'a', 'Shaper'); riser(db, 'b', 'Shaper'); riser(db, 'c', 'Shaper', 'AQUES');
  for (const id of ['a', 'b', 'c']) ready(db, id);
  assert.equal(climbTerms('a', db, now).students, 0);
  enrol('a', true, db, now);
  enrol('b', true, db, now + 1000);
  enrol('c', true, db, now + 2000);
  const a = climbTerms('a', db, now + 3000);
  assert.equal(a.students, 2, 'two train under the master of IGNIS');
  assert.equal(a.student, true);
  assert.equal(studentsOf('master_aques', db, now + 3000).length, 1);
  // Still a student after the trial, toward the next tier.
  trialWon('a', db, now + 4000);
  assert.equal(studentsOf('master_ignis', db, now + 5000).find((s) => s.accountId === 'a')?.tierSought, 3);
  assert.deepEqual(getMasterStudentCount('master_ignis', db, now + 5000), { currentStudents: 2, priorStudents: 0, studentsImplemented: true });
  // Two weeks with no fee and no trial and they have left the yard.
  assert.equal(climbTerms('b', db, now + STUDENT_LAPSE_MS + 5000).students, 0);
});

test('A Hush of the fourth craft tier at the season\'s shrine may burn CHROMA and try to awaken, once a season', () => {
  const db = fresh();
  const now = 1_000 * 24 * 60 * 60 * 1000;
  const shrine = seasonShrine(seasonOf(now));
  // A world of 400 risen has room for two Vakna.
  for (let i = 0; i < 398; i++) db.prepare('INSERT INTO risings (account_id, role, element, created_at) VALUES (?, ?, ?, 0)').run(`n${i}`, 'Shaper', 'IGNIS');
  riser(db, 'h', 'Hush', 'TERRA');
  riser(db, 's', 'Shaper');
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'h', amount: 1000, reason: 'loot_reward' }, db);
  assert.equal(vaknaRoom(400), 2);
  assert.equal(tryAwakening('s', shrine, db, now).outcome, 'refused');
  assert.equal(awakeningTerms('h', shrine, db, now).refusal, 'craft_tier');
  db.prepare('INSERT INTO craft_skill (account_id, tier, xp, updated_at) VALUES (?, 4, 0, 0)').run('h');
  assert.equal(awakeningTerms('h', null, db, now).refusal, 'wrong_shrine');
  assert.equal(awakeningTerms('h', shrine, db, now).refusal, null);
  assert.equal(awakeningTerms('h', shrine, db, now).chance, AWAKENING.baseChance);

  const purse = getAccountBalance('h', db);
  const miss = tryAwakening('h', shrine, db, now, () => 0.9);
  assert.deepEqual(miss, { outcome: 'hush', burned: AWAKENING.burn });
  assert.equal(getAccountBalance('h', db), purse - AWAKENING.burn);
  assert.equal(getAccountBalance(BURNED_ACCOUNT_ID, db), AWAKENING.burn);
  assert.equal(getRising('h', db)?.vakna, false);
  // Once a season, burn or no burn.
  const again = tryAwakening('h', shrine, db, now + 1000, () => 0);
  assert.equal(again.outcome === 'refused' && again.reason, 'tried');
  assert.equal(getAccountBalance('h', db), purse - AWAKENING.burn, 'a refused try burns nothing');

  // Next season the shrine moves; at it, a lucky roll awakens them, and they keep their nation and gain its element.
  const later = now + AWAKENING.seasonDays * 24 * 60 * 60 * 1000;
  const won = tryAwakening('h', seasonShrine(seasonOf(later)), db, later, () => 0);
  assert.deepEqual(won, { outcome: 'awakened', element: 'TERRA', burned: AWAKENING.burn });
  const after = getRising('h', db)!;
  assert.equal(after.role, 'Hush', 'still Hush at the forge');
  assert.equal(after.vakna, true);
  assert.equal(awakeningTerms('h', seasonShrine(seasonOf(later)), db, later).refusal, 'vakna');
});

test('The world holds only so many Vakna, and refuses a try before it burns anything when it is full', () => {
  const db = fresh();
  const now = 5_000 * 24 * 60 * 60 * 1000;
  riser(db, 'h', 'Hush');
  db.prepare('INSERT INTO craft_skill (account_id, tier, xp, updated_at) VALUES (?, 5, 0, 0)').run('h');
  const purse = getAccountBalance('h', db);
  const out = tryAwakening('h', seasonShrine(seasonOf(now)), db, now, () => 0);
  assert.equal(out.outcome === 'refused' && out.reason, 'full', 'one risen leaves no room for a Vakna');
  assert.equal(getAccountBalance('h', db), purse);
  // And a Hush short of the burn is told so before anything moves.
  for (let i = 0; i < 400; i++) db.prepare('INSERT INTO risings (account_id, role, element, created_at) VALUES (?, ?, ?, 0)').run(`n${i}`, 'Shaper', 'IGNIS');
  recordTransaction({ from: 'h', to: TREASURY_ACCOUNT_ID, amount: purse, reason: 'edict_fine' }, db);
  const poor = tryAwakening('h', seasonShrine(seasonOf(now)), db, now, () => 0);
  assert.equal(poor.outcome === 'refused' && poor.reason, 'short');
  // The chance shrinks as the world grows.
  assert.ok(awakeningChance(10_000) < awakeningChance(1_000));
  assert.equal(awakeningChance(10), AWAKENING.baseChance);
});

test("The Allborn's records are kept as read, and the sealed statue answers once all are read", () => {
  const db = fresh();
  assert.deepEqual(allbornFound('p', db), []);
  assert.throws(() => readAllborn('p', 'nowhere', db), /No such record/);
  readAllborn('p', ALLBORN_RECORDS[0]!.id, db, 1);
  readAllborn('p', ALLBORN_RECORDS[0]!.id, db, 2);
  assert.deepEqual(allbornFound('p', db), [ALLBORN_RECORDS[0]!.id]);
  assert.equal(statueLine(new Set(allbornFound('p', db))).done, false);
  for (const r of ALLBORN_RECORDS) readAllborn('p', r.id, db);
  const end = statueLine(new Set(allbornFound('p', db)));
  assert.equal(end.done, true);
  assert.match(end.text, /The seal stays shut\.$/);
  // Every record makes a different claim.
  assert.equal(new Set(ALLBORN_RECORDS.map((r) => r.claims)).size, ALLBORN_RECORDS.length);
});

test('A Hush whose coin is in the wallet pays the burn from it, and nothing is rolled until it is paid', () => {
  const db = fresh();
  const now = 1_000 * 24 * 60 * 60 * 1000;
  const shrine = seasonShrine(seasonOf(now));
  for (let i = 0; i < 399; i++) db.prepare('INSERT INTO risings (account_id, role, element, created_at) VALUES (?, ?, ?, 0)').run(`n${i}`, 'Shaper', 'IGNIS');
  createOrGetRising('w', () => 0, db);
  db.prepare("UPDATE risings SET role = 'Hush', element = 'AQUES' WHERE account_id = 'w'").run();
  db.prepare("INSERT INTO zama_wallets (account_id, address, relayer, bound_at) VALUES ('w', '0x00000000000000000000000000000000000000a1', 0, 0)").run();
  db.prepare("INSERT INTO craft_skill (account_id, tier, xp, updated_at) VALUES ('w', 4, 0, 0)").run();
  assert.equal(awakeningTerms('w', shrine, db, now).refusal, null, 'an empty ledger purse is no refusal for a wallet player');
  let rolled = 0;
  assert.throws(() => tryAwakening('w', shrine, db, now, () => { rolled++; return 0.9; }), (e: unknown) => e instanceof FeeShort && e.owed === AWAKENING.burn);
  assert.equal(rolled, 0);
  addFeeCredit('w', '0x' + '2'.repeat(64), AWAKENING.burn, db);
  assert.deepEqual(tryAwakening('w', shrine, db, now, () => 0.9), { outcome: 'hush', burned: AWAKENING.burn });
  assert.equal(getAccountBalance(BURNED_ACCOUNT_ID, db), AWAKENING.burn);
});
