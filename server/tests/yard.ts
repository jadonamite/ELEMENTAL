import type { ZoneLayout } from '../src/net/zones.js';

/** A bare test zone with one hound eight metres north of the respawn: what the old arena room held. */
export const YARD = 'yard';
export const HOUND_YARD: ZoneLayout = {
  respawn: { x: 0, z: 0 },
  enemies: [{ id: 'hound_1', kind: 'hound', x: 0, z: 8 }],
};
