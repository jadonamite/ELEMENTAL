// Screenshots of every built area, for checking each one against Sindr before it counts as done.
//
//   npm run shots                 (from the repo root or client/)
//
// Starts the client's dev server if nothing answers on 5173, opens each view offline by day and at dusk, and
// saves PNGs to screens/ at the repo root. Needs Playwright's Chromium once: npx playwright install chromium
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = process.env.SHOTS_URL ?? 'http://127.0.0.1:5173/';
/** SHOTS_ONLY=a,b keeps the views whose names start with any of a, b; SHOTS_OUT picks the folder; SHOTS_HOURS=day keeps one hour. */
const only = process.env.SHOTS_ONLY?.split(',').filter(Boolean) ?? [];
const outDir = process.env.SHOTS_OUT;

/** Where to stand, in each town's own metres, and which way to face (radians; 0 looks along +z). */
const VIEWS = [
  { town: 'sindr', name: 'sindr-cinder-row', view: '80,0,1.5708' },
  { town: 'sindr', name: 'sindr-market', view: '118,3,1.5708' },
  { town: 'sindr', name: 'sindr-east-gate-coach', arrive: 'coach' },
  { town: 'sindr', name: 'sindr-great-forge', view: '82,46,3.1416' },
  { town: 'chromara', name: 'chromara-coach-yard', view: '-84,0,1.5708' },
  { town: 'chromara', name: 'chromara-west-avenue', view: '-64,0,1.5708' },
  { town: 'chromara', name: 'chromara-edict-plaza', view: '-22,3,1.5708' },
  { town: 'chromara', name: 'chromara-treasury', view: '0,-24,3.1416' },
  { town: 'chromara', name: 'chromara-bank', view: '34,-24,3.1416' },
  { town: 'chromara', name: 'chromara-high-market', view: '30,0,1.5708' },
  { town: 'chromara', name: 'chromara-arena', view: '66,-28,2.0' },
  { town: 'chromara', name: 'chromara-south-avenue', view: '0,26,0' },
  { town: 'chromara', name: 'chromara-allborn-statue', view: '8,34,0' },
  { town: 'chromara', name: 'chromara-lantern-lane', view: '14,40,1.5708' },
  { town: 'chromara', name: 'chromara-road-gate', view: '0,96,0' },
  { town: 'chromara', name: 'chromara-road-gate-open', view: '0,104,0', extra: { bossRisen: '' } },
  { town: 'hollow', name: 'hollow-causeway', view: '0,-56,0', extra: { bossElement: 'IGNIS' } },
  { town: 'hollow', name: 'hollow-floor-ignis', view: '0,-30,0', extra: { bossElement: 'IGNIS' } },
  { town: 'hollow', name: 'hollow-floor-aques', view: '18,-18,-0.785', extra: { bossElement: 'AQUES' } },
  { town: 'hollow', name: 'hollow-floor-terra', view: '-20,14,2.3', extra: { bossElement: 'TERRA' } },
  { town: 'hollow', name: 'hollow-floor-aura', view: '22,10,-2.0', extra: { bossElement: 'AURA' } },
  { town: 'hollow', name: 'hollow-rim-to-city', view: '0,-20,3.1416', extra: { bossElement: 'IGNIS' } },
  { town: 'sindr', name: 'sindr-field-road-post', view: '200,-4,1.5708' },
  { town: 'ashfield', name: 'ashfield-plots-free', view: '0,-30,0' },
  { town: 'ashfield', name: 'ashfield-gate', view: '0,-62,0' },
  { town: 'ashfield', name: 'ashfield-surveyor', view: '0,-52,-1.5708' },
  { town: 'ashfield', name: 'ashfield-road-north', extra: { plots: 'sample' }, view: '0,-30,0' },
  { town: 'ashfield', name: 'ashfield-plots-west', extra: { plots: 'sample' }, view: '0,-2,-1.5708' },
  { town: 'ashfield', name: 'ashfield-plots-east', extra: { plots: 'sample' }, view: '0,18,1.5708' },
  { town: 'ashfield', name: 'ashfield-shrine-to-sindr', extra: { plots: 'sample' }, view: '0,60,3.1416' },
  { town: 'sindr', name: 'allborn-sindr-shrine', view: '-6,2,0' },
  { town: 'sindr', name: 'allborn-sindr-market', view: '146,2.2,0' },
  { town: 'sindr', name: 'allborn-sindr-masters-hall', view: '120,-110,0' },
  { town: 'chromara', name: 'allborn-chromara-arch', view: '-58.6,-6.6,-1.5708' },
  { town: 'chromara', name: 'allborn-chromara-treasury', view: '-9,-32,3.1416' },
  { town: 'chromara', name: 'allborn-chromara-arena', view: '82,-26,0' },
  { town: 'chromara', name: 'allborn-chromara-lantern-lane', view: '12,44,1.5708' },
  { town: 'sindr', name: 'sindr-shrine-kneel', view: '-4,-6,0' },
  { town: 'sindr', name: 'treasure-maps-window', view: '-4,-6,0', extra: { maps: 'sample', mapsOpen: '' } },
  { town: 'sindr', name: 'dig-square-back-hills', view: '437,-380,0' },
  // The other nations' home towns (step 8), each at its own anchors (hometowns.ts): arrival, master's post, square,
  // market, counting house, a back street, the east arch and its coach, and the road looking back in.
  ...Object.entries({
    keld: { arrival: '-74,0,1.5708', master: '-58,-6,-1.5708', square: '-4,0,3.1416', market: '28,7,1.5708', counting: '-4,-30,3.1416', back: '-23,2,1.5708', arch: '56,0,1.5708', coach: '70,0,1.5708', back_in: '78,0,-1.5708' },
    rauk: { arrival: '0,44,3.1416', master: '10,44,2.356', square: '0,12,3.1416', market: '-28,4,-1.5708', counting: '0,-36,3.1416', back: '-15,18,0', arch: '44,0,1.5708', coach: '60,0,1.5708', back_in: '68,0,-1.5708' },
    hjall: { arrival: '0,42,3.1416', master: '-10,42,-2.356', square: '0,12,3.1416', market: '32,-16,3.1416', counting: '-34,-28,3.1416', back: '20,20,0', arch: '44,0,1.5708', coach: '58,0,1.5708', back_in: '66,0,-1.5708' },
  }).flatMap(([town, v]) => [
    { town, name: `${town}-arrival`, view: v.arrival },
    { town, name: `${town}-master-post`, view: v.master },
    { town, name: `${town}-square`, view: v.square },
    { town, name: `${town}-market`, view: v.market },
    { town, name: `${town}-counting-house`, view: v.counting },
    { town, name: `${town}-back-street`, view: v.back },
    { town, name: `${town}-east-arch`, view: v.arch },
    { town, name: `${town}-coach-stop`, view: v.coach, arrive: 'coach' },
    { town, name: `${town}-looking-back`, view: v.back_in },
  ]),
  // Each town's own character: Keld's Grand Canal from its middle bridge, Hjall's High Town terraces from the lane below.
  { town: 'keld', name: 'keld-grand-canal', view: '0,21,1.5708' },
  { town: 'hjall', name: 'hjall-high-town', view: '-63,-16,3.1416' },
  // Matched views for comparing a town with Sindr: the same eye height and kind of place, a fixed camera (?cam=).
  ...[
    ['sindr', 'overview', '150,0,1.57', '70,32,48,150,0,-30'], ['sindr', 'street', '96,0,1.57', '92,2.2,2,150,1.6,0'],
    ['sindr', 'market', '120,0,1.57', '112,3,6,160,1,-2'], ['sindr', 'rise', '125,-60,3.14', '125,9,-40,125,6,-110'],
    ['keld', 'overview', '0,0,1.57', '-70,32,62,10,0,-6'], ['keld', 'street', '-66,0,1.57', '-70,2.2,1,0,1.6,0'],
    ['keld', 'market', '30,0,1.57', '22,3,2,60,1,8'], ['keld', 'canal', '0,0,1.57', '-26,5,21,40,0,21'],
    ['keld', 'square', '-4,-4,3.14', '-14,3.5,-5,-2,1,-22'], ['keld', 'stilts', '-30,30,0', '-40,4,30,-10,1,50'],
    ['rauk', 'overview', '0,0,0', '62,36,52,-4,4,-24'], ['rauk', 'street', '0,40,3.14', '0,2.2,44,0,1.6,0'],
    ['rauk', 'market', '-28,4,-1.57', '-24,3,4,-60,1,6'], ['rauk', 'forum', '0,10,3.14', '10,3,14,-2,8,-60'],
    ['rauk', 'cliff', '0,-20,3.14', '0,2,-8,0,22,-80'],
    ['hjall', 'overview', '0,0,0', '50,32,62,-6,4,-22'], ['hjall', 'street', '0,38,3.14', '0,2.2,40,0,1.8,0'],
    ['hjall', 'market', '32,-14,3.14', '28,3,-10,34,2,-40'], ['hjall', 'court', '0,10,3.14', '10,3,14,-6,6,-30'],
    ['hjall', 'high-town', '-50,-2,3.14', '-50,6,2,-50,6,-50'],
    ['keld', 'main-east', '10,0,1.57', '6,2.6,2,60,1.6,0'], ['rauk', 'main-west', '-14,0,-1.57', '-14,2.6,-2,-70,1.6,0'],
    ['rauk', 'main-east', '18,0,1.57', '16,2.6,-2,60,1.6,0'], ['hjall', 'main-west', '-14,0,-1.57', '-14,2.6,-2,-70,1.6,0'],
    ['hjall', 'main-east', '18,0,1.57', '16,2.6,-2,60,1.6,0'],
  ].map(([town, tag, view, cam]) => ({ town, name: `cmp-${town}-${tag}`, view, extra: { cam } })),
];
const HOURS = [{ tag: 'day', night: 0 }, { tag: 'dusk', night: 0.5 }, { tag: 'night', night: 1 }].filter((h) => !process.env.SHOTS_HOURS || process.env.SHOTS_HOURS.split(',').includes(h.tag));
const out = outDir ? join(root, outDir) : join(root, 'screens');

