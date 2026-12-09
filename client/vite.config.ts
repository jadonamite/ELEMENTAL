import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// Two pages: the game, and a standalone login test that uses React for Privy.
export default defineConfig({
  envDir: '..',
  // near-api-js depends on packages that expect Node's process, Buffer and util.
  plugins: [react(), nodePolyfills({ include: ['process', 'buffer', 'util'], globals: { process: true, Buffer: true } })],
  // The encryption library loads its WASM and worker itself; prebundling breaks those paths.
  optimizeDeps: { exclude: ['@zama-fhe/sdk', '@fhevm/sdk'] },
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      // Privy imports optional Solana packages this game doesn't install.
      shimMissingExports: true,
      input: {
        game: resolve(import.meta.dirname, 'index.html'),
        kit: resolve(import.meta.dirname, 'kit.html'),
        people: resolve(import.meta.dirname, 'people.html'),
        hound: resolve(import.meta.dirname, 'hound.html'),
        loader: resolve(import.meta.dirname, 'loader.html'),
        drawing: resolve(import.meta.dirname, 'drawing.html'),
      },
    },
  },
});
