/**
 * Writes src/world/atlas/isle-places.ts: the wild isles' sites (worked out in atlas/isle-sites.ts, which takes a few
 * seconds) as a plain list, so the map and the place names never have to work them out. Run after changing the isles,
 * the roads or the sites: `npx tsx scripts/isle-places.ts`. A test checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { isleSites } from '../src/world/atlas/isle-sites.js';
import { WILD_ISLES } from '../src/world/atlas/world.js';

const NAMES = { camp: "Deserters' Camp", watch: 'The Burnt Watch', wreck: 'The Wreck' } as const;
const rows = isleSites().map(s => {
  const isle = WILD_ISLES.find(i => i.id === s.isle)!;
  return `  { id: '${s.id}', name: "${NAMES[s.kind]}, ${isle.name}", kind: '${s.kind}', x: ${Math.round(s.x)}, z: ${Math.round(s.z)} },`;
});
writeFileSync(new URL('../src/world/atlas/isle-places.ts', import.meta.url), `/** The wild isles' sites by name, written by scripts/isle-places.ts from atlas/isle-sites.ts; do not edit by hand. */
export interface IslePlace { id: string; name: string; kind: 'camp' | 'watch' | 'wreck'; x: number; z: number }

export const ISLE_PLACES: readonly IslePlace[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} isle sites written`);
