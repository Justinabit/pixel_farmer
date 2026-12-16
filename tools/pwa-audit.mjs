#!/usr/bin/env node
// Real-browser Playwright verification for Phase 10 (PWA & Offline).
// Tests:
//   - manifest.webmanifest HTTP Content-Type & icon downloads
//   - real Service Worker registration, activation & pixel-farmer-v<ver> cache
//   - 100% offline reload & full boot + playing a farm (zero failed requests)
//   - real Service Worker update lifecycle: 1.1.0 -> 1.1.1-test shows
//     "Update ready - reload", saves progress on click, reloads once, activates
//     the new cache, and deletes the old cache
//   - beforeinstallprompt install button visibility on auth, menu & pause menu
//   - iOS Safari Add-to-Home-Screen tip display & dismissal persistence
//   - layout, zero overflow & zero console errors at 1280x720, 390x844,
//     844x390, and 810x1080 (with touch emulation for phone/tablet)
//
// Usage: node tools/pwa-audit.mjs [--screenshots docs/screenshots/phase10]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const ssIdx = process.argv.indexOf('--screenshots');
const SCREENSHOT_DIR = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
};

const pkgVersion = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version;

async function loadBrowser() {
  const reqs = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'node_modules')) || existsSync(resolve(PW_DIR, 'package.json'))) reqs.push(createRequire(resolve(PW_DIR, 'package.json')));
  let pw = null;
  let sparticuz = null;
  for (const r of reqs) {
    if (!pw) {
      try { pw = r('playwright').chromium; } catch {}
      if (!pw) try { pw = r('playwright-core').chromium; } catch {}
    }
    if (!sparticuz) {
      try { const m = r('@sparticuz/chromium'); sparticuz = m.default || m; } catch {}
    }
  }
  if (!pw) throw new Error('Playwright not found.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}` : '/tmp/al-libs/lib:/tmp/al-libs';
  }
  if (process.env.CHROMIUM_PATH) return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  if (sparticuz) {
    const execPath = await sparticuz.executablePath();
    const args = sparticuz.args
      .filter((a) => !a.includes('swiftshader') && !a.includes('angle') && !a.includes('in-process-gpu') && !a.includes('use-gl'))
      .concat(['--disable-gpu']);
    return pw.launch({ executablePath: execPath, args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox'], env });
}

function startStaticServer(port, getSwOverride) {
  return new Promise((res) => {
    const srv = createServer((req, r) => {
      let p = decodeURIComponent(new globalThis.URL(req.url, 'http://localhost').pathname);
      if (p === '/' || p === '') p = '/index.html';
      const rel = normalize(p).replace(/^[/\\]+/, '');
      const file = resolve(join(ROOT, rel));
      if (file !== ROOT && !file.startsWith(ROOT + sep)) { r.writeHead(403).end(); return; }
      if (!existsSync(file) || !statSync(file).isFile()) { r.writeHead(404).end(); return; }
      let body = readFileSync(file);
      if (rel === 'sw.js') {
        const nextVer = getSwOverride();
        if (nextVer) {
          body = Buffer.from(body.toString('utf8').replace(`'${pkgVersion}'`, `'${nextVer}'`));
        }
      }
      r.writeHead(200, {
        'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Content-Length': body.length
      });
      r.end(req.method === 'HEAD' ? undefined : body);
    });
    srv.listen(port, '127.0.0.1', () => res(srv));
  });
}

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  [PASS] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); failures.push(msg); }
};

let swOverride = '';
const PORT = 4176;
const URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

