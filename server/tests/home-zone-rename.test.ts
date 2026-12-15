import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { currentZone } from '@elements/shared';
import { migrateDatabase } from '../src/db.js';

test('old home-town zone ids read as the current ones', () => {
  assert.equal(currentZone('varda'), 'keld');
  assert.equal(currentZone('halda'), 'rauk');
  assert.equal(currentZone('naust'), 'hjall');
  assert.equal(currentZone('sindr'), 'sindr');
  assert.equal(currentZone('keld'), 'keld');
});

test('rows saved under the old home-town names move to the new ones', () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  db.prepare(`INSERT INTO loot_piles (id, x, z, zone, contents, dropped_at, owner_until, expires_at, source) VALUES ('p1', 0, 0, 'varda', '[]', 0, 0, 0, 'test')`).run();
  db.prepare(`INSERT INTO coach_residence (account_id, town, from_zone, at) VALUES ('a1', 'halda', 'naust', 0)`).run();
  db.prepare(`INSERT INTO coach_rides (id, account_id, from_town, to_town, fare, at) VALUES ('r1', 'a1', 'naust', 'sindr', 5, 0)`).run();
  db.prepare(`INSERT INTO caches (id, square, spot_x, spot_z, buried_at) VALUES (1, 'halda_forum_x', 0, 0, 0)`).run();
  db.prepare(`INSERT INTO allborn_found (account_id, record_id, found_at) VALUES ('a1', 'varda_square', 0), ('a2', 'varda_square', 0), ('a2', 'keld_square', 1)`).run();
  migrateDatabase(db);
  assert.equal((db.prepare(`SELECT zone FROM loot_piles`).get() as { zone: string }).zone, 'keld');
  assert.deepEqual({ ...(db.prepare(`SELECT town, from_zone FROM coach_residence`).get() as object) }, { town: 'rauk', from_zone: 'hjall' });
  assert.equal((db.prepare(`SELECT from_town FROM coach_rides`).get() as { from_town: string }).from_town, 'hjall');
  assert.equal((db.prepare(`SELECT square FROM caches`).get() as { square: string }).square, 'rauk_forum_x');
  const found = db.prepare(`SELECT account_id, record_id FROM allborn_found ORDER BY account_id`).all().map((r) => ({ ...r }));
  assert.deepEqual(found, [{ account_id: 'a1', record_id: 'keld_square' }, { account_id: 'a2', record_id: 'keld_square' }]);
});
