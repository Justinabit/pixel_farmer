// Headless checks for the farmer sprite sheet, the zoom/scale maths and the
// fallback renderer. Run automatically with `npm test`.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FARMER_SHEET, DIRECTION_ROWS, rowForDirection, walkColumn, playerFrame,
  playerOrigin, playerRect, canopyFadeAlpha, frameRect, toolOrigin, TOOL_GRIP,
  handForDirection, loadFarmerSheet, createSheetState
} from '../src/art/sheets.js';
import {
  ZOOM_STEPS, isValidZoom, defaultZoom, normalizeZoom, deviceScale, artViewport,
  cssToArt, screenToTile, tileToScreen, cameraTarget
} from '../src/art/view.js';
import { normalizeSettings } from '../src/save.js';
import { zoomControlsHTML } from '../src/ui.js';
import { createRenderer } from '../src/renderer.js';
import { buildData } from '../src/config.js';
import { createNewState } from '../src/state.js';
import { Game } from '../src/game.js';
import { drawWorldScene } from '../src/renderer.js';
import * as Growth from '../src/systems/growth.js';
import { idlePose, walkFps, WALK_POSES, FOOT_TRAVEL } from '../src/art/farmer-motion.js';
import { FakeCanvas, decodePNG, installFakeDOM } from '../tools/pixel-canvas.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const read = (f) => readFileSync(join(root, f), 'utf8');
const readJSON = (f) => JSON.parse(read(f));

console.log('--- farmer sprite sheet + zoom ------------------------------------');

// ---- 1. the PNG really is a 64x128 sheet ---------------------------------
const sheetPath = join(root, 'assets/sprites/farmer.png');
ok(existsSync(sheetPath), 'assets/sprites/farmer.png exists');
const png = readFileSync(sheetPath);
eq([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'farmer.png is a PNG');
eq(png.toString('ascii', 12, 16), 'IHDR', 'farmer.png starts with an IHDR chunk');
const sheetW = png.readUInt32BE(16);
const sheetH = png.readUInt32BE(20);
eq(sheetW, 64, 'farmer.png is 64px wide');
eq(sheetH, 128, 'farmer.png is 128px tall');
eq(png[24], 8, 'farmer.png is 8-bit');
eq(png[25], 6, 'farmer.png has an alpha channel (color type 6)');
eq(png[28], 0, 'farmer.png is not interlaced');
eq(FARMER_SHEET.width, sheetW, 'the loader expects the real sheet width');
eq(FARMER_SHEET.height, sheetH, 'the loader expects the real sheet height');
eq(FARMER_SHEET.cols * FARMER_SHEET.frameW, sheetW, 'columns fill the sheet exactly');
eq(FARMER_SHEET.rows * FARMER_SHEET.frameH, sheetH, 'rows fill the sheet exactly');

// ---- 2. frame layout, read back from the actual pixels -------------------
const sheetImage = decodePNG(png);
const framePixels = (row, col) => {
  const out = new Uint8ClampedArray(16 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 16; x++) {
      const src = ((row * 32 + y) * 64 + col * 16 + x) * 4;
      const dst = (y * 16 + x) * 4;
      out[dst] = sheetImage.data[src];
      out[dst + 1] = sheetImage.data[src + 1];
      out[dst + 2] = sheetImage.data[src + 2];
      out[dst + 3] = sheetImage.data[src + 3];
    }
  }
  return out;
};
const samePixels = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const alphaAt = (pixels, x, y) => pixels[(y * 16 + x) * 4 + 3];

for (let row = 0; row < 4; row++) {
  const stand = framePixels(row, 0);
  const unique = new Set([0, 1, 2, 3].map((col) => Array.from(framePixels(row, col)).join()));
  eq(unique.size, 4, `row ${row}: all four walk poses are distinct`);
  ok(!samePixels(stand, framePixels(row, 1)), `row ${row}: column 1 is a walk step`);
  ok(!samePixels(stand, framePixels(row, 3)), `row ${row}: column 3 is a walk step`);
  eq([alphaAt(stand, 0, 0), alphaAt(stand, 15, 0), alphaAt(stand, 0, 31), alphaAt(stand, 15, 31)],
    [0, 0, 0, 0], `row ${row}: frame corners are transparent`);
}
for (const [dir, row] of Object.entries(DIRECTION_ROWS)) {
  const pixels = framePixels(row, 0);
  ok(!samePixels(pixels, framePixels((row + 1) % 4, 0)), `${dir} row differs from the next row`);
}

// Eyes: the sheet has one bright glint per visible eye. Its x position tells
// the directions apart, which pins the row order (0 down, 1 left, 2 right, 3 up).
const glints = (row) => {
  const pixels = framePixels(row, 0);
  const out = [];
  for (let y = 8; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      if (pixels[i] > 240 && pixels[i + 1] > 235 && pixels[i + 2] > 225 && pixels[i + 3] > 200) out.push({ x, y });
    }
  }
  return out;
};
const downEyes = glints(DIRECTION_ROWS.down);
const leftEyes = glints(DIRECTION_ROWS.left);
const rightEyes = glints(DIRECTION_ROWS.right);
const upEyes = glints(DIRECTION_ROWS.up);
ok(downEyes.length >= 2, 'the down frame shows both eyes');
ok(downEyes.every((e) => e.x > 3 && e.x < 12), 'the down frame eyes are centred');
ok(leftEyes.length >= 1 && leftEyes.every((e) => e.x < 8), 'the left frame eye sits on the left of the head');
ok(rightEyes.length >= 1 && rightEyes.every((e) => e.x > 8), 'the right frame eye sits on the right of the head');
eq(upEyes.length, 0, 'the up frame is the back of the head (no eyes)');

