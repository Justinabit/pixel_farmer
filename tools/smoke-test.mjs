#!/usr/bin/env node
// Fast Playwright smoke test for CI and local verification.
// Boots the app, starts a guest game, checks layout, Pause version, save
// persistence, zero console/page/network errors, and zero horizontal overflow
// across desktop, phone portrait, phone landscape, and tablet viewports.
// Usage: node tools/smoke-test.mjs [--screenshots test-results/smoke]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PKG = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const ssIdx = process.argv.indexOf('--screenshots');
const SCREENSHOT_DIR = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop-1280x720', width: 1280, height: 720, hasTouch: false, isMobile: false },
  { name: 'phone-portrait-390x844', width: 390, height: 844, hasTouch: true, isMobile: true },
  { name: 'phone-landscape-844x390', width: 844, height: 390, hasTouch: true, isMobile: true },
  { name: 'tablet-810x1080', width: 810, height: 1080, hasTouch: true, isMobile: false }
];

async function loadBrowser() {
  const reqs = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'node_modules')) || existsSync(resolve(PW_DIR, 'package.json'))) {
    reqs.push(createRequire(resolve(PW_DIR, 'package.json')));
  }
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
  if (!pw) throw new Error('Playwright not found. Set PLAYWRIGHT_DIR or install playwright.');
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

function startServer(port) {
  return new Promise((res, rej) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe']
    });
    const t = setTimeout(() => rej(new Error('Server startup timed out')), 10000);
    child.stdout.on('data', (c) => { if (String(c).includes(String(port))) { clearTimeout(t); res(child); } });
    child.on('exit', (code) => { clearTimeout(t); rej(new Error(`Server exited with code ${code}`)); });
  });
}

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  [PASS] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); failures.push(msg); }
};

const PORT = 4189;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  for (const vp of VIEWPORTS) {
    console.log(`\n=== ${vp.name} (touch=${vp.hasTouch}) ===`);
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.hasTouch,
      isMobile: vp.isMobile
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (req) => {
      if (!req.url().includes('favicon.ico')) errors.push(`net: ${req.url()} (${req.failure()?.errorText})`);
    });

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts?.ready);
    const authOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(authOver <= 0, `start screen has no horizontal overflow (diff=${authOver})`);

    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(250);

    const layout = await page.evaluate(() => {
      const c = document.getElementById('game-canvas');
      const cr = c?.getBoundingClientRect();
      const hud = document.getElementById('hud')?.getBoundingClientRect();
      const hotbar = document.getElementById('hotbar')?.getBoundingClientRect();
      const sound = document.getElementById('hud-sound-btn')?.getBoundingClientRect();
      const touch = document.getElementById('touch-controls');
      const touchVisible = touch ? getComputedStyle(touch).display !== 'none' : false;
      const saveExists = !!localStorage.getItem('pixelfarmer.v1.save.%40guest.0');
      const crashed = !document.getElementById('crash-screen')?.classList.contains('hidden');
      return {
        over: document.documentElement.scrollWidth - window.innerWidth,
        cw: Math.round(cr?.width || 0),
        ch: Math.round(cr?.height || 0),
        hudH: Math.round(hud?.height || 0),
        hotbarH: Math.round(hotbar?.height || 0),
        soundW: Math.round(sound?.width || 0),
        soundRight: Math.round(sound?.right || 0),
        touchVisible,
        saveExists,
        crashed
      };
    });
    check(layout.over <= 0, `game screen has no horizontal overflow (diff=${layout.over})`);
    check(layout.cw >= 160 && layout.ch >= 120, `canvas rendered (${layout.cw}x${layout.ch})`);
    check(layout.hudH > 0 && layout.hotbarH > 0, `HUD (${layout.hudH}px) & hotbar (${layout.hotbarH}px) visible`);
    check(layout.soundW >= 24 && layout.soundRight <= vp.width + 1, `sound toggle fits inside viewport`);
    check(vp.hasTouch ? layout.touchVisible : !layout.touchVisible,
      vp.hasTouch ? 'touch controls shown on touch viewport' : 'touch controls hidden on desktop');
    check(layout.saveExists, 'guest save created in localStorage');
    check(!layout.crashed, 'crash screen stayed hidden');

    if (SCREENSHOT_DIR) {
      await page.evaluate(() => {
        document.getElementById('toast-layer').innerHTML = '';
        document.getElementById('day-banner')?.classList.remove('show');
        document.getElementById('save-reminder-toast')?.classList.add('hidden');
      });
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, `${vp.name}.png`), timeout: 30000 });
    }

    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    const footText = await page.textContent('.panel-foot');
    check(footText.includes(`v${PKG.version}`), `Pause menu shows v${PKG.version}`);
    await page.click('.panel-head [data-action="close-panel"]');
    await page.waitForSelector('#panel-layer.hidden', { state: 'attached' });

    if (vp.hasTouch) {
      // The tap that opens a panel must not also close it: stand below the
      // farmhouse door and press ACT. (?e2e=1 only exposes the player to move.)
      await page.goto(`${BASE_URL}?e2e=1`, { waitUntil: 'networkidle' });
      await page.click('#btn-play-guest');
      await page.waitForSelector('#screen-game:not(.hidden)');
      await page.evaluate(() => Object.assign(window.__pf.s.player, { x: 13.5, y: 12.5, dir: 'up' }));
      await page.tap('[data-touch="act"]');
      await page.waitForTimeout(400);
      check(!!(await page.$('.panel')), 'ACT opens a panel that stays open');
    }

    check(errors.length === 0, `zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  console.log(`\nSMOKE TEST SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
