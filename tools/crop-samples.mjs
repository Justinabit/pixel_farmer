// Step 1 sample preview: render every crop at every stage on dry and wet
// tilled soil, plus the proposed field tiles. The art comes from the standalone
// src/art/crop-samples.js authoring module; nothing here is wired into the game.
//
//   node tools/crop-samples.mjs
//
// Outputs docs/screenshots/phase8/crop-samples.png, soil-samples.png,
// docs/screenshots/phase8/crops/*.png and docs/screenshots/phase8/crop-samples.html.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { FakeCanvas, installFakeDOM, encodePNG } from './pixel-canvas.mjs';
import { createCropSampleArt, phaseForStage, spriteHeight } from '../src/art/crop-samples.js';

const root = new URL('../', import.meta.url);
const theme = Object.fromEntries([...readFileSync(new URL('styles/theme.css', root), 'utf8')
  .matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
installFakeDOM(theme);
const C = (t) => theme[t] || theme['--color-ink'];
const art = createCropSampleArt(C);

const crops = JSON.parse(readFileSync(new URL('data/crops.json', root), 'utf8')).crops;
const outDir = new URL('docs/screenshots/phase8/', root);
mkdirSync(outDir, { recursive: true });

const GAP = 8;
const FONT = (px) => `${px}px monospace`;

function text(ctx, str, x, y, size, color, align = 'left', base = 'top') {
  ctx.font = FONT(size);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillText(str, x, y);
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = C('--color-ink');
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = C('--color-parchment');
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
}

// Draw one tilled soil tile with a crop sprite bottom-aligned on it, at `scale`.
function tileWithCrop(ctx, x, y, scale, crop, stage, withered, wet, fert, edges, seedKey) {
  const tile = 16 * scale;
  ctx.drawImage(art.soilTile(wet, fert, edges, seedKey), x, y, tile, tile);
  const sprite = art.cropSprite(crop, stage, withered);
  const h = spriteHeight(crop);
  ctx.drawImage(sprite, x, y + (16 - h) * scale, tile, h * scale);
}

const variants = [
  ['DRY', false, null], ['WET', true, null],
  ['DRY + BASIC', false, 'basic'], ['DRY + QUALITY', false, 'quality'],
  ['WET + BASIC', true, 'basic'], ['WET + QUALITY', true, 'quality']
];
const shapes = [
  ['ISOLATED', {}],
  ['EDGE (N OPEN)', { e: true, s: true, w: true }],
  ['CORNER (N+W OPEN)', { e: true, s: true }]
];
const formOf = (crop) => crop.id === 'starfruit' ? 'tree'
  : ['turnip', 'potato', 'winterRoot', 'carrot'].includes(crop.id) ? 'root'
    : ['tomato', 'corn', 'melon', 'frostPea'].includes(crop.id) ? 'vine' : 'bush';

// ---------------------------------------------------------------------------
// 1. crop contact sheet
// ---------------------------------------------------------------------------
const S = 3, TILE = 16 * S;
const LABEL_W = 148;
const COLS = 7;           // stage 0..5 + withered
const WIDTH = GAP + LABEL_W + COLS * TILE + (COLS + 1) * GAP;
const HEAD = 54;
const SOIL_HEAD = 24;
const soilPanelH = 400;
const cardH = 16 + TILE + 12 + TILE + 12 + 8;
const HEIGHT = HEAD + soilPanelH + crops.length * (cardH + GAP) + GAP;

const sheet = new FakeCanvas();
sheet.width = WIDTH;
sheet.height = HEIGHT;
const ctx = sheet.getContext('2d');
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = C('--color-wood-dark');
ctx.fillRect(0, 0, WIDTH, HEIGHT);

text(ctx, 'CROP + FIELD SAMPLES - VISUAL APPROVAL (PROPOSED, NOT IN GAME)', GAP + 4, 10, 12, C('--color-gold'));
text(ctx, 'Every crop at every stage on DRY (top row) and WET (bottom row) tilled soil. Produce only on the ripe stage.', GAP + 4, 28, 9, C('--color-cream'));
text(ctx, 'Original art, 16px tiles, theme colours only.', GAP + 4, 41, 8, C('--color-parchment-shade'));

// ---- soil detail panel ----
let sy = HEAD;
panel(ctx, GAP, sy, WIDTH - GAP * 2, soilPanelH);
text(ctx, 'FIELD - TILLED SOIL', GAP + 8, sy + 6, 9, C('--color-ink'));
sy += SOIL_HEAD + 6;
let vx = GAP + 6;
for (const [label, wet, fert] of variants) {
  ctx.drawImage(art.soilTile(wet, fert, {}, `variant|${label}`), vx, sy, TILE, TILE);
  text(ctx, label, vx + TILE / 2, sy + TILE + 2, 7, C('--color-ink'), 'center');
  vx += TILE + GAP;
}
sy += TILE + 12 + 6;
text(ctx, 'CONNECTED 4x4 PLOT (EDGES + CORNERS)', GAP + 6, sy, 8, C('--color-ink'));
text(ctx, 'DRY', GAP + 6 + 2 * TILE, sy + 10, 8, C('--color-ink'), 'center');
text(ctx, 'WET', GAP + 6 + 4 * TILE + GAP + 60 + 2 * TILE, sy + 10, 8, C('--color-ink'), 'center');
sy += 20;
for (let ty = 0; ty < 4; ty++) {
  for (let tx = 0; tx < 4; tx++) {
    const edges = { n: ty > 0, w: tx > 0, s: ty < 3, e: tx < 3 };
    ctx.drawImage(art.soilTile(false, null, edges, `patch|${tx}|${ty}`), GAP + 6 + tx * TILE, sy, TILE, TILE);
    ctx.drawImage(art.soilTile(true, null, edges, `patchw|${tx}|${ty}`), GAP + 6 + 4 * TILE + GAP + 60 + tx * TILE, sy, TILE, TILE);
  }
}
sy += 4 * TILE + 12;
text(ctx, 'ISOLATED / EDGE / CORNER - DRY THEN WET', GAP + 6, sy, 8, C('--color-ink'));
sy += 10;
let hx = GAP + 6;
for (const [label, edges] of shapes) {
  for (const wet of [false, true]) {
    ctx.drawImage(art.soilTile(wet, null, edges, `shape|${label}|${wet}`), hx, sy, TILE, TILE);
    hx += TILE + 4;
  }
  text(ctx, label, hx - TILE - 4 - TILE / 2, sy + TILE + 2, 7, C('--color-ink'), 'center');
  hx += GAP + 20;
}

// ---- crop cards ----
let cy = HEAD + soilPanelH + GAP;
for (const crop of crops) {
  panel(ctx, GAP, cy, WIDTH - GAP * 2, cardH);
  text(ctx, `${crop.name.toUpperCase()}  -  ${crop.stages} STAGES  -  ${crop.daysToMature} DAYS  -  ${formOf(crop).toUpperCase()}`,
    GAP + 8, cy + 5, 9, C('--color-ink'));
  const top = cy + 18;
  for (let s = 0; s < COLS; s++) {
    const label = s < crop.stages ? String(s) : (s === COLS - 1 ? 'WITHERED' : '-');
    text(ctx, label, GAP + LABEL_W + GAP + s * (TILE + GAP) + TILE / 2, top, 7, C('--color-ink'), 'center');
  }
  const dryY = top + 10;
  for (let s = 0; s < COLS; s++) {
    const x = GAP + LABEL_W + GAP + s * (TILE + GAP);
    if (s < crop.stages) {
      tileWithCrop(ctx, x, dryY, S, crop, s, false, false, null, {}, `dry|${crop.id}|${s}`);
      text(ctx, phaseForStage(crop, s).toUpperCase(), x + TILE / 2, dryY + TILE + 1, 7, C('--color-ink'), 'center');
    } else if (s === COLS - 1) {
      tileWithCrop(ctx, x, dryY, S, crop, crop.stages - 1, true, false, null, {}, `dryw|${crop.id}`);
      text(ctx, 'WITHERED', x + TILE / 2, dryY + TILE + 1, 7, C('--color-ink'), 'center');
    }
  }
  text(ctx, 'DRY', GAP + 8, dryY + TILE / 2, 8, C('--color-parchment-edge'), 'left', 'middle');
  const wetY = dryY + TILE + 12;
  for (let s = 0; s < COLS; s++) {
    const x = GAP + LABEL_W + GAP + s * (TILE + GAP);
    if (s < crop.stages) {
      tileWithCrop(ctx, x, wetY, S, crop, s, false, true, null, {}, `wet|${crop.id}|${s}`);
    } else if (s === COLS - 1) {
      tileWithCrop(ctx, x, wetY, S, crop, crop.stages - 1, true, true, null, {}, `wetw|${crop.id}`);
    }
  }
  text(ctx, 'WET', GAP + 8, wetY + TILE / 2, 8, C('--color-parchment-edge'), 'left', 'middle');
  cy += cardH + GAP;
}
writeFileSync(new URL('crop-samples.png', outDir), encodePNG(WIDTH, HEIGHT, sheet.data));
console.log(`wrote docs/screenshots/phase8/crop-samples.png (${WIDTH}x${HEIGHT})`);

// ---------------------------------------------------------------------------
// 2. soil detail sheet (4x)
// ---------------------------------------------------------------------------
const S4 = 4, T4 = 16 * S4;
const W4 = GAP + 6 * T4 + 5 * GAP + GAP;
const H4 = 40 + T4 + 20 + 4 * T4 + 20 + T4 + 20;
const soil = new FakeCanvas();
soil.width = W4; soil.height = H4;
const sctx = soil.getContext('2d');
sctx.imageSmoothingEnabled = false;
sctx.fillStyle = C('--color-wood-dark');
sctx.fillRect(0, 0, W4, H4);
text(sctx, 'TILLED SOIL - DRY vs WET, FERTILIZER, PEBBLES, EDGES', GAP, 10, 12, C('--color-gold'));
let y4 = 32, x4 = GAP;
for (const [label, wet, fert] of variants) {
  sctx.drawImage(art.soilTile(wet, fert, {}, `v4|${label}`), x4, y4, T4, T4);
  text(sctx, label, x4 + T4 / 2, y4 + T4 + 2, 8, C('--color-cream'), 'center');
  x4 += T4 + GAP;
}
y4 += T4 + 20;
text(sctx, 'CONNECTED 4x4 - DRY (LEFT) / WET (RIGHT)', GAP, y4, 9, C('--color-gold'));
y4 += 10;
for (let ty = 0; ty < 4; ty++) {
  for (let tx = 0; tx < 4; tx++) {
    const edges = { n: ty > 0, w: tx > 0, s: ty < 3, e: tx < 3 };
    sctx.drawImage(art.soilTile(false, null, edges, `p4|${tx}|${ty}`), GAP + tx * T4, y4, T4, T4);
    sctx.drawImage(art.soilTile(true, null, edges, `pw4|${tx}|${ty}`), GAP + 4 * T4 + GAP + GAP + tx * T4, y4, T4, T4);
  }
}
y4 += 4 * T4 + 20;
text(sctx, 'ISOLATED / EDGE / CORNER - DRY THEN WET', GAP, y4, 9, C('--color-gold'));
y4 += 10;
let hx4 = GAP;
for (const [label, edges] of shapes) {
  for (const wet of [false, true]) {
    sctx.drawImage(art.soilTile(wet, null, edges, `s4|${label}|${wet}`), hx4, y4, T4, T4);
    hx4 += T4 + 6;
  }
  text(sctx, label, hx4 - T4 - 6 - T4 / 2, y4 + T4 + 2, 7, C('--color-cream'), 'center');
  hx4 += 16;
}
writeFileSync(new URL('soil-samples.png', outDir), encodePNG(W4, H4, soil.data));
console.log(`wrote docs/screenshots/phase8/soil-samples.png (${W4}x${H4})`);

// ---------------------------------------------------------------------------
// 3. per-crop 4x strips (dry row above wet row, plus withered)
// ---------------------------------------------------------------------------
const cropDir = new URL('docs/screenshots/phase8/crops/', root);
mkdirSync(cropDir, { recursive: true });
const stripW = GAP + COLS * T4 + (COLS - 1) * GAP + GAP;
const stripH = 2 * T4 + 30;
const strips = [];
for (const crop of crops) {
  const c = new FakeCanvas();
  c.width = stripW; c.height = stripH;
  const cc = c.getContext('2d');
  cc.imageSmoothingEnabled = false;
  cc.fillStyle = C('--color-wood-dark');
  cc.fillRect(0, 0, stripW, stripH);
  for (let s = 0; s < COLS; s++) {
    const x = GAP + s * (T4 + GAP);
    if (s < crop.stages) {
      tileWithCrop(cc, x, 6, S4, crop, s, false, false, null, {}, `sd|${crop.id}|${s}`);
      tileWithCrop(cc, x, 6 + T4 + 18, S4, crop, s, false, true, null, {}, `sw|${crop.id}|${s}`);
      text(cc, `${s} ${phaseForStage(crop, s)}`, x + T4 / 2, 6 + T4 + 3, 7, C('--color-cream'), 'center');
    } else if (s === COLS - 1) {
      tileWithCrop(cc, x, 6, S4, crop, crop.stages - 1, true, false, null, {}, `sdw|${crop.id}`);
      tileWithCrop(cc, x, 6 + T4 + 18, S4, crop, crop.stages - 1, true, true, null, {}, `sww|${crop.id}`);
      text(cc, 'withered', x + T4 / 2, 6 + T4 + 3, 7, C('--color-cream'), 'center');
    }
  }
  const file = `${crop.id}.png`;
  writeFileSync(new URL(file, cropDir), encodePNG(stripW, stripH, c.data));
  strips.push({ crop, file });
}
console.log(`wrote ${strips.length} per-crop strips`);

// ---------------------------------------------------------------------------
// 4. HTML preview
// ---------------------------------------------------------------------------
const cards = strips.map(({ crop, file }) => `<article><h2>${crop.name}</h2>` +
  `<p class="meta">${crop.stages} stages - ${crop.daysToMature} days - ${formOf(crop)}</p>` +
  `<img class="strip" src="crops/${file}" alt="${crop.name} stages, dry and wet"></article>`).join('\n');
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Phase 8 - crop and field samples (approval)</title>
<link rel="stylesheet" href="../../../styles/theme.css">
<style>
*{box-sizing:border-box}body{margin:0;padding:20px;background:var(--color-wood-1);color:var(--color-cream);font:15px/1.5 monospace}
h1{font-size:22px;margin:0 0 6px}h2{font-size:18px;margin:18px 0 6px}p{max-width:900px;margin:6px 0}
.notice{border:2px solid var(--color-ink);background:var(--color-gold);color:var(--color-ink);padding:8px 10px;font-weight:700}
img{image-rendering:pixelated;display:block}
.sheet{border:2px solid var(--color-ink);width:100%;max-width:1120px;height:auto}
article{border:2px solid var(--color-ink);background:var(--color-cream);color:var(--color-ink);margin:14px 0;padding:10px}
article h2{margin:0 0 4px;font-size:17px}.meta{margin:0 0 8px;font-size:12px;color:var(--color-wood-dark)}
.strip{width:100%;max-width:900px;height:auto;border:2px solid var(--color-ink)}
</style></head><body>
<h1>Phase 8 - crop and field samples (proposed)</h1>
<p class="notice">APPROVAL CHECKPOINT - this art is not in the game yet. Review the samples, then approve before the runtime is changed.</p>
<p>Every crop in <code>data/crops.json</code> at every stage, on dry and wet tilled soil. Sprouts are unique per crop, stages read as sprout / young / growing / forming / ripe, and produce appears only on the ripe stage. Tall crops (corn, tomato, starfruit) rise above the tile. A withered version is included for each.</p>
<h2>Full contact sheet</h2>
<img class="sheet" src="crop-samples.png" alt="Contact sheet of every crop at every stage on dry and wet soil">
<h2>Field detail</h2>
<img class="sheet" src="soil-samples.png" alt="Tilled soil dry, wet, fertilizer, pebbles, edges and corners">
<h2>Per-crop reference (4x)</h2>
${cards}
<p>Generated by <code>node tools/crop-samples.mjs</code> from the standalone <code>src/art/crop-samples.js</code> authoring module. Colours come only from <code>styles/theme.css</code>; no dependencies were added.</p>
</body></html>\n`;
writeFileSync(new URL('crop-samples.html', outDir), html);
console.log('wrote docs/screenshots/phase8/crop-samples.html');
