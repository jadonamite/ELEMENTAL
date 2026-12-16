import type { Frame, Solids } from '../generated/world-shape.js';

/** Every cell the builder indexes: the whole IGNIS nation (63 x 71 cells of 256 m) with four cells to spare. */
export const CELL_RANGE = { x0: -4, x1: 66, z0: -4, z1: 74 } as const;

/** Per source name, per cell, the pieces standing there: ids and cells only. */
export type PieceIndex = Record<string, Record<string, { id: string; cells: string[] }[]>>;

export type BuilderRequest = { id: string };
export type BuilderReply =
  | { kind: 'index'; index: PieceIndex; frame: Frame }
  | { kind: 'solids'; id: string; solids: Solids }
  | { kind: 'failed'; id: string; reason: string };
