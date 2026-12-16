#!/usr/bin/env node
// Real-browser Playwright verification for Phase 11 (Saves & Start Flow).
// Usage: node tools/phase11-audit.mjs [--screenshots docs/screenshots/phase11]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const ssIdx = process.argv.indexOf('--screenshots');
const SCREENSHOT_DIR = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true });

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

function startServer(port) {
  return new Promise((res, rej) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const t = setTimeout(() => rej(new Error('Server timeout')), 10000);
    child.stdout.on('data', (c) => { if (String(c).includes(String(port))) { clearTimeout(t); res(child); } });
    child.on('exit', (code) => { clearTimeout(t); rej(new Error(`Server exited ${code}`)); });
  });
}

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  [PASS] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); failures.push(msg); }
};

const PORT = 4177;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  console.log('\n=== Guest 1-tap flow, reminder, sound toggle, autosave, backup & quota ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts?.ready);

    // Screenshot updated start screen with Play as guest.
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-guest-start.png'), timeout: 30000 });

    // One-tap Play as guest -> straight into #screen-game.
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(250);
    const guestInfo = await page.evaluate(() => ({
      reminderVisible: !document.getElementById('save-reminder-toast')?.classList.contains('hidden'),
      saveKey: Object.keys(localStorage).find((k) => k.startsWith('pixelfarmer.v1.save.%40guest.')),
      soundBtn: !!document.getElementById('hud-sound-btn')
    }));
    check(!!guestInfo.saveKey, `Play as guest saved under isolated key (${guestInfo.saveKey})`);
    check(guestInfo.reminderVisible, 'one-time local-save reminder appears on first launch');
    check(guestInfo.soundBtn, 'visible sound toggle exists in HUD');

    if (SCREENSHOT_DIR) {
      await page.evaluate(() => {
        document.getElementById('toast-layer').innerHTML = '';
        document.getElementById('day-banner')?.classList.remove('show');
      });
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-save-reminder.png'), timeout: 30000 });
    }

    // Dismiss reminder -> stays hidden.
    await page.click('#save-reminder-toast [data-action="dismiss-save-reminder"]');
    const reminderAfter = await page.evaluate(() => document.getElementById('save-reminder-toast')?.classList.contains('hidden'));
    check(reminderAfter === true, 'dismissing local-save reminder hides it');

    // Toggle sound button in HUD.
    await page.click('#hud-sound-btn');
    const muted = await page.evaluate(() => ({
      iconOff: document.querySelector('#hud-sound-btn .pixel-icon')?.classList.contains('icon-sound-off'),
      aria: document.getElementById('hud-sound-btn')?.getAttribute('aria-label')
    }));
    check(muted.iconOff && muted.aria === 'Unmute sound', 'HUD sound toggle switches to muted icon and label');
    await page.click('#hud-sound-btn');

    // Verify autosave on Pause.
    const beforePauseTs = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).updatedAt, guestInfo.saveKey);
    await page.waitForTimeout(30);
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    const afterPauseTs = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).updatedAt, guestInfo.saveKey);
    check(afterPauseTs > beforePauseTs, 'opening Pause autosaves progress (updatedAt advanced)');

    // Open Backup / Import panel, download file, test invalid paste, test valid import.
    await page.click('.panel [data-action="open-panel"][data-panel="backup"]');
    await page.waitForSelector('#import-save-text');
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-backup-panel.png'), timeout: 30000 });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('[data-action="export-save-file"]')
    ]);
    const dlPath = await download.path();
    const exportedText = readFileSync(dlPath, 'utf8');
    const exported = JSON.parse(exportedText);
    check(exported.format === 'pixel-farmer-save' && download.suggestedFilename().startsWith('pixel-farmer-guest-slot1-'),
      `downloaded valid backup (${download.suggestedFilename()})`);

    // Invalid paste -> rejected cleanly.
    await page.fill('#import-save-text', '{not-valid-json');
    await page.click('[data-action="validate-import-text"]');
    const errText = await page.textContent('.panel .field-error.visible');
    check(errText.includes('Not valid JSON'), `invalid paste rejected ("${errText.trim()}")`);

    // Valid modified paste -> confirm prompt -> reloads game with imported stats.
    exported.state.cash = 4321;
    exported.state.level = 6;
    exported.state.time.day = 12;
    await page.fill('#import-save-text', JSON.stringify(exported));
    await page.click('[data-action="validate-import-text"]');
    await page.waitForSelector('[data-action="confirm-import-save"]');
    await page.click('[data-action="confirm-import-save"]');
    await page.waitForTimeout(250);
    const importedHud = await page.evaluate(() => ({
      cash: document.getElementById('hud-cash')?.textContent?.trim(),
      date: document.querySelector('#hud-date .hud-date-short')?.textContent?.trim()
    }));
    check(importedHud.cash?.includes('4,321') || importedHud.cash?.includes('4321'), `imported cash reflected (${importedHud.cash})`);
    check(importedHud.date?.startsWith('D12'), `imported day reflected (${importedHud.date})`);

    // Verify tab-hide autosave.
    const beforeHide = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).updatedAt, guestInfo.saveKey);
    await page.waitForTimeout(30);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const afterHide = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).updatedAt, guestInfo.saveKey);
    check(afterHide > beforeHide, 'visibilitychange hidden autosaves and resumes cleanly');

    // Simulate full localStorage (QuotaExceededError) and confirm clear error (not "Game saved.").
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.panel');
    await page.evaluate(() => {
      document.getElementById('toast-layer').innerHTML = '';
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = () => {
        const e = new Error('QuotaExceededError');
        e.name = 'QuotaExceededError';
        throw e;
      };
    });
    await page.click('.panel [data-action="save"]');
    await page.waitForTimeout(80);
    const quotaUi = await page.evaluate(() => {
      const toasts = [...document.querySelectorAll('#toast-layer .toast')].map((t) => t.textContent);
      const warn = document.querySelector('.panel .storage-warn')?.textContent || '';
      Storage.prototype.setItem = window.__origSetItem;
      return { toasts, warn };
    });
    check(quotaUi.warn.toLowerCase().includes('full') && !quotaUi.toasts.includes('Game saved.'),
      `quota error displays clear warning instead of fake success (warn="${quotaUi.warn}")`);

    // Verify guest can open Save slots menu, reload & reminder does not return.
    await page.click('.panel [data-action="open-slots"]');
    await page.waitForSelector('#screen-menu:not(.hidden)');
    const menuWelcome = await page.textContent('#menu-welcome');
    check(menuWelcome.includes('Guest'), `Save slots menu labels guest cleanly ("${menuWelcome.trim()}")`);
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-guest-slots.png'), timeout: 30000 });

    await page.reload({ waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(200);
    const afterReload = await page.evaluate(() => ({
      reminderHidden: document.getElementById('save-reminder-toast')?.classList.contains('hidden'),
      cash: document.getElementById('hud-cash')?.textContent?.trim()
    }));
    check(afterReload.reminderHidden === true, 'one-time reminder stays hidden after reload');
    check(afterReload.cash?.includes('4,321') || afterReload.cash?.includes('4321'), 're-tapping Play as guest resumes saved farm');

    check(errors.length === 0, `zero console/page errors (${errors.join('; ')})`);
    await ctx.close();
  }

  // Verify 4 target viewports on start screen & guest gameplay.
  const viewports = [
    { name: '1280x720', width: 1280, height: 720, hasTouch: false },
    { name: '390x844', width: 390, height: 844, hasTouch: true },
    { name: '844x390', width: 844, height: 390, hasTouch: true },
    { name: '810x1080', width: 810, height: 1080, hasTouch: true }
  ];
  for (const vp of viewports) {
    console.log(`\n=== Viewport ${vp.name} (start screen + guest HUD with sound toggle) ===`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch, isMobile: vp.hasTouch });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts?.ready);
    const authOver = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(authOver <= 0, `auth screen no overflow (diff=${authOver})`);
    if (SCREENSHOT_DIR && vp.name !== '390x844') {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, `${vp.name}-start.png`), timeout: 30000 });
    }
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(200);
    const gameOver = await page.evaluate(() => {
      const sb = document.getElementById('hud-sound-btn')?.getBoundingClientRect();
      return { over: document.documentElement.scrollWidth - window.innerWidth, sbRight: sb?.right || 0, sbW: sb?.width || 0 };
    });
    check(gameOver.over <= 0 && gameOver.sbW >= 24 && gameOver.sbRight <= vp.width + 1,
      `game HUD + sound toggle fit (over=${gameOver.over}, soundW=${Math.round(gameOver.sbW)})`);
    check(errors.length === 0, `${vp.name}: zero console/page errors`);
    await ctx.close();
  }

  console.log(`\nPHASE 11 AUDIT SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
