import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshStandardMaterial } from 'three';
import { hamlets } from '../../shared/src/world/atlas/country.ts';
import { applyHoundLook, HOUND_LOOKS } from '../src/monsters/hound-look.ts';
import { houndNation } from '../src/net/online.ts';

test('online, a hound in the open world wears the look of the land it hunts', () => {
  for (const land of ['AQUES', 'TERRA', 'AURA', 'IGNIS']) {
    const h = hamlets().find((x) => x.land === land);
    assert.equal(houndNation(h.x, h.z), land);
  }
  assert.equal(houndNation(0, 0), 'IGNIS', 'the capital keeps the ember look');
  const cracks = new MeshStandardMaterial({ name: 'EmberCracks' }), hide = new MeshStandardMaterial({ name: 'Hide', color: 0xffffff });
  applyHoundLook(cracks, HOUND_LOOKS.AQUES); applyHoundLook(hide, HOUND_LOOKS.AQUES);
  assert.equal(cracks.emissive.getHex(), HOUND_LOOKS.AQUES.cracks);
  assert.ok(hide.color.r < 0.7 && hide.color.b > hide.color.r, 'the delta hounds are river-blue');
});
