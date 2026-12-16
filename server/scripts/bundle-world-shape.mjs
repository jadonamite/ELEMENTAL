// Bundles the world's shape (client/src/world/shape/server.ts) for the game server: the town files stay where the
// browser keeps them, and the server runs the same code. three is bundled in; Rapier stays the server's own install.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const server = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(server, '..');
const entry = resolve(root, 'client/src/world/shape/server.ts');
// The browser's own compile settings, so both run the same code.
const tsconfig = resolve(root, 'client/tsconfig.json');
const outputs = process.argv.includes('--dist') ? ['src/generated', 'dist/generated'] : ['src/generated'];

const result = await build({
  entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['@dimforge/rapier3d-compat'], tsconfig, write: false, metafile: true, legalComments: 'none',
  logLevel: 'warning',
});
const code = result.outputFiles[0].contents;
for (const out of outputs) {
  mkdirSync(resolve(server, out), { recursive: true });
  writeFileSync(resolve(server, out, 'world-shape.js'), code);
}
// The game loop's part: the shape stream alone (Rapier stays external), small enough to load without holding it up.
const stream = await build({
  entryPoints: [resolve(root, 'client/src/world/shape/stream.ts')], bundle: true, platform: 'node', format: 'esm',
  target: 'node22', external: ['@dimforge/rapier3d-compat'], tsconfig, write: false, legalComments: 'none', logLevel: 'warning',
});
for (const out of outputs) writeFileSync(resolve(server, out, 'world-stream.js'), stream.outputFiles[0].contents);
// The builder thread (src/net/world-shape-worker.ts) as one plain file next to the shape, so it starts without
// any TypeScript loader; it carries its own copy of the shape code and never touches Rapier.
const worker = await build({
  entryPoints: [resolve(server, 'src/net/world-shape-worker.ts')], bundle: true, platform: 'node', format: 'esm',
  target: 'node22', external: ['@dimforge/rapier3d-compat'], write: false, legalComments: 'none', logLevel: 'warning',
});
for (const out of outputs) writeFileSync(resolve(server, out, 'world-shape-worker.js'), worker.outputFiles[0].contents);
// The walk map's tile builder thread (src/net/nav-tiles-worker.ts), with its own copy of the shape code. Rapier and
// Recast stay the server's own installs.
const nav = await build({
  entryPoints: [resolve(server, 'src/net/nav-tiles-worker.ts')], bundle: true, platform: 'node', format: 'esm',
  target: 'node22', external: ['@dimforge/rapier3d-compat', 'recast-navigation', 'recast-navigation/*'], tsconfig,
  write: false, legalComments: 'none', logLevel: 'warning',
});
for (const out of outputs) writeFileSync(resolve(server, out, 'nav-tiles-worker.js'), nav.outputFiles[0].contents);
// Every source file the bundle read, so the deploy watch list can be checked against it.
const inputs = [...Object.keys(result.metafile.inputs).map(p => relative(root, resolve(process.cwd(), p))), 'client/tsconfig.json', 'tsconfig.base.json'].sort();
writeFileSync(resolve(server, 'src/generated/world-shape.inputs.json'), JSON.stringify(inputs, null, 1) + '\n');
console.log(`world-shape: ${inputs.length} files, ${(code.length / 1024).toFixed(0)} KB -> ${outputs.join(', ')}`);
