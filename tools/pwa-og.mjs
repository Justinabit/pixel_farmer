#!/usr/bin/env node
// Renders assets/icons/og-preview.png (1200x630) using the live homepage farm
// canvas, the self-hosted Pixelify Sans font, styles/theme.css tokens, and the
// generated pixel-art icon. Not a build/runtime dependency.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
mkdirSync(resolve(ROOT, 'assets/icons'), { recursive: true });

async function loadBrowser() {
  const reqs = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'node_modules')) || existsSync(resolve(PW_DIR, 'package.json'))) reqs.push(createRequire(resolve(PW_DIR, 'package.json')));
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

const PORT = 4175;
let server;
let browser;
try {
  server = await startServer(PORT);
  browser = await loadBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(250);

  // Use the live sunlit farm canvas (already drawn in #home-layer) and overlay a
  // crisp parchment-and-wood social card styled strictly with theme.css tokens.
  const iconData = `data:image/png;base64,${readFileSync(resolve(ROOT, 'assets/icons/icon-512.png')).toString('base64')}`;
  await page.evaluate((iconSrc) => {
    document.getElementById('screen-auth')?.classList.add('hidden');
    const card = document.createElement('div');
    card.style.cssText = `
      position: fixed; inset: 0; z-index: 50;
      display: flex; align-items: center; justify-content: center;
      padding: 48px; background: var(--color-shade);
    `;
    card.innerHTML = `
      <div style="
        display: flex; align-items: center; gap: 40px; max-width: 1020px;
        padding: 40px 48px; background: var(--color-parchment); color: var(--color-ink);
        border: 6px solid var(--color-wood-1);
        box-shadow: 0 0 0 4px var(--color-parchment-edge), 0 10px 0 var(--color-ink);
        border-radius: 6px; font-family: var(--font-pixel);
      ">
        <img src="${iconSrc}" width="192" height="192" style="
          width: 192px; height: 192px; image-rendering: pixelated; flex-shrink: 0;
          box-shadow: 0 6px 0 var(--color-ink); border-radius: 6px;
        " />
        <div style="display: flex; flex-direction: column; gap: 14px; min-width: 0;">
          <div style="
            font-size: 64px; font-weight: 700; line-height: 1.05; letter-spacing: 2px;
            color: var(--color-wood-1); text-shadow: 3px 3px 0 var(--color-gold);
          ">PIXEL FARMER</div>
          <div style="
            font-size: 26px; font-weight: 500; line-height: 1.35; color: var(--color-ink);
          ">Plant a cozy little corner of the valley, one season at a time.</div>
          <div style="display: flex; flex-wrap: nowrap; gap: 12px; margin-top: 6px;">
            <span style="white-space: nowrap; padding: 8px 16px; background: var(--color-gold); border: 3px solid var(--color-ink); font-size: 18px; font-weight: 700; border-radius: 6px;">Play Offline</span>
            <span style="white-space: nowrap; padding: 8px 16px; background: var(--color-white); border: 3px solid var(--color-ink); font-size: 18px; font-weight: 600; border-radius: 6px;">Phone · Tablet · Desktop</span>
            <span style="white-space: nowrap; padding: 8px 16px; background: var(--color-white); border: 3px solid var(--color-ink); font-size: 18px; font-weight: 600; border-radius: 6px;">14 Crops &amp; Seasons</span>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(card);
  }, iconData);
  await page.waitForTimeout(100);
  await page.screenshot({ path: resolve(ROOT, 'assets/icons/og-preview.png'), timeout: 30000 });
  console.log('Wrote assets/icons/og-preview.png (1200x630)');
  await ctx.close();
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
