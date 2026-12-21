#!/usr/bin/env node
// Browser audit for item-atlas cache behavior and every item-list UI context.
// Playwright stays outside package.json; set PLAYWRIGHT_DIR as CI does.
// Usage: PLAYWRIGHT_DIR=/tmp/pw node tools/item-art-audit.mjs [--screenshots test-results/item-art]
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { createNewState } from '../src/state.js';
import { itemCatalog } from '../src/art/items.js';
import { APP_VERSION } from '../src/version.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PW_DIR = process.env.PLAYWRIGHT_DIR || '/tmp/pf-tools';
const ssIdx = process.argv.indexOf('--screenshots');
const SCREENSHOT_DIR = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (SCREENSHOT_DIR) mkdirSync(SCREENSHOT_DIR, { recursive: true });

function readJson(path) {
  return JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'));
}

const data = buildData(Object.fromEntries(
  ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'helper', 'animals', 'festivals', 'whatsnew']
    .map((name) => [name, readJson(`data/${name}.json`)])
));
const itemIds = new Set([
  ...itemCatalog(data).map((entry) => entry.id),
  ...data.animals.animals.map((animal) => animal.product.id)
]);
const fishId = data.fishing.fish[0]?.id;
const state = createNewState(data, { username: '@guest', slot: 0 });
state.level = 10;
state.cash = 100000;
state.player = { x: 36.5, y: 17.5, dir: 'right' }; // facing the animal-pen station for its browser flow
state.inventory.crops = { turnip: 3, potato: 3 };
state.inventory.goods = { egg: 2, milk: 1 };
state.inventory.fish = fishId ? { [fishId]: { n: 2, s: 1, g: 0 } } : {};
state.inventory.bait = { worm: 2 };
state.inventory.forage = { herb: 1 };
state.resources = { wood: 2, stone: 1, fiber: 1 };
state.animals = { chicken: { count: 1, fed: 0 }, cow: { count: 1, fed: 0 } };
state.fishing.rods = ['bamboo'];
if (fishId) {
  state.fishing.caught = { [fishId]: 3 };
  state.fishing.best = { [fishId]: 'silver' };
}
state.journal.discovered = ['turnip'];
state.journal.harvested = ['turnip'];
state.requests = [{
  id: 'item-art-audit', npcId: data.npcs[0].id, npcName: data.npcs[0].name,
  cropId: 'turnip', cropName: 'Turnip', qty: 1, rewardCash: 50, rewardXp: 5,
  completed: false, day: 1
}];
const saveKey = 'pixelfarmer.v1.save.%40guest.0';
const saveValue = JSON.stringify(state);

async function getPort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
  const port = server.address().port;
  await new Promise((resolvePromise) => server.close(resolvePromise));
  return port;
}

