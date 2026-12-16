#!/usr/bin/env node
// Real-browser Playwright verification for Phase 9 (Mobile Layout).
// Verifies layout geometry, unobstructed playfield height, hit target sizes,
// hotbar 5-slot arrow paging, minimap defaults & toggling, floating joystick,
// left-handed mode, 360x640 panel usability, orientation changes, rotate hint,
// and console/network errors across:
//   - 1280x720 (desktop)
//   - 390x844 (phone portrait, touch)
//   - 844x390 (phone landscape, touch)
//   - 810x1080 (tablet portrait, touch)
//   - 360x640 (compact phone portrait, touch)
//   - 667x342 (short phone landscape with browser chrome, touch)
//   - 568x280 (cramped viewport rotate-hint check)
//
// Usage: node tools/mobile-audit.mjs [--screenshots docs/screenshots/phase9]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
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
  if (!pw) throw new Error('Playwright not found. Install it or set PLAYWRIGHT_DIR.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}` : '/tmp/al-libs/lib:/tmp/al-libs';
  }
  if (process.env.CHROMIUM_PATH) {
    return pw.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  }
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
  return new Promise((resolveFn, rejectFn) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const timer = setTimeout(() => rejectFn(new Error('Server startup timeout')), 10000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes(String(port))) {
        clearTimeout(timer);
        resolveFn(child);
      }
    });
    child.on('exit', (code) => { clearTimeout(timer); rejectFn(new Error(`Server exited ${code}`)); });
  });
}

async function enterSeededGame(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#screen-auth:not(.hidden)');
  await page.click('[data-action="auth-tab"][data-tab="register"]');
  await page.fill('#register-user', 'mobile');
  await page.fill('#register-pass', 'password123');
  await page.fill('#register-confirm', 'password123');
  await page.click('#form-register button[type="submit"]');
  await page.waitForSelector('#screen-menu:not(.hidden)');
  await page.click('#slot-list .slot-card button');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.waitForTimeout(150);

  // Logout first so autosave doesn't overwrite our seeded save.
  await page.click('#hud-menu-btn');
  await page.waitForSelector('[data-action="open-panel"][data-panel="logout"]');
  await page.click('[data-action="open-panel"][data-panel="logout"]');
  await page.waitForSelector('[data-action="confirm-logout"]');
  await page.click('[data-action="confirm-logout"]');
  await page.waitForSelector('#screen-auth:not(.hidden)');

  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('pixelfarmer.v1.save.'));
    const st = JSON.parse(localStorage.getItem(key));
    st.level = 5;
    st.cash = 1250;
    st.resources = { wood: 40, stone: 30, fiber: 20 };
    st.inventory.sprinklers = { basic: 1, improved: 1, advanced: 0 };
    st.inventory.seeds.turnip = 8;
    st.inventory.seeds.potato = 0;
    st.inventory.energyDrinks = 2;
    st.hotbar = ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed:turnip', 'seed:potato', 'sprinkler:improved', 'energyDrink'];
    const cols = st.cols;
    for (let y = 14; y < 19; y++) for (let x = 9; x < 13; x++) {
      st.tiles[y * cols + x].object = null;
      st.tiles[y * cols + x].tilled = false;
    }
    st.player = { x: 10.5, y: 15.5, dir: 'down' };
    localStorage.setItem(key, JSON.stringify(st));
  });

  await page.fill('#login-user', 'mobile');
  await page.fill('#login-pass', 'password123');
  await page.click('#form-login button[type="submit"]');
  await page.waitForSelector('#screen-menu:not(.hidden)');
  await page.click('#btn-continue');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.evaluate(() => document.fonts?.ready);
  // Let initial banner/toasts settle, and clear transient toasts for crisp screenshots.
  await page.waitForTimeout(300);
}

async function clearTransients(page) {
  await page.evaluate(() => {
    const tl = document.getElementById('toast-layer');
    if (tl) tl.innerHTML = '';
    const db = document.getElementById('day-banner');
    if (db) db.classList.remove('show');
    const sr = document.getElementById('save-reminder-toast');
    if (sr) sr.classList.add('hidden');
  });
  await page.waitForTimeout(80);
}

