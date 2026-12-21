#!/usr/bin/env node
// Phase 22 filmstrip: rerunnable contact sheets for the sleep cutscenes.
// Boots the real app, triggers a cutscene through the real Sleep button, then
// steps the director by hand (fixed timestamps, not wall-clock) and captures
// one frame per timestamp. Writes:
//   docs/cutscenes/phase22c/sheets/filmstrip-type1.png  (Bedtime at home, full)
//   docs/cutscenes/phase22c/sheets/filmstrip-type2.png  (Long way home, from the village, full)
//   docs/cutscenes/phase22c/sheets/filmstrip-auto.png   (forced 2:00 AM, condensed Type 2)
//   docs/cutscenes/phase22c/sheets/filmstrip-off.png    (Short cutscenes = Off)
// plus the raw frames in docs/cutscenes/phase22c/frames/.
// Usage: PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-filmstrip.mjs [--only type1]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// --out switches the phase folder (Phase 22C renders into docs/cutscenes/phase22c).
const outIdx = process.argv.indexOf('--out');
const OUT = resolve(ROOT, outIdx >= 0 ? process.argv[outIdx + 1] : 'docs/cutscenes/phase22c');
const SHEETS = resolve(OUT, 'sheets');
const FRAMES = resolve(OUT, 'frames');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const onlyIdx = process.argv.indexOf('--only');
const ONLY = onlyIdx >= 0 ? process.argv[onlyIdx + 1] : '';
mkdirSync(FRAMES, { recursive: true });
mkdirSync(SHEETS, { recursive: true });

const STEP = 1 / 60;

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

const SCENARIOS = {
  type1: {
    title: 'Type 1 — Bedtime at home (Full, 12.95 s)',
    file: 'filmstrip-type1.png',
    times: [0.2, 0.75, 1.35, 2.2, 3.2, 4.4, 5.6, 6.95, 7.72, 8.4, 9.6, 10.9, 12.0],
    mode: 'full',
    pos: { x: 13.5, y: 12.5, dir: 'up' },
    trigger: 'KeyN',
    cols: 4
  },
  type2: {
    title: 'Type 2 — Long way home (Full, from the village, 14.24 s)',
    file: 'filmstrip-type2.png',
    times: [0.2, 0.8, 1.6, 2.6, 3.8, 5.2, 6.2, 7.2, 8.4, 9.7, 10.45, 11.2, 13.0],
    mode: 'full',
    pos: { x: 52.5, y: 23.5, dir: 'down' },
    trigger: 'KeyN',
    cols: 4
  },
  auto: {
    title: 'Forced 2:00 AM — condensed Type 2 (Full, 6.6 s)',
    file: 'filmstrip-auto.png',
    times: [0.15, 0.45, 0.8, 1.4, 2.1, 2.7, 3.2, 3.8, 4.4, 5.1, 5.8, 6.3],
    mode: 'full',
    pos: { x: 40.5, y: 20.5, dir: 'down' },
    trigger: 'auto',
    cols: 4
  },
  off: {
    title: 'Short cutscenes = Off (quick fade, 1.6 s)',
    file: 'filmstrip-off.png',
    times: [0.1, 0.25, 0.45, 0.6, 0.85, 1.1, 1.3, 1.5],
    mode: 'off',
    pos: { x: 40.5, y: 20.5, dir: 'down' },
    trigger: 'KeyN',
    cols: 4
  }
};

