import data from './chromara.json' with { type: 'json' };
import type { SindrAnchor } from '../ignis/sindr.js';

/** Chromara's anchors share Sindr's shape: a named spot, what it is, and where its people stand. */
export type ChromaraAnchor = SindrAnchor;

export const CHROMARA_MANIFEST = data;
export const CHROMARA_ANCHORS: ChromaraAnchor[] = data.anchors;
/** Where a traveller steps down from the coach, facing into the city. */
export const CHROMARA_SPAWN = data.spawn;
export const CHROMARA_BOUNDS = data.town.bounds;

export function chromaraAnchor(id: string): ChromaraAnchor {
  const a = CHROMARA_ANCHORS.find(x => x.id === id);
  if (!a) throw new Error(`Chromara has no anchor ${id}`);
  return a;
}
