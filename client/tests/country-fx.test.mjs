import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { MeshStandardMaterial, Scene } from 'three';
import { createCountryStream } from '../src/world/wilds-country.ts';
import { drillYardsIn } from '../../shared/src/world/atlas/drill-yards.ts';

// The leaf atlas is painted on a canvas; outside a browser any canvas will do, as nothing here looks at it.
const any = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'width' || k === 'height' || k === 'length' ? 64 : k === 'data' ? new Uint8ClampedArray(64 * 64 * 4) : any),
  apply: () => any, construct: () => any, set: () => true,
});
globalThis.document ??= { createElement: () => any };

test('the open country lights its buildings: flames in the braziers, the scanned props placed, the lights handed to the pool, and all of it gone when the walker leaves', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
  const scene = new Scene();
  let placed = 0, lights = -1;
  const stream = createCountryStream(scene, world, () => new MeshStandardMaterial(), true, {
    placeProps: async (props) => { placed += props.length; },
    lights: (extra) => { lights = extra.length; },
  });
  const yard = drillYardsIn(-40000, -40000, 40000, 40000)[3];
  const fires = () => { let n = 0; scene.traverse((o) => { if (o.geometry?.attributes?.aFire) n++; }); return n; };
  for (let i = 0; i < 400; i++) stream.update(yard.x, yard.z);
  assert.ok(placed >= 1, 'the brazier placed');
  assert.ok(lights >= 1, 'its light handed to the pool');
  assert.ok(fires() >= 1, 'its flame drawn');
  for (let i = 0; i < 400; i++) stream.update(yard.x + 5000, yard.z);
  assert.equal(fires(), 0, 'the flames gone with the cells');
  stream.dispose();
});