async function measure(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const hudEl = document.getElementById('hud');
    const subEl = document.getElementById('hud-sub');
    const stageEl = document.getElementById('stage');
    const canvasEl = document.getElementById('game-canvas');
    const minimapEl = document.getElementById('minimap');
    const hotbarRow = document.querySelector('#hotbar-bar .hotbar-row');
    const hotbarEl = document.getElementById('hotbar');
    const touchEl = document.getElementById('touch-controls');
    const dpadEl = document.querySelector('.dpad');
    const actionsEl = document.querySelector('.touch-actions');
    const prevEl = document.getElementById('hotbar-prev');
    const nextEl = document.getElementById('hotbar-next');
    const rotateEl = document.getElementById('rotate-hint');
    const joyZone = document.getElementById('touch-joystick-zone');
    const joyBase = document.getElementById('joystick-base');

    const dpadBtns = [...document.querySelectorAll('.dpad-btn')].map((b) => {
      const r = rect(b);
      return r ? { touch: b.dataset.touch, w: Math.round(r.w), h: Math.round(r.h), text: b.textContent.trim(), aria: b.getAttribute('aria-label') } : null;
    }).filter(Boolean);
    const actionBtns = [...document.querySelectorAll('.touch-actions button')].map((b) => {
      const r = rect(b);
      return r ? { touch: b.dataset.touch, w: Math.round(r.w), h: Math.round(r.h), text: b.textContent.trim() } : null;
    }).filter(Boolean);

    const visibleHudItems = [...hudEl.querySelectorAll('.hud-chip, button')]
      .filter((el) => {
        const cs = getComputedStyle(el);
        return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
      })
      .map((el) => ({ id: el.id || el.textContent.trim(), ...(() => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), mid: (r.top + r.bottom) / 2, right: Math.round(r.right) }; })() }));

    const hudRows = (() => {
      const mids = visibleHudItems.map((i) => i.mid);
      const buckets = [];
      for (const mid of mids) {
        if (!buckets.some((b) => Math.abs(b - mid) <= 8)) buckets.push(mid);
      }
      return buckets.length;
    })();

    const slot4Label = (() => {
      const slot = document.querySelectorAll('#hotbar .slot')[3];
      if (!slot) return null;
      const full = slot.querySelector('.slot-label-full');
      const compact = slot.querySelector('.slot-label-compact');
      const label = slot.querySelector('.slot-label');
      const visibleText = compact && getComputedStyle(compact).display !== 'none'
        ? compact.textContent.trim()
        : full && getComputedStyle(full).display !== 'none'
          ? full.textContent.trim()
          : '';
      return {
        text: visibleText,
        overflow: label && getComputedStyle(label).display !== 'none' ? label.scrollWidth > label.clientWidth + 1 : false
      };
    })();

    const slotsRects = [...document.querySelectorAll('#hotbar .slot')].map((s) => {
      const r = s.getBoundingClientRect();
      return { left: r.left, right: r.right, w: r.width, h: r.height };
    });
    const hbRect = rect(hotbarEl);
    const fullyVisibleSlots = hbRect
      ? slotsRects.filter((r) => r.left >= hbRect.x - 1 && r.right <= hbRect.right + 1).length
      : 0;

    return {
      vw, vh,
      docOverflowX: document.documentElement.scrollWidth - vw,
      hud: rect(hudEl),
      sub: rect(subEl),
      stage: rect(stageEl),
      canvas: canvasEl ? { cw: canvasEl.width, ch: canvasEl.height, cssW: canvasEl.clientWidth, cssH: canvasEl.clientHeight } : null,
      minimap: rect(minimapEl),
      hotbarRow: rect(hotbarRow),
      hotbar: hbRect ? { ...hbRect, scrollLeft: hotbarEl.scrollLeft, scrollWidth: hotbarEl.scrollWidth, clientWidth: hotbarEl.clientWidth } : null,
      fullyVisibleSlots,
      prev: prevEl ? { visible: !!rect(prevEl), disabled: prevEl.disabled } : null,
      next: nextEl ? { visible: !!rect(nextEl), disabled: nextEl.disabled } : null,
      touchBg: touchEl ? getComputedStyle(touchEl).backgroundColor : null,
      touchVisible: !!rect(touchEl),
      dpad: rect(dpadEl),
      actions: rect(actionsEl),
      dpadBtns,
      actionBtns,
      hudRows,
      visibleHudItems,
      slot4Label,
      rotateVisible: !!rect(rotateEl),
      joyZone: rect(joyZone),
      joyBaseVisible: !!rect(joyBase)
    };
  });
}

