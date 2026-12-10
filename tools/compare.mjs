// Build a labelled before/after contact sheet from the raw preview PNGs.
// Usage: node tools/compare.mjs <stage-label> <stage-slug> <stage-title>

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { FakeCanvas, encodePNG } from './pixel-canvas.mjs';

const root = new URL('..', import.meta.url).pathname;
const css = readFileSync(join(root, 'styles/theme.css'), 'utf8');
const theme = {};
for (const m of css.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)) theme[m[1]] = m[2];

function decodePNG(buffer) {
  let pos = 8;
  let width = 0, height = 0;
  const idat = [];
  while (pos < buffer.length) {
    const len = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
    } else if (type === 'IDAT') idat.push(data);
    pos += len + 12;
    if (type === 'IEND') break;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row];
    const src = raw.subarray(row + 1, row + 1 + stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? rgba[y * stride + x - 4] : 0;
      const b = y > 0 ? rgba[(y - 1) * stride + x] : 0;
      const c = y > 0 && x >= 4 ? rgba[(y - 1) * stride + x - 4] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rgba[y * stride + x] = v & 255;
    }
  }
  const canvas = new FakeCanvas();
  canvas.width = width;
  canvas.height = height;
  canvas.data.set(rgba);
  return canvas;
}

const stage = process.argv[2] || 'current';
const slug = process.argv[3] || stage;
const title = (process.argv[4] || `STAGE ${stage}`).toUpperCase();
const scenes = [
  ['spawn', 'SPAWN / FARMHOUSE'], ['field', 'SOIL / CROPS'],
  ['lake', 'WATER / SHORE / FOREST'], ['night', 'VILLAGE / NIGHT / RAIN']
];
const SCALE = 2;
const CELL_W = 320 * SCALE;
const CELL_H = 200 * SCALE;
const GAP = 12;
const HEADER = 42;
const CAPTION = 26;
const ROW_LABEL = 24;
const width = scenes.length * CELL_W + (scenes.length + 1) * GAP;
const height = HEADER + CAPTION + ROW_LABEL + CELL_H + ROW_LABEL + CELL_H + GAP * 2;
const out = new FakeCanvas();
out.width = width;
out.height = height;
const ctx = out.getContext('2d');
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = theme['--color-wood-dark'];
ctx.fillRect(0, 0, width, height);
ctx.fillStyle = theme['--color-ink'];
ctx.fillRect(GAP, GAP, width - GAP * 2, HEADER - GAP);
ctx.fillStyle = theme['--color-gold'];
ctx.font = '16px monospace';
ctx.textBaseline = 'middle';
ctx.fillText(title, GAP + 12, GAP + (HEADER - GAP) / 2);
ctx.fillStyle = theme['--color-cream'];
ctx.font = '12px monospace';
ctx.fillText('ORIGINAL ABOVE  /  CURRENT BELOW', width - 430, GAP + (HEADER - GAP) / 2);

let x = GAP;
const captionY = HEADER + GAP;
for (const [, caption] of scenes) {
  ctx.fillStyle = theme['--color-ink'];
  ctx.fillRect(x, captionY, CELL_W, CAPTION);
  ctx.fillStyle = theme['--color-white'];
  ctx.font = '12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(caption, x + CELL_W / 2, captionY + CAPTION / 2);
  x += CELL_W + GAP;
}

function row(label, prefix, y) {
  ctx.fillStyle = theme['--color-cream'];
  ctx.font = '12px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(label, GAP + 4, y + ROW_LABEL / 2);
  let cx = GAP;
  for (const [name] of scenes) {
    const src = decodePNG(readFileSync(join(root, 'screenshots', 'raw', `${prefix}-${name}.png`)));
    const dy = y + ROW_LABEL + Math.floor((CELL_H - src.height * SCALE) / 2);
    ctx.drawImage(src, 0, 0, src.width, src.height, cx, dy, src.width * SCALE, src.height * SCALE);
    ctx.strokeStyle = theme['--color-ink'];
    ctx.lineWidth = 2;
    ctx.strokeRect(cx, dy, src.width * SCALE, src.height * SCALE);
    cx += CELL_W + GAP;
  }
}

row('BEFORE / BASELINE', 'before', HEADER + CAPTION + GAP);
row(`AFTER / ${stage.toUpperCase().replace(/-/g, ' ')}`, stage, HEADER + CAPTION + GAP + ROW_LABEL + CELL_H + GAP);

mkdirSync(join(root, 'screenshots'), { recursive: true });
const file = join(root, 'screenshots', `${slug}-before-after.png`);
writeFileSync(file, encodePNG(width, height, out.data));
console.log(`wrote ${file}`);
