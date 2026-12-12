/**
 * Rumours (BUILD-LIST 7): the world director seals the next world event before it happens, from this
 * public table, and pins it to every notice board as a sealed rumour. A player may pay to read it early;
 * at its time it opens for everyone and the director applies it. Off chain the server rolls and keeps a
 * hash of the roll as the seal; on chain Rumours.sol rolls under encryption and the server never reads it.
 *
 * Ranges are [from, to) slices of a roll in [0, 1024), the same as the contract's table.
 */
export const RUMOUR_ROLL = 1024;

export type RumourKind = 'firestorm' | 'caravan' | 'cache';
export type RumourNation = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'CHROMARA';

export interface RumourRange<T> { code: number; id: T; from: number; to: number }

export const RUMOUR_KINDS: readonly RumourRange<RumourKind>[] = [
  { code: 0, id: 'firestorm', from: 0, to: 384 },
  { code: 1, id: 'caravan', from: 384, to: 768 },
  { code: 2, id: 'cache', from: 768, to: 1024 },
];

/** Where it falls: a nation's markets, named by the town a traveller knows them by. */
export const RUMOUR_TARGETS: readonly (RumourRange<RumourNation> & { town: string })[] = [
  { code: 0, id: 'IGNIS', town: 'Sindr', from: 0, to: 256 },
  { code: 1, id: 'AQUES', town: 'Varda', from: 256, to: 448 },
  { code: 2, id: 'TERRA', town: 'Halda', from: 448, to: 640 },
  { code: 3, id: 'AURA', town: 'Naust', from: 640, to: 832 },
  { code: 4, id: 'CHROMARA', town: 'Chromara', from: 832, to: 1024 },
];

const HOUR = 3_600_000;

export const RUMOURS = {
  /** The table's key, on chain and off. */
  table: 'rumours.world',
  /** CHROMA to read a sealed rumour early. */
  price: 25,
  /** The event falls this long after sealing, plus a roll in [0, window). */
  minDelaySeconds: 6 * 3600,
  /** A power of two, as the contract needs: about two hours and a quarter. */
  windowSeconds: 8192,
  /** How long an event holds once it has begun. */
  lastsMs: 4 * HOUR,
  /** How many sealed rumours the boards carry at once. */
  keepSealed: 3,
  /** The director seals the next rumour at most this often. */
  everyMs: 3 * HOUR,
  /** How many opened rumours a board still shows. */
  boardOpened: 5,
  /** A rich caravan in town: its merchants' prices, times this. */
  caravanPrice: 0.8,
} as const;

export function pickRange<T>(ranges: readonly RumourRange<T>[], roll: number): RumourRange<T> {
  const r = ranges.find((x) => roll >= x.from && roll < x.to);
  if (!r) throw new Error(`Roll ${roll} is outside the table`);
  return r;
}

export const rumourKind = (code: number): RumourRange<RumourKind> | undefined => RUMOUR_KINDS.find((k) => k.code === code);
export const rumourTarget = (code: number): (typeof RUMOUR_TARGETS)[number] | undefined => RUMOUR_TARGETS.find((t) => t.code === code);

/** The latest the event can fall after sealing: the director opens it then at the latest. */
export const rumourOpensBy = (sealedAt: number): number => sealedAt + (RUMOURS.minDelaySeconds + RUMOURS.windowSeconds) * 1000;

/** Whether an event that began at `at` still holds. */
export const rumourHolds = (at: number, now: number): boolean => now >= at && now < at + RUMOURS.lastsMs;

/** What the rumour says, read early or posted when it opens. */
export function rumourWords(kind: RumourKind, target: RumourNation): string {
  const t = rumourTarget(RUMOUR_TARGETS.find((x) => x.id === target)!.code)!;
  switch (kind) {
    case 'firestorm':
      return t.id === 'CHROMARA'
        ? 'A firestorm will close the roads into Chromara. Everything in the capital will cost a quarter more while it burns.'
        : `A firestorm will close the passes into ${t.id}. In ${t.town} every price will climb by a quarter while it burns.`;
    case 'caravan':
      return `A rich caravan will reach the market at ${t.town}. While it stays, ${t.town}'s merchants will sell for a fifth less.`;
    case 'cache':
      return 'Old coin will come up out of the IGNIS ground. The first map to it will be pinned to this board for whoever takes it.';
  }
}

/** How a rumour's time reads on the board. */
export function rumourWhen(at: number, now: number): string {
  const d = at - now;
  if (d <= 0) return rumourHolds(at, now) ? 'happening now' : 'over';
  const h = Math.floor(d / HOUR), m = Math.round((d % HOUR) / 60_000);
  return h > 0 ? `in ${h} h ${m} min` : `in ${m} min`;
}