async function up() {
  try { return (await fetch(base)).ok; } catch { return false; }
}

async function main() {
  let playwright;
  try { playwright = await import('playwright'); } catch {
    console.error('Playwright is not installed. Run once: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }
  let server = null;
  if (!(await up())) {
    server = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'ignore', shell: process.platform === 'win32' });
    for (let i = 0; i < 120 && !(await up()); i++) await new Promise((r) => setTimeout(r, 1000));
    if (!(await up())) throw new Error(`The client did not start on ${base}`);
  }
  await mkdir(out, { recursive: true });
  // Full Chromium draws on the machine's GPU; a town frame in software (SHOTS_SOFTWARE=1, for machines without one) can take over 30 s.
  const browser = await playwright.chromium.launch(process.env.SHOTS_SOFTWARE
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
    : { channel: 'chromium', args: ['--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => console.warn('  page error:', e.message));
  try {
    for (const v of VIEWS.filter((x) => !only.length || only.some((o) => x.name.startsWith(o)))) for (const h of HOURS) {
      const q = new URLSearchParams({ offline: '', skipIntro: '', shots: '', night: String(h.night) });
      if (v.town !== 'sindr') q.set('zone', v.town);
      for (const [k, val] of Object.entries(v.extra ?? {})) q.set(k, val);
      if (v.view) q.set('view', v.view);
      if (v.arrive) q.set('arrive', v.arrive);
      await page.goto(`${base}?${q.toString().replace(/=(?=&|$)/g, '')}`);
      // The loader is built after the page's load event, so wait for it to appear before waiting for it to go.
      await page.waitForSelector('#elements-loader', { state: 'attached', timeout: 30000 }).catch(() => {});
      const loaded = await page.waitForSelector('#elements-loader', { state: 'detached', timeout: 300000 }).then(() => true, () => false);
      if (!loaded) console.warn('  still loading after 5 minutes:', v.name);
      await page.waitForTimeout(6000);
      const file = join(out, `${v.name}-${h.tag}.png`);
      await page.screenshot({ path: file });
      console.log('saved', file);
    }
  } finally {
    await browser.close();
    server?.kill();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
