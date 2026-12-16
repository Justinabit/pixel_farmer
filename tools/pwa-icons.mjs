#!/usr/bin/env node
// Generates original pixel-art PWA icons (favicon, apple-touch-icon, 192, 512,
// and maskable 512) using ONLY the color tokens from styles/theme.css.
// Usage: node tools/pwa-icons.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeCanvas, encodePNG } from './pixel-canvas.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'assets/icons');
mkdirSync(OUT, { recursive: true });

const themeCss = readFileSync(resolve(ROOT, 'styles/theme.css'), 'utf8');
const theme = Object.fromEntries(
  [...themeCss.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]])
);
const C = (token) => {
  const v = theme[token];
  if (!v) throw new Error(`Missing theme token: ${token}`);
  return v;
};

/** Nearest-neighbor integer/exact upscale from a low-res FakeCanvas to target size. */
function scaleUp(src, outSize) {
  const dst = new FakeCanvas();
  dst.width = outSize;
  dst.height = outSize;
  const sw = src.width;
  const sh = src.height;
  for (let y = 0; y < outSize; y++) {
    const sy = Math.min(sh - 1, Math.floor((y * sh) / outSize));
    for (let x = 0; x < outSize; x++) {
      const sx = Math.min(sw - 1, Math.floor((x * sw) / outSize));
      const si = (sy * sw + sx) * 4;
      const di = (y * outSize + x) * 4;
      dst.data[di] = src.data[si];
      dst.data[di + 1] = src.data[si + 1];
      dst.data[di + 2] = src.data[si + 2];
      dst.data[di + 3] = src.data[si + 3];
    }
  }
  return dst;
}