eq(rowForDirection('down'), 0, 'down maps to row 0');
eq(rowForDirection('left'), 1, 'left maps to row 1');
eq(rowForDirection('right'), 2, 'right maps to row 2');
eq(rowForDirection('up'), 3, 'up maps to row 3');
eq(rowForDirection('sideways'), 0, 'an unknown direction falls back to the down row');
for (const [dir, row] of Object.entries(DIRECTION_ROWS)) {
  const rect = frameRect(dir, 2);
  eq(rect, { sx: 32, sy: row * 32, sw: 16, sh: 32 }, `frameRect ${dir} frame 2`);
}
eq(frameRect('out', 5), frameRect('down', 1), 'frame columns wrap inside the sheet');

// ---- 3. walk frame timing ------------------------------------------------
eq(walkColumn(0, true), 0, 'walking starts on the standing frame');
eq(walkColumn(1 / FARMER_SHEET.walkFps, true), 1, 'the walk advances after one speed-matched frame');
eq(walkColumn(2 / FARMER_SHEET.walkFps, true), 2, 'the walk advances after two frames');
eq(walkColumn(3 / FARMER_SHEET.walkFps, true), 3, 'the walk advances after three frames');
eq(walkColumn(4 / FARMER_SHEET.walkFps, true), 0, 'the walk cycle loops after four frames');
eq(walkColumn(12 / FARMER_SHEET.walkFps, true), 0, 'the walk cycle keeps looping over time');
eq(walkColumn(0.3, false), 0, 'standing still always uses frame 0');
eq(walkColumn(0.3, true, true), 0, 'reduced motion always uses frame 0');
eq(walkColumn(0.3, false, true), 0, 'reduced motion while idle uses frame 0');
eq(walkColumn(NaN, true), 0, 'a bad timer value cannot break the frame index');
eq(playerFrame({ dir: 'left', moving: true, walkSeconds: 1 / FARMER_SHEET.walkFps }), { row: 1, col: 1 }, 'playerFrame picks row and frame');
eq(playerFrame({ dir: 'up' }), { row: 3, col: 0 }, 'playerFrame defaults to idle frame 0');
eq(playerFrame({ dir: 'down', moving: true, walkSeconds: 0.3, reducedMotion: true }), { row: 0, col: 0 },
  'playerFrame honours reduced motion');

// ---- 4. draw position keeps the feet where they were ---------------------
eq(playerOrigin(10, 20), { x: 152, y: 296 }, 'player origin follows round(x*16-8), round(y*16-24)');
eq(playerOrigin(13.5, 13.5), { x: 208, y: 192 }, 'player origin at a half tile');
const origin = playerOrigin(7.25, 9.75);
eq(origin.y + 32, Math.round(9.75 * 16) + 8, 'the sprite bottom sits 8px below the tile origin');
eq(playerRect(3, 4), { x: 40, y: 40, w: 16, h: 32 }, 'playerRect is the full 16x32 sprite box');

// ---- 5. canopy fading covers the whole 32px height -----------------------
const crownOverHead = { x: 100, y: 90, w: 32, h: 34 };
ok(canopyFadeAlpha({ x: 104, y: 96, w: 16, h: 32 }, crownOverHead) < 1,
  'a crown over the head fades the tree');
eq(canopyFadeAlpha({ x: 104, y: 96, w: 16, h: 32 }, crownOverHead), 0.42, 'the fade is the usual 42%');
eq(canopyFadeAlpha({ x: 104, y: 96, w: 16, h: 32 }, { x: 200, y: 200, w: 32, h: 34 }), 1,
  'a crown that does not touch the farmer stays opaque');
eq(canopyFadeAlpha(null, crownOverHead), 1, 'no player box means no fade');
// Only the top two rows of the sprite overlap: still a fade.
ok(canopyFadeAlpha({ x: 0, y: 100, w: 16, h: 32 }, { x: 0, y: 90, w: 16, h: 11 }) < 1,
  'even a crown that only covers the hat fades');

// ---- 6. held tools sit in the hand --------------------------------------
for (const dir of ['down', 'left', 'right', 'up']) {
  const at = toolOrigin(dir, { x: 0, y: 0 }, { x: 0, y: 0 });
  const hand = handForDirection(dir);
  eq({ x: at.x + TOOL_GRIP.x, y: at.y + TOOL_GRIP.y }, { x: hand.x, y: hand.y },
    `${dir}: the tool grip lands exactly in the hand`);
  ok(hand.x >= 0 && hand.x <= 16 && hand.y >= 16 && hand.y <= 28,
    `${dir}: the hand is inside the frame and in the arm area`);
}
eq(toolOrigin('left', { x: 0, y: 0 }, { x: 2, y: 3 }).x,
  handForDirection('left').x - TOOL_GRIP.x + 2, 'swing offsets move the grip point');
