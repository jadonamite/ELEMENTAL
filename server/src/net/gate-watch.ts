// The watch at Sindr's gates. A traveller who walks out of the streets through the west or east gate
// is waved through or has their packs opened, and the road reads what they carry as a band. Coming
// back in is free. Each crossing out is judged once: the traveller must come back inside before the
// watch judges them again.
import type { ZoneWorld } from './world.js';
import type { EconEvent, ZoneEconomy } from './zone-economy.js';
import { toSindrLocal } from './outlaws.js';

/** Sindr's gates on the town's own axis, as sindr.json places them. */
export const SINDR_GATES = { west: 52, east: 225 } as const;
/** How far either side of the road a crossing still counts as going through the gate. */
const GATE_HALF_WIDTH = 30;

export type GateName = 'west_gate' | 'east_gate';

/** Which side of the gates a point is: inside the walls, out past a gate, or off the gate roads. */
export function gateSide(x: number, z: number): 'inside' | GateName | null {
  if (Math.abs(z) > GATE_HALF_WIDTH) return null;
  if (x > SINDR_GATES.west && x < SINDR_GATES.east) return 'inside';
  return x >= SINDR_GATES.east ? 'east_gate' : 'west_gate';
}

export class ServerGateWatch {
  /** Accounts last seen inside the walls. */
  private readonly inside = new Set<string>();

  update(world: ZoneWorld, economy: ZoneEconomy): EconEvent[] {
    const events: EconEvent[] = [];
    const here = new Set<string>();
    for (const [id, p] of world.players) {
      here.add(p.accountId);
      const pos = toSindrLocal(world.zone, p);
      const side = gateSide(pos.x, pos.z);
      if (side === 'inside') {
        this.inside.add(p.accountId);
      } else if (side && this.inside.has(p.accountId)) {
        this.inside.delete(p.accountId);
        events.push(...economy.passGate(id, side));
      }
    }
    for (const acct of this.inside) if (!here.has(acct)) this.inside.delete(acct);
    return events;
  }
}
