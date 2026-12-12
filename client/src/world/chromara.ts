import RAPIER from '@dimforge/rapier3d-compat';
import { BoxGeometry, Color, Group, Mesh } from 'three';
import { CHROMARA_SPAWN } from '../../../shared/src/world/chromara/chromara.js';
import { buildChromara, PORTCULLIS } from './chromara-city.js';
import { createWalledTown } from './walled-town.js';
import { WorldBuilder } from './builder.js';
import { createCityStream } from './wilds-city.js';
import { CITY_Y } from '../../../shared/src/world/atlas/ground.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';
import type { Zone } from './zone.js';

/** Where a rider steps down from the coach in Chromara, and which way they face. */
export const CHROMARA_ARRIVAL = CHROMARA_SPAWN;

/**
 * Chromara as a place to walk: the city built by `buildChromara` in the walled-town scene. The capital is paler than
 * Sindr, limestone and lacquer under a cleaner sky, and its road gate's portcullis lifts while the Unnamed is up.
 */
export function createChromara(canvas: HTMLCanvasElement): Promise<Zone> {
  return createWalledTown(canvas, {
    build: buildChromara,
    focus: CHROMARA_SPAWN,
    look: {
      daySky: new Color(0xcdd6de), duskSky: new Color(0xe8b682), nightSky: new Color(0x8a9ac6),
      dayGround: new Color(0x9a8a72), nightGround: new Color(0x2a2018),
      dayFog: new Color(0xe2d8c8), duskFog: new Color(0xe8c299), nightFog: new Color(0x181a26),
    },
    extras: ({ scene, world, surface, material, low }) => {
      // The Edict Ward round the Quarter's walls: its paving out to the first canal, and its houses, streamed as the
      // open world streams them, so the Avenue Gate looks out on the city and a walker can step through it.
      const ward = new WorldBuilder({ low });
      ward.cylinder('worn_flagstones', 0, -0.07, 0, CHROMARA_CITY.canals[0]!.r0 - 10, CHROMARA_CITY.canals[0]!.r0 - 10, 0.1, 96);
      const wardGround = ward.build(material);
      scene.add(wardGround);
      world.createCollider(RAPIER.ColliderDesc.cuboid(600, 0.5, 600).setTranslation(0, -0.52, 0));
      const city = createCityStream(scene, world, material, low, { lift: -CITY_Y, quarter: false });
      city.update(CHROMARA_SPAWN.x, CHROMARA_SPAWN.z);
      // The road gate's portcullis: down (and solid) unless the Unnamed is up, then it winds up into the arch.
      const iron = surface('blackened_rusted_iron');
      const portcullis = new Group();
      const bar = new BoxGeometry(0.18, PORTCULLIS.h, 0.18), rail = new BoxGeometry(PORTCULLIS.w / 2 + 0.6, 0.18, 0.18);
      for (let i = -4; i <= 4; i++) {
        const m = new Mesh(bar, iron); m.position.set(i * 0.75, PORTCULLIS.h / 2, 0); m.castShadow = true; portcullis.add(m);
      }
      for (const y of [2, 5, 8]) { const m = new Mesh(rail, iron); m.position.set(0, y, 0); m.castShadow = true; portcullis.add(m); }
      portcullis.position.set(PORTCULLIS.x, 0, PORTCULLIS.z);
      scene.add(portcullis);
      const gateSolid = world.createCollider(RAPIER.ColliderDesc.cuboid(PORTCULLIS.w / 2, 6, 1.5).setTranslation(PORTCULLIS.x, 6, PORTCULLIS.z));
      let gateOpen = false, gateLift = 0;
      return {
        hollowGate: { setOpen(open) { gateOpen = open; gateSolid.setEnabled(!open); } },
        update(dt, focus) {
          city.update(focus.x, focus.z);
          gateLift += ((gateOpen ? PORTCULLIS.lift : 0) - gateLift) * Math.min(1, dt * 0.8);
          portcullis.position.y = gateLift;
        },
        dispose() { city.dispose(); wardGround.removeFromParent(); },
      };
    },
  });
}