eq(handForDirection('nope'), handForDirection('down'), 'unknown facings use the down hand');

// ---- 7. zoom and the integer device-pixel scale -------------------------
eq(ZOOM_STEPS, [2, 3, 4], 'the zoom setting offers 2x, 3x and 4x');
ok(isValidZoom(2) && isValidZoom(3) && isValidZoom(4), '2x/3x/4x are valid');
ok(!isValidZoom(1) && !isValidZoom(5) && !isValidZoom('wide') && !isValidZoom(null), 'other zooms are rejected');
eq(defaultZoom(1280), 3, 'desktop defaults to 3x');
eq(defaultZoom(640), 3, 'exactly 640px wide still defaults to 3x');
eq(defaultZoom(639), 2, 'below 640px wide defaults to 2x');
eq(defaultZoom(390), 2, 'phones default to 2x');
eq(normalizeZoom(undefined, 500), 2, 'a missing zoom uses the viewport default');
eq(normalizeZoom(4, 500), 4, 'a saved zoom always wins over the viewport default');

for (const zoom of ZOOM_STEPS) {
  for (const dpr of [1, 1.25, 2, 3]) {
    const scale = deviceScale(zoom, dpr);
    const label = `${zoom}x @ dpr ${dpr}`;
    eq(scale, Math.max(1, Math.round(zoom * dpr)), `${label}: scale = round(zoom*dpr)`);
    ok(Number.isInteger(scale) && scale >= 1, `${label}: scale is a whole number`);
    const view = artViewport(1280, 720, dpr, scale);
    eq(view.scale, scale, `${label}: the viewport keeps the same scale`);
    eq(view.deviceW, Math.round(1280 * dpr), `${label}: the backing store is css*dpr`);
    eq(view.viewW, Math.ceil(view.deviceW / scale), `${label}: the art viewport fits the backing store`);
    ok(view.viewW * scale >= view.deviceW, `${label}: the blit covers the canvas exactly`);
    ok((view.viewW - 1) * scale < view.deviceW, `${label}: no wasted art column`);
    ok(Math.abs(view.cssPerArt * dpr - scale) < 1e-9, `${label}: one art pixel = a whole number of device pixels`);
  }
}

// ---- 8. clicks land on the exact tile ------------------------------------
const COLS = 72;
const ROWS = 44;
for (const zoom of ZOOM_STEPS) {
  for (const dpr of [1, 1.25, 2, 3]) {
    const scale = deviceScale(zoom, dpr);
    const cam = { x: 33 * 16 + 7, y: 21 * 16 + 3 };
    const proj = { camX: cam.x, camY: cam.y, dpr, scale, tile: 16 };
    for (const [tx, ty] of [[0, 0], [1, 0], [5, 9], [33, 21], [40, 30], [71, 43]]) {
      const topLeft = tileToScreen(tx, ty, proj);
      eq(screenToTile(topLeft.x + 0.01, topLeft.y + 0.01, { ...proj, cols: COLS, rows: ROWS }),
        { x: tx, y: ty }, `${zoom}x @ ${dpr}: the tile's top-left corner clicks its tile`);
      const centre = tileToScreen(tx + 0.5, ty + 0.5, proj);
      eq(screenToTile(centre.x, centre.y, { ...proj, cols: COLS, rows: ROWS }),
        { x: tx, y: ty }, `${zoom}x @ ${dpr}: the tile centre clicks its tile`);
      const near = tileToScreen(tx + 0.99, ty + 0.99, proj);
      eq(screenToTile(near.x, near.y, { ...proj, cols: COLS, rows: ROWS }),
        { x: tx, y: ty }, `${zoom}x @ ${dpr}: the far corner still clicks its tile`);
    }
    // Just left of a tile edge belongs to the previous tile.
    const edge = tileToScreen(10, 10, proj);
    eq(screenToTile(edge.x - 0.5, edge.y - 0.5, { ...proj, cols: COLS, rows: ROWS }),
      { x: 9, y: 9 }, `${zoom}x @ ${dpr}: a click before the edge hits the previous tile`);
    // Off-map clicks are ignored instead of wrapping.
    eq(screenToTile(-500, -500, { camX: 0, camY: 0, dpr, scale, cols: COLS, rows: ROWS, tile: 16 }),
      null, `${zoom}x @ ${dpr}: clicks outside the world return null`);
  }
}
eq(cssToArt(0, 0, { camX: 100, camY: 50, dpr: 1, scale: 3 }), { x: 100, y: 50 },
  'cssToArt maps the viewport corner to the camera');

