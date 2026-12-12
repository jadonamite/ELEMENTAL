import { Vector3 } from 'three';
import { ALLBORN_RECORDS, ALLBORN_STATUE, statueLine, type AllbornRecord } from '../../../shared/src/story/allborn.js';
import type { ContextOffer } from '../ui/context-action.js';
import type { RecordPanel } from '../ui/record-panel.js';

const KEPT = 'elements_allborn_found';
/** How close a reader stands to a record to read it, metres. */
export const READ_REACH = 2.8;

const KIND_WORD: Record<AllbornRecord['kind'], string> = { carving: 'carving', plaque: 'plaque', scratching: 'scratching' };

export interface AllbornTrailHost {
  town: AllbornRecord['town'];
  panel: RecordPanel;
  notice(text: string): void;
  /** The signed-in player's records, kept by the server; null keeps them in this browser. */
  server: { load(): Promise<{ found: string[] }>; read(id: string): Promise<{ found: string[] }> } | null;
}

/** The records in reach of `hero`, nearest first. */
export function recordHere(town: AllbornRecord['town'], hero: { x: number; z: number }): AllbornRecord | null {
  let best: AllbornRecord | null = null, near = READ_REACH;
  for (const r of ALLBORN_RECORDS) {
    if (r.town !== town) continue;
    const d = Math.hypot(hero.x - r.x, hero.z - r.z);
    if (d <= near) { near = d; best = r; }
  }
  return best;
}

/**
 * The Allborn's trail in town: read a carving, a plaque or a scratching where it stands, and in Chromara lay a
 * hand on the sealed statue. The records read are kept on the server for a signed-in player, else in this browser.
 */
export class AllbornTrail {
  readonly found = new Set<string>();
  private readonly offerAt = new Vector3();

  constructor(private readonly host: AllbornTrailHost) {
    if (host.server) void host.server.load().then((r) => this.keep(r.found)).catch(() => this.keep(this.stored()));
    else this.keep(this.stored());
  }

  contextOffer(hero: { x: number; z: number }): ContextOffer | null {
    if (this.host.panel.isOpen) return null;
    const r = recordHere(this.host.town, hero);
    if (r) return { verb: `Read the ${KIND_WORD[r.kind]}`, at: this.offerAt.set(r.x, r.y + 2.2, r.z), act: () => this.read(r) };
    if (this.host.town === 'chromara' && Math.hypot(hero.x - ALLBORN_STATUE.x, hero.z - ALLBORN_STATUE.z) <= ALLBORN_STATUE.reach) {
      return { verb: 'Lay a hand on the seal', at: this.offerAt.set(ALLBORN_STATUE.x, 3.4, ALLBORN_STATUE.z), act: () => this.touchSeal() };
    }
    return null;
  }

  read(r: AllbornRecord): void {
    const first = !this.found.has(r.id);
    this.keep([r.id]);
    this.host.panel.show(r, r.title, `A ${KIND_WORD[r.kind]} about the Allborn`, r.text, this.tally());
    if (first) {
      if (this.host.server) void this.host.server.read(r.id).then((res) => this.keep(res.found)).catch(() => undefined);
      else this.save();
      this.host.notice(`A new record of the Allborn. ${this.tally()}.`);
    }
  }

  touchSeal(): void {
    const line = statueLine(this.found);
    this.host.panel.show(ALLBORN_STATUE, 'The sealed statue', line.done ? 'Every record read' : 'The seal', line.text, this.tally());
  }

  tally(): string {
    return `Records of the Allborn: ${ALLBORN_RECORDS.filter((r) => this.found.has(r.id)).length} of ${ALLBORN_RECORDS.length}`;
  }

  private keep(ids: readonly string[]): void {
    for (const id of ids) if (ALLBORN_RECORDS.some((r) => r.id === id)) this.found.add(id);
  }

  private stored(): string[] {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]');
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    } catch { return []; }
  }

  private save(): void {
    try { localStorage.setItem(KEPT, JSON.stringify([...this.found])); } catch { /* storage may be unavailable */ }
  }
}
