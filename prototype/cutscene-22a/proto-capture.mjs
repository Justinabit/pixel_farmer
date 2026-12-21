#!/usr/bin/env node
// Phase 22A prototype capture: 3 test frames at 1280x720 (4x integer scale),
// 4-viewport browser check, frame-time numbers at 1280x720 and on a 4x
// CPU-throttled phone profile (390x844 @ DPR 3).
// Usage: PLAYWRIGHT_DIR=/tmp/pw node prototype/cutscene-22a/proto-capture.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'docs/cutscenes/phase22a');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pw';
mkdirSync(OUT, { recursive: true });

async function loadBrowser() {
  const reqs = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'package.json'))) reqs.push(createRequire(resolve(PW_DIR, 'package.json')));
  let pw = null, sparticuz = null;
  for (const r of reqs) {
    if (!pw) { try { pw = r('playwright').chromium; } catch {} if (!pw) try { pw = r('playwright-core').chromium; } catch {} }
    if (!sparticuz) { try { const m = r('@sparticuz/chromium'); sparticuz = m.default || m; } catch {} }
  }
  if (!pw) throw new Error('Playwright not found. Set PLAYWRIGHT_DIR.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}` : '/tmp/al-libs/lib:/tmp/al-libs';
  if (process.env.CHROMIUM_PATH) return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  if (sparticuz) {
    const execPath = await sparticuz.executablePath();
    const args = sparticuz.args.filter((a) => !a.includes('swiftshader') && !a.includes('angle') && !a.includes('in-process-gpu') && !a.includes('use-gl')).concat(['--disable-gpu']);
    return pw.launch({ executablePath: execPath, args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox'], env });
}

function startServer(port) {
  return new Promise((res, rej) => {
    const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
    const t = setTimeout(() => rej(new Error('Server startup timed out')), 10000);
    child.stdout.on('data', (c) => { if (String(c).includes(String(port))) { clearTimeout(t); res(child); } });
    child.on('exit', (code) => { clearTimeout(t); rej(new Error(`Server exited with code ${code}`)); });
  });
}

const PORT = 4191;
const PAGE = `http://127.0.0.1:${PORT}/prototype/cutscene-22a/proto.html`;
const report = { frames: [], viewports: [], perf: {} };
let server, browser;
try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  // ---- 1. three test frames at 1280x720 --------------------------------
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(PAGE, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts?.ready);
  const shots = [
    ['wide', 'evening', 0.0, 'frame-1-wide.png'],
    ['bed', 'evening', 0.35, 'frame-2-bed.png'],
    ['window', 'night', 0.4, 'frame-3-window.png']
  ];
  // Show the portrait layout too (390x844 gets a 180x390 buffer, 2x blit).
  for (const [shot, look, t, file] of shots) {
    const dataUrl = await page.evaluate(([s, l, tt]) => {
      window.__proto.set(s, l, tt);
      return window.__proto.frameDataURL(1280, 720);
    }, [shot, look, t]);
    writeFileSync(resolve(OUT, file), Buffer.from(dataUrl.split(',')[1], 'base64'));
    // Full-page screenshot too, so the browser chrome/layout is visible in the audit.
    await page.evaluate(([s, l, tt]) => window.__proto.set(s, l, tt), [shot, look, t]);
    await page.waitForTimeout(60);
    await page.screenshot({ path: resolve(OUT, file.replace('.png', '-page.png')) });
    report.frames.push({ shot, look, t, file });
  }
  const extra = await page.evaluate(() => {
    window.__proto.set('window', 'dawn', 0.5);
    return window.__proto.frameDataURL(1280, 720);
  });
  writeFileSync(resolve(OUT, 'frame-4-window-dawn.png'), Buffer.from(extra.split(',')[1], 'base64'));
  const extra2 = await page.evaluate(() => {
    window.__proto.set('wide', 'dawn', 0.3);
    return window.__proto.frameDataURL(1280, 720);
  });
  writeFileSync(resolve(OUT, 'frame-5-wide-dawn.png'), Buffer.from(extra2.split(',')[1], 'base64'));
  const extra3 = await page.evaluate(() => {
    window.__proto.set('wide', 'rain', 0.3);
    return window.__proto.frameDataURL(1280, 720);
  });
  writeFileSync(resolve(OUT, 'frame-6-wide-rain.png'), Buffer.from(extra3.split(',')[1], 'base64'));

  // ---- 2. frame time at 1280x720 (no throttle) -------------------------
  report.perf.desktop = {
    render: await page.evaluate(() => window.__proto.bench('wide', 180)),
    full: await page.evaluate(() => window.__proto.benchFull('wide', 180)),
    fullBed: await page.evaluate(() => window.__proto.benchFull('bed', 120)),
    pace: await page.evaluate(() => window.__proto.pace(2000))
  };
  await ctx.close();

  // ---- 3. phone profile, 4x CPU throttle --------------------------------
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  phone.on('console', (m) => { if (m.type() === 'error') errors.push(`phone console: ${m.text()}`); });
  phone.on('pageerror', (e) => errors.push(`phone pageerror: ${e.message}`));
  const cdp = await phoneCtx.newCDPSession(phone);
  await phone.goto(PAGE, { waitUntil: 'networkidle' });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  report.perf.phone4x = {
    cpuThrottle: 4,
    full: await phone.evaluate(() => window.__proto.benchFull('wide', 120)),
    fullBed: await phone.evaluate(() => window.__proto.benchFull('bed', 120)),
    pace: await phone.evaluate(() => window.__proto.pace(2000))
  };
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await phone.evaluate(() => window.__proto.set('wide', 'evening', 0.2));
  await phone.waitForTimeout(80);
  await phone.screenshot({ path: resolve(OUT, 'phone-390x844.png') });
  report.perf.phone4x.layout = await phone.evaluate(() => {
    const c = document.getElementById('proto-canvas');
    return { canvas: `${c.width}x${c.height}`, css: c.style.width + ' x ' + c.style.height, title: document.getElementById('proto-title')?.textContent };
  });
  await phoneCtx.close();

  // ---- 4. the other viewports: layout + console --------------------------
  for (const vp of [
    { name: 'landscape-844x390', width: 844, height: 390, hasTouch: true, isMobile: true },
    { name: 'tablet-810x1080', width: 810, height: 1080, hasTouch: true, isMobile: false }
  ]) {
    const c = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch, isMobile: vp.isMobile });
    const p = await c.newPage();
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${vp.name} console: ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`${vp.name} pageerror: ${e.message}`));
    await p.goto(PAGE, { waitUntil: 'networkidle' });
    await p.evaluate(() => window.__proto.set('wide', 'evening', 0.2));
    await p.waitForTimeout(80);
    const layout = await p.evaluate(() => {
      const cv = document.getElementById('proto-canvas').getBoundingClientRect();
      return { overflowX: document.documentElement.scrollWidth - window.innerWidth, canvasW: Math.round(cv.width), canvasH: Math.round(cv.height) };
    });
    await p.screenshot({ path: resolve(OUT, `${vp.name}.png`) });
    report.viewports.push({ ...vp, ...layout });
    await c.close();
  }
  report.consoleErrors = errors;
  writeFileSync(resolve(OUT, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
