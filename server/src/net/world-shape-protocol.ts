import type { Frame, SceneName, Solids } from '../generated/world-shape.js';

/** Index entries per message: few enough that receiving one never holds up the game loop more than a millisecond or two. */
export const INDEX_PART = 400;

/**
 * One piece standing in one cell: [cell, piece id, the piece's cells]. The cells come only the first time a piece is
 * named, and not at all when they are just this cell, which keeps the index small (most pieces are one cell of
 * ground or trunks).
 */
export type IndexEntry = [cell: string, id: string, cells?: string[]];

/** Index a scene (once), or build one piece of any scene indexed so far (piece ids are unique across scenes). */
export type BuilderRequest = { kind: 'scene'; scene: SceneName } | { kind: 'build'; id: string };
export type BuilderReply =
  | { kind: 'index-part'; scene: SceneName; source: string; entries: IndexEntry[] }
  | { kind: 'index'; scene: SceneName; frame: Frame }
  | { kind: 'index-failed'; scene: SceneName; reason: string }
  | { kind: 'solids'; id: string; solids: Solids }
  | { kind: 'failed'; id: string; reason: string };
