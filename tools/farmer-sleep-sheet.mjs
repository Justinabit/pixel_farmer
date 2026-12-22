// Manual, reproducible export of the original sleep-cutscene sprite sheet.
// Never needed to run the game (the diorama draws the same pixel grids when
// the sheet is missing); run after art edits:
//   node tools/farmer-sleep-sheet.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { encodePNG } from './pixel-canvas.mjs';
import { SLEEP_SHEET, sleepPalette, sleepFrame } from '../src/cutscene/room-art.js';

const root = new URL('../', import.meta.url);
const theme = Object.fromEntries([...readFileSync(new URL('styles/theme.css', root), 'utf8')
  .matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
const C = (token) => theme[token] || theme['--color-ink'];
const P = sleepPalette(C);

const W = SLEEP_SHEET.width, H = SLEEP_SHEET.height;
const rgba = new Uint8ClampedArray(W * H * 4);
for (let row = 0; row < SLEEP_SHEET.rows; row++) {
  for (let col = 0; col < SLEEP_SHEET.cols; col++) {
    const frame = sleepFrame(P, col, row);
    for (let y = 0; y < SLEEP_SHEET.frameH; y++) {
      for (let x = 0; x < SLEEP_SHEET.frameW; x++) {
        const v = frame.data[y * SLEEP_SHEET.frameW + x];
        const a = (v >>> 24) & 255;
        if (!a) continue;
        const dx = col * SLEEP_SHEET.frameW + x, dy = row * SLEEP_SHEET.frameH + y;
        const i = (dy * W + dx) * 4;
        rgba[i] = v & 255; rgba[i + 1] = (v >> 8) & 255; rgba[i + 2] = (v >> 16) & 255; rgba[i + 3] = a;
      }
    }
  }
}
writeFileSync(new URL(SLEEP_SHEET.src.replace(/^\.\//, ''), root), encodePNG(W, H, rgba));
console.log(`Wrote ${SLEEP_SHEET.src} (${W}x${H}, ${SLEEP_SHEET.cols * SLEEP_SHEET.rows} frames).`);
