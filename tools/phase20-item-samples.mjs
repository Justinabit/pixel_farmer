#!/usr/bin/env node
// Rebuilds the approved Phase 20 sample PNGs and comparison preview from the
// same source imported by runtime item art. It does not write the full atlas.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeCanvas, encodePNG, installFakeDOM } from './pixel-canvas.mjs';
import { createPhase20Art, PHASE20_SAMPLES } from '../src/art/phase20-items.js';
export { PHASE20_SAMPLES };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_DIR = resolve(ROOT, 'assets/samples/phase20');
const PREVIEW_DIR = resolve(ROOT, 'docs/screenshots/phase20');
const THEME_CSS = readFileSync(resolve(ROOT, 'styles/theme.css'), 'utf8');
const THEME = Object.fromEntries([...THEME_CSS.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
  .map((match) => [match[1], match[2]]));

// Kept as an explicit name for test/tool callers; pixels themselves live in src/.
export const createPhase20SampleArt = createPhase20Art;

function writePreview(art, C) {
  mkdirSync(SAMPLE_DIR, { recursive: true });
  mkdirSync(PREVIEW_DIR, { recursive: true });
  const entries = [];
  const columns = 4, cardW = 260, cardH = 220, gap = 14, pad = 18, header = 58;
  const width = pad * 2 + columns * cardW + (columns - 1) * gap;
  const height = pad * 2 + header + gap + 2 * cardH + gap;
  const sheet = new FakeCanvas();sheet.width = width;sheet.height = height;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = C('--color-wood-1');ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = C('--color-cream');ctx.font = '10px monospace';ctx.textBaseline = 'top';
  ctx.fillText('PHASE 20 - APPROVED ITEM ART - MASTER SAMPLES IN RUNTIME ATLAS', pad, 12);
  ctx.font = '7px monospace';
  ctx.fillText('ORIGINAL TRANSPARENT 32X32 PNGS; EACH SHOWN AT NATIVE SIZE AND NEAREST-NEIGHBOUR 4X', pad, 29);
  ctx.fillStyle = C('--color-hay');ctx.fillText('APPROVED DIRECTION - SAMPLE PIXELS ARE SHARED WITH THE GAME', pad, 42);

  for (const [index, item] of PHASE20_SAMPLES.entries()) {
    const icon = art.icon(item.id);
    const filePath = resolve(SAMPLE_DIR, item.file);
    writeFileSync(filePath, encodePNG(32, 32, icon.data));
    const x = pad + (index % columns) * (cardW + gap);
    const y = pad + header + gap + Math.floor(index / columns) * (cardH + gap);
    ctx.fillStyle = C('--color-outline');ctx.fillRect(x, y, cardW, cardH);
    ctx.fillStyle = C('--color-cream');ctx.fillRect(x + 2, y + 2, cardW - 4, cardH - 4);
    ctx.fillStyle = C('--color-ink');ctx.font = '8px monospace';ctx.fillText(item.name.toUpperCase(), x + 10, y + 9);
    ctx.drawImage(icon, x + 28, y + 68, 32, 32);
    ctx.drawImage(icon, x + 102, y + 38, 128, 128);
    ctx.font = '7px monospace';ctx.fillText('1X / 32PX', x + 22, y + 109);
    ctx.fillText('4X / 128PX', x + 139, y + 173);
    ctx.fillStyle = C('--color-wood-dark');ctx.fillText(item.id.toUpperCase(), x + 10, y + 198);
    entries.push({ id: item.id, name: item.name, brief: item.brief, src: item.file, width: 32, height: 32 });
  }

  writeFileSync(resolve(SAMPLE_DIR, 'manifest.json'), JSON.stringify({
    status: 'approved-integrated', runtimeAtlas: 'assets/sprites/items.png',
    frameWidth: 32, frameHeight: 32, items: entries
  }, null, 2) + '\n');
  writeFileSync(resolve(PREVIEW_DIR, 'sample-preview.png'), encodePNG(width, height, sheet.data));

  const cards = PHASE20_SAMPLES.map((item) => `<article data-item-id="${item.id}">
  <h2>${item.name}</h2><p>${item.brief} · <code>${item.id}</code></p>
  <div class="sizes"><figure><img src="../../../assets/samples/phase20/${item.file}" width="32" height="32" alt="${item.name} at native 32 by 32 pixels"><figcaption>Native · 32×32</figcaption></figure>
  <figure><img src="../../../assets/samples/phase20/${item.file}" width="128" height="128" alt="${item.name} enlarged four times, 128 by 128 pixels"><figcaption>Nearest-neighbour · 4×</figcaption></figure></div></article>`).join('\n');
  writeFileSync(resolve(PREVIEW_DIR, 'sample-preview.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phase 20 approved item-art samples</title>
<link rel="stylesheet" href="../../../styles/theme.css"><style>
*{box-sizing:border-box}body{margin:0;padding:20px;background:var(--color-wood-1);color:var(--color-cream);font:14px/1.4 monospace}h1{font-size:20px;margin:0 0 8px}header{margin-bottom:16px}header p{margin:4px 0;color:var(--color-hay)}main{display:grid;grid-template-columns:repeat(4,minmax(220px,1fr));gap:14px;max-width:1120px}article{min-width:0;padding:10px;background:var(--color-cream);color:var(--color-ink);border:2px solid var(--color-outline)}h2{margin:0 0 4px;font-size:14px}article p{margin:0;font-size:10px;color:var(--color-wood-dark);min-height:28px}code{font-size:9px}.sizes{display:flex;align-items:center;justify-content:space-around;gap:8px;min-height:158px}figure{margin:4px 0;text-align:center}img{display:block;margin:0 auto;image-rendering:pixelated;object-fit:contain}figcaption{margin-top:5px;font-size:9px}footer{max-width:1120px;margin-top:12px;color:var(--color-hay);font-size:11px}@media(max-width:900px){main{grid-template-columns:repeat(2,minmax(220px,1fr))}}@media(max-width:500px){main{grid-template-columns:1fr}}
</style></head><body><header><h1>Phase 20 — eight approved sample icons</h1><p>Original 32×32 transparent art, shown at native size and enlarged 4×. This approved sample set is now used by the runtime atlas.</p></header><main>${cards}</main><footer>Review silhouettes at 1× first; 4× is for inspecting pixel construction. The master sample pixels and runtime icons share the authoring source.</footer></body></html>\n`);
}

export function generatePhase20Preview() {
  installFakeDOM(THEME);
  const C = (token) => THEME[token] || THEME['--color-ink'];
  const art = createPhase20Art(C);
  writePreview(art, C);
  console.log(`Wrote ${PHASE20_SAMPLES.length} approved samples and native/4x previews from the runtime art source.`);
  return art;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) generatePhase20Preview();
