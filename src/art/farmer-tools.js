// Original tool-use geometry, shared by offline sheet authoring and fallback
// drawing. Hand coordinates are also the tool's grip anchor (never an orbit).
import { ANIMATED_TOOLS } from '../systems/tool-action.js';
import { rowForDirection } from './sheets.js';

export const FARMER_TOOLS_SHEET = Object.freeze({
  src: './assets/sprites/farmer_tools.png', width: 64, height: 896,
  frameW: 16, frameH: 32, cols: 4, rows: 28
});
export const ACTION_TOOL_GRIP = Object.freeze({ x: 12, y: 12 });

export function toolBodyPose(tool, dir, phase) {
  const p = Math.max(0, Math.min(3, Math.floor(phase)));
  const hands = {
    down: [[12, 21], [12, 15], [13, 25], [12, 22]],
    left: [[5, 21], [4, 15], [2, 24], [5, 22]],
    right: [[10, 21], [11, 15], [13, 24], [10, 22]],
    up: [[12, 21], [13, 7], [12, 20], [12, 22]]
  };
  const d = hands[dir] ? dir : 'down';
  let [x, y] = hands[d][p];
  if (tool === 'wateringCan' || tool === 'seed' || tool === 'fertilizer') {
    // Pour/scatter rather than lifting a packet or full can overhead.
    if (p === 1) { y += 4; x += d === 'left' ? 1 : -1; }
    if (p === 2 && d === 'up') y -= 2;
  }
  if (tool === 'scythe' && p === 2) {
    x = d === 'down' ? 4 : d === 'up' ? 5 : x;
    y -= 1;
  }
  return { hand: { x, y }, lean: [0, -1, 1, 0][p] };
}

export function toolBodyFrame(tool, dir, phase) {
  const index = Math.max(0, ANIMATED_TOOLS.indexOf(tool));
  return { sx: phase * 16, sy: (index * 4 + rowForDirection(dir)) * 32, sw: 16, sh: 32 };
}

// Copies source artwork; every shade is sampled, not a new literal color.
// The source is a 16x32 neutral frame, with sy locating its direction row.
export function composeToolBody(ctx, source, sy, tool, dir, phase, dx = 0, dy = 0) {
  const pose = toolBodyPose(tool, dir, phase);
  const copy = (x, y, w, h, tx, ty) => ctx.drawImage(source, x, sy + y, w, h,
    dx + tx, dy + ty, w, h);
  copy(2, 26, 12, 6, 2, 26); // boots stay fixed throughout the action
  copy(4, 16, 8, 10, 4, 16 + pose.lean);
  copy(0, 0, 16, 16, 0, pose.lean);
  // Pixel-stepped sleeves from the shoulders to the actual grip.
  const arm = (sx, sy0, hx, hy) => {
    const n = Math.max(Math.abs(hx - sx), Math.abs(hy - sy0), 1);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(sx + (hx - sx) * i / n);
      const y = Math.round(sy0 + (hy - sy0) * i / n);
      // Draw a 3px outline and a one-pixel mustard-shirt centre.
      ctx.drawImage(source, 0, 19, 1, 1, dx + x - 1, dy + y - 1, 3, 3);
      ctx.drawImage(source, 2, 19, 1, 1, dx + x, dy + y, 1, 1);
    }
    ctx.drawImage(source, 7, 12, 1, 1, dx + hx - 1, dy + hy, 3, 2);
  };
  const h = pose.hand;
  arm(dir === 'left' ? 4 : 11, 18 + pose.lean, h.x, h.y);
  // Supporting hand near the grip for heavy tools; the free hand steadies the
  // waist for pouring and scattering. All coordinates stay inside the frame.
  const heavy = ['axe', 'pickaxe', 'hoe', 'scythe'].includes(tool);
  arm(dir === 'left' ? 10 : 4, 19 + pose.lean,
    heavy ? Math.max(2, h.x - 2) : (dir === 'left' ? 11 : 4), heavy ? h.y + 1 : 23);
  return pose;
}
