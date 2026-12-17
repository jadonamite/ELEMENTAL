import { SAFETY_FLOOR } from '../town-physics.js';
import { noSolids, splitByCell, type Frame, type Solids } from './solids.js';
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

/** A last floor under the whole scene, below the deepest built ground, so nothing falls forever. */
export function safetyFloor(): Solids {
  const solids = noSolids();
  solids.boxes.push({ x: 0, y: SAFETY_FLOOR - 0.05, z: 0, hx: 2000, hy: 0.05, hz: 2000, q: { x: 0, y: 0, z: 0, w: 1 } });
  return solids;
}