function overlaps(a, b, pad = -1) {
  if (!a || !b) return false;
  return a.x < b.right - pad && a.right > b.x + pad && a.y < b.bottom - pad && a.bottom > b.y + pad;
}

const PORT = 4174;
const URL = `http://127.0.0.1:${PORT}/`;
const failures = [];
const check = (cond, msg) => {
  if (cond) console.log(`  [PASS] ${msg}`);
  else { console.log(`  [FAIL] ${msg}`); failures.push(msg); }
};

let server;
let browser;

try {
  server = await startServer(PORT);
  browser = await loadBrowser();

  const runViewport = async (name, viewport, opts, fn) => {
    console.log(`\n=== ${name} (${viewport.width}x${viewport.height}, touch=${!!opts.hasTouch}) ===`);
    const ctx = await browser.newContext({ viewport, hasTouch: !!opts.hasTouch, isMobile: !!opts.isMobile, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('requestfailed', (req) => errors.push(`net:${req.url()}`));
    await enterSeededGame(page, URL);
    await clearTransients(page);
    await fn(page);
    check(errors.length === 0, `${name}: zero console/page/network errors${errors.length ? ` (${errors.join('; ')})` : ''}`);
    await ctx.close();
  };

  const shot = async (page, file) => {
    if (SCREENSHOT_DIR) await page.screenshot({ path: resolve(SCREENSHOT_DIR, file), animations: 'allow', timeout: 30000 });
  };

  // 1. Desktop 1280x720
  await runViewport('desktop-1280x720', { width: 1280, height: 720 }, { hasTouch: false }, async (page) => {
    const m = await measure(page);
    check(m.docOverflowX <= 0, `no horizontal overflow (diff=${m.docOverflowX})`);
    check(m.hud && m.sub && (m.hud.h + m.sub.h) <= 90, `HUD+sub <= 90px (${Math.round((m.hud?.h || 0) + (m.sub?.h || 0))}px)`);
    check(m.hudRows === 1, `desktop HUD is 1 row (rows=${m.hudRows})`);
    check(!!m.minimap, 'minimap visible by default on desktop');
    check(!m.touchVisible, 'touch controls hidden on desktop');
    check(m.fullyVisibleSlots === 9, `all 9 hotbar slots visible (got ${m.fullyVisibleSlots})`);
    check(!m.prev.visible && !m.next.visible, 'hotbar paging arrows hidden when all 9 slots fit');
    check(m.slot4Label?.text === 'Watering Can' && !m.slot4Label.overflow, `slot 4 keeps full label "${m.slot4Label?.text}"`);
    check(!m.rotateVisible, 'rotate hint hidden');
    await shot(page, '1280x720-desktop.png');
  });

  // 2. Portrait phone 390x844
  await runViewport('phone-portrait-390x844', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }, async (page) => {
    const m = await measure(page);
    check(m.docOverflowX <= 0, `no horizontal overflow (diff=${m.docOverflowX})`);
    check(m.hudRows === 1 && m.hud.h <= 46, `portrait HUD is compact 1 row (${Math.round(m.hud.h)}px, ${Math.round(m.hud.h / m.vh * 100)}% of screen)`);
    check(m.visibleHudItems.every((i) => i.right <= m.vw + 1), 'all portrait HUD items fit inside viewport');
    const stamItem = m.visibleHudItems.find((i) => i.id === 'hud-stamina');
    const menuItem = m.visibleHudItems.find((i) => i.id === 'hud-menu-btn');
    check(stamItem && menuItem && menuItem.right > stamItem.right, 'Menu button sits to the right of stats in portrait HUD');
    check(!m.sub, 'HUD subtitle hidden on portrait phone');
    check(!m.minimap, 'minimap hidden by default on portrait phone');
    check(m.fullyVisibleSlots === 5, `hotbar shows clean 5-slot window (got ${m.fullyVisibleSlots})`);
    check(m.prev.visible && m.prev.disabled && m.next.visible && !m.next.disabled, 'hotbar arrows visible with prev disabled, next enabled');
    check(m.slot4Label?.text === 'Can' && !m.slot4Label.overflow, `Watering Can shortened to "${m.slot4Label?.text}" without overflow`);
    check(m.dpadBtns.length === 4 && m.dpadBtns.every((b) => b.w >= 48 && b.h >= 48), `all 4 D-pad buttons >= 48px (${m.dpadBtns.map((b) => `${b.w}x${b.h}`).join(',')})`);
    check(m.dpadBtns.every((b) => b.text === '' && b.aria?.startsWith('Move ')), 'D-pad buttons use pixel icons + aria-labels (no UP/LT/RT/DN text)');
    check(m.actionBtns.length === 4 && m.actionBtns.every((b) => b.w >= 48 && b.h >= 48), `all 4 action buttons >= 48px (${m.actionBtns.map((b) => `${b.w}x${b.h}`).join(',')})`);
    check(!m.rotateVisible, 'rotate hint hidden');
    await shot(page, '390x844-portrait.png');

    // Page hotbar right via '>' arrow and verify scroll moves to show slots 5-9.
    await page.click('#hotbar-next');
    await page.waitForTimeout(380);
    const mNext = await measure(page);
    check(mNext.hotbar.scrollLeft > 80 && !mNext.prev.disabled, `clicking '>' paged hotbar right (scrollLeft=${Math.round(mNext.hotbar.scrollLeft)})`);

    // Toggle minimap ON and verify it appears at bottom-right (away from farmhouse top).
    await page.click('#hud-map-btn');
    await page.waitForTimeout(100);
    const mMap = await measure(page);
    check(!!mMap.minimap && mMap.minimap.y > mMap.stage.y + mMap.stage.h / 2 && mMap.minimap.x < mMap.vw / 2, 'toggled minimap sits in bottom-left corner away from farmhouse & east field sign');
    await shot(page, '390x844-portrait-map-page2.png');

    // Enable Floating Joystick + Left-handed layout in Settings.
    await page.click('#hud-menu-btn');
    await page.waitForSelector('.pause-summary');
    await shot(page, '390x844-pause-summary.png');
    await page.click('[data-action="open-panel"][data-panel="settings"]');
    await page.waitForSelector('[data-action="set-touch-mode"][data-mode="joystick"]');
    await page.click('[data-action="set-touch-mode"][data-mode="joystick"]');
    await page.click('input[data-input="leftHanded"]');
    await page.click('.panel-head [data-action="close-panel"]');
    await page.waitForTimeout(120);
    const mJoy = await measure(page);
    check(!mJoy.dpad, 'D-pad hidden when floating joystick is enabled');
    check(!!mJoy.joyZone && mJoy.joyZone.x > 100, `left-handed joystick zone placed on right side (x=${Math.round(mJoy.joyZone?.x || 0)})`);
    check(!!mJoy.actions && mJoy.actions.x < mJoy.vw / 2, `left-handed action buttons swapped to left side (x=${Math.round(mJoy.actions?.x || 0)})`);

    // Dispatch pointer drag on joystick zone so the floating joystick renders in the screenshot.
    await page.evaluate(() => {
      const z = document.getElementById('touch-joystick-zone');
      const r = z.getBoundingClientRect();
      const sx = r.left + r.width * 0.55;
      const sy = r.top + r.height * 0.72;
      z.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType: 'touch', clientX: sx, clientY: sy, bubbles: true, cancelable: true }));
      z.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType: 'touch', clientX: sx + 28, clientY: sy - 24, bubbles: true, cancelable: true }));
    });
    await page.waitForTimeout(80);
    const mJoyDrag = await measure(page);
    check(mJoyDrag.joyBaseVisible, 'floating joystick appears where thumb drags');
    await shot(page, '390x844-joystick-lefthanded.png');
  });

  // 3. Landscape phone 844x390
  await runViewport('phone-landscape-844x390', { width: 844, height: 390 }, { hasTouch: true, isMobile: true }, async (page) => {
    const m = await measure(page);
    const stagePct = (m.stage.h / m.vh) * 100;
    const unobstructedH = m.vh - (m.hud?.bottom || 0) - (m.vh - (m.hotbarRow?.y || m.vh));
    const unobstructedPct = (unobstructedH / m.vh) * 100;
    check(m.docOverflowX <= 0, `no horizontal overflow (diff=${m.docOverflowX})`);
    check(stagePct >= 99, `landscape stage fills screen (${Math.round(m.stage.h)}/${m.vh}px = ${stagePct.toFixed(1)}%)`);
    check(unobstructedPct >= 70, `unobstructed playfield height >= 70% (${Math.round(unobstructedH)}/${m.vh}px = ${unobstructedPct.toFixed(1)}%)`);
    check(m.touchBg === 'rgba(0, 0, 0, 0)', `touch overlay container has transparent background (${m.touchBg})`);
    check(m.fullyVisibleSlots === 9, `all 9 hotbar slots visible at 844px (${m.fullyVisibleSlots})`);
    check(!overlaps(m.hotbarRow, m.dpad) && !overlaps(m.hotbarRow, m.actions), 'hotbar does not overlap D-pad or action buttons');
    check(m.dpadBtns.every((b) => b.w >= 48 && b.h >= 48), `all D-pad buttons >= 48px (${m.dpadBtns.map((b) => `${b.w}x${b.h}`).join(',')})`);
    check(m.actionBtns.every((b) => b.w >= 48 && b.h >= 48), `all action buttons >= 48px (${m.actionBtns.map((b) => `${b.w}x${b.h}`).join(',')})`);
    check(!m.minimap, 'minimap hidden by default in phone landscape');
    check(!m.rotateVisible, 'rotate hint hidden at 844x390');
    const lStam = m.visibleHudItems.find((i) => i.id === 'hud-stamina');
    const lMenu = m.visibleHudItems.find((i) => i.id === 'hud-menu-btn');
    check(lStam && lMenu && lMenu.right > lStam.right, 'Menu button sits at right edge in landscape HUD');
    await shot(page, '844x390-landscape.png');

    // Toggle minimap ON in landscape to ensure old max-height:440px rule no longer blocks it.
    await page.click('#hud-map-btn');
    await page.waitForTimeout(80);
    const mMap = await measure(page);
    check(!!mMap.minimap, 'minimap can be toggled on in phone landscape');
  });

  // 4. Short landscape phone with browser chrome 667x342
  await runViewport('phone-landscape-667x342', { width: 667, height: 342 }, { hasTouch: true, isMobile: true }, async (page) => {
    const m = await measure(page);
    const unobstructedH = m.vh - (m.hud?.bottom || 0) - (m.vh - (m.hotbarRow?.y || m.vh));
    const unobstructedPct = (unobstructedH / m.vh) * 100;
    check(m.docOverflowX <= 0, `no horizontal overflow (diff=${m.docOverflowX})`);
    check(unobstructedPct >= 70, `unobstructed height at 667x342 >= 70% (${Math.round(unobstructedH)}/${m.vh}px = ${unobstructedPct.toFixed(1)}%)`);
    check(!overlaps(m.hotbarRow, m.dpad) && !overlaps(m.hotbarRow, m.actions), 'hotbar does not overlap D-pad or actions at 667x342');
    check(m.prev.visible && m.next.visible, 'hotbar overflow arrows appear on narrower 667px landscape');
    check(!m.rotateVisible, 'rotate hint hidden at 667x342');
    await shot(page, '667x342-landscape-short.png');
  });

  // 5. Tablet portrait 810x1080
  await runViewport('tablet-810x1080', { width: 810, height: 1080 }, { hasTouch: true, isMobile: true }, async (page) => {
    const m = await measure(page);
    check(m.docOverflowX <= 0, `no horizontal overflow (diff=${m.docOverflowX})`);
    check(m.hudRows <= 2, `tablet HUD fits in <= 2 rows (rows=${m.hudRows})`);
    check(!!m.minimap, 'minimap visible by default on tablet');
    check(m.touchVisible && m.touchBg === 'rgba(0, 0, 0, 0)', 'tablet touch controls float transparently');
    check(m.fullyVisibleSlots === 9, `all 9 hotbar slots visible on tablet (${m.fullyVisibleSlots})`);
    check(m.dpadBtns.every((b) => b.w >= 48 && b.h >= 48), 'tablet D-pad buttons >= 48px');
    check(m.actionBtns.every((b) => b.w >= 48 && b.h >= 48), 'tablet action buttons >= 48px');
    check(!m.rotateVisible, 'rotate hint hidden on tablet');
    await shot(page, '810x1080-tablet.png');
  });

  // 6. Compact phone 360x640 (HUD + Inventory + Market + Orientation flip + Rotate hint)
  await runViewport('phone-compact-360x640', { width: 360, height: 640 }, { hasTouch: true, isMobile: true }, async (page) => {
    const m = await measure(page);
    check(m.docOverflowX <= 0, `no horizontal overflow at 360x640 (diff=${m.docOverflowX})`);
    check(m.hudRows === 1 && m.hud.h <= 46, `360x640 HUD is compact 1 row (${Math.round(m.hud.h)}px)`);
    check(m.visibleHudItems.every((i) => i.right <= m.vw + 1), 'all 360x640 HUD items fit inside 360px');
    check(m.fullyVisibleSlots === 5, `360x640 hotbar shows 5 slots cleanly (${m.fullyVisibleSlots})`);
    check(!m.rotateVisible, 'rotate hint hidden at 360x640');

    // Open Inventory via Menu and verify panel fits inside 360x640 with usable scroll & buttons.
    await page.click('#hud-menu-btn');
    await page.click('.panel [data-action="open-panel"][data-panel="inventory"]');
    await page.waitForSelector('.inventory-body');
    const invBox = await page.evaluate(() => {
      const p = document.querySelector('.panel').getBoundingClientRect();
      const b = document.querySelector('.inventory-body');
      const btns = [...document.querySelectorAll('.inventory-actions .btn')].map((x) => Math.round(x.getBoundingClientRect().height));
      return { w: p.width, h: p.height, right: p.right, bottom: p.bottom, scrollable: b.scrollHeight > b.clientHeight, btns, overflowX: document.documentElement.scrollWidth - 360 };
    });
    check(invBox.right <= 360 && invBox.bottom <= 640 && invBox.overflowX <= 0, `Inventory fits 360x640 (${Math.round(invBox.w)}x${Math.round(invBox.h)})`);
    check(invBox.btns.every((h) => h >= 44), `Inventory action buttons >= 44px (${invBox.btns.join(',')})`);
    await shot(page, '360x640-inventory.png');

    // Open Market -> Supplies & tools.
    await page.click('.panel-foot [data-action="open-panel"][data-panel="market"]');
    await page.click('[data-action="tab"][data-tab="supplies"]');
    await page.waitForTimeout(100);
    const mktBox = await page.evaluate(() => {
      const p = document.querySelector('.panel').getBoundingClientRect();
      return { w: p.width, h: p.height, right: p.right, bottom: p.bottom, overflowX: document.documentElement.scrollWidth - 360 };
    });
    check(mktBox.right <= 360 && mktBox.bottom <= 640 && mktBox.overflowX <= 0, `Market fits 360x640 (${Math.round(mktBox.w)}x${Math.round(mktBox.h)})`);
    await shot(page, '360x640-market.png');
    await page.click('.panel-head [data-action="close-panel"]');

    // Orientation flip: 360x640 -> 640x360 -> 360x640.
    await page.setViewportSize({ width: 640, height: 360 });
    await page.evaluate(() => window.dispatchEvent(new Event('orientationchange')));
    await page.waitForTimeout(260);
    const mLand = await measure(page);
    check(mLand.canvas.cssW === 640 && mLand.canvas.cssH === 360, `canvas resized to 640x360 on rotate (${mLand.canvas.cssW}x${mLand.canvas.cssH})`);
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => window.dispatchEvent(new Event('orientationchange')));
    await page.waitForTimeout(260);
    const mPort = await measure(page);
    check(mPort.canvas.cssW === 360 && mPort.canvas.cssH > 350, `canvas restored to portrait on rotate back (${mPort.canvas.cssW}x${mPort.canvas.cssH})`);

    // Truly cramped viewport triggers rotate hint, and dismiss hides it.
    await page.setViewportSize({ width: 568, height: 270 });
    await page.waitForTimeout(120);
    const mCramp = await measure(page);
    check(mCramp.rotateVisible, 'rotate hint appears on truly cramped 568x270 viewport');
    await page.click('[data-action="dismiss-rotate-hint"]');
    await page.waitForTimeout(60);
    const mDismiss = await measure(page);
    check(!mDismiss.rotateVisible, 'rotate hint dismisses cleanly');
  });

  // Build a crisp 2x2 overview contact sheet for quick visual review across the 4 requested sizes.
  if (SCREENSHOT_DIR) {
    const toDataUri = (f) => `data:image/png;base64,${readFileSync(resolve(SCREENSHOT_DIR, f)).toString('base64')}`;
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 920 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.setContent(`<!doctype html><html><body style="margin:0;padding:18px;background:#2a2118;color:#f6ecd2;font-family:sans-serif;box-sizing:border-box;">
      <div style="font-size:18px;font-weight:700;margin-bottom:12px;">Pixel Farmer — Phase 9 Mobile Layout (4 target viewports)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;grid-template-rows:410px 410px;gap:14px;">
        <div style="display:flex;flex-direction:column;background:#3f2818;border:2px solid #9b7042;padding:8px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Desktop 1280×720</div>
          <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;"><img src="${toDataUri('1280x720-desktop.png')}" style="max-width:100%;max-height:100%;object-fit:contain;border:1px solid #241b14;" /></div>
        </div>
        <div style="display:flex;flex-direction:column;background:#3f2818;border:2px solid #9b7042;padding:8px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Tablet 810×1080 (touch)</div>
          <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;"><img src="${toDataUri('810x1080-tablet.png')}" style="max-width:100%;max-height:100%;object-fit:contain;border:1px solid #241b14;" /></div>
        </div>
        <div style="display:flex;flex-direction:column;background:#3f2818;border:2px solid #9b7042;padding:8px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Phone Portrait 390×844 (touch)</div>
          <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;"><img src="${toDataUri('390x844-portrait.png')}" style="max-width:100%;max-height:100%;object-fit:contain;border:1px solid #241b14;" /></div>
        </div>
        <div style="display:flex;flex-direction:column;background:#3f2818;border:2px solid #9b7042;padding:8px;">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Phone Landscape 844×390 (touch)</div>
          <div style="flex:1;min-height:0;display:flex;align-items:center;justify-content:center;"><img src="${toDataUri('844x390-landscape.png')}" style="max-width:100%;max-height:100%;object-fit:contain;border:1px solid #241b14;" /></div>
        </div>
      </div>
    </body></html>`);
    await page.waitForTimeout(100);
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'overview.png'), timeout: 30000 });
    await ctx.close();
  }

  console.log(`\nMOBILE AUDIT SUMMARY: ${failures.length} failure(s)`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
