// Close-up contact sheet for the farmer sheet integration.
// Usage: node tools/player-check.mjs
// Writes docs/screenshots/raw/player-*.png: frame grid, holdings per direction and
// a tree-overlap / zoom sanity strip. Headless only, no browser needed.

import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeCanvas, decodePNG, encodePNG, installFakeDOM } from './pixel-canvas.mjs';

const root = new URL('..', import.meta.url).pathname;
const css = readFileSync(join(root, 'styles/theme.css'), 'utf8');
const theme = {};
for (const m of css.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)) theme[m[1]] = m[2];
installFakeDOM(theme);
globalThis.window.addEventListener = () => {};

const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const { buildData } = await import('../src/config.js');
const { createNewState } = await import('../src/state.js');
const { Game } = await import('../src/game.js');
const { drawWorldScene } = await import('../src/renderer.js');
const { FARMER_SHEET, DIRECTION_ROWS, frameRect } = await import('../src/art/sheets.js');

const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
});

const sheetPath = join(root, 'assets', 'sprites', 'farmer.png');
if (!existsSync(sheetPath)) {
  console.error('assets/sprites/farmer.png is missing');
  process.exit(1);
}
const sheetImage = decodePNG(readFileSync(sheetPath));
const playerSheet = { ...FARMER_SHEET, ready: true, status: 'ready', image: sheetImage };
const outDir = join(root, 'screenshots', 'raw');
mkdirSync(outDir, { recursive: true });

