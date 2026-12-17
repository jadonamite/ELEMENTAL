import assert from 'node:assert/strict';
import test from 'node:test';
import { trialNews } from '../src/net/online.ts';

test("the room's word on a master's trial is read, and anything malformed is nothing", () => {
  assert.deepEqual(trialNews({ outcome: 'started', enemyId: 'trial:a:1', next: 2 }), { outcome: 'started', enemyId: 'trial:a:1', next: 2 });
  assert.deepEqual(trialNews({ outcome: 'won', tier: 3 }), { outcome: 'won', tier: 3 });
  assert.deepEqual(trialNews({ outcome: 'lost' }), { outcome: 'lost' });
  assert.deepEqual(trialNews({ outcome: 'refused', error: "Pay the master's fee first" }), { outcome: 'refused', error: "Pay the master's fee first" });
  assert.equal(trialNews({ outcome: 'won' }), null);
  assert.equal(trialNews({ outcome: 'started', enemyId: 7 }), null);
  assert.equal(trialNews(null), null);
});