const PORT = 4195;
const BASE_URL = `http://127.0.0.1:${PORT}/?e2e=1`;
let server;
let browser;
let failed = false;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.click('#btn-play-guest');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.waitForFunction(() => !!(window.__pf && window.__pf.game && window.__pf.s));
  await page.waitForTimeout(400);

  const rows = [];
  for (const [key, sc] of Object.entries(SCENARIOS)) {
    if (ONLY && ONLY !== key) continue;
    // Reset the day/offer state for every scenario (the day number in the card stays readable).
    await page.evaluate(({ mode, pos, trigger }) => {
      const pf = window.__pf;
      const g = pf.game;
      pf.freeze(false);
      if (pf.cutscene?.active) pf.cutscene.cancel();
      g.s.flags.cutsceneOffer = 1;
      g.s.player.x = pos.x; g.s.player.y = pos.y; g.s.player.dir = pos.dir;
      g.s.time.minutes = g.data.config.time.startHour * 60 + 8 * 60; // mid-afternoon so the tint shows
      pf.settings.cutsceneMode = mode;
      pf.applySettings();
      // The cutscene data is loaded lazily on the first sleep; kick one hidden cycle to build the director.
      return trigger;
    }, { mode: sc.mode, pos: sc.pos, trigger: sc.trigger });
    // Ensure the director module/data is loaded by building it once.
    await page.evaluate(async () => {
      if (!window.__pf.cutscene) {
        // Trigger and immediately cancel an Off-mode show? No: the app builds the director on the first request.
        // Press N and cancel as soon as it starts.
        const pf = window.__pf;
        pf.settings.cutsceneMode = 'full';
        pf.applySettings();
        pf.ui.openPanel('sleep', { fromBed: false });
        const btn = document.querySelector('[data-action="sleep"]');
        if (btn) btn.click();
        for (let i = 0; i < 100 && !pf.cutscene; i++) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 30));
        if (pf.cutscene?.active) pf.cutscene.cancel();
      }
    });
    await page.waitForTimeout(150);
    // Start the real cutscene: either KeyN -> Sleep button, or the forced 2:00 AM tick.
    await page.evaluate(({ mode, pos, trigger }) => {
      const pf = window.__pf;
      const g = pf.game;
      pf.settings.cutsceneMode = mode;
      pf.applySettings();
      g.s.flags.cutsceneOffer = 1;
      g.s.player.x = pos.x; g.s.player.y = pos.y; g.s.player.dir = pos.dir;
      if (trigger === 'auto') g.s.time.minutes = g.data.config.time.endHour * 60 - 0.01;
      else g.s.time.minutes = g.data.config.time.startHour * 60 + 8 * 60;
    }, { mode: sc.mode, pos: sc.pos, trigger: sc.trigger });
    if (sc.trigger === 'KeyN') {
      await page.keyboard.press('KeyN');
      await page.waitForSelector('[data-action="sleep"]', { timeout: 5000 });
      await page.locator('[data-action="sleep"]').click();
      await page.waitForSelector('#cutscene-layer:not(.hidden)', { timeout: 5000 });
    } else {
      await page.waitForSelector('#cutscene-layer:not(.hidden)', { timeout: 8000 });
    }
    // Freeze the real clock; step the director by hand to each timestamp.
    await page.evaluate(() => window.__pf.freeze(true));
    const frames = [];
    let simT = await page.evaluate(() => window.__pf.cutscene.elapsed || 0);
    for (let i = 0; i < sc.times.length; i++) {
      const t = sc.times[i];
      const res = await page.evaluate(({ t, STEP, simT }) => {
        const pf = window.__pf;
        const d = pf.cutscene;
        let cur = simT;
        let guard = 0;
        while (d.active && d.elapsed < t - 1e-6 && guard++ < 6000) {
          d.holdWatchdog();
          d.update(STEP);
          cur = d.elapsed;
        }
        if (d.active) pf.cutsceneView.render(d.view, 1 / 60);
        return { cur, active: d.active, seg: d.view?.segmentId, state: d.state, day: pf.game.s.time.day, applied: d.applied };
      }, { t, STEP, simT });
      simT = res.cur;
      await page.waitForTimeout(40);
      const file = resolve(FRAMES, `${key}-${String(i).padStart(2, '0')}-${t.toFixed(2)}s.png`);
      await page.screenshot({ path: file });
      frames.push({ t, ...res, file });
    }
    // Let the show finish cleanly if it is still running, then thaw the clock.
    await page.evaluate(() => { const pf = window.__pf; pf.freeze(false); if (pf.cutscene?.active) pf.cutscene.skip(); });
    await page.waitForTimeout(250);
    rows.push({ key, sc, frames });
    console.log(`${key}: ${frames.length} frames -> ${sc.file}`);
  }

  // Contact sheets via ImageMagick (montage), labelled with the timestamp.
  const sheets = [];
  for (const row of rows) {
    const labelled = row.frames.map((f, i) => {
      const out = resolve(FRAMES, `${row.key}-${String(i).padStart(2, '0')}-label.png`);
      const label = `${f.t.toFixed(2)}s · ${f.seg || '-'} · ${f.applied ? 'applied' : 'before apply'}`;
      const font = existsSync('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') ? '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf' : 'DejaVu-Sans';
      const r = spawnSync('convert', [f.file, '-resize', '640x360', '-gravity', 'South', '-background', '#231710', '-fill', '#fffdf6', '-font', font, '-pointsize', '15', '-splice', '0x28', '-annotate', '+0+6', label, out]);
      if (r.status !== 0) { console.error(String(r.stderr)); failed = true; }
      return out;
    });
    const sheet = resolve(SHEETS, row.sc.file);
    const mont = spawnSync('montage', [...labelled, '-tile', `${row.sc.cols}x`, '-geometry', '+4+4', '-background', '#231710', sheet]);
    for (const f of labelled) rmSync(f, { force: true }); // label copies are intermediates
    if (mont.status !== 0) { console.error(String(mont.stderr)); failed = true; }
    else { console.log(`wrote ${OUT.replace(ROOT + '/', '')}/sheets/${row.sc.file}`); sheets.push(`sheets/${row.sc.file}`); }
  }
  writeFileSync(resolve(OUT, 'filmstrip-report.json'), JSON.stringify({
    generatedAt: new Date().toISOString(), step: STEP, sheets,
    scenarios: rows.map((r) => ({ key: r.key, title: r.sc.title, file: r.sc.file, frames: r.frames.map((f) => ({ t: f.t, seg: f.seg, state: f.state, applied: f.applied, day: f.day })) })),
    errors
  }, null, 2));
  console.log(`errors: ${errors.length}`);
  if (errors.length) { for (const e of errors) console.log('  - ' + e); failed = true; }
  if (failed) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
