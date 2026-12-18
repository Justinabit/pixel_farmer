// Manual original-art authoring, not a runtime build requirement.
// node tools/farmer-fishing.mjs — writes assets/sprites/farmer_fishing.png
import { readFileSync, writeFileSync } from 'node:fs';
import { FakeCanvas, decodePNG, encodePNG } from './pixel-canvas.mjs';
import { FISHING_SHEET, composeFishingBody } from '../src/art/farmer-fishing.js';

const root = new URL('../', import.meta.url);
const source = decodePNG(readFileSync(new URL('assets/sources/farmer-standing.png', root)));
const out = new FakeCanvas();
out.width = FISHING_SHEET.width;
out.height = FISHING_SHEET.height;
const ctx = out.getContext('2d');
const dirs = ['down', 'left', 'right', 'up'];
for (const [row, dir] of dirs.entries()) {
  for (let pose = 0; pose < 4; pose++) {
    composeFishingBody(ctx, source, row * 32, dir, pose, pose * 16, row * 32);
  }
}
writeFileSync(new URL('assets/sprites/farmer_fishing.png', root),
  encodePNG(out.width, out.height, out.data));
console.log('Wrote original fishing poses (hold/windup/cast/reel) in four directions.');
