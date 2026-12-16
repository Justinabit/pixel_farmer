#!/usr/bin/env node
// Real-browser verification for Phase 12: 4x CPU throttle phone perf, DPR cap,
// render quality toggle, crash screen preserving save, keyboard focus trap & a11y.
// Usage: node tools/phase12-audit.mjs [--screenshots docs/screenshots/phase12]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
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
  let pw = null, sparticuz = null;
  for (const r of reqs) {
    if (!pw) {
      try { pw = r('playwright').chromium; } catch {}
      if (!pw) try { pw = r('playwright-core').chromium; } catch {}
    }
    if (!sparticuz) {
      try { const m = r('@sparticuz/chromium'); sparticuz = m.default || m; } catch {}
    }
  }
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
    const t = setTimeout(() => rej(new Error('Server timeout')), 10000);
    child.stdout.on('data', (c) => { if (String(c).includes(String(port))) { clearTimeout(t); res(child); } });
    child.on('exit', (code) => { clearTimeout(t); rej(new Error(`Server exited ${code}`)); });
  });
}

async function measureFrames(page, ms = 2500) {
  return page.evaluate((dur) => new Promise((res) => {
    const c = document.getElementById('game-canvas');
    const deltas = [];
    let last = performance.now();
    const start = last;
    function tick(now) {
      deltas.push(now - last);
      last = now;
      if (now - start < dur && deltas.length < 180) requestAnimationFrame(tick);
      else {
        deltas.sort((a, b) => a - b);
        const avg = deltas.reduce((s, v) => s + v, 0) / deltas.length;
        res({
          cw: c.width, ch: c.height, pixels: c.width * c.height, n: deltas.length,
          avg: +avg.toFixed(1),
          p50: +deltas[Math.floor(deltas.length * 0.5)].toFixed(1),
          p95: +deltas[Math.floor(deltas.length * 0.95)].toFixed(1),
          max: +deltas.at(-1).toFixed(1)
        });
      }
    }
    requestAnimationFrame(tick);
  }), ms);
}

const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  [PASS] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); failures.push(msg); }
};

const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
let server, browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  console.log('\n=== 4x CPU throttled phone performance & DPR cap ===');
  for (const [name, w, h] of [['390x844@3x', 390, 844], ['844x390@3x', 844, 390]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(400);
    const norm = await measureFrames(page, 2500);
    console.log(`  ${name} [normal]: ${norm.cw}x${norm.ch} (${(norm.pixels / 1e6).toFixed(2)}M px), avg=${norm.avg}ms p50=${norm.p50}ms p95=${norm.p95}ms max=${norm.max}ms`);
    check(Math.max(norm.cw, norm.ch) <= 1600 && norm.pixels <= 1_500_000,
      `${name} normal backing store capped (${norm.cw}x${norm.ch})`);

    // Switch to Low render quality and verify canvas shrinks further.
    await page.click('#hud-menu-btn');
    await page.click('.panel [data-action="open-panel"][data-panel="settings"]');
    await page.waitForSelector('[data-action="set-quality"][data-quality="low"]');
    if (SCREENSHOT_DIR && name === '390x844@3x') {
      await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-settings-quality.png'), timeout: 30000 });
    }
    await page.click('[data-action="set-quality"][data-quality="low"]');
    await page.click('.panel-foot [data-action="close-panel"]');
    await page.waitForTimeout(300);
    const low = await measureFrames(page, 2500);
    console.log(`  ${name} [low]:    ${low.cw}x${low.ch} (${(low.pixels / 1e6).toFixed(2)}M px), avg=${low.avg}ms p50=${low.p50}ms p95=${low.p95}ms max=${low.max}ms`);
    check(low.pixels < norm.pixels && low.cw <= w + 1 && low.ch <= h + 1,
      `${name} low quality drops DPR to 1 (${low.cw}x${low.ch} < ${norm.cw}x${norm.ch})`);
    await ctx.close();
  }

  console.log('\n=== Global error handler & save preservation ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(250);
    const beforeSave = await page.evaluate(() => localStorage.getItem('pixelfarmer.v1.save.%40guest.0'));
    // Trigger an unhandled error event (simulating an unexpected runtime crash).
    await page.evaluate(() => {
      window.dispatchEvent(new ErrorEvent('error', { message: 'Simulated boom', error: new Error('Simulated boom') }));
    });
    await page.waitForSelector('#crash-screen:not(.hidden)');
    const crashInfo = await page.evaluate(() => ({
      title: document.getElementById('crash-title')?.textContent?.trim(),
      detail: document.getElementById('crash-detail')?.textContent?.trim(),
      focusedId: document.activeElement?.id
    }));
    check(crashInfo.title === 'Something went wrong - your save is safe', `crash title exact ("${crashInfo.title}")`);
    check(crashInfo.detail === 'Simulated boom', `crash detail surfaced ("${crashInfo.detail}")`);
    check(crashInfo.focusedId === 'btn-crash-reload', 'focus moved to Reload game button');
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, '390x844-crash-screen.png'), timeout: 30000 });
    // Click Reload and confirm last save was NOT overwritten or lost.
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.click('#btn-crash-reload')]);
    const afterSave = await page.evaluate(() => localStorage.getItem('pixelfarmer.v1.save.%40guest.0'));
    check(afterSave === beforeSave, 'last clean save preserved byte-for-byte across crash + reload');
    await ctx.close();
  }

  console.log('\n=== Accessibility: focus trap, restore, labels, reduced motion ===');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    const osReduced = await page.evaluate(() => document.body.classList.contains('reduced-motion'));
    check(osReduced === true, 'OS prefers-reduced-motion: reduce activates body.reduced-motion');

    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForTimeout(200);

    // Every visible button in DOM has an accessible name (text or aria-label or title).
    const unlabeled = await page.evaluate(() => {
      return [...document.querySelectorAll('button')].filter((b) => {
        if (b.closest('.hidden')) return false;
        const r = b.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return false;
        const txt = (b.textContent || '').trim();
        const aria = (b.getAttribute('aria-label') || '').trim();
        const title = (b.getAttribute('title') || '').trim();
        return !txt && !aria && !title;
      }).map((b) => b.outerHTML.slice(0, 80));
    });
    check(unlabeled.length === 0, `all visible buttons have accessible names (${unlabeled.length} missing)`);

    // Focus #hud-menu-btn, open Pause, verify focus moves into dialog, Tab wraps inside dialog, Escape restores focus.
    await page.focus('#hud-menu-btn');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.panel');
    const inDialog = await page.evaluate(() => !!document.activeElement?.closest('.panel'));
    check(inDialog === true, 'opening Pause moves keyboard focus into dialog');
    for (let i = 0; i < 20; i++) await page.keyboard.press('Tab');
    const stillInDialog = await page.evaluate(() => !!document.activeElement?.closest('.panel'));
    check(stillInDialog === true, 'Tab focus stays trapped inside modal dialog after 20 presses');
    await page.keyboard.press('Shift+Tab');
    const stillShift = await page.evaluate(() => !!document.activeElement?.closest('.panel'));
    check(stillShift === true, 'Shift+Tab focus stays trapped inside modal dialog');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#panel-layer.hidden', { state: 'attached' });
    const restoredId = await page.evaluate(() => document.activeElement?.id);
    check(restoredId === 'hud-menu-btn', `closing dialog restores focus to trigger (${restoredId})`);
    check(errors.length === 0, `zero console/page errors (${errors.join('; ')})`);
    await ctx.close();
  }

  console.log(`\nPHASE 12 AUDIT SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
