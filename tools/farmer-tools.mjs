// Manual original-art authoring, not a runtime build requirement.
// node tools/farmer-tools.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { FakeCanvas, decodePNG, encodePNG } from './pixel-canvas.mjs';
import { ANIMATED_TOOLS } from '../src/systems/tool-action.js';
import { FARMER_TOOLS_SHEET, composeToolBody, composeDigOverlay, toolOverlayFrame } from '../src/art/farmer-tools.js';
const root = new URL('../', import.meta.url);
const source = decodePNG(readFileSync(new URL('assets/sources/farmer-standing.png', root)));
const out = new FakeCanvas();
out.width = FARMER_TOOLS_SHEET.width; out.height = FARMER_TOOLS_SHEET.height;
const ctx = out.getContext('2d');
for (const [index, tool] of ANIMATED_TOOLS.entries()) {
  for (const [row, dir] of ['down', 'left', 'right', 'up'].entries()) {
    for (let pose = 0; pose < 4; pose++) {
      composeToolBody(ctx, source, row * 32, tool, dir, pose, pose * 16, (index * 4 + row) * 32);
    }
  }
}
// The Shovel's hands and raised boot, drawn over the shaft in game.
for (const dir of ['down', 'left', 'right', 'up']) {
  for (let pose = 0; pose < 4; pose++) {
    const f = toolOverlayFrame('shovel', dir, pose);
    composeDigOverlay(ctx, source, dir, pose, f.sx, f.sy);
  }
}
writeFileSync(new URL('assets/sprites/farmer_tools.png', root), encodePNG(out.width, out.height, out.data));
console.log(`Wrote original body poses for ${ANIMATED_TOOLS.length} tools in four directions.`);
