import type { Cairn } from '../../../shared/src/world/atlas/cairns.js';
import { seeded, WorldBuilder } from './builder.js';
import { nationSwap } from './nation-style.js';

/**
 * A waymark cairn (shared/src/world/atlas/cairns.ts): flat stones of the land's own rock stacked to about chest height,
 * broad at the foot and narrowing, each laid a little askew, with a tall stone stood on top to catch the eye.
 */
export function buildCairn(b: WorldBuilder, c: Cairn): void {
  const swap = nationSwap(c.land);
  const stack = (): void => {
    const rand = seeded(c.seed);
    const stone = c.land === 'AURA' ? 'pale_stone' : 'basalt_rock_face';
    b.at(c.x, c.z, rand() * Math.PI * 2, c.y);
    let y = -0.2, r = 0.55 + rand() * 0.15;
    const layers = 5 + Math.floor(rand() * 3);
    for (let k = 0; k < layers; k++) {
      const h = 0.18 + rand() * 0.1;
      b.box(stone, (rand() - 0.5) * 0.08, y + h / 2, (rand() - 0.5) * 0.08, r * 2, h, r * 1.7, { x: (rand() - 0.5) * 0.12, y: rand() * 3, z: (rand() - 0.5) * 0.12 });
      y += h * 0.92;
      r *= 0.84;
    }
    b.box(stone, 0, y + 0.22, 0, 0.18, 0.5, 0.12, { y: rand() * 3, z: (rand() - 0.5) * 0.15 });
    b.solid(0, (y + 0.4) / 2 - 0.1, 0, 1.1, y + 0.6, 1.1);
    b.at(0, 0, 0);
  };
  if (swap) b.restyled(swap, stack); else stack();
}