const px = (ctx, x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
const label = (ctx, text, x, y, color = theme['--color-white']) => {
  ctx.fillStyle = color;
  ctx.font = '8px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
};

// ---- 1. sheet frames, scaled 4x with labels --------------------------------
{
  const S = 4, CW = 16 * S + 18, CH = 32 * S + 12;
  const canvas = new FakeCanvas();
  canvas.width = CW * 4 + 18;
  canvas.height = CH * 4 + 22;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  px(ctx, 0, 0, canvas.width, canvas.height, theme['--color-grass-dark']);
  const names = Object.keys(DIRECTION_ROWS);
  for (let row = 0; row < 4; row++) {
    label(ctx, `${names[row].toUpperCase()} · ROW ${row}`, 4, row * CH + 10 + 16, theme['--color-gold']);
    for (let col = 0; col < 4; col++) {
      const x = 6 + col * CW;
      const y = 22 + row * CH;
      px(ctx, x - 2, y - 2, 16 * S + 4, 32 * S + 4, theme['--color-ink']);
      const f = frameRect(names[row], col);
      ctx.drawImage(sheetImage, f.sx, f.sy, f.sw, f.sh, x, y, 16 * S, 32 * S);
      label(ctx, `C${col}`, x, y + 32 * S + 7, theme['--color-cream']);
    }
  }
  writeFileSync(join(outDir, 'player-frames.png'), encodePNG(canvas.width, canvas.height, canvas.data));
  console.log('wrote docs/screenshots/raw/player-frames.png');
}

// ---- 2. in-world close-ups -------------------------------------------------
const SPOT = { x: 47.5, y: 34.5 };

function makeGame({ dir = 'down', tool = 0, x = SPOT.x, y = SPOT.y, object = null, objectAt = null } = {}) {
  const state = createNewState(data, { username: 'player-check', slot: 0 });
  state.time.season = 0;
  state.time.minutes = 10 * 60;
  state.player.x = x;
  state.player.y = y;
  state.player.dir = dir;
  state.activeTool = tool;
  // Clear a quiet patch so the contact sheet shows the farmer, not the woods.
  for (let ty = Math.floor(y) - 4; ty <= Math.floor(y) + 4; ty++) {
    for (let tx = Math.floor(x) - 4; tx <= Math.floor(x) + 4; tx++) {
      const tile = state.tiles[ty * state.cols + tx];
      if (tile) tile.object = null;
    }
  }
  if (object) {
    const at = objectAt || { x: Math.floor(x), y: Math.floor(y) + 1 };
    const tile = state.tiles[at.y * state.cols + at.x];
    if (tile) tile.object = { kind: object, hp: 3, v: 1 };
  }
  return new Game(data, state);
}

function scene(game, view, fx = []) {
  const canvas = new FakeCanvas();
  canvas.width = view.w;
  canvas.height = view.h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawWorldScene(ctx, game, data, theme, 9.5, fx, view, { reducedMotion: false, playerSheet });
  return canvas;
}

const TOOLS = ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer', 'shovel'];
const DIRS = ['down', 'left', 'right', 'up'];

const VIEW = { x: SPOT.x * 16 - 16, y: SPOT.y * 16 - 28, w: 48, h: 56 };

function cropShot(game, swing) {
  const fx = swing ? [{ kind: 'swing', tool: swing, life: 0.15, maxLife: 0.3 }] : [];
  return scene(game, VIEW, fx);
}

function toolSheet(name, withSwing) {
  const S = 3, CW = VIEW.w * S + 8, CH = VIEW.h * S + 6;
  const canvas = new FakeCanvas();
  canvas.width = CW * DIRS.length + 56;
  canvas.height = CH * TOOLS.length + 20;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  px(ctx, 0, 0, canvas.width, canvas.height, theme['--color-grass-dark']);
  DIRS.forEach((d, i) => label(ctx, d.toUpperCase(), 58 + i * CW + 12, 12, theme['--color-gold']));
  TOOLS.forEach((tool, row) => {
    const index = data.config.hotbar.indexOf(tool);
    label(ctx, withSwing ? `${tool} SWING` : `${tool} HELD`, 3, 24 + row * CH + CH / 2, theme['--color-cream']);
    DIRS.forEach((dir, col) => {
      const game = makeGame({ dir, tool: index });
      const cell = cropShot(game, withSwing ? tool : null);
      const x = 56 + col * CW;
      const y = 24 + row * CH;
      px(ctx, x, y, VIEW.w * S, VIEW.h * S, theme['--color-ink']);
      ctx.drawImage(cell, 0, 0, VIEW.w, VIEW.h, x, y, VIEW.w * S, VIEW.h * S);
    });
  });
  writeFileSync(join(outDir, `player-${name}.png`), encodePNG(canvas.width, canvas.height, canvas.data));
  console.log(`wrote docs/screenshots/raw/player-${name}.png`);
}

toolSheet('tools-held', false);
toolSheet('tools-swing', true);

// ---- 3. walking behind a tree + zoom strip --------------------------------
{
  // Player one tile north of a tree: the crown must fade so the farmer reads.
  // Farmer one tile north of the tree: the crown reaches his head, so the
  // fade has to consider the full 32px sprite, not just the tile at his feet.
  const treeTile = { x: Math.floor(SPOT.x), y: Math.floor(SPOT.y) + 1 };
  const game = makeGame({
    dir: 'up', tool: 0, y: SPOT.y - 1, object: 'tree', objectAt: treeTile
  });
  const view = { x: (treeTile.x - 5) * 16, y: (treeTile.y - 6) * 16, w: 12 * 16, h: 12 * 16 };
  const shot = scene(game, view, [{ kind: 'swing', tool: 'axe', life: 0.12, maxLife: 0.3 }]);
  writeFileSync(join(outDir, 'player-behind-tree.png'), encodePNG(shot.width, shot.height, shot.data));
  console.log('wrote docs/screenshots/raw/player-behind-tree.png');

  // Integer nearest-neighbour zoom of the same view for 2x/3x/4x comparison.
  const scales = [2, 3, 4];
  const cell = { w: view.w * 4, h: view.h * 4 };
  const canvas = new FakeCanvas();
  canvas.width = cell.w * scales.length + 8 * (scales.length - 1);
  canvas.height = cell.h + 20;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  px(ctx, 0, 0, canvas.width, canvas.height, theme['--color-ink']);
  scales.forEach((scale, i) => {
    const x = i * (cell.w + 8);
    ctx.drawImage(shot, 0, 0, shot.width, shot.height, x, 20, view.w * scale, view.h * scale);
    label(ctx, `${scale}X / INTEGER SCALE`, x + 4, 8, theme['--color-gold']);
  });
  writeFileSync(join(outDir, 'player-zoom.png'), encodePNG(canvas.width, canvas.height, canvas.data));
  console.log('wrote docs/screenshots/raw/player-zoom.png');
}

// ---- 4. renderer-level screenshots: zoom, night rain, mobile --------------
{
  const { createRenderer } = await import('../src/renderer.js');
  const shots = [
    { name: 'screen-day-3x', cssW: 640, cssH: 360, dpr: 2, zoom: 3, hour: 10, weather: 'sun' },
    { name: 'screen-night-rain-3x', cssW: 640, cssH: 360, dpr: 2, zoom: 3, hour: 22, weather: 'rain' },
    { name: 'screen-mobile-2x', cssW: 390, cssH: 640, dpr: 2, zoom: 2, hour: 9, weather: 'rain' }
  ];
  for (const spec of shots) {
    globalThis.window.devicePixelRatio = spec.dpr;
    globalThis.window.addEventListener = () => {};
    const canvas = new FakeCanvas();
    canvas.parentElement = { getBoundingClientRect: () => ({ width: spec.cssW, height: spec.cssH }) };
    canvas.style = {};
    const minimap = new FakeCanvas();
    minimap.width = 180;
    minimap.height = 110;
    const renderer = createRenderer(canvas, data, {
      minimap, reducedMotion: false, playerSheet, zoom: spec.zoom
    });
    const game = makeGame({ dir: 'down', tool: 0, x: 30.5, y: 25.5 });
    game.s.time.minutes = spec.hour * 60;
    game.s.weather = spec.weather;
    // Let the camera settle and the weather particles populate.
    for (let i = 1; i <= 90; i++) renderer.render(game, 1000 + i * 16, []);
    writeFileSync(join(outDir, `${spec.name}.png`), encodePNG(canvas.width, canvas.height, canvas.data));
    console.log(`wrote docs/screenshots/raw/${spec.name}.png (scale ${renderer.scale}, view ${renderer.viewport.w}x${renderer.viewport.h})`);
  }
}
