/**
 * The hit string the HUD counts: every blow that lands inside `window` seconds of the last one adds to it,
 * a blow taken or a quiet spell ends it. It also keeps the last named blow (a finisher, mark or burst).
 */
export class ComboCount {
  count = 0;
  /** Longest string this session. */
  best = 0;
  /** The last named blow and how long ago it landed. */
  named: { kind: 'finisher' | 'marked' | 'burst'; name: string; detail: string; age: number } | null = null;
  private since = Infinity;

  constructor(readonly window = 2.4) {}

  /** A hero blow landed. */
  land(): void {
    this.count = this.since <= this.window ? this.count + 1 : 1;
    this.since = 0;
    this.best = Math.max(this.best, this.count);
  }

  /** A finisher, mark or burst landed: it counts as a blow and names the string. */
  name(kind: 'finisher' | 'marked' | 'burst', name: string, detail: string): void {
    this.named = { kind, name, detail, age: 0 };
  }

  /** The hero was hit: the string breaks. */
  broken(): void { this.since = Infinity; this.count = 0; this.named = null; }

  tick(delta: number): void {
    this.since += delta;
    if (this.named) this.named.age += delta;
    if (this.since > this.window) { this.count = 0; this.named = null; }
  }

  /** Whether the string is live enough to show. */
  get showing(): boolean { return this.count >= 2 || this.named !== null; }
}
