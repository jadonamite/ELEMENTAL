/**
 * A short record of where a body was, so a hit can be judged against the pose the attacker saw. The same record as
 * server/src/net/history.ts, with the feet's height kept too, for the wall check. Stage 4 retires the server's copy.
 */
export interface Pose { t: number; x: number; y: number; z: number; f: number }

export class PoseHistory {
  private readonly items: Pose[] = [];

  constructor(private readonly span = 1) {}

  push(t: number, x: number, z: number, f: number, y = 0): void {
    const last = this.items[this.items.length - 1];
    if (last && t < last.t) return;
    if (last && t === last.t) { last.x = x; last.y = y; last.z = z; last.f = f; return; }
    this.items.push({ t, x, y, z, f });
    while (this.items.length > 2 && this.items[0]!.t < t - this.span) this.items.shift();
  }

  clear(): void { this.items.length = 0; }

  /** Pose at time t, blended between the two records around it; the nearest end outside the record. */
  at(t: number): Pose | null {
    const items = this.items;
    if (items.length === 0) return null;
    if (t <= items[0]!.t) return { ...items[0]! };
    const last = items[items.length - 1]!;
    if (t >= last.t) return { ...last };
    for (let i = items.length - 1; i > 0; i--) {
      const a = items[i - 1]!;
      const b = items[i]!;
      if (t >= a.t) {
        const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
        return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, f: k < 0.5 ? a.f : b.f };
      }
    }
    return { ...items[0]! };
  }
}
