// PWA manifest, icons, social preview, self-hosted fonts, service worker
// precache completeness/versioning, and update/install lifecycle (Phase 10).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from '../src/version.js';
import { FARMER_TOOLS_SHEET } from '../src/art/farmer-tools.js';
import { createPwa, isIosSafari, isStandalone } from '../src/pwa.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(resolve(ROOT, dir)).sort()) {
    const rel = join(dir, name);
    if (statSync(resolve(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

function pngSize(relPath) {
  const buf = readFileSync(resolve(ROOT, relPath));
  assert.equal(buf.toString('hex', 0, 8), '89504e470d0a1a0a', `${relPath} has PNG signature`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- PWA manifest, icons, fonts & service worker (Phase 10) --------');

const pkg = JSON.parse(read('package.json'));
const themeCss = read('styles/theme.css');
const atThemeMatch = /@theme\s*\{([\s\S]*?)\}/.exec(themeCss);
const theme = Object.fromEntries(
  [...(atThemeMatch?.[1] || '').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{6,8})/g)]
    .map((m) => [m[1], m[2].toLowerCase()])
);

// 1. Web app manifest.
const manifest = JSON.parse(read('manifest.webmanifest'));
eq(manifest.name, 'Pixel Farmer', 'manifest name');
eq(manifest.short_name, 'Pixel Farmer', 'manifest short_name');
eq(manifest.display, 'standalone', 'manifest display is standalone');
eq(manifest.orientation, 'any', 'manifest orientation is any');
eq(manifest.start_url, './', 'manifest start_url is relative root');
eq(manifest.scope, './', 'manifest scope is relative root');
ok(manifest.description && manifest.description.length >= 20, 'manifest includes description');
eq(manifest.theme_color.toLowerCase(), theme['--color-wood-dark'], 'manifest theme_color matches --color-wood-dark');
eq(manifest.background_color.toLowerCase(), theme['--color-wood-1'], 'manifest background_color matches --color-wood-1');
ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'manifest defines at least 3 icons');

const hasIcon = (sizes, purpose) => manifest.icons.some(
  (i) => i.sizes === sizes && String(i.purpose || 'any').split(/\s+/).includes(purpose)
);
ok(hasIcon('192x192', 'any'), 'manifest includes 192x192 icon');
ok(hasIcon('512x512', 'any'), 'manifest includes 512x512 icon');
ok(hasIcon('512x512', 'maskable'), 'manifest includes maskable 512x512 icon');

for (const icon of manifest.icons) {
  const rel = icon.src.replace(/^\.\//, '');
  ok(existsSync(resolve(ROOT, rel)), `manifest icon exists: ${rel}`);
  const [ew, eh] = icon.sizes.split('x').map(Number);
  const dim = pngSize(rel);
  eq([dim.width, dim.height], [ew, eh], `${rel} dimensions match ${icon.sizes}`);
}

// 2. Favicon, apple-touch-icon, and Open Graph preview image.
const expectedAssets = [
  ['assets/icons/favicon-32.png', 32, 32],
  ['assets/icons/apple-touch-icon.png', 180, 180],
  ['assets/icons/icon-192.png', 192, 192],
  ['assets/icons/icon-512.png', 512, 512],
  ['assets/icons/icon-maskable-512.png', 512, 512],
  ['assets/icons/og-preview.png', 1200, 630]
];
for (const [rel, w, h] of expectedAssets) {
  ok(existsSync(resolve(ROOT, rel)), `${rel} exists`);
  const dim = pngSize(rel);
  eq([dim.width, dim.height], [w, h], `${rel} is ${w}x${h}`);
}

// 3. index.html PWA & social meta tags.
const html = read('index.html');
ok(html.includes('<link rel="manifest" href="./manifest.webmanifest"'), 'index.html links manifest');
ok(html.includes('<link rel="apple-touch-icon" sizes="180x180" href="./assets/icons/apple-touch-icon.png"'), 'index.html links apple-touch-icon');
ok(html.includes('<link rel="icon" type="image/png" sizes="32x32" href="./assets/icons/favicon-32.png"'), 'index.html links favicon');
const metaTheme = /<meta\s+name="theme-color"\s+content="(#[0-9a-fA-F]{6})"/.exec(html);
ok(!!metaTheme, 'index.html includes theme-color meta tag');
eq(metaTheme[1].toLowerCase(), manifest.theme_color.toLowerCase(), 'index.html theme-color matches manifest');
ok(html.includes('name="apple-mobile-web-app-capable"'), 'index.html includes apple-mobile-web-app-capable');
ok(html.includes('property="og:title" content="Pixel Farmer"'), 'index.html includes og:title');
ok(html.includes('property="og:description"'), 'index.html includes og:description');
ok(html.includes('property="og:image" content="./assets/icons/og-preview.png"'), 'index.html includes og:image');
ok(html.includes('name="twitter:card" content="summary_large_image"'), 'index.html includes twitter:card');
ok(html.includes('id="update-banner"') && html.includes('Update ready - reload'), 'index.html includes update-ready prompt');
ok(html.includes('data-pwa-install') && html.includes('data-ios-install-hint'), 'index.html includes install button & iOS hint hooks');

// 4. Local Pixelify Sans fonts & zero Google Fonts links.
const fontFaces = [...themeCss.matchAll(/@font-face\s*\{([\s\S]*?)\}/g)].map((m) => m[1]);
const pixelFaces = fontFaces.filter((b) => b.includes('"Pixelify Sans"'));
ok(pixelFaces.length >= 4, `theme.css declares ${pixelFaces.length} Pixelify Sans @font-face rules`);
for (const block of pixelFaces) {
  ok(block.includes('font-display: swap'), 'every Pixelify Sans @font-face sets font-display: swap');
  for (const u of block.matchAll(/url\("\.\.\/([^"]+)"\)/g)) {
    ok(existsSync(resolve(ROOT, u[1])), `font asset exists: ${u[1]}`);
  }
}
ok(existsSync(resolve(ROOT, 'assets/fonts/OFL-LICENSE.txt')), 'OFL-LICENSE.txt is bundled with local fonts');
for (const file of ['index.html', ...walk('styles'), ...walk('src')]) {
  const txt = read(file);
  ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(txt), `${file} does not reference Google Fonts`);
}

// 5. Static server MIME type for webmanifest.
const serverJs = read('server.js');
ok(serverJs.includes("'.webmanifest'") && serverJs.includes('application/manifest+json'), 'server.js serves .webmanifest with correct MIME type');

// 6. Service worker version, precache completeness, and safe update semantics.
const sw = read('sw.js');
const verMatch = /const\s+CACHE_VERSION\s*=\s*'([^']+)'/.exec(sw);
ok(!!verMatch, 'sw.js declares CACHE_VERSION');
eq(verMatch[1], pkg.version, 'sw.js CACHE_VERSION matches package.json version');
eq(verMatch[1], APP_VERSION, 'sw.js CACHE_VERSION matches src/version.js APP_VERSION');