// ---- 9. camera: the farmer stays in the 20%-80% band at 4x ---------------
const config = readJSON('data/config.json');
const house = config.structures.find((st) => st.id === 'house');
for (const [cssW, cssH, dpr] of [[1440, 900, 1], [1280, 720, 1.25], [1920, 1080, 2], [390, 844, 2], [1024, 600, 1]]) {
  const scale = deviceScale(4, dpr);
  const view = artViewport(cssW, cssH, dpr, scale);
  const x = config.player.x * 16;
  const y = config.player.y * 16;
  const target = cameraTarget({
    x, y, viewW: view.viewW, viewH: view.viewH,
    worldW: config.world.cols * 16, worldH: config.world.rows * 16,
    farmhouse: house, tile: 16
  });
  const headY = (y - 24 - target.y) / view.viewH;
  const feetY = (y + 8 - target.y) / view.viewH;
  const label = `4x @ dpr ${dpr} (${cssW}x${cssH})`;
  ok(headY >= 0.2 - 1e-9 && headY <= 0.8 + 1e-9, `${label}: the head stays inside 20%-80% (${headY.toFixed(2)})`);
  ok(feetY >= 0.2 - 1e-9 && feetY <= 0.8 + 1e-9, `${label}: the feet stay inside 20%-80% (${feetY.toFixed(2)})`);
  ok(target.y >= 0 && target.y <= config.world.rows * 16 - view.viewH, `${label}: the camera stays on the map`);
  ok(target.x >= 0 && target.x <= config.world.cols * 16 - view.viewW, `${label}: the camera stays on the map (x)`);
}
// Far from the house the camera simply centres on the farmer.
{
  const target = cameraTarget({
    x: 40 * 16, y: 30 * 16, viewW: 320, viewH: 180,
    worldW: 72 * 16, worldH: 44 * 16, farmhouse: house, tile: 16
  });
  eq(target.x, 40 * 16 - 160, 'the camera centres horizontally away from the house');
}

// ---- 10. the loader fails soft ------------------------------------------
const fakeImage = (width, height, mode = 'load') => {
  const img = { naturalWidth: width, naturalHeight: height, width, height, onload: null, onerror: null };
  Object.defineProperty(img, 'src', {
    set() {
      if (mode === 'load') setTimeout(() => img.onload?.(), 0);
      else if (mode === 'error') setTimeout(() => img.onerror?.(), 0);
      // mode 'hang' never settles
    }
  });
  return img;
};

const warnings = [];
const warn = (m) => warnings.push(m);
{
  const sheet = await loadFarmerSheet({ createImage: () => fakeImage(64, 128), warn, timeoutMs: 50 });
  eq(sheet.status, 'ready', 'a 64x128 image loads');
  ok(sheet.ready && sheet.image && sheet.image.naturalWidth === 64, 'the ready sheet exposes its image');
  eq(warnings.length, 0, 'a successful load logs nothing');
}
{
  warnings.length = 0;
  const sheet = await loadFarmerSheet({ createImage: () => fakeImage(32, 64), warn, timeoutMs: 50 });
  eq(sheet.status, 'failed', 'a wrong-sized image fails');
  eq(sheet.ready, false, 'a wrong-sized image is not used');
  eq(sheet.image, null, 'a wrong-sized image is dropped');
  eq(warnings.length, 1, 'a wrong size logs exactly one warning');
  ok(/farmer\.png/.test(warnings[0]) && /32x64/.test(warnings[0]), 'the warning names the file and the size');
}
{
  warnings.length = 0;
  const sheet = await loadFarmerSheet({ createImage: () => fakeImage(0, 0), warn, timeoutMs: 50 });
  eq(sheet.status, 'failed', 'an image that cannot decode fails');
  eq(warnings.length, 1, 'a decode failure logs exactly one warning');
}
{
  warnings.length = 0;
  const sheet = await loadFarmerSheet({ createImage: () => fakeImage(64, 128, 'error'), warn, timeoutMs: 50 });
  eq(sheet.status, 'failed', 'a missing file fails');
  eq(warnings.length, 1, 'a missing file logs exactly one warning');
  ok(/built-in farmer/.test(warnings[0]), 'the warning says the built-in farmer is used');
}
{
  warnings.length = 0;
  const sheet = await loadFarmerSheet({ createImage: () => fakeImage(64, 128, 'hang'), warn, timeoutMs: 10 });
  eq(sheet.status, 'failed', 'a hanging load times out instead of freezing the game');
  eq(warnings.length, 1, 'a timeout logs exactly one warning');
}
{
  warnings.length = 0;
  const sheet = await loadFarmerSheet({ createImage: () => null, warn, timeoutMs: 10 });
  eq(sheet.status, 'unavailable', 'no Image constructor is not an error');
  eq(warnings.length, 0, 'the headless environment logs nothing');
  eq(sheet.ready, false, 'an unavailable sheet is not ready');
}
eq(createSheetState({ ready: true }).ready, true, 'sheet state can be pre-marked ready');

