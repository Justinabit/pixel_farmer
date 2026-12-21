#!/usr/bin/env node
// Phase 14 browser audit: save migration from a real v1.2.0 fixture, newer-
// version refusal, rollback copy, What's-new notice (once), About/Privacy,
// prefilled GitHub feedback link, crash-screen debug info — at 5 viewports
// with touch emulation for phones/tablets.
//
// Usage: PLAYWRIGHT_DIR=/tmp/pw node tools/phase14-audit.mjs [--screenshots test-results/phase14]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAVE_VERSION } from '../src/migration.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PKG = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
const FIXTURE = readFileSync(resolve(ROOT, 'tests/fixtures/save-v1.2.0.json'), 'utf8');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const ssIdx = process.argv.indexOf('--screenshots');
const SCREENSHOT_DIR = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop-1280x720', width: 1280, height: 720, hasTouch: false, isMobile: false },
  { name: 'phone-portrait-390x844', width: 390, height: 844, hasTouch: true, isMobile: true },
  { name: 'phone-landscape-844x390', width: 844, height: 390, hasTouch: true, isMobile: true },
  { name: 'tablet-810x1080', width: 810, height: 1080, hasTouch: true, isMobile: false },
  { name: 'tablet-810x844', width: 810, height: 844, hasTouch: true, isMobile: false }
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

const SAVE_KEY = 'pixelfarmer.v1.save.%40guest.0';
const ROLLBACK_KEY = 'pixelfarmer.v1.rollback.%40guest.0';
const SEEN_KEY = 'pixelfarmer.v1.whatsNewSeen';
const PORT = 4194;
const BASE_URL = `http://127.0.0.1:${PORT}/`;