const listMatch = /const\s+PRECACHE_URLS\s*=\s*\[([\s\S]*?)\];/.exec(sw);
ok(!!listMatch, 'sw.js declares PRECACHE_URLS');
const precache = [...listMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
eq(new Set(precache).size, precache.length, 'PRECACHE_URLS has no duplicate entries');
// A sprite may carry a ?v= revision; the file behind it has none.
const fileOf = (entry) => entry.split('?')[0];
for (const entry of precache) {
  if (entry === './') continue;
  const rel = fileOf(entry).replace(/^\.\//, '');
  ok(existsSync(resolve(ROOT, rel)), `precached file exists: ${rel}`);
}

const requiredRuntime = [
  './',
  './index.html',
  './manifest.webmanifest',
  ...walk('styles').map((f) => `./${f}`),
  ...walk('data').map((f) => `./${f}`),
  ...walk('src').filter((f) => f.endsWith('.js')).map((f) => `./${f}`),
  ...walk('assets/sprites').map((f) => `./${f}`),
  ...walk('assets/fonts').filter((f) => /\.(woff2?|ttf)$/.test(f)).map((f) => `./${f}`),
  ...walk('assets/icons').filter((f) => f.endsWith('.png') && !f.endsWith('og-preview.png')).map((f) => `./${f}`)
];
const precacheSet = new Set(precache.map(fileOf));
eq(new Set(requiredRuntime).size, requiredRuntime.length, 'runtime asset audit list has no duplicates');
eq(precache.length, requiredRuntime.length, 'precache contains every required runtime asset and no docs, tests, samples or build output');
for (const req of requiredRuntime) {
  ok(precacheSet.has(req), `sw.js precaches ${req}`);
}
ok(precache.includes(FARMER_TOOLS_SHEET.src),
  `sw.js precaches the tools sheet under the URL the game loads (${FARMER_TOOLS_SHEET.src})`);
ok(FARMER_TOOLS_SHEET.src.includes('?v='), 'the tools sheet URL carries a revision (farmer* sprites are cached 30 days)');
const precacheBytes = precache.filter((entry) => entry !== './')
  .reduce((total, entry) => total + statSync(resolve(ROOT, fileOf(entry).replace(/^\.\//, ''))).size, 0);
ok(precacheBytes < 2 * 1024 * 1024, `offline precache stays under 2 MiB uncompressed (${precacheBytes} bytes)`);

const installBlock = (/addEventListener\('install'[\s\S]*?\n\}\);/.exec(sw)?.[0] || '')
  .replace(/\/\/[^\n]*/g, '')
  .replace(/\/\*[\s\S]*?\*\//g, '');
ok(!installBlock.includes('skipWaiting'), 'sw.js does NOT auto-skipWaiting during install');
ok(installBlock.includes("new Request(url, { cache: 'reload' })"),
  'precache installation bypasses stale browser HTTP cache for stable asset URLs');
ok(sw.includes("SKIP_WAITING") && sw.includes('self.skipWaiting()'), 'sw.js calls skipWaiting on SKIP_WAITING message');
ok(sw.includes('caches.keys()') && sw.includes('caches.delete('), 'sw.js prunes older versioned caches on activate');
ok(sw.includes("request.method !== 'GET'") && sw.includes('url.origin !== self.location.origin'), 'sw.js only intercepts same-origin GET');
ok(sw.includes("endsWith('/sw.js')"), 'sw.js does not cache itself');
ok(sw.includes("request.mode === 'navigate'"), 'sw.js handles offline navigation fallback');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(sw), 'sw.js contains no literal hex colors');

// 7. src/pwa.js lifecycle unit tests.
{
  const makeEmitter = () => {
    const map = new Map();
    return {
      addEventListener: (t, fn) => { if (!map.has(t)) map.set(t, []); map.get(t).push(fn); },
      removeEventListener: (t, fn) => { map.set(t, (map.get(t) || []).filter((f) => f !== fn)); },
      emit: (t, e) => { for (const fn of [...(map.get(t) || [])]) fn(e); }
    };
  };
  const makeEl = (hidden = true) => {
    const classes = new Set(hidden ? ['hidden'] : []);
    return {
      classList: {
        toggle: (c, force) => (force === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : (force ? classes.add(c) : classes.delete(c))),
        contains: (c) => classes.has(c)
      }
    };
  };
  const makeStorage = () => {
    const m = new Map();
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k)
    };
  };

  eq(isStandalone({ matchMedia: () => ({ matches: true }) }, {}), true, 'isStandalone detects display-mode: standalone');
  eq(isStandalone({ matchMedia: () => ({ matches: false }) }, { standalone: true }), true, 'isStandalone detects iOS navigator.standalone');
  eq(isStandalone({ matchMedia: () => ({ matches: false }) }, {}), false, 'isStandalone false in browser tab');

  eq(isIosSafari({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }), true, 'isIosSafari detects iPhone Safari');
  eq(isIosSafari({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/17.0 Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }), true, 'isIosSafari detects iPadOS desktop-UA Safari');
  eq(isIosSafari({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) CriOS/120.0 Mobile/15E148 Safari/604.1' }), false, 'isIosSafari excludes Chrome on iOS');
  eq(isIosSafari({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36' }), false, 'isIosSafari excludes Android Chrome');

  let reloaded = 0;
  let saved = 0;
  let updateChecks = 0;
  let registeredOptions = null;
  const updateIntervals = [];
  const events = [];
  const toasts = [];
  const installBtn = makeEl(true);
  const iosHint = makeEl(true);
  const updateBanner = makeEl(true);
  const storage = makeStorage();

  const win = {
    ...makeEmitter(),
    location: { protocol: 'https:', reload: () => { reloaded++; events.push('reload'); } },
    matchMedia: () => ({ matches: false }),
    setInterval: (callback, ms) => {
      const timer = { callback, ms, cleared: false };
      updateIntervals.push(timer);
      return timer;
    },
    clearInterval: (timer) => { timer.cleared = true; }
  };
  const doc = {
    ...makeEmitter(),
    hidden: false,
    querySelectorAll: (sel) => (sel === '[data-pwa-install]' ? [installBtn] : sel === '[data-ios-install-hint]' ? [iosHint] : []),
    getElementById: (id) => (id === 'update-banner' ? updateBanner : null)
  };
  const reg = { ...makeEmitter(), installing: null, waiting: null, update: async () => { updateChecks++; } };
  const swContainer = {
    ...makeEmitter(),
    controller: { state: 'activated' },
    register: async (url, opts) => {
      registeredOptions = opts;
      events.push(`register:${url}:${opts.scope}`);
      return reg;
    }
  };
  const nav = { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36', serviceWorker: swContainer };

  const pwa = createPwa({
    onBeforeReload: () => { saved++; events.push('save'); },
    onToast: (t) => toasts.push(t),
    win, nav, doc, storage
  });

  eq(pwa.canInstall(), false, 'install hidden before beforeinstallprompt');
  eq(installBtn.classList.contains('hidden'), true, 'install button DOM starts hidden');

  // Simulate beforeinstallprompt.
  let prevented = false;
  let prompted = false;
  win.emit('beforeinstallprompt', {
    preventDefault: () => { prevented = true; },
    prompt: async () => { prompted = true; },
    userChoice: Promise.resolve({ outcome: 'accepted' })
  });
  eq(prevented, true, 'beforeinstallprompt default prevented');
  eq(pwa.canInstall(), true, 'canInstall true after beforeinstallprompt');
  eq(installBtn.classList.contains('hidden'), false, 'install button revealed');

  const res = await pwa.promptInstall();
  eq(prompted, true, 'promptInstall invokes deferred prompt');
  eq(res.outcome, 'accepted', 'promptInstall reports accepted outcome');
  win.emit('appinstalled', {});
  eq(pwa.isInstalled(), true, 'appinstalled marks installed');
  eq(toasts.at(-1), 'Pixel Farmer installed.', 'appinstalled displays confirmation toast');
  eq(installBtn.classList.contains('hidden'), true, 'install button hides after install');

  // Simulate SW registration & safe update flow.
  await pwa.registerServiceWorker();
  eq(events.includes('register:./sw.js:./'), true, 'registers ./sw.js with scope ./');
  eq(registeredOptions?.updateViaCache, 'none', 'checks SW script imports without reusing the HTTP cache');
  eq(updateIntervals.length, 1, 'keeps a periodic update check while the page stays visible');
  eq(updateIntervals[0].ms, 30 * 60 * 1000, 'periodic update checks run every 30 minutes');
  updateIntervals[0].callback();
  eq(updateChecks, 1, 'periodic check asks the active registration for updates');
  doc.hidden = true;
  doc.emit('visibilitychange', {});
  eq(updateIntervals[0].cleared, true, 'stops periodic update checks while hidden');
  doc.hidden = false;
  doc.emit('visibilitychange', {});
  eq(updateIntervals.length, 2, 'restarts periodic update checks when visible again');
  // Unsolicited controllerchange before user asks to reload must NOT reload.
  swContainer.emit('controllerchange', {});
  eq(reloaded, 0, 'controllerchange without user reload request does not reload');

  const worker = {
    ...makeEmitter(),
    state: 'installing',
    postMessage: (msg) => { events.push(`post:${msg.type}`); }
  };
  reg.installing = worker;
  reg.emit('updatefound', {});
  worker.state = 'installed';
  reg.waiting = worker;
  worker.emit('statechange', {});
  eq(pwa.hasUpdate(), true, 'hasUpdate true once new SW installs with active controller');
  eq(updateBanner.classList.contains('hidden'), false, 'update banner visible');

  pwa.dismissUpdate();
  eq(updateBanner.classList.contains('hidden'), true, 'dismissUpdate hides banner');

  // Apply update: must save BEFORE posting SKIP_WAITING, then reload once on controllerchange.
  pwa.applyUpdate();
  const saveIdx = events.indexOf('save');
  const skipIdx = events.indexOf('post:SKIP_WAITING');
  ok(saveIdx >= 0 && skipIdx > saveIdx, 'applyUpdate saves progress before posting SKIP_WAITING');
  swContainer.emit('controllerchange', {});
  swContainer.emit('controllerchange', {});
  eq(reloaded, 1, 'controllerchange triggers exactly one reload');
  ok(saved >= 1, 'save hook ran before reload');
  pwa.destroy();
  eq(updateIntervals[1].cleared, true, 'destroy clears the active periodic update timer');

  // iOS Safari tip shows and persists dismissal.
  const iosNav = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Mobile Safari/604.1' };
  const iosPwa1 = createPwa({ win, nav: iosNav, doc, storage });
  eq(iosPwa1.shouldShowIosHint(), true, 'iOS Safari shows install tip');
  eq(iosHint.classList.contains('hidden'), false, 'iOS tip DOM visible');
  iosPwa1.dismissIosHint();
  eq(iosPwa1.shouldShowIosHint(), false, 'iOS tip hidden after dismiss');
  iosPwa1.destroy();

  const iosPwa2 = createPwa({ win, nav: iosNav, doc, storage });
  eq(iosPwa2.shouldShowIosHint(), false, 'iOS tip stays dismissed across sessions');
  iosPwa2.destroy();
}

console.log(`PWA & OFFLINE: ${checks} ASSERTIONS PASSED\n`);