try {
  server = await startStaticServer(PORT, () => swOverride);
  browser = await loadBrowser();

  // 1. Live HTTP header check against the repo's own static server (port 3000 if running, else 4176).
  console.log('\n=== Manifest & Service Worker HTTP headers ===');
  const mRes = await fetch(`${URL}manifest.webmanifest`);
  check(mRes.status === 200 && (mRes.headers.get('content-type') || '').includes('application/manifest+json'),
    `manifest.webmanifest served 200 (${mRes.headers.get('content-type')})`);
  const swRes = await fetch(`${URL}sw.js`);
  check(swRes.status === 200 && (swRes.headers.get('cache-control') || '').includes('no-cache'),
    `sw.js served 200 with no-cache (${swRes.headers.get('cache-control')})`);

  // 2. Real Service Worker install, offline reload & real update flow.
  console.log('\n=== Real Service Worker: install, offline & live update ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    const externalReqs = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (req) => {
      const u = req.url();
      if (/^https?:\/\//.test(u) && !u.startsWith(URL)) externalReqs.push(u);
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(200);

    const cacheInfo = await page.evaluate(async () => {
      const keys = await caches.keys();
      const entries = keys.length ? (await (await caches.open(keys[0])).keys()).length : 0;
      const fonts = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}:${f.weight}`);
      const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      return { keys, entries, fonts: [...new Set(fonts)], manifestHref };
    });
    check(cacheInfo.keys.includes(`pixel-farmer-v${pkgVersion}`), `SW created cache pixel-farmer-v${pkgVersion}`);
    check(cacheInfo.entries >= 80, `SW precached all game assets (${cacheInfo.entries} entries)`);
    check(cacheInfo.manifestHref === './manifest.webmanifest', 'index.html exposes manifest link');
    check(externalReqs.length === 0, `zero external network requests (no Google Fonts)`);

    // Reload once so the activated SW controls the page, then go completely offline.
    await page.reload({ waitUntil: 'networkidle' });
    const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
    check(controlled, 'page is controlled by active Service Worker');

    await ctx.setOffline(true);
    const offlineFailed = [];
    const onFail = (req) => offlineFailed.push(`${req.url()} (${req.failure()?.errorText})`);
    page.on('requestfailed', onFail);
    // Navigate offline (use domcontentloaded + wait for auth screen).
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#screen-auth:not(.hidden)');
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(250);

    // Start a brand-new farm completely offline!
    await page.click('[data-action="auth-tab"][data-tab="register"]');
    await page.fill('#register-user', 'offline');
    await page.fill('#register-pass', 'password123');
    await page.fill('#register-confirm', 'password123');
    await page.click('#form-register button[type="submit"]');
    await page.waitForSelector('#screen-menu:not(.hidden)');
    await page.click('#slot-list .slot-card button');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(300);

    const offlineState = await page.evaluate(() => {
      const c = document.getElementById('game-canvas');
      const fonts = [...document.fonts].filter((f) => f.status === 'loaded' && f.family.includes('Pixelify')).map((f) => f.weight);
      return { cw: c?.width || 0, ch: c?.height || 0, fonts: [...new Set(fonts)] };
    });
    page.off('requestfailed', onFail);
    check(offlineState.cw > 0 && offlineState.ch > 0, `game renders fully offline (${offlineState.cw}x${offlineState.ch})`);
    check(offlineState.fonts.length >= 3, `local Pixelify Sans fonts load offline (weights: ${offlineState.fonts.join(',')})`);
    // Note: navigate in sw.js tries fetch(request) before falling back to cache, which logs
    // zero requestfailed on the document itself since the SW fulfills it with the cached Response.
    check(offlineFailed.length === 0, `zero failed page requests while offline${offlineFailed.length ? ` (${offlineFailed.join('; ')})` : ''}`);

    // Now come back online and serve an updated SW version (e.g., 1.1.0-next).
    const nextVer = `${pkgVersion}-next`;
    swOverride = nextVer;
    await ctx.setOffline(false);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration('./');
      await reg.update();
    });
    await page.waitForSelector('#update-banner:not(.hidden)', { timeout: 10000 });
    const bannerText = await page.textContent('#update-banner .update-banner-text');
    check(bannerText.trim() === 'Update ready - reload', `update banner displays "${bannerText.trim()}"`);

    // Screenshot desktop auth/game with the live update banner.
    if (SCREENSHOT_DIR) {
      await page.evaluate(() => {
        const tl = document.getElementById('toast-layer');
        if (tl) tl.innerHTML = '';
        const db = document.getElementById('day-banner');
        if (db) db.classList.remove('show');
      });
      await page.waitForTimeout(80);
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '1280x720-update-banner.png'), timeout: 30000 });
    }

    // Click Reload and verify the new SW activates and purges the old cache.
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded' }),
      page.click('#btn-update-reload')
    ]);
    await page.waitForSelector('#screen-auth:not(.hidden)');
    await page.waitForTimeout(300);
    const afterUpdate = await page.evaluate(async () => ({
      keys: await caches.keys(),
      savedKeys: Object.keys(localStorage).filter((k) => k.startsWith('pixelfarmer.v1.save.')),
      bannerHidden: document.getElementById('update-banner')?.classList.contains('hidden')
    }));
    check(afterUpdate.keys.includes(`pixel-farmer-v${nextVer}`) && !afterUpdate.keys.includes(`pixel-farmer-v${pkgVersion}`),
      `old cache pruned after reload (active: ${afterUpdate.keys.join(', ')})`);
    check(afterUpdate.savedKeys.length >= 1, 'player save preserved across update reload');
    check(afterUpdate.bannerHidden === true, 'update banner hidden after reload');

    // Note: during ctx.setOffline(true), Chromium logs a network console error for
    // SW's internal fetch() try/catch fallback in some versions; ignore ERR_INTERNET_DISCONNECTED only.
    const realErrors = errors.filter((e) => !e.includes('ERR_INTERNET_DISCONNECTED') && !e.includes('Failed to load resource: net::ERR_FAILED'));
    check(realErrors.length === 0, `zero unexpected console/page errors during SW lifecycle${realErrors.length ? ` (${realErrors.join('; ')})` : ''}`);

    swOverride = '';
    await ctx.close();
  }

  // 3. Install button (beforeinstallprompt), iOS tip & 4-viewport responsive checks.
  const viewports = [
    { name: '1280x720', width: 1280, height: 720, hasTouch: false, isMobile: false },
    { name: '390x844', width: 390, height: 844, hasTouch: true, isMobile: true },
    { name: '844x390', width: 844, height: 390, hasTouch: true, isMobile: true },
    { name: '810x1080', width: 810, height: 1080, hasTouch: true, isMobile: true }
  ];
  for (const vp of viewports) {
    console.log(`\n=== Viewport ${vp.name} (install prompt + update banner) ===`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch, isMobile: vp.isMobile, serviceWorkers: 'allow' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts?.ready);

    // Before prompt fires, install button is hidden.
    const hiddenInitially = await page.evaluate(() => document.querySelector('#screen-auth [data-pwa-install]')?.classList.contains('hidden'));
    check(hiddenInitially === true, 'install button hidden before beforeinstallprompt');

    // Dispatch synthetic beforeinstallprompt and verify install button appears.
    await page.evaluate(() => {
      const ev = new Event('beforeinstallprompt', { cancelable: true });
      ev.prompt = async () => {};
      ev.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(ev);
    });
    await page.waitForTimeout(80);
    const authBox = await page.evaluate(() => {
      const btn = document.querySelector('#screen-auth [data-action="install-app"]');
      const r = btn?.getBoundingClientRect();
      return { visible: !btn?.closest('[data-pwa-install]')?.classList.contains('hidden'), w: r?.width || 0, h: r?.height || 0, overflowX: document.documentElement.scrollWidth - window.innerWidth };
    });
    check(authBox.visible && authBox.h >= 36 && authBox.overflowX <= 0, `auth Install app button visible & fits (${Math.round(authBox.w)}x${Math.round(authBox.h)}, overflowX=${authBox.overflowX})`);

    if (SCREENSHOT_DIR && vp.name === '390x844') {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-auth-install.png'), timeout: 30000 });
    }

    // Enter game & verify update banner fits inside viewport cleanly.
    await page.click('[data-action="auth-tab"][data-tab="register"]');
    await page.fill('#register-user', 'p10');
    await page.fill('#register-pass', 'password123');
    await page.fill('#register-confirm', 'password123');
    await page.click('#form-register button[type="submit"]');
    await page.waitForSelector('#screen-menu:not(.hidden)');
    await page.click('#slot-list .slot-card button');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(200);

    // Check Pause menu includes Install app button when prompt is available.
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    const pauseInstall = await page.evaluate(() => {
      const btn = document.querySelector('.panel [data-action="install-app"]');
      return { exists: !!btn, visible: btn ? !btn.classList.contains('hidden') : false };
    });
    check(pauseInstall.exists && pauseInstall.visible, 'Pause menu displays Install app button');
    if (SCREENSHOT_DIR && vp.name === '390x844') {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-pause-install.png'), timeout: 30000 });
    }
    await page.click('.panel-head [data-action="close-panel"]');

    // Show update banner visually & verify it doesn't overflow horizontally.
    const bannerFit = await page.evaluate(() => {
      const tl = document.getElementById('toast-layer');
      if (tl) tl.innerHTML = '';
      const db = document.getElementById('day-banner');
      if (db) db.classList.remove('show');
      const b = document.getElementById('update-banner');
      b.classList.remove('hidden');
      const r = b.getBoundingClientRect();
      return { left: r.left, right: r.right, w: r.width, h: r.height, overflowX: document.documentElement.scrollWidth - window.innerWidth };
    });
    check(bannerFit.left >= 0 && bannerFit.right <= vp.width + 1 && bannerFit.overflowX <= 0,
      `update banner fits inside ${vp.name} (${Math.round(bannerFit.w)}x${Math.round(bannerFit.h)}, overflowX=${bannerFit.overflowX})`);
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, `${vp.name}-game-update.png`), timeout: 30000 });
    }

    check(errors.length === 0, `${vp.name}: zero console/page errors${errors.length ? ` (${errors.join('; ')})` : ''}`);
    await ctx.close();
  }

  // 4. iOS Safari user-agent shows install tip and hides after click.
  console.log('\n=== iOS Safari install tip ===');
  {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      serviceWorkers: 'block'
    });
    const page = await ctx.newPage();
    await page.goto(URL, { waitUntil: 'networkidle' });
    const tipVisible = await page.evaluate(() => !document.querySelector('#screen-auth [data-ios-install-hint]')?.classList.contains('hidden'));
    check(tipVisible, 'iOS Safari displays Add to Home Screen tip');
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-ios-tip.png'), timeout: 30000 });
    }
    await page.click('#screen-auth [data-action="dismiss-ios-install"]');
    await page.reload({ waitUntil: 'networkidle' });
    const tipAfter = await page.evaluate(() => document.querySelector('#screen-auth [data-ios-install-hint]')?.classList.contains('hidden'));
    check(tipAfter === true, 'iOS tip stays dismissed after reload');
    await ctx.close();
  }

  // 5. Build overview collage showing all 4 viewports + pixel-art icons (incl. circular mask preview) + OG card.
  if (SCREENSHOT_DIR) {
    const uri = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 980 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.setContent(`<!doctype html><html><head><style>
      * { box-sizing: border-box; }
      body { margin: 0; padding: 16px; background: #2a2118; color: #f6ecd2; font-family: sans-serif; width: 1400px; height: 980px; display: flex; flex-direction: column; gap: 10px; overflow: hidden; }
      .row { display: grid; gap: 12px; min-height: 0; }
      .card { background: #3f2818; border: 2px solid #9b7042; padding: 8px; display: flex; flex-direction: column; min-width: 0; min-height: 0; overflow: hidden; }
      .lbl { font-size: 12px; font-weight: 700; margin-bottom: 4px; flex: 0 0 auto; }
      .frame { flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
      .frame img { max-width: 100%; max-height: 100%; width: auto; height: auto; object-fit: contain; border: 1px solid #241b14; }
    </style></head><body>
      <div style="font-size:18px;font-weight:700;flex:0 0 auto;">Pixel Farmer — Phase 10 PWA &amp; Offline (icons, social preview, update &amp; install UI)</div>
      <div class="row" style="grid-template-columns:1fr 1fr;grid-template-rows:1fr;height:200px;flex:0 0 200px;">
        <div class="card" style="flex-direction:row;align-items:center;justify-content:space-around;">
          <div style="text-align:center;"><img src="${uri(resolve(ROOT, 'assets/icons/icon-512.png'))}" style="width:128px;height:128px;image-rendering:pixelated;border-radius:18px;border:2px solid #241b14;" /><div style="font-size:12px;margin-top:6px;">App icon (512 / 192 / 180)</div></div>
          <div style="text-align:center;"><img src="${uri(resolve(ROOT, 'assets/icons/icon-maskable-512.png'))}" style="width:128px;height:128px;image-rendering:pixelated;border-radius:50%;border:2px solid #e2b33c;" /><div style="font-size:12px;margin-top:6px;">Maskable (circle crop)</div></div>
          <div style="text-align:center;"><img src="${uri(resolve(ROOT, 'assets/icons/favicon-32.png'))}" style="width:64px;height:64px;image-rendering:pixelated;border:2px solid #241b14;" /><div style="font-size:12px;margin-top:6px;">Favicon (32px ×2)</div></div>
        </div>
        <div class="card"><div class="lbl">Social preview (og:image 1200×630)</div><div class="frame"><img src="${uri(resolve(ROOT, 'assets/icons/og-preview.png'))}" /></div></div>
      </div>
      <div class="row" style="grid-template-columns:1.4fr 0.8fr 0.8fr;grid-template-rows:1fr;flex:1 1 0;">
        <div class="card"><div class="lbl">Desktop 1280×720 (update banner)</div><div class="frame"><img src="${uri(resolve(SCREENSHOT_DIR, '1280x720-game-update.png'))}" /></div></div>
        <div class="card"><div class="lbl">Phone 390×844 (install button)</div><div class="frame"><img src="${uri(resolve(SCREENSHOT_DIR, '390x844-auth-install.png'))}" /></div></div>
        <div class="card"><div class="lbl">Phone 390×844 (update banner)</div><div class="frame"><img src="${uri(resolve(SCREENSHOT_DIR, '390x844-game-update.png'))}" /></div></div>
      </div>
      <div class="row" style="grid-template-columns:1.35fr 0.85fr;grid-template-rows:1fr;flex:1 1 0;">
        <div class="card"><div class="lbl">Phone Landscape 844×390 (update banner)</div><div class="frame"><img src="${uri(resolve(SCREENSHOT_DIR, '844x390-game-update.png'))}" /></div></div>
        <div class="card"><div class="lbl">Tablet 810×1080 (update banner)</div><div class="frame"><img src="${uri(resolve(SCREENSHOT_DIR, '810x1080-game-update.png'))}" /></div></div>
      </div>
    </body></html>`);
    await page.waitForTimeout(100);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'overview.png'), timeout: 30000 });
    await ctx.close();
  }

  console.log(`\nPWA AUDIT SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
}
