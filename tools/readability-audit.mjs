#!/usr/bin/env node
// Real-browser Playwright audit for Pixel Farmer (Parts A-D).
// Checks 360x640 (Normal & Large text), 390x844 (touch), 844x390 (touch),
// and 1280x720 for:
//   - console/page errors and failed asset/font requests
//   - self-hosted Pixelify Sans font loading
//   - undersized visible text (< 12px) and small body paragraphs (< 14px)
//   - horizontal overflow / clipped elements / overflowing text containers
//   - WCAG AA computed foreground/background contrast failures
//   - interactive Parts A-D flows (hotbar, empty hands, sprinkler upgrades, text size)
//
// Usage: node tools/readability-audit.mjs [--screenshots /tmp/pf-screenshots]
// Discovers `playwright` / `playwright-core` from local node_modules or
// PLAYWRIGHT_DIR (default /tmp/pf-tools), and optional @sparticuz/chromium.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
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
  if (!pw) {
    throw new Error('Could not find playwright or playwright-core. Install it or set PLAYWRIGHT_DIR.');
  }
  const env = { ...process.env };
  const extraLib = '/tmp/al-libs/lib:/tmp/al-libs';
  if (existsSync('/tmp/al-libs/lib')) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `${extraLib}:${env.LD_LIBRARY_PATH}` : extraLib;
  }
  if (process.env.CHROMIUM_PATH) {
    return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  }
  if (sparticuz) {
    const execPath = await sparticuz.executablePath();
    const args = sparticuz.args.filter((a) => !a.includes('swiftshader') && !a.includes('angle') && !a.includes('in-process-gpu') && !a.includes('use-gl')).concat(['--disable-gpu']);
    return pw.launch({ executablePath: execPath, args, headless: true, env });
  }
  return pw.launch({ headless: true, args: ['--no-sandbox'], env });
}