function startServer(port) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    const timer = setTimeout(() => reject(new Error(`Server startup timed out: ${output}`)), 10000);
    child.stdout.on('data', (chunk) => {
      output += String(chunk);
      if (output.includes(String(port))) {
        clearTimeout(timer);
        resolvePromise(child);
      }
    });
    child.stderr.on('data', (chunk) => { output += String(chunk); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited with code ${code}: ${output}`));
    });
  });
}

async function loadBrowser() {
  const requires = [createRequire(import.meta.url)];
  if (existsSync(resolve(PW_DIR, 'package.json')) || existsSync(resolve(PW_DIR, 'node_modules'))) {
    requires.push(createRequire(resolve(PW_DIR, 'package.json')));
  }
  let playwright = null;
  let sparticuz = null;
  for (const req of requires) {
    if (!playwright) {
      try { playwright = req('playwright').chromium; } catch {}
      if (!playwright) try { playwright = req('playwright-core').chromium; } catch {}
    }
    if (!sparticuz) {
      try { const module = req('@sparticuz/chromium'); sparticuz = module.default || module; } catch {}
    }
  }
  if (!playwright) throw new Error('Playwright not found. Set PLAYWRIGHT_DIR or install playwright.');
  const env = { ...process.env };
  if (existsSync('/tmp/al-libs/lib')) {
    env.LD_LIBRARY_PATH = env.LD_LIBRARY_PATH
      ? `/tmp/al-libs/lib:/tmp/al-libs:${env.LD_LIBRARY_PATH}`
      : '/tmp/al-libs/lib:/tmp/al-libs';
  }
  if (process.env.CHROMIUM_PATH) {
    return playwright.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'], env });
  }
  if (sparticuz) {
    const executablePath = await sparticuz.executablePath();
    const args = sparticuz.args
      .filter((arg) => !['swiftshader', 'angle', 'in-process-gpu', 'use-gl'].some((part) => arg.includes(part)))
      .concat(['--disable-gpu']);
    return playwright.launch({ executablePath, args, headless: true, env });
  }
  return playwright.launch({ headless: true, args: ['--no-sandbox'], env });
}

const failures = [];
const check = (condition, message) => {
  if (condition) console.log(`  [PASS] ${message}`);
  else {
    console.log(`  [FAIL] ${message}`);
    failures.push(message);
  }
};
const seedSave = (context) => context.addInitScript(({ key, value }) => {
  localStorage.setItem(key, value);
}, { key: saveKey, value: saveValue });
const clearToasts = (page) => page.evaluate(() => {
  const layer = document.getElementById('toast-layer');
  if (layer) layer.innerHTML = '';
});

const port = await getPort();
const baseUrl = `http://127.0.0.1:${port}/`;
let server;
let browser;
try {
  server = await startServer(port);
  browser = await loadBrowser();

  // A genuinely empty browser context exercises the install/precache path.
  console.log('\n=== Fresh profile: atlas and item-list UI ===');
  const fresh = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 1280, height: 720 } });
  await seedSave(fresh);
  const page = await fresh.newPage();
  const errors = [];
  const warnings = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
    if (message.type() === 'warning') warnings.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => document.body.classList.contains('item-atlas-ready'), { timeout: 10000 });
  const freshCache = await page.evaluate(async () => ({
    cacheNames: await caches.keys(),
    controller: !!navigator.serviceWorker.controller,
    itemAtlasReady: document.body.classList.contains('item-atlas-ready')
  }));
  check(freshCache.itemAtlasReady, 'fresh profile loads the item atlas');
  check(freshCache.cacheNames.includes(`pixel-farmer-v${APP_VERSION}`), 'fresh profile creates the current versioned SW cache');

  await page.click('#btn-play-guest');
  await page.waitForSelector('#screen-game:not(.hidden)');
  await page.waitForTimeout(160);
  check(!await page.locator('#crash-screen:not(.hidden)').count(), 'seeded guest save opens without a crash');
  if (await page.locator('.panel').count()) {
    await page.locator('.panel-head [data-action="close-panel"]').click().catch(() => {});
  }

  await page.keyboard.press('i');
  await page.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent === 'Inventory');
  const inventory = await page.evaluate(() => {
    const slots = [...document.querySelectorAll('.inventory-group .inventory-slot')];
    const goods = [...document.querySelectorAll('.inventory-group')]
      .filter((group) => group.querySelector('h3')?.textContent === 'Animal goods')
      .flatMap((group) => [...group.querySelectorAll('.item-sprite')].map((icon) => icon.dataset.itemId));
    return {
      groups: [...document.querySelectorAll('.inventory-group h3')].map((heading) => heading.textContent),
      goods,
      slots: slots.length,
      icons: document.querySelectorAll('.inventory-group .inventory-slot .item-sprite').length,
      missing: slots.filter((slot) => !slot.querySelector('.item-sprite')).map((slot) => slot.getAttribute('aria-label')),
      fallbackNotVisible: [...document.querySelectorAll('.inventory-group .item-sprite:not(.atlas-ready)')]
        .filter((icon) => {
          const glyph = icon.querySelector('.pixel-icon');
          return !glyph || ['hidden', 'collapse'].includes(getComputedStyle(glyph).visibility)
            || getComputedStyle(glyph).display === 'none' || getComputedStyle(glyph).opacity === '0';
        }).map((icon) => icon.dataset.itemId)
    };
  });
  check(inventory.groups.includes('Animal goods'), 'Inventory includes an Animal goods group');
  check(inventory.goods.includes('egg') && inventory.goods.includes('milk'), 'Inventory uses the shared icon component for Egg and Milk');
  check(inventory.slots === inventory.icons && inventory.missing.length === 0, `every inventory row has a shared icon (${inventory.icons}/${inventory.slots})`);
  check(inventory.fallbackNotVisible.length === 0, 'every non-atlas inventory icon retains a visible CSS fallback');
  if (SCREENSHOT_DIR) {
    await page.evaluate(() => {
      const group = [...document.querySelectorAll('.inventory-group')]
        .find((element) => element.querySelector('h3')?.textContent === 'Animal goods');
      group?.scrollIntoView({ block: 'center' });
      const layer = document.getElementById('toast-layer');
      if (layer) layer.innerHTML = '';
    });
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'fresh-inventory-1280x720.png'), timeout: 30000 });
  }
  await page.locator('.panel-head [data-action="close-panel"]').click();

  await page.keyboard.press('m');
  await page.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent.includes('Market'));
  const sell = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.panel-body .row')];
    const animalGoods = rows.filter((row) => /\b(Egg|Milk)\b/.test(row.innerText)).map((row) => ({
      name: row.querySelector('.row-main b')?.textContent,
      id: row.querySelector('.item-sprite')?.dataset.itemId || '',
      hasFallback: !!row.querySelector('.item-sprite .pixel-icon'),
      atlasReady: !!row.querySelector('.item-sprite.atlas-ready')
    }));
    const saleRows = rows.filter((row) => [...row.querySelectorAll('[data-action]')]
      .some((button) => ['sell', 'sell-resource', 'sell-good', 'sell-fish'].includes(button.dataset.action)));
    return {
      animalGoods,
      saleRows: saleRows.length,
      missingIcons: saleRows.filter((row) => !row.querySelector('.item-sprite')).map((row) => row.innerText.split('\n')[0])
    };
  });
  check(sell.animalGoods.length === 2 && sell.animalGoods.every((item) => item.id && item.atlasReady && item.hasFallback), 'Market → Sell shows Egg and Milk atlas art with CSS fallbacks retained');
  check(sell.saleRows > 0 && sell.missingIcons.length === 0, `all sellable Market → Sell rows use item icons (${sell.saleRows})`);
  if (SCREENSHOT_DIR) {
    await page.evaluate(() => {
      const row = [...document.querySelectorAll('.panel-body .row')]
        .find((element) => /\bEgg\b/.test(element.innerText));
      row?.scrollIntoView({ block: 'center' });
      const layer = document.getElementById('toast-layer');
      if (layer) layer.innerHTML = '';
    });
    await page.screenshot({ path: resolve(SCREENSHOT_DIR, 'fresh-market-sell-1280x720.png'), timeout: 30000 });
  }

  await page.click('.panel [data-action="tab"][data-tab="animals"]');
  const marketAnimals = await page.evaluate(() => [...document.querySelectorAll('.panel-body .row')]
    .filter((row) => /\b(Chicken|Cow)\b/.test(row.innerText))
    .map((row) => ({
      name: row.querySelector('.row-main b')?.textContent,
      id: row.querySelector('.item-sprite')?.dataset.itemId || '',
      atlasReady: !!row.querySelector('.item-sprite.atlas-ready')
    })));
  check(marketAnimals.length === 2 && marketAnimals.every((item) => item.id && item.atlasReady), 'Market → Animals rows show Egg/Milk atlas art');

  await page.click('.panel [data-action="tab"][data-tab="seeds"]');
  const seeds = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.panel-body .shop-card:not(.locked)')];
    return { cards: cards.length, missing: cards.filter((card) => !card.querySelector('.item-sprite')).length };
  });
  check(seeds.cards > 0 && seeds.missing === 0, `every unlocked Market → Seeds card has an icon (${seeds.cards})`);

  await page.click('.panel [data-action="tab"][data-tab="supplies"]');
  const supplies = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.panel-body .row')];
    return { rows: rows.length, missing: rows.filter((row) => !row.querySelector('.item-sprite')).length };
  });
  check(supplies.rows > 0 && supplies.missing === 0, `every Market → Supplies & tools row has an icon (${supplies.rows})`);

  await page.click('.panel [data-action="tab"][data-tab="fishing"]');
  const fishing = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.panel-body .row')];
    return { rows: rows.length, missing: rows.filter((row) => !row.querySelector('.item-sprite')).length };
  });
  check(fishing.rows > 0 && fishing.missing === 0, `every Market → Fishing rod/bait row has an icon (${fishing.rows})`);

  await page.locator('.panel-head [data-action="close-panel"]').click();
  await page.keyboard.press('e');
  await page.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent === 'Animal Pens');
  const pens = await page.evaluate(() => [...document.querySelectorAll('.panel-body .row')]
    .filter((row) => /\b(Chicken|Cow)\b/.test(row.innerText))
    .map((row) => ({
      name: row.querySelector('.row-main b')?.textContent,
      id: row.querySelector('.item-sprite')?.dataset.itemId || '',
      atlasReady: !!row.querySelector('.item-sprite.atlas-ready')
    })));
  check(pens.length === 2 && pens.every((item) => item.id && item.atlasReady), 'Animal Pens show Egg/Milk atlas art');

  await page.locator('.panel-head [data-action="close-panel"]').click();
  await page.keyboard.press('j');
  await page.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent === 'Crop Journal');
  const cropJournal = await page.evaluate(() => [...document.querySelectorAll('.journal-card')]
    .filter((card) => card.querySelector('b')?.textContent === 'Turnip')
    .map((card) => card.querySelector('.item-sprite')?.dataset.itemId || ''));
  check(cropJournal.includes('crop:turnip'), 'Crop Journal rows use shared crop icons');
  await page.click('.panel [data-action="journal-tab"][data-tab="fish"]');
  const fishJournal = await page.evaluate(() => [...document.querySelectorAll('.journal-card')]
    .filter((card) => !card.classList.contains('locked'))
    .map((card) => card.querySelector('.item-sprite')?.dataset.itemId || ''));
  check(fishJournal.includes(`fish:${fishId}`), 'Fish Journal rows use shared fish icons');

  await page.locator('.panel-head [data-action="close-panel"]').click();
  await page.keyboard.press('r');
  await page.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent === 'Village Requests');
  const requests = await page.evaluate(() => [...document.querySelectorAll('.request-card .row')]
    .map((row) => row.querySelector('.item-sprite')?.dataset.itemId || ''));
  check(requests.includes('crop:turnip'), 'Village Requests rows use shared crop icons');
  check(errors.length === 0, `fresh profile has zero console/page errors (${errors.length})`);
  if (errors.length) for (const error of errors) console.log(`    - ${error}`);
  await fresh.close();

  // Simulate an old same-version cache whose mapping has one stale rectangle.
  // This is deliberately a cache fixture, not a claim about a physical device.
  console.log('\n=== Old-cache fixture: one stale item rectangle ===');
  const oldCache = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 1280, height: 720 } });
  await seedSave(oldCache);
  const oldPage = await oldCache.newPage();
  const oldErrors = [];
  const oldWarnings = [];
  oldPage.on('console', (message) => {
    if (message.type() === 'error') oldErrors.push(message.text());
    if (message.type() === 'warning') oldWarnings.push(message.text());
  });
  oldPage.on('pageerror', (error) => oldErrors.push(error.message));
  await oldPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await oldPage.evaluate(() => navigator.serviceWorker.ready);
  await oldPage.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 10000 });
  const currentMap = readJson('assets/sprites/items.json');
  currentMap.items.wood.x = 0; // valid-looking rectangle, wrong for the Wood ID
  const mapBase64 = Buffer.from(JSON.stringify(currentMap)).toString('base64');
  await oldPage.evaluate(async ({ base64, base, cacheName }) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const cache = await caches.open(cacheName);
    await cache.put(new URL('./assets/sprites/items.json', base), new Response(bytes, {
      headers: { 'Content-Type': 'application/json' }
    }));
  }, { base64: mapBase64, base: baseUrl, cacheName: `pixel-farmer-v${APP_VERSION}` });
  await oldPage.reload({ waitUntil: 'networkidle' });
  await oldPage.waitForFunction(() => document.body.classList.contains('item-atlas-ready'), { timeout: 10000 });
  const warningText = oldWarnings.join('\n');
  check(oldWarnings.length === 1 && warningText.includes('wood'), 'stale cache emits one warning naming the exact broken ID (wood)');
  await oldPage.click('#btn-play-guest');
  await oldPage.waitForSelector('#screen-game:not(.hidden)');
  if (await oldPage.locator('.panel').count()) {
    await oldPage.locator('.panel-head [data-action="close-panel"]').click().catch(() => {});
  }
  await oldPage.keyboard.press('i');
  await oldPage.waitForFunction(() => document.querySelector('#active-panel-title')?.textContent === 'Inventory');
  const oldIcons = await oldPage.evaluate(() => {
    const icons = [...document.querySelectorAll('.inventory-group .item-sprite')];
    const get = (id) => icons.find((icon) => icon.dataset.itemId === id);
    const wood = get('wood');
    const axe = get('axe');
    return {
      atlasReady: document.body.classList.contains('item-atlas-ready'),
      woodUsesFallback: !!wood && !wood.classList.contains('atlas-ready')
        && !!wood.querySelector('.pixel-icon')
        && getComputedStyle(wood.querySelector('.pixel-icon')).visibility !== 'hidden',
      axeRemainsOnAtlas: !!axe && axe.classList.contains('atlas-ready'),
      toastNamesWood: [...document.querySelectorAll('#toast-layer .toast.warn')].some((toast) => toast.textContent.includes('wood'))
    };
  });
  check(oldIcons.atlasReady && oldIcons.woodUsesFallback, 'only Wood falls back in the stale-cache profile');
  check(oldIcons.axeRemainsOnAtlas, 'valid Axe artwork remains on the atlas in the stale-cache profile');
  check(oldIcons.toastNamesWood, 'player sees one warning toast naming the broken ID');
  if (SCREENSHOT_DIR) {
    await oldPage.evaluate(() => {
      const group = [...document.querySelectorAll('.inventory-group')]
        .find((element) => element.querySelector('h3')?.textContent === 'Resources');
      group?.scrollIntoView({ block: 'center' });
      document.querySelectorAll('#toast-layer .toast:not(.warn)').forEach((toast) => toast.remove());
    });
    await oldPage.screenshot({ path: resolve(SCREENSHOT_DIR, 'old-cache-wood-fallback-1280x720.png'), timeout: 30000 });
  }
  check(oldErrors.length === 0, `old-cache profile has zero console/page errors (${oldErrors.length})`);
  if (oldErrors.length) for (const error of oldErrors) console.log(`    - ${error}`);
  await oldCache.close();

  console.log(`\nITEM ART AUDIT SUMMARY: ${failures.length} failure(s), ${itemIds.size} displayable IDs inventoried`);
  if (failures.length) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill('SIGTERM');
}
