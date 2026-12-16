import type { Frame, Solids } from '../generated/world-shape.js';

/** Every cell the builder indexes: the whole IGNIS nation (63 x 71 cells of 256 m) with four cells to spare. */
export const CELL_RANGE = { x0: -4, x1: 66, z0: -4, z1: 74 } as const;

/** Index entries per message: few enough that receiving one never holds up the game loop more than a millisecond or two. */
export const INDEX_PART = 400;

/**
 * One piece standing in one cell: [cell, piece id, the piece's cells]. The cells come only the first time a piece is
 * named, and not at all when they are just this cell, which keeps the index small (most pieces are one cell of
 * ground or trunks).
 */
export type IndexEntry = [cell: string, id: string, cells?: string[]];

export type BuilderRequest = { id: string };
export type BuilderReply =
  | { kind: 'index-part'; source: string; entries: IndexEntry[] }
  | { kind: 'index'; frame: Frame }
  | { kind: 'solids'; id: string; solids: Solids }
  | { kind: 'failed'; id: string; reason: string };