function startServer(port) {
  return new Promise((resolvePromise, reject) => {
    const proc = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const timer = setTimeout(() => reject(new Error('Server timed out')), 10000);
    proc.stdout.on('data', (d) => {
      if (d.toString().includes('http://')) { clearTimeout(timer); resolvePromise(proc); }
    });
    proc.stderr.on('data', (d) => process.stderr.write(d));
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited ${code}`)); });
  });
}

async function auditPage(page, label) {
  return page.evaluate((lbl) => {
    const issues = [];
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (document.documentElement.scrollWidth > vw + 1) {
      issues.push({ type: 'page-overflow-x', detail: `scrollWidth=${document.documentElement.scrollWidth} > innerWidth=${vw}` });
    }

    const parseRgb = (str) => {
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/.exec(str || '');
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    };
    const composite = (fg, bg) => {
      const a = fg[3];
      return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
    };
    const lum = ([r, g, b]) => {
      const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => {
      const l1 = lum(a), l2 = lum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const effectiveBg = (el) => {
      const stack = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const c = parseRgb(getComputedStyle(cur).backgroundColor);
        if (c && c[3] > 0) stack.push(c);
        cur = cur.parentElement;
      }
      let out = [63, 40, 24]; // wood-1 base
      for (let i = stack.length - 1; i >= 0; i--) out = composite(stack[i], out);
      return out;
    };
    const isScrollableAnc = (el) => {
      let cur = el.parentElement;
      while (cur && cur !== document.body) {
        const ox = getComputedStyle(cur).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
        cur = cur.parentElement;
      }
      return false;
    };
    const desc = (el) => {
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className.trim()
        ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
        : '';
      const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
      return `${el.tagName.toLowerCase()}${id}${cls}("${txt}")`;
    };

    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      const el = node.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      if (el.closest('#day-banner:not(.show)') || el.closest('.hidden')) continue;
      if (el.id === 'day-banner' && Number(cs.opacity) < 0.99) continue;
      if (cs.fontFamily.toLowerCase().includes('courier')) {
        issues.push({ type: 'courier-font', detail: desc(el) });
      }
      const fs = parseFloat(cs.fontSize);
      if (fs < 11.9) {
        issues.push({ type: 'font-too-small', detail: `${desc(el)} fontSize=${fs.toFixed(1)}px` });
      }
      const isBodyPara = ['P', 'BLOCKQUOTE', 'LI'].includes(el.tagName) && !el.closest('.panel-head');
      if (isBodyPara && fs < 13.9) {
        issues.push({ type: 'body-font-small', detail: `${desc(el)} fontSize=${fs.toFixed(1)}px` });
      }
      const bg = effectiveBg(el);
      const fgRaw = parseRgb(cs.color);
      if (fgRaw) {
        let op = 1;
        for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) op *= Number(getComputedStyle(cur).opacity || 1);
        if (op < 0.05) continue;
        const fg = composite([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * op], bg);
        const cr = ratio(fg, bg);
        const bold = parseInt(cs.fontWeight, 10) >= 700;
        const isLarge = fs >= 24 || (bold && fs >= 18.67);
        const min = isLarge ? 3.0 : 4.5;
        if (cr < min - 0.05) {
          issues.push({ type: 'low-contrast', detail: `${desc(el)} ratio=${cr.toFixed(2)}:1 (min ${min})` });
        }
      }
      // Clipping beyond viewport (ignoring horizontally scrollable strip children).
      if (!isScrollableAnc(el) && (rect.right > vw + 2 || rect.left < -2)) {
        issues.push({ type: 'viewport-clip-x', detail: `${desc(el)} left=${Math.round(rect.left)} right=${Math.round(rect.right)} vw=${vw}` });
      }
      // Self overflow without intentional ellipsis or scrollable container.
      const ox = cs.overflowX;
      const allowsClip = cs.textOverflow === 'ellipsis' || ox === 'auto' || ox === 'scroll';
      if (!allowsClip && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 3 && el.children.length === 0) {
        issues.push({ type: 'text-overflow', detail: `${desc(el)} scrollW=${el.scrollWidth} clientW=${el.clientWidth}` });
      }
    }

    // Check hotbar slot key/count/label overlap.
    for (const slot of document.querySelectorAll('#hotbar .slot')) {
      const sr = slot.getBoundingClientRect();
      if (sr.width === 0) continue;
      const num = slot.querySelector('.slot-num')?.getBoundingClientRect();
      const cnt = slot.querySelector('.slot-count')?.getBoundingClientRect();
      const lbl = slot.querySelector('.slot-label')?.getBoundingClientRect();
      const hit = (a, b) => a && b && a.width > 0 && b.width > 0 && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
      if (hit(num, cnt)) issues.push({ type: 'slot-overlap', detail: `${desc(slot)} num overlaps count` });
      if (hit(cnt, lbl)) issues.push({ type: 'slot-overlap', detail: `${desc(slot)} count overlaps label` });
      if (hit(num, lbl)) issues.push({ type: 'slot-overlap', detail: `${desc(slot)} num overlaps label` });
    }

    // Check touch controls stay inside viewport bottom on active game screen.
    const tc = document.querySelector('#touch-controls');
    if (tc && getComputedStyle(tc).display !== 'none') {
      const tr = tc.getBoundingClientRect();
      if (tr.bottom > vh + 2) {
        issues.push({ type: 'touch-clip-y', detail: `touch-controls bottom=${Math.round(tr.bottom)} vh=${vh}` });
      }
      if (tr.right > vw + 2 || tc.scrollWidth > tc.clientWidth + 2) {
        issues.push({ type: 'touch-clip-x', detail: `touch-controls scrollW=${tc.scrollWidth} clientW=${tc.clientWidth} right=${Math.round(tr.right)} vw=${vw}` });
      }
    }

    return { label: lbl, vw, vh, issues };
  }, label);
}

async function seedAndEnterGame(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#screen-auth:not(.hidden)');
  await page.click('[data-action="auth-tab"][data-tab="register"]');
  await page.fill('#register-user', 'tester');
  await page.fill('#register-pass', 'password123');
  await page.fill('#register-confirm', 'password123');
  await page.click('#form-register button[type="submit"]');
  await page.waitForSelector('#screen-menu:not(.hidden)');
  await page.click('#slot-list .slot-card button');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.waitForTimeout(150);
  // Return to save menu first so beforeunload/visibilitychange autosave won't overwrite our seeded save.
  await page.click('[data-panel="pause"]');
  await page.waitForSelector('[data-action="open-panel"][data-panel="logout"]');
  await page.click('[data-action="open-panel"][data-panel="logout"]');
  await page.waitForSelector('[data-action="confirm-logout"]');
  await page.click('[data-action="confirm-logout"]');
  await page.waitForSelector('#screen-auth:not(.hidden)');

  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('pixelfarmer.v1.save.'));
    if (!key) throw new Error('No save slot found in localStorage');
    const st = JSON.parse(localStorage.getItem(key));
    st.level = 8;
    st.cash = 2500;
    st.resources = { wood: 80, stone: 80, fiber: 60 };
    st.inventory.sprinklers = { basic: 2, improved: 1, advanced: 1 };
    st.inventory.seeds.turnip = 12;
    st.inventory.seeds.potato = 0; // test depleted slot display
    st.inventory.energyDrinks = 3;
    st.hotbar = ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed:turnip', 'seed:potato', 'sprinkler:improved', 'energyDrink'];
    const cols = st.cols;
    for (let y = 14; y < 20; y++) for (let x = 8; x < 14; x++) {
      st.tiles[y * cols + x].object = null;
      st.tiles[y * cols + x].tilled = false;
    }
    st.player = { x: 10.5, y: 15.5, dir: 'down' };
    st.tiles[16 * cols + 10].object = { kind: 'sprinkler', tier: 'basic', hp: 1, v: 0 };
    st.tiles[16 * cols + 12].object = { kind: 'sprinkler', tier: 'advanced', hp: 1, v: 0 };
    localStorage.setItem(key, JSON.stringify(st));
  });
  await page.fill('#login-user', 'tester');
  await page.fill('#login-pass', 'password123');
  await page.click('#form-login button[type="submit"]');
  await page.waitForSelector('#screen-menu:not(.hidden)');
  await page.click('#btn-continue');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(250);
}

const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}/`;
let server;
let browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  const configs = [
    { name: '1280x720-normal', viewport: { width: 1280, height: 720 }, hasTouch: false, textSize: 'normal', fullFlows: true },
    { name: '390x844-touch', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, textSize: 'normal' },
    { name: '360x640-normal', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, textSize: 'normal' },
    { name: '360x640-large', viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true, textSize: 'large' },
    { name: '844x390-landscape', viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, textSize: 'normal' }
  ];

  let totalIssues = 0;
  const shot = async (page, file) => {
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, file), animations: 'allow', timeout: 30000 });
  };

  for (const cfg of configs) {
    const context = await browser.newContext({
      viewport: cfg.viewport,
      hasTouch: !!cfg.hasTouch,
      isMobile: !!cfg.isMobile,
      deviceScaleFactor: 1
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    const failedUrls = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('requestfailed', (req) => failedUrls.push(`${req.url()} (${req.failure()?.errorText})`));
    page.on('response', (res) => { if (res.status() >= 400 && !res.url().includes('favicon')) failedUrls.push(`${res.status()} ${res.url()}`); });

    if (cfg.textSize !== 'normal') {
      await page.addInitScript((ts) => {
        localStorage.setItem('pixelfarmer.v1.settings', JSON.stringify({ volume: 0.5, muted: true, ambient: false, reducedMotion: false, textSize: ts }));
      }, cfg.textSize);
    }

    await seedAndEnterGame(page, URL);

    const fontsLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}:${f.weight}`);
    });
    const results = [];
    results.push(await auditPage(page, `${cfg.name}/hud`));
    await shot(page, `${cfg.name}-hud.png`);

    if (cfg.fullFlows) {
      // Test Part A/B: equip slot 8 (Improved Sprinkler), face right to preview valid tile, check HUD label, then press 0 for Hands.
      await page.keyboard.down('KeyD'); await page.waitForTimeout(120); await page.keyboard.up('KeyD');
      await page.keyboard.press('Digit8');
      await page.waitForTimeout(140);
      const equippedText = await page.textContent('#hud-equipped');
      if (!equippedText?.includes('Improved')) results.push({ label: `${cfg.name}/flow`, issues: [{ type: 'flow', detail: `expected Improved Sprinkler in HUD, got "${equippedText}"` }] });
      await shot(page, `${cfg.name}-sprinkler-ghost.png`);
      await page.keyboard.press('Digit0');
      await page.waitForTimeout(80);
      const handsText = (await page.textContent('#hud-equipped'))?.trim();
      if (handsText !== 'Hands') results.push({ label: `${cfg.name}/flow`, issues: [{ type: 'flow', detail: `expected Hands in HUD, got "${handsText}"` }] });

      // Test Part B/C: empty hands facing placed Basic sprinkler opens in-place upgrade prompt.
      await page.keyboard.down('KeyA'); await page.waitForTimeout(120); await page.keyboard.up('KeyA');
      await page.keyboard.down('KeyS'); await page.waitForTimeout(80); await page.keyboard.up('KeyS');
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(120);
      if (await page.locator('.sprinkler-prompt-compare').count()) {
        results.push(await auditPage(page, `${cfg.name}/sprinkler-prompt`));
        await shot(page, `${cfg.name}-sprinkler-prompt.png`);
        await page.keyboard.press('Escape');
      }

      // Test Part A: Inventory + hotbar pick strip.
      await page.click('[data-panel="inventory"]');
      await page.waitForSelector('.inventory-body');
      await page.click('[data-inventory-key="sprinkler:improved"]');
      await page.waitForTimeout(100);
      results.push(await auditPage(page, `${cfg.name}/inventory`));
      await shot(page, `${cfg.name}-inventory.png`);
      await page.keyboard.press('Escape');

      // Test Part C: Market -> Supplies & tools tab (3 sprinkler tiers + diagrams).
      await page.keyboard.press('KeyM');
      await page.waitForSelector('.panel');
      await page.click('[data-action="tab"][data-tab="supplies"]');
      await page.waitForTimeout(120);
      results.push(await auditPage(page, `${cfg.name}/market-sprinklers`));
      await shot(page, `${cfg.name}-market.png`);
      await page.keyboard.press('Escape');

      // Test Part D: Pause menu + Text size buttons.
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pause-text-size');
      results.push(await auditPage(page, `${cfg.name}/pause`));
      await shot(page, `${cfg.name}-pause.png`);
      await page.keyboard.press('Escape');

      // Test Goals panel.
      await page.keyboard.press('KeyG');
      await page.waitForSelector('.goals-tip');
      results.push(await auditPage(page, `${cfg.name}/goals`));
      await page.keyboard.press('Escape');
    } else if (cfg.name === '360x640-large' || cfg.name === '390x844-touch') {
      await page.click('[data-panel="pause"]');
      await page.waitForSelector('.pause-text-size');
      results.push(await auditPage(page, `${cfg.name}/pause`));
      await shot(page, `${cfg.name}-pause.png`);
      await page.click('.panel [data-action="open-panel"][data-panel="inventory"]');
      await page.waitForSelector('.inventory-body');
      results.push(await auditPage(page, `${cfg.name}/inventory`));
      await shot(page, `${cfg.name}-inventory.png`);
    }

    console.log(`\n=== ${cfg.name} (${cfg.viewport.width}x${cfg.viewport.height}, text=${cfg.textSize}) ===`);
    console.log(`Fonts loaded: ${fontsLoaded.join(', ') || 'NONE'}`);
    if (!fontsLoaded.some((f) => f.includes('Pixelify Sans'))) {
      console.log('  [FAIL] font: Pixelify Sans did not load');
      totalIssues++;
    }
    if (errors.length) {
      for (const e of errors) console.log(`  [FAIL] console/page error: ${e}`);
      totalIssues += errors.length;
    }
    if (failedUrls.length) {
      for (const u of failedUrls) console.log(`  [FAIL] network: ${u}`);
      totalIssues += failedUrls.length;
    }
    for (const r of results) {
      if (!r.issues.length) {
        console.log(`  [PASS] ${r.label}: 0 issues`);
      } else {
        console.log(`  [FAIL] ${r.label}: ${r.issues.length} issue(s)`);
        for (const i of r.issues) console.log(`         - [${i.type}] ${i.detail}`);
        totalIssues += r.issues.length;
      }
    }
    await context.close();
  }

  console.log(`\nTOTAL ISSUES: ${totalIssues}`);
  process.exitCode = totalIssues > 0 ? 1 : 0;
} finally {
  if (browser) await browser.close();
  if (server) server.kill('SIGTERM');
}
