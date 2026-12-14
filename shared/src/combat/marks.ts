import type { BendMoveId, Element } from './types.js';

/** What each element's bend shot leaves on a target, and the move that sets it off. */
export interface MarkRule {
  /** The state the target is left in. */
  readonly mark: string;
  /** The move that leaves it: every element's bend shot. */
  readonly by: BendMoveId;
  /** The move that sets it off. */
  readonly burst: BendMoveId;
  /** What the burst is called on screen. */
  readonly burstName: string;
}

export const MARK_RULES: Readonly<Record<Element, MarkRule>> = {
  AQUES: { mark: 'Soaked', by: 'bend_palm', burst: 'ground_pound', burstName: 'Shatter' },
  IGNIS: { mark: 'Heated', by: 'bend_palm', burst: 'ground_pound', burstName: 'Ignite' },
  TERRA: { mark: 'Crusted', by: 'bend_palm', burst: 'uppercut', burstName: 'Upheave' },
  AURA: { mark: 'Scored', by: 'bend_palm', burst: 'uppercut', burstName: 'Lift' },
};

export const leavesMark = (element: Element, move: string): boolean => MARK_RULES[element].by === move;
export const setsOffMark = (element: Element, move: string): boolean => MARK_RULES[element].burst === move;

/**
 * The marks one fighter has left, by target. The server keeps one per player and the browser one for the
 * hero; neither ever takes a mark from a hit claim.
 */
export class MarkBook<K = string> {
  private readonly marks = new Map<K, { element: Element; until: number }>();

  constructor(private readonly seconds: number) {}

  /** Whether `target` carries a live mark this element's `move` would set off. */
  armed(target: K, element: Element, move: string, now: number): boolean {
    const m = this.marks.get(target);
    return !!m && m.until >= now && m.element === element && setsOffMark(element, move);
  }

  /** After a blow lands: a burst spends the mark, a bend shot leaves one. Returns what happened. */
  landed(target: K, element: Element, move: string, now: number, burst: boolean): 'burst' | 'marked' | null {
    if (this.marks.size > 32) this.prune(now);
    if (burst) { this.marks.delete(target); return 'burst'; }
    if (leavesMark(element, move)) { this.marks.set(target, { element, until: now + this.seconds }); return 'marked'; }
    return null;
  }

  /** The live mark on a target, if any. */
  on(target: K, now: number): Element | null {
    const m = this.marks.get(target);
    if (!m) return null;
    if (m.until < now) { this.marks.delete(target); return null; }
    return m.element;
  }

  /** Drops expired marks so the book never grows. */
  prune(now: number): void {
    for (const [k, m] of this.marks) if (m.until < now) this.marks.delete(k);
  }

  clear(): void { this.marks.clear(); }
}
