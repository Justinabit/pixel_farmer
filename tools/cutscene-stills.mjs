#!/usr/bin/env node
// Phase 22C: renders the four interior look stills through the shipped diorama
// stage at 1280x720 (4x integer scale of the 320x180 buffer), using the real
// data/cutscenes.json room, camera keys and look tracks:
//   1 evening (wide, warm)  2 lamp-lit (bed close-up)  3 moonlit (window)
//   4 dawn (bed, gold shaft)
// Also writes a 2x2 contact sheet and JSON report.
// Usage: node tools/cutscene-stills.mjs [--out dir] [--viewport 1280x720]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pw';
const arg = (flag, dflt) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : dflt; };
const OUT = resolve(arg('--out', resolve(ROOT, 'docs/cutscenes/phase22c')));
const [VW, VH] = (arg('--viewport', '1280x720')).split('x').map(Number);
mkdirSync(OUT, { recursive: true });

async function loadBrowser() {
  const reqs = [createRequire(resolve(PW_DIR, 'package.json')), createRequire(import.meta.url)];
  let pw = null, sparticuz = null;
  for (const r of reqs) {
    if (!pw) { try { pw = r('playwright-core').chromium; } catch {} try { pw = pw || r('playwright').chromium; } catch {} }
    if (!sparticuz) { try { const m = r('@sparticuz/chromium'); sparticuz = m.default || m; } catch {} }
  }
  if (!pw) throw new Error('Playwright not found. Set PLAYWRIGHT_DIR.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}` : '/tmp/al-libs/lib:/tmp/al-libs';
  }
  if (process.env.CHROMIUM_PATH) return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  if (sparticuz) {
    const args = sparticuz.args.filter((a) => !/swiftshader|angle|in-process-gpu|use-gl/.test(a)).concat(['--disable-gpu']);
    return pw.launch({ executablePath: await sparticuz.executablePath(), args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox'], env });
}

const PORT = 4291;
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('server timeout')), 10000);
  srv.stdout.on('data', (c) => { if (String(c).includes(String(PORT))) { clearTimeout(t); res(); } });
  srv.on('exit', (code) => { clearTimeout(t); rej(new Error(`server exited ${code}`)); });
});

const SHOTS = [
  { file: '1-evening-wide.png', label: 'Evening · wide shot from the doorway side', type: 'type1', seg: 'wide', t: 0.45, live: 'evening' },
  { file: '2-lamp-bed.png', label: 'Lamp-lit · bed close-up before the lamp click', type: 'type1', seg: 'bedCloseUp', t: 0.30, live: 'evening' },
  { file: '3-moonlit-window.png', label: 'Moonlit · window time-lapse after the calendar turn', type: 'type1', seg: 'window', t: 0.82, live: 'evening' },
  { file: '4-dawn-bed.png', label: 'Dawn · gold shaft on the bed', type: 'type1', seg: 'dawn', t: 0.72, live: 'evening' }
];
const failures = [];
try {
  const browser = await loadBrowser();
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim().length > 0, null, { timeout: 10000 });
  const results = await page.evaluate(async ({ PORT, SHOTS }) => {
    const { readTheme } = await import(`http://127.0.0.1:${PORT}/src/theme.js`);
    const { createStage } = await import(`http://127.0.0.1:${PORT}/src/cutscene/room.js`);
    const cs = await (await fetch(`http://127.0.0.1:${PORT}/data/cutscenes.json`)).json();
    const theme = readTheme();
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;image-rendering:pixelated';
    document.body.appendChild(canvas);
    // weather follows the NEW day: render the window shot once sunny, once rainy.
    const stage = createStage({
      getState: () => ({ theme, room: cs.room, weather: 'sun', dayNumber: 7, season: 'Spring' })
    });
    const out = [];
    for (const sh of SHOTS) {
      const seg = cs.types[sh.type].segments.find((s) => s.id === sh.seg);
      const view = {
        active: true, type: sh.type, mode: 'full', state: 'interior', segmentId: seg.id, segmentT: sh.t,
        elapsed: 5 + sh.t, total: cs.types[sh.type].segments.reduce((a, s) => a + s.dur, 0), applied: false,
        cover: 1, iris: null, caption: '', captionAlpha: 0, card: null, cardAlpha: 0, sleeping: false, zzz: false,
        reduced: false, skip: { visible: false }, segmentStart: 5, segmentEnd: 6, segmentDur: 1,
        interior: {
          shot: seg.shot || null, camera: seg.camera, look: seg.look, timelapse: seg.timelapse || null,
          cues: (seg.cues || []).map((c) => ({ at: 5 + c.at, cue: c.cue })),
          timed: { start: 5, dur: 1, end: 6 }
        }
      };
      const rect = { width: window.innerWidth, height: window.innerHeight };
      const ok = stage.draw(view, 1 / 60, canvas, rect.width, rect.height);
      out.push({ file: sh.file, ok, buffer: `${canvas.width}x${canvas.height}`, url: canvas.toDataURL('image/png') });
    }
    return out;
  }, { PORT, SHOTS });
  for (const r of results) {
    writeFileSync(resolve(OUT, r.file), Buffer.from(r.url.split(',')[1], 'base64'));
    if (!r.ok) failures.push(`${r.file}: stage.draw returned false`);
    console.log(`wrote ${r.file} (${r.buffer})`);
  }
  const report = { viewport: `${VW}x${VH}`, buffer: results[0]?.buffer || '', shots: SHOTS.map(({ file, label }) => ({ file, label })), consoleErrors: errors };
  writeFileSync(resolve(OUT, 'stills-report.json'), JSON.stringify(report, null, 2));
  // Contact sheet: 2x2 at half size with labels (best effort; skipped without ImageMagick).
  try {
    const { execFileSync } = await import('node:child_process');
    const sheet = resolve(OUT, 'contact-sheet.png');
    const tmp = resolve(OUT, '.sheet.png');
    execFileSync('montage', [
      ...SHOTS.map((sh) => resolve(OUT, sh.file)),
      '-font', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '-pointsize', '18',
      '-label', '%t', '-tile', '2x2', '-geometry', `${Math.round(VW / 2)}x${Math.round(VH / 2)}+4+4`,
      '-background', 'rgb(36,27,20)', '-fill', 'rgb(246,236,210)', sheet
    ], { stdio: 'ignore' });
    void tmp;
    console.log('contact sheet: contact-sheet.png');
  } catch { /* ImageMagick optional */ }
  if (errors.length) failures.push(`console errors: ${errors.slice(0, 3).join(' | ')}`);
  await browser.close();
} finally {
  srv.kill();
}
if (failures.length) { console.error('FAILURES:\n  ' + failures.join('\n  ')); process.exitCode = 1; }
else console.log('STILLS: 0 failures');
