import { recastCells, RECAST_CELL } from '@elements/shared/fight-sim';

/**
 * The robbers' walk map on the server: a Recast navigation mesh in 32 m tiles (docs/walk-map-choice.md). These are
 * the settings shared by the game loop (which loads tiles and asks for routes), the tile builder thread and the
 * prebuild script, so a tile built by any of them fits the others.
 */

/** The build settings measured in docs/walk-map-choice.md: 0.15 m cells, the robbers' body in cells, 32 m tiles. */
export const NAV_RECAST = {
  ...recastCells(),
  tileSize: Math.floor(32 / RECAST_CELL),
  maxEdgeLen: Math.round(12 / RECAST_CELL),
  maxSimplificationError: 1.1,
  minRegionArea: 8,
  mergeRegionArea: 20,
  maxVertsPerPoly: 6,
  detailSampleDist: 2,
  detailSampleMaxError: 0.1,
} as const;

/** The Recast package the tiles are built with (server/package.json pins it); a tile store is only good for one. */
export const RECAST_VERSION = '0.44.0';

/** One tile's side in metres (213 cells of 0.15 m, a little under 32 m). Tile (0, 0) starts at the scene's origin. */
export const NAV_TILE = NAV_RECAST.tileSize * NAV_RECAST.cs;

/**
 * Tiles loaded at once, and floor shapes per tile. A polygon reference has 22 bits for both (Recast's 32-bit
 * references): 10 for tiles (a square kilometre loaded at once) and 12 for shapes (a town tile measured under 1,500).
 */
export const NAV_MAX_TILES = 1024;
export const NAV_MAX_POLYS = 4096;

/** How far below and above the floor a tile's box reaches, metres, so stairs and roofs in it are all built. */
export const NAV_Y_MARGIN = 2;

export interface TileId { tx: number; tz: number }
export const tileKey = (t: TileId): string => `${t.tx}_${t.tz}`;
export const tileAt = (x: number, z: number): TileId => ({ tx: Math.floor(x / NAV_TILE), tz: Math.floor(z / NAV_TILE) });

/** The tile's own square on the ground, metres. */
export function tileSquare(t: TileId): { x0: number; z0: number; x1: number; z1: number } {
  return { x0: t.tx * NAV_TILE, z0: t.tz * NAV_TILE, x1: (t.tx + 1) * NAV_TILE, z1: (t.tz + 1) * NAV_TILE };
}

/** Every tile touching the given square. */
export function tilesOver(b: { x0: number; z0: number; x1: number; z1: number }): TileId[] {
  const a = tileAt(b.x0, b.z0), c = tileAt(b.x1, b.z1);
  const out: TileId[] = [];
  for (let tx = a.tx; tx <= c.tx; tx++) for (let tz = a.tz; tz <= c.tz; tz++) out.push({ tx, tz });
  return out;
}

/**
 * Where the deploy builds tiles ahead (scripts/prebuild-nav.ts): Sindr's town, as its townsfolk walk it
 * (SINDR_WALK.bounds in client/src/life/town-manager.ts), and one tile round it.
 */
export const PREBUILT = { x0: -10 - 32, x1: 240 + 32, z0: -200 - 32, z1: 60 + 32 } as const;

/** A runtime solid (a bending wall, a stall on a plot) in the builder's world, by id; null takes it away. */
export interface NavSolid { id: string; solids: unknown | null }

export type NavRequest =
  | { kind: 'build'; tx: number; tz: number }
  /** Runtime solids changed: the builder adds or removes them before building any tile asked for afterwards. */
  | { kind: 'solids'; changes: NavSolid[] };

export type NavReply =
  | { kind: 'ready'; key: string }
  /** A built tile, or null where the tile has no floor anywhere. `polys` counts its floor shapes. */
  | { kind: 'tile'; tx: number; tz: number; data: Uint8Array | null; polys: number; ms: number }
  | { kind: 'failed'; tx: number; tz: number; reason: string };
