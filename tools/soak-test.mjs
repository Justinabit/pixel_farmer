#!/usr/bin/env node
// Automated 10-minute gameplay soak test sampling JS heap, DOM nodes,
// and event listeners every 30s to catch memory/DOM/listener leaks.
// Usage: node tools/soak-test.mjs [--minutes 10] [--interval 30]
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const argNum = (flag, def) => {
  const i = process.argv.indexOf(flag);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : def;
};
const MINUTES = argNum('--minutes', 10);
const INTERVAL_SEC = argNum('--interval', 30);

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
  const extra = ['--js-flags=--expose-gc'];
  if (process.env.CHROMIUM_PATH) return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox', ...extra], env });
  if (sparticuz) {
    const execPath = await sparticuz.executablePath();
    const args = sparticuz.args
      .filter((a) => !a.includes('swiftshader') && !a.includes('angle') && !a.includes('in-process-gpu') && !a.includes('use-gl'))
      .concat(['--disable-gpu', ...extra]);
    return pw.launch({ executablePath: execPath, args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox', ...extra], env });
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

async function sample(cdp, page) {
  try { await cdp.send('HeapProfiler.collectGarbage'); } catch {}
  try { await cdp.send('HeapProfiler.collectGarbage'); } catch {}
  const { metrics } = await cdp.send('Performance.getMetrics');
  const map = Object.fromEntries(metrics.map((m) => [m.name, m.value]));
  const liveDom = page ? await page.evaluate(() => document.getElementsByTagName('*').length).catch(() => 0) : 0;
  return {
    heapMB: +((map.JSHeapUsedSize || 0) / (1024 * 1024)).toFixed(2),
    nodes: map.Nodes || 0,
    liveDom,
    listeners: map.JSEventListeners || 0,
    docs: map.Documents || 0
  };
}

const PORT = argNum('--port', 4184);
const BASE_URL = `http://127.0.0.1:${PORT}/`;
let server, browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.click('#btn-play-guest');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.click('#save-reminder-toast [data-action="dismiss-save-reminder"]').catch(() => {});
  // Warm up 5 seconds so caches (terrain/sprites/fonts) are settled before baseline.
  await page.waitForTimeout(5000);

  const totalSec = Math.round(MINUTES * 60);
  const steps = Math.max(1, Math.round(totalSec / INTERVAL_SEC));
  const samples = [];
  const base = { t: 0, ...(await sample(cdp, page)) };
  samples.push(base);
  console.log(`SOAK START (${MINUTES} min, sample every ${INTERVAL_SEC}s)`);
  console.log(`  t=  0s  heap=${base.heapMB.toFixed(2)} MB  liveDom=${base.liveDom}  nodes=${base.nodes}  listeners=${base.listeners}`);

  const dirs = ['KeyD', 'KeyS', 'KeyA', 'KeyW'];
  for (let i = 1; i <= steps; i++) {
    const endAt = Date.now() + INTERVAL_SEC * 1000;
    let cycle = 0;
    while (Date.now() < endAt) {
      const key = dirs[(i + cycle) % dirs.length];
      await page.keyboard.down(key);
      await page.waitForTimeout(350);
      await page.keyboard.up(key);
      await page.keyboard.press('Space');
      await page.keyboard.press(`Digit${((cycle % 5) + 1)}`);
      if (cycle % 4 === 0) {
        await page.keyboard.press('KeyI');
        await page.waitForTimeout(150);
        await page.keyboard.press('Escape');
      } else if (cycle % 4 === 2) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
        await page.keyboard.press('Escape');
      }
      cycle++;
      const rem = endAt - Date.now();
      if (rem > 0) await page.waitForTimeout(Math.min(400, rem));
    }
    const s = { t: i * INTERVAL_SEC, ...(await sample(cdp, page)) };
    samples.push(s);
    console.log(`  t=${String(s.t).padStart(3)}s  heap=${s.heapMB.toFixed(2)} MB  liveDom=${s.liveDom}  nodes=${s.nodes}  listeners=${s.listeners}`);
  }

  const last = samples.at(-1);
  const heapDelta = +(last.heapMB - base.heapMB).toFixed(2);
  const liveDelta = last.liveDom - base.liveDom;
  const nodeDelta = last.nodes - base.nodes;
  const listenerDelta = last.listeners - base.listeners;
  const crashed = await page.evaluate(() => !document.getElementById('crash-screen')?.classList.contains('hidden'));
  console.log(`\nSOAK SUMMARY: heap ${base.heapMB} -> ${last.heapMB} MB (delta ${heapDelta >= 0 ? '+' : ''}${heapDelta} MB), liveDom ${base.liveDom} -> ${last.liveDom} (${liveDelta >= 0 ? '+' : ''}${liveDelta}), nodes ${base.nodes} -> ${last.nodes} (${nodeDelta >= 0 ? '+' : ''}${nodeDelta}), listeners ${base.listeners} -> ${last.listeners} (${listenerDelta >= 0 ? '+' : ''}${listenerDelta}), errors=${errors.length}, crashed=${crashed}`);

  if (errors.length || crashed || heapDelta > 20 || liveDelta > 150 || listenerDelta > 50) {
    if (errors.length) console.log('Errors:', errors);
    process.exitCode = 1;
  }
  await ctx.close();
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
