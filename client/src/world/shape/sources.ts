import { splitByCell, type Frame, type Solids } from './solids.js';
import type { ShapePiece, ShapeSource } from './stream.js';

/** A fixed set of solids (a town, the bridges, a city wall), split by cell so only the parts near someone are solid. */
export function cellSource(name: string, frame: Frame, solids: Solids): ShapeSource {
  const byCell = new Map<string, ShapePiece[]>();
  for (const [key, entry] of splitByCell(frame, solids)) {
    const piece: ShapePiece = { id: `${name}:${key}`, cells: [...entry.cells], build: () => entry.solids };
    for (const cell of entry.cells) (byCell.get(cell) ?? byCell.set(cell, []).get(cell)!).push(piece);
  }
  return { name, at: cell => byCell.get(cell) ?? [] };
}

/** Pieces that each name the cells they stand in: settlements, waterworks, the quarry. */
export function ownedSource(name: string, pieces: readonly ShapePiece[]): ShapeSource {
  const byCell = new Map<string, ShapePiece[]>();
  for (const piece of pieces) for (const cell of piece.cells) (byCell.get(cell) ?? byCell.set(cell, []).get(cell)!).push(piece);
  return { name, at: cell => byCell.get(cell) ?? [] };
}