/** Paint a single cozy pixel-art farmhouse + sprout + sun scene onto `size`×`size`. */
function drawScene(size, { maskable = false } = {}) {
  const canvas = new FakeCanvas();
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
  };

  // Regular icon is 32x32 framed; maskable is 32x32 full-bleed (no outer frame)
  // so every pixel scales by an exact integer 16x to 512x512 while the focal
  // farmhouse, sun, and sprouts stay inside the central 80% safe circle.
  const ox = 0;
  const oy = 0;

  // 1. Stepped morning sky.
  px(0, 0, size, size, C('--color-sky-day'));
  px(0, 0, size, oy + 6, C('--color-water-4'));
  px(0, oy + 14, size, 6, C('--color-water-5'));

  // 2. Soft stepped clouds.
  const cloud = (x, y) => {
    px(x + 1, y, 4, 1, C('--color-white'));
    px(x, y + 1, 6, 2, C('--color-white'));
    px(x + 1, y + 2, 4, 1, C('--color-frost'));
  };
  cloud(23, 3);
  if (maskable) {
    cloud(0, 12);
  }
  // Tiny cozy chimney smoke puff (above the chimney at x=20..21, y=7).
  px(20, 6, 1, 1, C('--color-frost'));
  px(21, 5, 1, 1, C('--color-white'));

  // 3. Warm golden sun (top-left, nudged inward slightly for maskable safe circle).
  const sx0 = maskable ? 6 : 5;
  const sy0 = maskable ? 5 : 4;
  px(sx0, sy0, 4, 4, C('--color-gold'));
  px(sx0 + 1, sy0 - 1, 2, 1, C('--color-gold'));
  px(sx0 + 1, sy0 + 4, 2, 1, C('--color-gold'));
  px(sx0 - 1, sy0 + 1, 1, 2, C('--color-gold'));
  px(sx0 + 4, sy0 + 1, 1, 2, C('--color-gold'));
  px(sx0 + 1, sy0 + 1, 2, 2, C('--color-white'));
  px(sx0, sy0 + 1, 1, 1, C('--color-cream'));

  // 4. Rolling distant hill + sunny meadow + dark base grass.
  px(0, oy + 19, size, size - (oy + 19), C('--color-grass-3'));
  px(0, oy + 17, ox + 13, 3, C('--color-grass-4'));
  px(ox + 2, oy + 16, 7, 1, C('--color-grass-5'));
  px(ox + 21, oy + 18, size - (ox + 21), 2, C('--color-grass-4'));
  px(0, oy + 20, size, 1, C('--color-grass-4'));

  // Little pixel pine/tree on the far left & right for silhouette charm.
  const tree = (tx, ty) => {
    px(tx + 1, ty + 4, 2, 3, C('--color-wood-1'));
    px(tx + 1, ty, 2, 1, C('--color-outline'));
    px(tx, ty + 1, 4, 3, C('--color-outline'));
    px(tx + 1, ty + 1, 2, 2, C('--color-foliage-3'));
    px(tx + 1, ty + 1, 1, 1, C('--color-foliage-5'));
    px(tx + 1, ty + 3, 2, 1, C('--color-foliage-2'));
  };
  tree(3, 14);
  tree(25, 15);

  // 5. Focal red-roofed cozy farmhouse (centered horizontally around ox + 16).
  const hx = ox + 8;
  const hy = oy + 8;
  // Soft ground shadow under house.
  px(hx - 1, hy + 15, 18, 2, C('--color-grass-1'));

  // Chimney (right side of roof).
  px(hx + 11, hy - 1, 4, 6, C('--color-outline'));
  px(hx + 12, hy, 2, 5, C('--color-stone-3'));
  px(hx + 12, hy, 1, 2, C('--color-stone-4'));
  px(hx + 11, hy - 1, 4, 1, C('--color-stone-1'));

  // Pitched terracotta roof (stepped pyramid with bright top-left ridge).
  for (let row = 0; row < 7; row++) {
    const rx = hx + 7 - row - (row >= 6 ? 1 : 0);
    const rw = 2 + row * 2 + (row >= 6 ? 2 : 0);
    px(rx - 1, hy + row, rw + 2, 1, C('--color-outline'));
    px(rx, hy + row, rw, 1, row < 2 ? C('--color-roof-4') : row < 5 ? C('--color-roof-3') : C('--color-roof-2'));
    // Shingle highlights on sunlit left slope.
    for (let sx = rx + (row % 2); sx < rx + Math.floor(rw / 2); sx += 2) {
      px(sx, hy + row, 1, 1, row === 0 ? C('--color-roof-5') : C('--color-roof-4'));
    }
    // Deeper shingle ticks on shaded right slope.
    for (let sx = rx + Math.floor(rw / 2) + 1 + (row % 2); sx < rx + rw; sx += 2) {
      px(sx, hy + row, 1, 1, C('--color-roof-1'));
    }
  }
  // Eave overhang outline.
  px(hx - 1, hy + 7, 18, 1, C('--color-outline'));

  // Cream timber walls + stone foundation.
  px(hx + 1, hy + 8, 14, 8, C('--color-outline'));
  px(hx + 2, hy + 8, 12, 6, C('--color-parchment'));
  // Subtle under-eave shadow.
  px(hx + 2, hy + 8, 12, 1, C('--color-sand'));
  // Timber corner beams + mid divider.
  px(hx + 2, hy + 8, 1, 6, C('--color-wood-2'));
  px(hx + 13, hy + 8, 1, 6, C('--color-wood-2'));
  px(hx + 8, hy + 8, 1, 6, C('--color-wood-2'));
  // Stone foundation.
  px(hx + 2, hy + 14, 12, 1, C('--color-stone-3'));
  px(hx + 4, hy + 14, 2, 1, C('--color-stone-4'));
  px(hx + 10, hy + 14, 2, 1, C('--color-stone-2'));

  // Cozy wooden door (left-center).
  px(hx + 4, hy + 10, 3, 5, C('--color-wood-1'));
  px(hx + 5, hy + 11, 1, 4, C('--color-wood-3'));
  px(hx + 5, hy + 11, 1, 1, C('--color-wood-4'));
  px(hx + 6, hy + 13, 1, 1, C('--color-gold')); // doorknob

  // Warm lit window (right-center) with flower box.
  px(hx + 10, hy + 9, 3, 4, C('--color-wood-1'));
  px(hx + 10, hy + 10, 2, 2, C('--color-gold'));
  px(hx + 10, hy + 10, 1, 1, C('--color-white'));
  px(hx + 11, hy + 10, 1, 2, C('--color-orange'));
  px(hx + 10, hy + 13, 3, 1, C('--color-foliage-2'));
  px(hx + 11, hy + 13, 1, 1, C('--color-berry'));

  // 6. Tilled foreground farm rows + fresh golden-green sprouts.
  const fy = oy + 25;
  px(0, fy - 1, size, 1, C('--color-grass-2'));
  px(0, fy, size, size - fy, C('--color-soil-3'));
  px(0, fy, size, 1, C('--color-soil-2'));
  for (let row = fy + 2; row < size; row += 3) {
    px(0, row, size, 1, C('--color-soil-4'));
    px(0, row + 1, size, 1, C('--color-soil-1'));
  }
  const sprout = (sx, sy) => {
    px(sx, sy + 1, 1, 2, C('--color-foliage-1'));
    px(sx - 1, sy, 1, 1, C('--color-sprout'));
    px(sx + 1, sy, 1, 1, C('--color-leaf'));
    px(sx, sy + 1, 1, 1, C('--color-foliage-3'));
  };
  for (const sx of [ox + 6, ox + 11, ox + 16, ox + 21, ox + 26]) {
    sprout(sx, fy - 1);
  }
  // Tiny sunlit flowers on the grass verge (clear of the house outline).
  px(4, 22, 1, 1, C('--color-gold'));
  px(27, 22, 1, 1, C('--color-berry'));
  if (maskable) {
    sprout(1, fy + 2);
    sprout(30, fy + 2);
  }

  // 7. Crisp balanced wood-and-gold frame ONLY on non-maskable icons (maskable stays full-bleed).
  if (!maskable) {
    px(0, 0, size, 1, C('--color-wood-1'));
    px(0, size - 1, size, 1, C('--color-wood-1'));
    px(0, 0, 1, size, C('--color-wood-1'));
    px(size - 1, 0, 1, size, C('--color-wood-1'));
    px(1, 1, size - 2, 1, C('--color-wood-3'));
    px(1, 1, 1, size - 2, C('--color-wood-3'));
    px(1, size - 2, size - 2, 1, C('--color-wood-2'));
    px(size - 2, 1, 1, size - 2, C('--color-wood-2'));
    // Gold corner studs.
    for (const [cx, cy] of [[1, 1], [size - 2, 1], [1, size - 2], [size - 2, size - 2]]) {
      px(cx, cy, 1, 1, C('--color-gold'));
    }
  }

  return canvas;
}

const regularBase = drawScene(32, { maskable: false });
const maskableBase = drawScene(32, { maskable: true });

const outputs = [
  ['favicon-32.png', regularBase],
  ['apple-touch-icon.png', scaleUp(regularBase, 180)],
  ['icon-192.png', scaleUp(regularBase, 192)],
  ['icon-512.png', scaleUp(regularBase, 512)],
  ['icon-maskable-512.png', scaleUp(maskableBase, 512)]
];

for (const [name, img] of outputs) {
  const buf = encodePNG(img.width, img.height, img.data);
  writeFileSync(resolve(OUT, name), buf);
  console.log(`Wrote assets/icons/${name} (${img.width}x${img.height}, ${buf.length} bytes)`);
}
