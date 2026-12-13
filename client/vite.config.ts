import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

/**
 * The site's own address, for the share card, the canonical link and the sitemap: SITE_URL when set, else the
 * production address Vercel gives its builds. With neither (a local build), the card's links stay relative and no
 * sitemap is written, so nothing ever points at a guessed address.
 */
function siteUrl(): string {
  const set = process.env.SITE_URL ?? process.env.VITE_SITE_URL;
  if (set) return set.replace(/\/+$/, '');
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel.replace(/\/+$/, '')}` : '';
}

/** Public-site basics: fills the site's address into the page's head, and writes robots.txt and sitemap.xml. */
function siteBasics(): Plugin {
  const site = siteUrl();
  return {
    name: 'site-basics',
    transformIndexHtml(html) {
      if (site) return html.replaceAll('%SITE_URL%', site);
      // No address known: drop the lines that need one absolute, and keep the images relative.
      return html
        .replace(/\s*<link rel="canonical"[^>]*%SITE_URL%[^>]*>/g, '')
        .replace(/\s*<meta property="og:url"[^>]*%SITE_URL%[^>]*>/g, '')
        .replaceAll('%SITE_URL%', '');
    },
    generateBundle() {
      // The game and its legal pages are for everyone; the test pages are not.
      const robots = ['User-agent: *', 'Allow: /', ...['kit', 'people', 'hound', 'loader', 'drawing', 'raid'].map((p) => `Disallow: /${p}.html`)];
      if (site) robots.push('', `Sitemap: ${site}/sitemap.xml`);
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots.join('\n') + '\n' });
      if (!site) return;
      const pages = ['/', '/legal/terms.html', '/legal/privacy.html', '/legal/cookies.html'];
      const urls = pages.map((p) => `  <url><loc>${site}${p}</loc></url>`).join('\n');
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n` });
    },
  };
}

// Two pages: the game, and a standalone login test that uses React for Privy.
export default defineConfig({
  envDir: '..',
  // near-api-js depends on packages that expect Node's process, Buffer and util.
  plugins: [siteBasics(), react(), nodePolyfills({ include: ['process', 'buffer', 'util'], globals: { process: true, Buffer: true } })],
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