function trackErrors(page) {
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    // The crash scenario intentionally triggers the game's own crash log line.
    if (text.includes('fatal error (last save preserved)')) return;
    errors.push(`console: ${text}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (req) => {
    if (!req.url().includes('favicon.ico')) errors.push(`net: ${req.url()} (${req.failure()?.errorText})`);
  });
  return errors;
}

async function shot(page, name) {
  if (!SCREENSHOT_DIR) return;
  await page.evaluate(() => {
    document.getElementById('toast-layer').innerHTML = '';
    document.getElementById('day-banner')?.classList.remove('show');
    document.getElementById('save-reminder-toast')?.classList.add('hidden');
  }).catch(() => {});
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, `${name}.png`), timeout: 30000 });
}

async function enterGame(page) {
  await page.click('#btn-play-guest');
  await page.waitForSelector('#screen-game:not(.hidden)', { timeout: 10000 });
  await page.waitForTimeout(300);
}

let server;
let browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  // ==========================================================================
  // Scenarios A (full flow), B (migration), C (refusal) — desktop viewport.
  // ==========================================================================
  console.log('\n=== scenario A: update notice, menus, feedback, crash debug (desktop) ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    // Existing player updating from 1.2.0: seen marker points at the old version.
    await page.evaluate(({ key, v }) => localStorage.setItem(key, v), { key: SEEN_KEY, v: '1.2.0' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForSelector('#panel-layer:not(.hidden) .panel', { timeout: 5000 });
    const whatsNewText = await page.textContent('#panel-layer .panel');
    check(whatsNewText.includes(`v${PKG.version}`), `What's new shows v${PKG.version}`);
    check(whatsNewText.includes('Save safety'), "What's new lists the 1.3.0 highlights");
    check(whatsNewText.includes('rollback'), "What's new mentions the rollback copy");
    await shot(page, 'a-whatsnew');
    await page.click('#panel-layer .panel-head [data-action="close-panel"]');
    await page.waitForSelector('#panel-layer.hidden', { state: 'attached' });

    // Shown exactly once: reload and re-enter.
    await page.reload({ waitUntil: 'networkidle' });
    await enterGame(page);
    const shownAgain = await page.evaluate(() =>
      !document.getElementById('panel-layer').classList.contains('hidden'));
    check(!shownAgain, "What's new does not reappear after the update was acknowledged");
    check(await page.evaluate((k) => localStorage.getItem(k), SEEN_KEY) === PKG.version,
      'seen marker equals the current version');
    await shot(page, 'a-game-desktop');

    // Pause menu: new entries + version in the foot.
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    const pauseText = await page.textContent('.panel');
    check(pauseText.includes('About / Privacy'), 'pause menu has About / Privacy');
    check(pauseText.includes('Report a bug'), 'pause menu has Report a bug (feedback link)');
    check(pauseText.includes('About / Privacy'), 'pause menu has About / Privacy');
    check(pauseText.includes("What's new"), "pause menu has What's new");
    check(pauseText.includes(`v${PKG.version}`), `pause menu shows v${PKG.version}`);
    await shot(page, 'a-pause');

    // About / Privacy panel.
    await page.click('[data-panel="about"]');
    await page.waitForSelector('.panel');
    const aboutText = await page.textContent('.panel');
    check(aboutText.includes('never leaves this device'), 'About states saves stay on the device');
    check(aboutText.includes('Nothing leaves your device'), 'About states nothing is collected');
    check(aboutText.includes('github.com/Justinabit/pixel_farmer'), 'About links the source repo');
    await shot(page, 'a-about');
    await page.click('#panel-layer [data-panel="pause"]');
    await page.waitForSelector('.panel');

    // Report a bug: intercept window.open, verify prefilled GitHub issue URL.
    await page.evaluate(() => {
      window.__opened = [];
      window.open = (url) => { window.__opened.push(String(url)); return null; };
    });
    await page.click('[data-action="report-bug"]');
    await page.waitForTimeout(200);
    const opened = await page.evaluate(() => window.__opened);
    check(opened.length === 1, 'Report a bug opens exactly one window');
    check(opened[0]?.startsWith('https://github.com/Justinabit/pixel_farmer/issues/new'),
      'feedback link targets the GitHub issue form');
    check(decodeURIComponent(opened[0] || '').includes(`Pixel Farmer v${PKG.version}`),
      'issue body prefilled with the debug info (version)');
    check(decodeURIComponent(opened[0] || '').includes('no save data'),
      'issue body states the debug info excludes save data');

    // Crash screen: force an error, then Copy debug info.
    await page.click('.panel-head [data-action="close-panel"]');
    await page.waitForSelector('#panel-layer.hidden', { state: 'attached' });
    await page.evaluate(() => {
      window.__copied = [];
      navigator.clipboard.writeText = (t) => { window.__copied.push(String(t)); return Promise.resolve(true); };
      window.dispatchEvent(new ErrorEvent('error', {
        message: 'phase14 audit crash', error: new Error('phase14 audit crash')
      }));
    });
    await page.waitForSelector('#crash-screen:not(.hidden)', { timeout: 5000 });
    check(await page.isVisible('#btn-crash-debug'), 'crash screen has Copy debug info');
    await page.click('#btn-crash-debug');
    await page.waitForTimeout(200);
    const copied = await page.evaluate(() => window.__copied);
    const btnLabel = await page.textContent('#btn-crash-debug');
    check(copied.length === 1 && copied[0].includes(`Pixel Farmer v${PKG.version}`),
      'debug info copies the app version');
    check(copied[0]?.includes('Display: viewport 1280x720'), 'debug info includes the screen size');
    check(copied[0]?.includes('phase14 audit crash'), 'debug info includes the crash message');
    check(/Browser:/.test(copied[0] || ''), 'debug info includes the browser');
    check(btnLabel.includes('Copied debug info'), 'button confirms the copy');
    await shot(page, 'a-crash');
    // The error log keeps the crash locally (last 20).
    const logLen = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('pixelfarmer.v1.errorLog') || '[]').length);
    check(logLen >= 1 && logLen <= 20, `local error log kept ${logLen} entry/entries (1..20)`);

    check(errors.length === 0, `scenario A: zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  console.log('\n=== scenario B: v1.2.0 fixture migrates on load (desktop) ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(({ saveKey, seenKey, fixture }) => {
      localStorage.clear();
      localStorage.setItem(saveKey, fixture);
      localStorage.setItem(seenKey, '1.3.0'); // suppress the notice for this scenario
    }, { saveKey: SAVE_KEY, seenKey: SEEN_KEY, fixture: FIXTURE });
    await page.reload({ waitUntil: 'networkidle' });
    await enterGame(page);

    const result = await page.evaluate(({ saveKey, rollbackKey }) => {
      const slot = JSON.parse(localStorage.getItem(saveKey) || 'null');
      const rollback = JSON.parse(localStorage.getItem(rollbackKey) || 'null');
      const hudDate = document.getElementById('hud-date')?.textContent || '';
      const crashed = !document.getElementById('crash-screen').classList.contains('hidden');
      return { slotVersion: slot?.saveVersion, rollbackVersion: rollback?.saveVersion ?? null,
        day: slot?.time?.day, hudDate, crashed };
    }, { saveKey: SAVE_KEY, rollbackKey: ROLLBACK_KEY });

    check(!result.crashed, 'game boots without the crash screen');
    check(result.slotVersion === SAVE_VERSION,
      `migrated slot carries current saveVersion=${SAVE_VERSION} (got ${result.slotVersion})`);
    check(result.rollbackVersion === null || result.rollbackVersion === 1,
      `rollback copy keeps the original v1 save (got ${result.rollbackVersion})`);
    check(result.day === 10, `migrated save keeps day 10 (got ${result.day})`);
    check(result.hudDate.includes('10'), `HUD shows day 10 (${result.hudDate})`);
    await shot(page, 'b-migrated-game');

    // The rollback must exist (written before migration ran).
    const rollbackExists = await page.evaluate((k) => localStorage.getItem(k) !== null, ROLLBACK_KEY);
    check(rollbackExists, 'rollback copy exists in localStorage');

    check(errors.length === 0, `scenario B: zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  console.log('\n=== scenario C: newer-version save is refused, untouched (desktop) ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(({ saveKey, seenKey, fixture }) => {
      localStorage.clear();
      const newer = JSON.parse(fixture);
      newer.saveVersion = 99;
      localStorage.setItem(saveKey, JSON.stringify(newer));
      localStorage.setItem(seenKey, '1.3.0');
    }, { saveKey: SAVE_KEY, seenKey: SEEN_KEY, fixture: FIXTURE });
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-menu:not(.hidden)', { timeout: 10000 });
    const errText = await page.textContent('#menu-error');
    check(/newer version/i.test(errText), 'slot menu refuses the newer save with a clear message');
    check(errText.includes('v99'), 'refusal names the save version (v99)');
    check(/has not been changed/i.test(errText), 'refusal promises the save was not changed');
    check(await page.evaluate(() =>
      !document.getElementById('screen-game').classList.contains('hidden') === false),
      'game did NOT start on a refused save');
    const stillNewer = await page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k) || 'null');
      return s?.saveVersion;
    }, SAVE_KEY);
    check(stillNewer === 99, `refused save is untouched (saveVersion=${stillNewer})`);
    await shot(page, 'c-refused-menu');

    check(errors.length === 0, `scenario C: zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  console.log('\n=== scenario D: new panels fit 360x640 (smallest supported phone) ===');
  {
    const ctx = await browser.newContext({
      viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate((k) => localStorage.setItem(k, '1.3.0'), SEEN_KEY);
    await page.reload({ waitUntil: 'networkidle' });
    await enterGame(page);
    // The update notice can remain open while enterGame's panel selector resolves;
    // close it explicitly before opening the pause menu so it cannot intercept the tap.
    if (await page.locator('#panel-layer:not(.hidden) .panel').count()) {
      await page.locator('#panel-layer .panel-head [data-action="close-panel"]').click();
      await page.waitForSelector('#panel-layer:not(.hidden)', { state: 'detached' });
    }
    await page.locator('#hud-menu-btn').click();
    await page.waitForSelector('.panel');

    const measure = () => page.evaluate(() => ({
      pageOver: document.documentElement.scrollWidth - window.innerWidth,
      panelOver: (() => {
        const p = document.querySelector('.panel');
        return p ? p.scrollWidth - p.clientWidth : 0;
      })()
    }));

    await page.click('#panel-layer [data-panel="about"]');
    await page.waitForSelector('.panel');
    let m = await measure();
    check(m.pageOver <= 0 && m.panelOver <= 2, `About panel fits 360x640 (page+${m.pageOver}, panel+${m.panelOver})`);
    await shot(page, 'd-about-360x640');

    await page.click('#panel-layer [data-panel="whatsnew"]');
    await page.waitForSelector('.panel');
    m = await measure();
    check(m.pageOver <= 0 && m.panelOver <= 2, `What's new panel fits 360x640 (page+${m.pageOver}, panel+${m.panelOver})`);
    await shot(page, 'd-whatsnew-360x640');

    // Back to pause: the three new buttons are all reachable and tappable.
    await page.click('#panel-layer [data-panel="pause"]');
    await page.waitForSelector('.panel');
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll('.menu-buttons .btn')].map((b) => b.textContent.trim()));
    check(labels.includes('Report a bug') && labels.includes('About / Privacy') && labels.includes("What's new"),
      'pause menu exposes Report a bug, About / Privacy and What\'s new at 360x640');
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll('.menu-buttons .btn')]
        .filter((b) => b.scrollWidth > b.clientWidth + 1)
        .map((b) => b.textContent.trim()));
    check(clipped.length === 0, `no pause button clips its label at 360x640 (${clipped.join(', ') || 'none'})`);
    await shot(page, 'd-pause-360x640');

    check(errors.length === 0, `scenario D: zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  // ==========================================================================
  // Scenario A-lite gameplay flow at every required viewport (touch emulated).
  // ==========================================================================
  for (const vp of VIEWPORTS) {
    console.log(`\n=== viewport ${vp.name} (touch=${vp.hasTouch}) ===`);
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      hasTouch: vp.hasTouch, isMobile: vp.isMobile
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = trackErrors(page);

    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate((key) => localStorage.setItem(key, '1.2.0'), SEEN_KEY);
    await page.reload({ waitUntil: 'networkidle' });
    await enterGame(page);

    // Update notice appears; close it.
    await page.waitForSelector('#panel-layer:not(.hidden) .panel', { timeout: 5000 });
    check(await page.isVisible('#panel-layer .panel'), `${vp.name}: What's new panel visible after update`);
    await page.click('#panel-layer .panel-head [data-action="close-panel"]');
    await page.waitForSelector('#panel-layer.hidden', { state: 'attached' });

    const layout = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - window.innerWidth,
      crashed: !document.getElementById('crash-screen').classList.contains('hidden'),
      saveVersion: JSON.parse(localStorage.getItem('pixelfarmer.v1.save.%40guest.0') || 'null')?.saveVersion
    }));
    check(layout.over <= 0, `${vp.name}: no horizontal overflow (diff=${layout.over})`);
    check(!layout.crashed, `${vp.name}: crash screen stayed hidden`);
    check(layout.saveVersion === SAVE_VERSION,
      `${vp.name}: new save written as saveVersion=${SAVE_VERSION}`);
    await shot(page, `viewport-${vp.name}`);

    // Pause menu reachable and shows the new entries + version.
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    const pauseText = await page.textContent('.panel');
    check(pauseText.includes('About / Privacy') && pauseText.includes(`v${PKG.version}`),
      `${vp.name}: pause menu has About / Privacy and v${PKG.version}`);
    await shot(page, `viewport-${vp.name}-pause`);

    check(errors.length === 0, `${vp.name}: zero console/page/network errors (${errors.length})`);
    if (errors.length) for (const e of errors) console.log(`    - ${e}`);
    await ctx.close();
  }

  console.log(`\nPHASE 14 AUDIT SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