// ---- 11. drawWorldScene works with and without the sheet ----------------
installFakeDOM(Object.fromEntries(
  [...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
    .map((m) => [m[1], m[2]])
));
const theme = Object.fromEntries(
  [...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
    .map((m) => [m[1], m[2]])
);
const data = buildData({
  config: readJSON('data/config.json'), crops: readJSON('data/crops.json'),
  items: readJSON('data/items.json'), levels: readJSON('data/levels.json'),
  rebirth: readJSON('data/rebirth.json'), npcs: readJSON('data/npcs.json')
});

function quietGame(x = 47.5, y = 34.5, dir = 'down') {
  const state = createNewState(data, { username: 'sprite-test', slot: 0 });
  state.time.minutes = 10 * 60;
  state.player.x = x;
  state.player.y = y;
  state.player.dir = dir;
  for (let ty = Math.floor(y) - 4; ty <= Math.floor(y) + 4; ty++) {
    for (let tx = Math.floor(x) - 4; tx <= Math.floor(x) + 4; tx++) {
      const tile = state.tiles[ty * state.cols + tx];
      if (tile) tile.object = null;
    }
  }
  return new Game(data, state);
}
const renderScene = (game, opts = {}, view = { x: 40 * 16, y: 28 * 16, w: 16 * 16, h: 12 * 16 }) => {
  const canvas = new FakeCanvas();
  canvas.width = view.w;
  canvas.height = view.h;
  drawWorldScene(canvas.getContext('2d'), game, data, theme, 9.5, [], view,
    { reducedMotion: false, ...opts });
  return canvas;
};

const gameA = quietGame();
const beforeA = JSON.stringify(gameA.s);
const fallbackShot = renderScene(gameA);
ok(fallbackShot.data.some((v, i) => i % 4 === 3 && v > 0), 'the fallback farmer still draws in headless mode');
eq(JSON.stringify(gameA.s), beforeA, 'drawing the fallback never mutates game state');

// A solid-colour sheet makes the drawn sprite box measurable.
const solid = new FakeCanvas();
solid.width = 64;
solid.height = 128;
for (let i = 0; i < solid.data.length; i += 4) {
  solid.data[i] = 1; solid.data[i + 1] = 2; solid.data[i + 2] = 3; solid.data[i + 3] = 255;
}
const sheet = { ...FARMER_SHEET, ready: true, status: 'ready', image: solid };
const gameB = quietGame();
const beforeB = JSON.stringify(gameB.s);
const sheetShot = renderScene(gameB, { playerSheet: sheet });
const expect = playerOrigin(gameB.s.player.x, gameB.s.player.y);
const viewB = { x: 40 * 16, y: 28 * 16 };
const px = (canvas, ax, ay) => {
  const i = ((ay - viewB.y) * canvas.width + (ax - viewB.x)) * 4;
  return [canvas.data[i], canvas.data[i + 1], canvas.data[i + 2]];
};
eq(px(sheetShot, expect.x + 8, expect.y + 16), [1, 2, 3], 'the sheet is drawn at native 16x32 in the computed box');
eq(px(sheetShot, expect.x, expect.y), [1, 2, 3], 'the sprite box starts at round(x*16-8), round(y*16-24)');
eq(px(sheetShot, expect.x + 15, expect.y + 31), [1, 2, 3], 'the sprite box is exactly 16x32');
ok(px(sheetShot, expect.x - 1, expect.y + 16).join() !== '1,2,3', 'nothing is drawn left of the 16px frame');
ok(px(sheetShot, expect.x + 16, expect.y + 16).join() !== '1,2,3', 'nothing is drawn right of the 16px frame');
ok(px(sheetShot, expect.x + 8, expect.y - 1).join() !== '1,2,3', 'nothing is drawn above the 32px frame');
ok(px(sheetShot, expect.x + 8, expect.y + 32).join() !== '1,2,3', 'nothing is drawn below the 32px frame');
eq(JSON.stringify(gameB.s), beforeB, 'the sheet pass leaves game state untouched');
ok(!fallbackShot.data.every((v, i) => v === sheetShot.data[i]), 'the sheet and the fallback draw different pixels');

// A sheet that is not ready (or missing) must fall back, not crash.
for (const [label, opt] of [
  ['missing sheet', {}],
  ['not ready', { playerSheet: { ...FARMER_SHEET, ready: false, image: solid } }],
  ['failed sheet', { playerSheet: { ...FARMER_SHEET, ready: false, status: 'failed', image: null } }]
]) {
  const shot = renderScene(quietGame(), opt);
  ok(shot.data.some((v, i) => i % 4 === 3 && v > 0), `${label}: the scene still renders`);
}

// Render at display refresh rates while movement updates at the loop's 60 Hz.
// Observe actual source-frame selections, not just the standalone frame helper.
for (const hz of [60, 120, 144]) {
  const g = quietGame();
  const canvas = new FakeCanvas();
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const view = { x: 46 * 16, y: 33 * 16, w: 64, h: 64 };
  let col = -1;
  ctx.drawImage = (image, ...args) => {
    if (image === solid) col = args[0] / FARMER_SHEET.frameW;
  };
  const draw = (t, reducedMotion = false, fx = []) => {
    drawWorldScene(ctx, g, data, theme, t, fx, view,
      { playerSheet: sheet, reducedMotion });
    return col;
  };
  draw(10);
  let updates = 0;
  const seen = new Set();
  for (let frame = 1; frame <= hz; frame++) {
    const due = Math.floor(frame * 60 / hz + 1e-9);
    while (updates < due) { g.s.player.x += 0.01; updates++; }
    seen.add(draw(10 + frame / hz));
    if (frame > hz / 3) {
      const elapsed = (frame - Math.ceil(hz / 60) + 1) / hz;
      const expected = walkColumn(elapsed);
      // Allow floating-point rounding at an exact frame boundary.
      const previous = walkColumn(elapsed - 1e-9);
      ok(col === expected || col === previous,
        `${hz} Hz: frame ${frame} tracks elapsed walking time without resets`);
    }
  }
  eq([...seen].sort(), [0, 1, 2, 3], `${hz} Hz: all four walking columns play`);
  eq(draw(11.02), walkColumn(1.02 - (Math.ceil(hz / 60) - 1) / hz), `${hz} Hz: a brief no-update gap preserves the cycle`);
  eq(draw(11.12), 0, `${hz} Hz: a stopped or blocked farmer returns to standing`);
  g.s.player.x += 0.01;
  eq(draw(11.14, true), 0, `${hz} Hz: reduced motion holds standing even when moving`);
}

// Speed matching, planted-foot geometry, and subtle time-based idle poses.
eq(walkFps(data.config.player.speed, 16), FARMER_SHEET.walkFps, 'cadence matches current game speed');
eq(walkFps(2.6, 16), FARMER_SHEET.walkFps / 2, 'cadence follows speed, not refresh rate');
for (const [a, b, foot] of [[0, 1, 'left'], [2, 3, 'right']]) {
  eq(WALK_POSES[a][foot] - WALK_POSES[b][foot], FOOT_TRAVEL,
    `${foot} stance retreats one frame of ground travel`);
  eq(WALK_POSES[a][`${foot}Lift`], WALK_POSES[b][`${foot}Lift`],
    `${foot} stance stays grounded while the body bounces`);
  eq(WALK_POSES[b].bounce - WALK_POSES[a].bounce, -1, 'passing pose lifts body one pixel');
}
eq(idlePose(0), { breathe: 0, blink: false }, 'idle begins at rest');
eq(idlePose(3), { breathe: -1, blink: false }, 'breathing is a subtle one-pixel inhale');
eq(idlePose(5.5), { breathe: 0, blink: true }, 'idle includes a short blink');
eq(idlePose(5.6).blink, false, 'eyes promptly reopen');
for (const t of [0, 3, 5.5, 13, 123.4]) {
  eq(idlePose(t, true), { breathe: 0, blink: false }, 'reduced motion disables every idle component');
  eq(idlePose(t, false, true), { breathe: 0, blink: false }, 'walking does not play idle poses');
}
const idleImage = decodePNG(readFileSync(join(root, 'assets/sprites/farmer_idle.png')));
eq([idleImage.width, idleImage.height], [64, 128], 'idle sheet retains the 16x32, 4x4 layout');
const idlePixel = (col, row, x, y) => [...idleImage.data.slice(((row * 32 + y) * 64 + col * 16 + x) * 4, ((row * 32 + y) * 64 + col * 16 + x) * 4 + 4)];
for (const [row, eyes] of [[0, [5, 10]], [1, [4]], [2, [11]]]) {
  for (const x of eyes) ok(!samePixels(idlePixel(0, row, x, 10), idlePixel(2, row, x, 10)),
    `idle row ${row}: blink actually closes the visible eye at x=${x}`);
}
eq(idlePixel(0, 0, 5, 0)[3], 0, 'resting hat leaves the top pixel empty');
eq(idlePixel(1, 0, 5, 0)[3], 255, 'inhale lifts the hat exactly one pixel');
for (let row = 0; row < 4; row++) {
  for (let col = 1; col < 4; col++) {
    for (let y = 26; y < 32; y++) {
      const start = ((row * 32 + y) * 64) * 4;
      eq([...idleImage.data.slice(start, start + 64)],
        [...idleImage.data.slice(start + col * 64, start + (col + 1) * 64)],
        `idle row ${row}, column ${col}: breathing/blinking never moves feet at y=${y}`);
    }
  }
}
{
  const g = quietGame(), saved = JSON.stringify(g.s);
  const canvas = new FakeCanvas(); canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const idleSheet = { ...sheet, image: idleImage };
  let column = -1;
  ctx.drawImage = (image, ...args) => { if (image === idleImage) column = args[0] / 16; };
  const view = { x: 46 * 16, y: 33 * 16, w: 64, h: 64 };
  for (const [t, reducedMotion, expected] of [[0, false, 0], [3, false, 1], [5.5, false, 2], [3, true, 0], [5.5, true, 0]]) {
    drawWorldScene(ctx, g, data, theme, t, [], view,
      { playerSheet: sheet, playerIdleSheet: idleSheet, reducedMotion });
    eq(column, expected, `renderer selects idle column ${expected} at ${t}s, reduced=${reducedMotion}`);
  }
  eq(JSON.stringify(g.s), saved, 'idle animation does not enter save state');
  let fallbackDrawn = false;
  ctx.drawImage = (image) => { if (image === solid) fallbackDrawn = true; };
  drawWorldScene(ctx, g, data, theme, 6, [], view,
    { playerSheet: sheet, playerIdleSheet: { ready: false, image: null } });
  ok(fallbackDrawn, 'missing idle image falls back safely to the walk sheet');
}

// Both particle and floating-text x coordinates arrive already centred by addFx.
{
  const g = quietGame();
  const canvas = new FakeCanvas();
  canvas.width = 64; canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const view = { x: 46 * 16, y: 33 * 16, w: 64, h: 64 };
  const draws = [];
  const texts = [];
  ctx.drawImage = (...args) => draws.push(args);
  ctx.fillText = (...args) => texts.push(args);
  const f = { x: 47.5, y: 34.5, life: 1, maxLife: 1, kind: 'chip', ox: 0, oy: 0 };
  drawWorldScene(ctx, g, data, theme, 10, [f], view, { reducedMotion: true });
  const particle = draws.at(-1);
  eq(particle[1], f.x * 16 - 4, 'hit particle is centred on the originating tile, not half a tile right');
  drawWorldScene(ctx, g, data, theme, 10, [{ ...f, text: '+1 Wood' }], view,
    { reducedMotion: true });
  eq(texts.at(-1)[1], f.x * 16, 'floating text is centred on the originating tile');
  eq(texts.at(-2)[1], f.x * 16 + 1, 'floating text shadow retains its one-pixel offset');
}

// ---- 12. zoom persists with the other settings --------------------------
eq(normalizeSettings({}, 1280).zoom, 3, 'old settings on desktop get 3x');
eq(normalizeSettings({}, 420).zoom, 2, 'old settings on a phone get 2x');
eq(normalizeSettings({ volume: 0.2, muted: true, ambient: false, reducedMotion: true }, 1280),
  {
    volume: 0.2, muted: true, ambient: false, reducedMotion: true,
    zoom: 3, textSize: 'normal', touchMode: 'dpad', leftHanded: false, minimap: 'auto', renderQuality: 'normal',
    cutsceneMode: 'full'
  },
  'existing settings are kept and zoom, textSize, touch, minimap, renderQuality and cutsceneMode defaults are added');
eq(normalizeSettings({ volume: 0.2, muted: true, ambient: false, reducedMotion: false, zoom: 4 }, 420).zoom,
  4, 'a saved zoom always wins over the viewport default');
eq(normalizeSettings({ zoom: 9 }, 1280).zoom, 3, 'an invalid saved zoom falls back to the default');
eq(normalizeSettings({ zoom: '2' }, 1280).zoom, 2, 'a stringified zoom is accepted');

const zoomHTML = zoomControlsHTML({ zoom: 3 });
for (const z of ZOOM_STEPS) {
  ok(zoomHTML.includes(`data-action="set-zoom" data-zoom="${z}"`), `the settings panel offers ${z}x`);
}
ok(/data-zoom="3" aria-pressed="true"/.test(zoomHTML), 'the current zoom is marked pressed');
ok(/data-zoom="2" aria-pressed="false"/.test(zoomHTML), 'other zoom buttons are not pressed');

// ---- 13. the live renderer shares one integer scale ---------------------
function makeRenderer({ cssW, cssH, dpr, zoom, sheet: withSheet }) {
  installFakeDOM(theme);
  globalThis.window.devicePixelRatio = dpr;
  globalThis.window.addEventListener = () => {};
  const canvas = new FakeCanvas();
  canvas.parentElement = { getBoundingClientRect: () => ({ width: cssW, height: cssH }) };
  canvas.style = {};
  const minimap = new FakeCanvas();
  minimap.width = 180;
  minimap.height = 110;
  const renderer = createRenderer(canvas, data, {
    minimap, reducedMotion: false, playerSheet: withSheet ? sheet : null, zoom
  });
  return { renderer, minimap, canvas };
}

for (const zoom of ZOOM_STEPS) {
  for (const dpr of [1, 1.25, 2]) {
    const cssW = 1200;
    const cssH = 780;
    const { renderer, minimap, canvas } = makeRenderer({ cssW, cssH, dpr, zoom, sheet: true });
    const label = `${zoom}x @ dpr ${dpr}`;
    eq(renderer.zoom, zoom, `${label}: the renderer applies the zoom setting`);
    const scale = deviceScale(zoom, dpr);
    eq(renderer.scale, scale, `${label}: the renderer uses the integer scale`);
    const g = quietGame();
    renderer.render(g, 1000, []);
    const view = renderer.viewport;
    eq(view.dpr, dpr, `${label}: the renderer tracks the device pixel ratio`);
    eq(view.scale, scale, `${label}: the viewport reports the same scale`);
    ok(view.w * scale >= Math.round(cssW * dpr), `${label}: the offscreen buffer covers the canvas`);
    eq(canvas.width, Math.round(cssW * dpr), `${label}: the canvas backing store is css*dpr`);
    const blit = canvas.getContext('2d').lastDraw;
    eq(blit.src.w, view.w, `${label}: the blit reads one art pixel per source pixel`);
    eq(blit.dst.w, view.w * scale, `${label}: the blit writes a whole number of device pixels per art pixel`);
    eq(blit.dst.w / blit.src.w, scale, `${label}: no fractional stretch in the final blit`);
    eq(blit.dst.h / blit.src.h, scale, `${label}: rows use the same integer scale`);
    // Click accuracy through the real renderer (input.js uses this path).
    const cam = renderer.camera;
    eq(renderer.screenToTile(renderer.tileToScreen(40, 30).x + 0.5, renderer.tileToScreen(40, 30).y + 0.5),
      { x: 40, y: 30 }, `${label}: clicking the centre of tile 40,30 hits tile 40,30`);
    renderer.drawMinimap(g, minimap);
    ok(minimap.data.some((v, i) => i % 4 === 3 && v > 0), `${label}: the minimap draws with the same scale`);
    ok(renderer.drawMinimap(g, { width: 10, height: 10 }) === undefined, `${label}: a canvas without a context is ignored`);
    const arrowTile = { x: Math.floor(cam.x / 16) + 2, y: Math.floor(cam.y / 16) + 2 };
    const at = renderer.tileToScreen(arrowTile.x + 0.5, arrowTile.y + 0.5);
    eq(renderer.screenToTile(at.x, at.y), arrowTile, `${label}: on-screen clicks hit their tile`);
    // Zoom changes apply immediately, without a reload.
    const next = zoom === 4 ? 2 : zoom + 1;
    if (zoom === 4) {
      // Settle the camera through the real render loop and re-check the band.
      for (let i = 1; i <= 40; i++) renderer.render(g, 1000 + i * 16, []);
      const settled = renderer.camera;
      const playerY = g.s.player.y * 16;
      const head = (playerY - 24 - settled.y) / renderer.viewport.h;
      const feet = (playerY + 8 - settled.y) / renderer.viewport.h;
      ok(head >= 0.2 - 0.02 && head <= 0.8 + 0.02, `${label}: settled camera keeps the head in 20%-80% (${head.toFixed(2)})`);
      ok(feet >= 0.2 - 0.02 && feet <= 0.8 + 0.02, `${label}: settled camera keeps the feet in 20%-80% (${feet.toFixed(2)})`);
    }
    ok(renderer.setZoom(next), `${label}: changing the zoom succeeds`);
    eq(renderer.zoom, next, `${label}: the new zoom is active`);
    eq(renderer.scale, deviceScale(next, dpr), `${label}: the scale updates with the zoom`);
    eq(renderer.setZoom(9), false, `${label}: invalid zooms are rejected`);
  }
}
// Below 640 CSS px the default is 2x when no zoom is passed.
{
  const { renderer } = makeRenderer({ cssW: 420, cssH: 640, dpr: 2, zoom: undefined, sheet: false });
  eq(renderer.zoom, 2, 'a narrow viewport with no saved zoom renders at 2x');
}

// ---- tall crops join the y-sorted pass ------------------------------------
// Corn rises above its tile. Sorted by the feet, it must be drawn behind a
// farmer standing south of it and in front of a farmer standing north.
{
  const cropX = 47, cropY = 33;
  const view = { x: 44 * 16, y: 30 * 16, w: 8 * 16, h: 8 * 16 };
  const playerSheet = { ...FARMER_SHEET, ready: true, status: 'ready', image: solid };
  const renderSorted = (playerY) => {
    const g = quietGame(47.5, playerY, 'down');
    const tile = g.s.tiles[cropY * g.s.cols + cropX];
    tile.object = null; tile.tilled = true;
    tile.crop = Growth.createCrop('corn');
    tile.crop.progress = data.cropsById.corn.daysToMature;
    const canvas = new FakeCanvas();
    canvas.width = view.w; canvas.height = view.h;
    const ctx = canvas.getContext('2d');
    const calls = [];
    ctx.drawImage = (image, ...args) => { calls.push({ image, args }); };
    drawWorldScene(ctx, g, data, theme, 9.5, [], view,
      { playerSheet, reducedMotion: true });
    const crop = calls.find((c) => c.image !== solid && c.image.width === 16 && c.image.height === 28);
    const player = calls.find((c) => c.image === solid);
    return { crop, player, calls };
  };
  const dy = cropY * 16 + 16 - 28;
  const south = renderSorted(34.5);
  ok(south.crop && south.player, 'a ripe corn sprite and the farmer both draw');
  eq(south.crop.args, [cropX * 16, dy, 16, 28], 'a tall crop is bottom-aligned to its tile');
  ok(south.crop.args[1] < cropY * 16, 'a tall crop rises above its tile');
  ok(south.calls.indexOf(south.crop) < south.calls.indexOf(south.player),
    'a crop behind the farmer (far side) draws first');
  const north = renderSorted(32.5);
  ok(north.crop && north.player, 'the scene still draws with the farmer north of the crop');
  ok(north.calls.indexOf(north.player) < north.calls.indexOf(north.crop),
    'a crop in front of the farmer (near side) draws last');
}

console.log(`SPRITES + ZOOM: ${checks} ASSERTIONS PASSED\n`);
