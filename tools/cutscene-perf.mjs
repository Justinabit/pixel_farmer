#!/usr/bin/env node
// Phase 22F frame-pacing gate for the live sleep diorama.
// Measures requestAnimationFrame cadence while the real Type 1 cutscene renders
// at desktop and 4x-throttled phone sizes. Writes a JSON report for review.
// Usage: PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/al-libs/lib:/tmp/al-libs node tools/cutscene-perf.mjs [--out docs/cutscenes/phase22f/performance.json]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const outAt = process.argv.indexOf('--out');
const OUT = resolve(ROOT, outAt >= 0 ? process.argv[outAt + 1] : 'docs/cutscenes/phase22f/performance.json');
const PORT = 4197;
const BASE_URL = `http://127.0.0.1:${PORT}/?e2e=1`;
const phoneThrottleArg = process.argv.indexOf('--phone-throttle');
const PHONE_THROTTLE = phoneThrottleArg >= 0 ? Math.max(1, Number(process.argv[phoneThrottleArg + 1]) || 4) : 4;
const PROFILES = [
  { name: 'desktop-1280x720', width: 1280, height: 720, dpr: 1, mobile: false, throttle: 1, quality: 'normal' },
  { name: `phone-390x844-cpu${PHONE_THROTTLE}x`, width: 390, height: 844, dpr: 2, mobile: true, throttle: PHONE_THROTTLE, quality: 'low' }
];

async function loadBrowser() {
  const reqs = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'package.json'))) reqs.push(createRequire(resolve(PW_DIR, 'package.json')));
  let pw = null, chromium = null;
  for (const r of reqs) {
    if (!pw) { try { pw = r('playwright').chromium; } catch {} if (!pw) try { pw = r('playwright-core').chromium; } catch {} }
    if (!chromium) { try { const m = r('@sparticuz/chromium'); chromium = m.default || m; } catch {} }
  }
  if (!pw) throw new Error('Playwright not found. Set PLAYWRIGHT_DIR.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}` : '/tmp/al-libs/lib:/tmp/al-libs';
  if (process.env.CHROMIUM_PATH) return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  if (chromium) {
    const executablePath = await chromium.executablePath();
    const args = chromium.args.filter((a) => !a.includes('swiftshader') && !a.includes('angle') && !a.includes('in-process-gpu') && !a.includes('use-gl')).concat(['--disable-gpu']);
    return pw.launch({ executablePath, args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox'], env });
}

function startServer() {
  return new Promise((resolveServer, reject) => {
    const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
    child.stdout.on('data', (chunk) => { if (String(chunk).includes(String(PORT))) { clearTimeout(timer); resolveServer(child); } });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}`)); });
  });
}

const percentile = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] : 0;
let server, browser;
const results = [];
const errors = [];
try {
  server = await startServer();
  browser = await loadBrowser();
  for (const profile of PROFILES) {
    console.log(`\n=== ${profile.name} (${profile.width}x${profile.height}, CPU ${profile.throttle}x) ===`);
    const context = await browser.newContext({ viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: profile.dpr, hasTouch: profile.mobile, isMobile: profile.mobile });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('console', (message) => { if (message.type() === 'error') errors.push(`${profile.name}: ${message.text()}`); });
    page.on('pageerror', (err) => errors.push(`${profile.name}: ${err.message}`));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.throttle });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    await page.click('#btn-play-guest');
    await page.waitForSelector('#screen-game:not(.hidden)');
    await page.waitForFunction(() => !!window.__pf?.game);
    await page.evaluate((quality) => {
      const pf = window.__pf;
      pf.s.flags.cutsceneOffer = 1;
      pf.s.player.x = 13.5; pf.s.player.y = 12.5; pf.s.player.dir = 'up';
      pf.settings.cutsceneMode = 'full';
      pf.settings.renderQuality = quality;
      pf.applySettings();
    }, profile.quality);
    const launchSleep = async () => {
      await page.evaluate(() => { window.__pf.s.player.x = 13.5; window.__pf.s.player.y = 12.5; window.__pf.s.player.dir = 'up'; });
      await page.keyboard.press('KeyN');
      await page.waitForSelector('[data-action="sleep"]');
      await page.locator('[data-action="sleep"]').click();
      await page.waitForSelector('#cutscene-layer:not(.hidden)');
    };
    // The shipped app loads the room lazily. Warm its textures and sprite
    // caches once so this gate reports steady-state frame pacing, not setup.
    await launchSleep();
    await page.waitForTimeout(1800);
    await page.locator('#cutscene-skip').click();
    await page.waitForFunction(() => document.getElementById('cutscene-layer')?.classList.contains('hidden'));
    await page.waitForTimeout(350);
    await launchSleep();
    // Isolate sustained interior rendering after the live-world reveal reaches
    // its opaque hold. Opening and exit world shots are separate work.
    await page.waitForFunction(() => window.__pf.cutscene?.view?.cover >= 0.999, null, { timeout: 10000 });
    const samples = await page.evaluate(async () => {
      const intervals = [];
      const stages = [];
      let prev = 0;
      const start = performance.now();
      await new Promise((resolveSamples) => {
        const frame = (now) => {
          if (prev) {
            intervals.push(now - prev);
            const p = window.__pf.cutsceneView?.performance;
            if (p) stages.push(p);
          }
          prev = now;
          if (now - start < 5000 && document.body.classList.contains('cutscene')) requestAnimationFrame(frame);
          else resolveSamples();
        };
        requestAnimationFrame(frame);
      });
      const meanOf = (key) => stages.reduce((sum, p) => sum + (p[key] || 0), 0) / Math.max(1, stages.length);
      return { intervals, stages: { renderMs: +meanOf('renderMs').toFixed(2), uploadMs: +meanOf('uploadMs').toFixed(2), presentMs: +meanOf('presentMs').toFixed(2) } };
    });
    const sorted = [...samples.intervals].sort((a, b) => a - b);
    const mean = samples.intervals.reduce((a, b) => a + b, 0) / Math.max(1, samples.intervals.length);
    const row = {
      profile: profile.name, width: profile.width, height: profile.height, cpuThrottle: profile.throttle, renderQuality: profile.quality,
      frames: samples.intervals.length, fpsAverage: +(1000 / mean).toFixed(1),
      frameMsP50: +percentile(sorted, 0.5).toFixed(2), frameMsP95: +percentile(sorted, 0.95).toFixed(2),
      renderMsAverage: samples.stages.renderMs, uploadMsAverage: samples.stages.uploadMs, presentMsAverage: samples.stages.presentMs,
      framesOver20ms: samples.intervals.filter((t) => t > 20).length,
      framesOver33ms: samples.intervals.filter((t) => t > 33.34).length,
      pass: (1000 / mean) >= 58 && percentile(sorted, 0.95) <= 20
    };
    results.push(row);
    console.log(`frames=${row.frames}, avg=${row.fpsAverage} fps, p50=${row.frameMsP50} ms, p95=${row.frameMsP95} ms, >33ms=${row.framesOver33ms}, ${row.pass ? 'PASS' : 'FAIL'}`);
    await context.close();
  }
  const report = { generatedAt: new Date().toISOString(), gate: 'average >= 58 fps and p95 frame interval <= 20 ms', results, errors };
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${OUT}`);
  if (errors.length || results.some((row) => !row.pass)) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
