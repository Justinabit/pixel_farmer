#!/usr/bin/env node
// Repeated-sleep regression soak: exercises 50 real Short-mode shows through
// the UI, skips each only after the overlay is live, and checks heap/DOM/listener
// growth plus exactly-one-sleep/day invariants. Use --sleeps N to shorten.
// Usage: PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-soak.mjs [--sleeps 50]
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const arg = process.argv.indexOf('--sleeps');
const SLEEPS = Math.max(1, Number(arg >= 0 ? process.argv[arg + 1] : 50) || 50);
const PORT = 4198;
const BASE_URL = `http://127.0.0.1:${PORT}/?e2e=1`;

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
    child.stdout.on('data', (c) => { if (String(c).includes(String(PORT))) { clearTimeout(timer); resolveServer(child); } });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}`)); });
  });
}
async function sample(cdp, page) {
  try { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); } catch {}
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  return { heapMB: +((m.JSHeapUsedSize || 0) / 1048576).toFixed(2), nodes: m.Nodes || 0, listeners: m.JSEventListeners || 0, liveDom: await page.evaluate(() => document.getElementsByTagName('*').length) };
}

let server, browser;
try {
  server = await startServer();
  browser = await loadBrowser();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.click('#btn-play-guest');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.waitForFunction(() => !!window.__pf?.game);
  await page.evaluate(() => {
    const pf = window.__pf;
    pf.settings.cutsceneMode = 'short'; pf.applySettings();
    pf.s.flags.cutsceneOffer = 1;
    pf.s.player.x = 13.5; pf.s.player.y = 12.5; pf.s.player.dir = 'up';
    const g = pf.game, sleep = g.sleep.bind(g);
    window.__soak = { sleeps: 0, dayStart: g.s.time.day, totalDaysStart: g.s.stats.totalDays };
    g.sleep = (auto) => { window.__soak.sleeps++; return sleep(auto); };
  });
  await page.waitForTimeout(1500);
  const before = await sample(cdp, page);
  console.log(`CUTSCENE SOAK START: ${SLEEPS} Short-mode sleeps; baseline heap=${before.heapMB} MB, DOM=${before.liveDom}, listeners=${before.listeners}`);

  for (let i = 1; i <= SLEEPS; i++) {
    await page.evaluate(() => {
      const pf = window.__pf;
      pf.s.flags.cutsceneOffer = 1;
      pf.s.player.x = 13.5; pf.s.player.y = 12.5; pf.s.player.dir = 'up';
    });
    await page.keyboard.press('KeyN');
    // A locator wait, not waitForSelector: that returns a handle which would keep
    // every old sleep dialog alive and read as a node leak.
    await page.locator('[data-action="sleep"]').waitFor();
    await page.locator('[data-action="sleep"]').click();
    await page.waitForSelector('#cutscene-layer:not(.hidden)');
    await page.locator('#cutscene-skip').click();
    await page.waitForFunction((n) => window.__soak.sleeps === n && document.getElementById('cutscene-layer').classList.contains('hidden'), i);
    if (i % 10 === 0 || i === SLEEPS) {
      const m = await sample(cdp, page);
      console.log(`  ${i}/${SLEEPS}: heap=${m.heapMB} MB, DOM=${m.liveDom}, nodes=${m.nodes}, listeners=${m.listeners}`);
    }
  }
  const after = await sample(cdp, page);
  const state = await page.evaluate(() => ({ sleeps: window.__soak.sleeps, startTotalDays: window.__soak.totalDaysStart, totalDays: window.__pf.s.stats.totalDays, day: window.__pf.s.time.day, crash: !document.getElementById('crash-screen')?.classList.contains('hidden') }));
  const delta = { heapMB: +(after.heapMB - before.heapMB).toFixed(2), liveDom: after.liveDom - before.liveDom, nodes: after.nodes - before.nodes, listeners: after.listeners - before.listeners };
  console.log(`\nSOAK SUMMARY: sleeps=${state.sleeps}, totalDays=${state.startTotalDays}->${state.totalDays}, day=${state.day}, heapDelta=${delta.heapMB} MB, DOMDelta=${delta.liveDom}, nodeDelta=${delta.nodes}, listenerDelta=${delta.listeners}, errors=${errors.length}, crashed=${state.crash}`);
  if (state.sleeps !== SLEEPS || state.totalDays !== state.startTotalDays + SLEEPS || state.crash || errors.length || delta.heapMB > 20 || delta.liveDom > 150 || delta.listeners > 50) {
    if (errors.length) console.log('Errors:', errors);
    process.exitCode = 1;
  }
  await context.close();
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
