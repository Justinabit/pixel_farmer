// Deterministic before/after screenshots for the visual refactor.
// Usage: node tools/capture.mjs <stage-label>
// The same seeded save, clock and camera views are used for every stage.

import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeCanvas, decodePNG, encodePNG, installFakeDOM } from './pixel-canvas.mjs';

const root = new URL('..', import.meta.url).pathname;
const css = readFileSync(join(root, 'styles/theme.css'), 'utf8');
const theme = {};
for (const m of css.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)) theme[m[1]] = m[2];
installFakeDOM(theme);
globalThis.window.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};

const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const { buildData } = await import('../src/config.js');
const { createNewState } = await import('../src/state.js');
const { Game } = await import('../src/game.js');
const Growth = await import('../src/systems/growth.js');
const { drawWorldScene } = await import('../src/renderer.js');
const { FARMER_SHEET } = await import('../src/art/sheets.js');

// The real farmer sheet feeds the headless preview, exactly as the browser does.
const sheetPath = join(root, 'assets', 'sprites', 'farmer.png');
const playerSheet = existsSync(sheetPath)
  ? { ...FARMER_SHEET, ready: true, status: 'ready', image: decodePNG(readFileSync(sheetPath)) }
  : null;
if (!playerSheet) console.warn('[capture] farmer.png missing, previewing the fallback farmer');

const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
});

const stage = process.argv[2] || 'current';
const outDir = join(root, 'screenshots', 'raw');
mkdirSync(outDir, { recursive: true });

function makeGame({ season = 0, hour = 10, weather = 'sun', field = false } = {}) {
  const state = createNewState(data, { username: 'preview', slot: 0 });
  state.time.season = season;
  state.time.minutes = hour * 60;
  state.weather = weather;
  if (field) {
    const cropIds = ['turnip', 'potato', 'carrot', 'strawberry', 'tomato', 'corn', 'pumpkin', 'starfruit'];
    // A tidy preview plot: two rows of every crop at four growth stages,
    // plus dry and wet furrow rows. Only the preview state is edited.
    for (let y = 15; y < 25; y++) {
      for (let x = 6; x < 16; x++) state.tiles[y * state.cols + x].object = null;
    }
    for (const y of [16, 23]) {
      for (let x = 7; x < 15; x++) {
        const tile = state.tiles[y * state.cols + x];
        tile.tilled = true;
        tile.watered = y === 23 && x % 2 === 0;
      }
    }
    for (const y of [18, 21]) {
      for (let x = 7; x < 15; x++) {
        const tile = state.tiles[y * state.cols + x];
        const id = cropIds[x - 7];
        const crop = data.cropsById[id];
        tile.tilled = true;
        tile.watered = (x + y) % 3 === 0;
        tile.crop = Growth.createCrop(id);
        tile.crop.progress = Math.round(crop.daysToMature * ((x - 7) % 4) / 3);
      }
    }
  }
  return new Game(data, state);
}

const VIEWS = [
  {
    name: 'spawn',
    caption: 'SPAWN / FARMHOUSE',
    view: { x: 7 * 16, y: 4 * 16, w: 320, h: 190 },
    game: makeGame()
  },
  {
    name: 'field',
    caption: 'TILLED SOIL / CROPS',
    view: { x: 5 * 16, y: 14 * 16, w: 320, h: 190 },
    game: makeGame({ field: true })
  },
  {
    name: 'lake',
    caption: 'LAKE / SHORE / TREES',
    view: { x: 47 * 16, y: 1 * 16, w: 320, h: 190 },
    game: makeGame({ season: 2 })
  },
  {
    name: 'night',
    caption: 'VILLAGE / NIGHT / RAIN',
    view: { x: 45 * 16, y: 15 * 16, w: 320, h: 200 },
    game: makeGame({ hour: 22, weather: 'rain' })
  },
  {
    name: 'snow',
    caption: 'SNOW / WINTER FIELD',
    view: { x: 5 * 16, y: 14 * 16, w: 320, h: 190 },
    game: makeGame({ season: 3, field: true })
  }
];

function render(view, game, t = 9.5, fx = []) {
  const canvas = new FakeCanvas();
  canvas.width = view.w;
  canvas.height = view.h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = theme['--color-grass-dark'];
  ctx.fillRect(0, 0, view.w, view.h);
  drawWorldScene(ctx, game, data, theme, t, fx, view, { reducedMotion: false, playerSheet });
  return canvas;
}

for (const scene of VIEWS) {
  const canvas = render(scene.view, scene.game);
  const file = join(outDir, `${stage}-${scene.name}.png`);
  writeFileSync(file, encodePNG(canvas.width, canvas.height, canvas.data));
  console.log(`wrote ${file}`);
}
