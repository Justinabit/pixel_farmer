// Headless inspection of every original tool body/hand/tool combination.
// node tools/tool-poses-preview.mjs -> docs/screenshots/phase3/tool-poses.png
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { FakeCanvas, decodePNG, encodePNG, installFakeDOM } from './pixel-canvas.mjs';
import { ANIMATED_TOOLS } from '../src/systems/tool-action.js';
import { toolBodyFrame, toolBodyPose, ACTION_TOOL_GRIP } from '../src/art/farmer-tools.js';
import { createToolActionArt } from '../src/art/tool-actions.js';
const root = new URL('../', import.meta.url);
const theme = Object.fromEntries([...readFileSync(new URL('styles/theme.css', root), 'utf8')
  .matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m => [m[1], m[2]]));
installFakeDOM(theme);
const C = t => theme[t] || theme['--color-ink'];
const art = createToolActionArt(C);
const body = decodePNG(readFileSync(new URL('assets/sprites/farmer_tools.png', root)));
const canvas = new FakeCanvas(), scale = 3, cw = 108, ch = 126;
canvas.width = cw * 12; canvas.height = ch * 7 + 24;
const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
ctx.fillStyle = C('--color-grass-dark'); ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.font = '7px monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
for (const [index, tool] of ANIMATED_TOOLS.entries()) {
  for (const [row, dir] of ['down', 'left', 'right', 'up'].entries()) {
    for (let phase = 1; phase <= 3; phase++) {
      const x = (row * 3 + phase - 1) * cw, y = index * ch + 20;
      const cell = new FakeCanvas(); cell.width = 36; cell.height = 38;
      const cc = cell.getContext('2d'), f = toolBodyFrame(tool, dir, phase);
      const h = toolBodyPose(tool, dir, phase).hand, spr = art.tool(tool, dir, phase);
      const drawTool = () => cc.drawImage(spr, 10 + h.x - ACTION_TOOL_GRIP.x, 3 + h.y - ACTION_TOOL_GRIP.y, 24, 24);
      if (dir === 'up') drawTool();
      cc.drawImage(body, f.sx, f.sy, 16, 32, 10, 3, 16, 32);
      if (dir !== 'up') drawTool();
      ctx.drawImage(cell, 0, 0, 36, 38, x, y, 36 * scale, 38 * scale);
      ctx.fillStyle = C('--color-cream');
      ctx.fillText(`${tool} ${dir}`, x + 2, y - 17);
      ctx.fillText(['', 'RAISE', 'STRIKE', 'RECOVER'][phase], x + 2, y - 8);
    }
  }
}
mkdirSync(new URL('docs/screenshots/phase3/', root), { recursive: true });
writeFileSync(new URL('docs/screenshots/phase3/tool-poses.png', root), encodePNG(canvas.width, canvas.height, canvas.data));
console.log('Wrote headless 3x original tool-pose preview.');
