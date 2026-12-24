// Original tool-use geometry, shared by offline sheet authoring and fallback
// drawing. Hand coordinates are also the tool's grip anchor (never an orbit).
import { ANIMATED_TOOLS } from '../systems/tool-action.js';
import { rowForDirection } from './sheets.js';

// Four rows per animated tool, then four overlay rows: the Shovel's hands and
// raised boot, which are drawn in front of the shaft.
// The ?v= is the sheet's revision: browsers may keep farmer* sprites for 30 days
// (vercel.json), and a stale copy fails the size check. Bump it, here and in
// sw.js PRECACHE_URLS, whenever the generated PNG changes shape or layout.
export const FARMER_TOOLS_SHEET = Object.freeze({
  src: './assets/sprites/farmer_tools.png?v=2', width: 64, height: 1152,
  frameW: 16, frameH: 32, cols: 4, rows: 36
});
export const ACTION_TOOL_GRIP = Object.freeze({ x: 12, y: 12 });

const HANDS = {
  down: [[12, 21], [12, 15], [13, 25], [12, 22]],
  left: [[5, 21], [4, 15], [2, 24], [5, 22]],
  right: [[10, 21], [11, 15], [13, 24], [10, 22]],
  up: [[12, 21], [13, 7], [12, 20], [12, 22]]
};

// Shovel dig poses in the 16x32 frame: ready, boot on the blade, press, lever.
// `axis` points from the grip down the shaft to the blade and `reach` puts the
// second hand along it. `boot` lifts a boot onto the blade, and `clip` is the
// ground line (frame y) that hides the sunk part of the blade.
const DIG = {
  down: [
    { hand: [13, 19], axis: [-0.42, 1], reach: 7 },
    { hand: [13, 17], axis: [-0.32, 1], reach: 7, boot: { x: 3, y: 27, side: 'L' } },
    { hand: [13, 20], axis: [-0.32, 1], reach: 7, lean: 1, boot: { x: 3, y: 29, side: 'L' }, clip: { max: 39 } },
    { hand: [13, 21], axis: [-0.8, 0.7], reach: 8, lean: -1 }
  ],
  left: [
    { hand: [9, 20], axis: [-1, 0.75], reach: 8 },
    { hand: [11, 17], axis: [-0.7, 0.75], reach: 9, boot: { x: 1, y: 26 } },
    { hand: [11, 19], axis: [-0.75, 0.75], reach: 9, lean: 1, boot: { x: 1, y: 28 }, clip: { max: 33 } },
    { hand: [10, 21], axis: [-1, 0.3], reach: 8, lean: -1 }
  ],
  right: [
    { hand: [6, 20], axis: [1, 0.75], reach: 8 },
    { hand: [4, 17], axis: [0.7, 0.75], reach: 9, boot: { x: 9, y: 26 } },
    { hand: [4, 19], axis: [0.75, 0.75], reach: 9, lean: 1, boot: { x: 9, y: 28 }, clip: { max: 33 } },
    { hand: [5, 21], axis: [1, 0.3], reach: 8, lean: -1 }
  ],
  up: [
    { hand: [11, 22], axis: [0.55, -1], reach: 5 },
    { hand: [11, 19], axis: [0.5, -1], reach: 5, boot: { x: 8, y: 26, side: 'R' } },
    { hand: [11, 23], axis: [0.55, -1], reach: 5, lean: 1, boot: { x: 8, y: 28, side: 'R' }, clip: { min: 3 } },
    { hand: [10, 22], axis: [0.75, -0.75], reach: 4, lean: -1 }
  ]
};

export function toolBodyPose(tool, dir, phase) {
  const p = Math.max(0, Math.min(3, Math.floor(phase)));
  const d = HANDS[dir] ? dir : 'down';
  if (tool === 'shovel') {
    const dig = DIG[d][p];
    const [x, y] = dig.hand;
    const length = Math.hypot(...dig.axis);
    const axis = { x: dig.axis[0] / length, y: dig.axis[1] / length };
    const support = { x: Math.round(x + axis.x * dig.reach), y: Math.round(y + axis.y * dig.reach) };
    return { hand: { x, y }, support, axis, lean: dig.lean || 0, boot: dig.boot || null, clip: dig.clip || null };
  }
  let [x, y] = HANDS[d][p];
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

/** Where a tool is carried while walking or standing (not during its action). */
export function carryHand(dir) {
  const [x, y] = (HANDS[dir] || HANDS.down)[0];
  return { x, y };
}

export function toolBodyFrame(tool, dir, phase) {
  const index = Math.max(0, ANIMATED_TOOLS.indexOf(tool));
  return { sx: phase * 16, sy: (index * 4 + rowForDirection(dir)) * 32, sw: 16, sh: 32 };
}

/** The sheet frame drawn over the tool sprite, or null when nothing is. */
export function toolOverlayFrame(tool, dir, phase) {
  if (tool !== 'shovel') return null;
  return { sx: phase * 16, sy: (ANIMATED_TOOLS.length * 4 + rowForDirection(dir)) * 32, sw: 16, sh: 32 };
}

// Shades for the Shovel's hands and raised boot, sampled from the front-facing
// source frame. They are copied one pixel at a time: a stretched 1x1 blit can
// pick up the neighbouring source pixel.
const SHADE = { skin: [7, 12], skinShade: [4, 14], edge: [1, 30], denim: [3, 26], denimShade: [6, 26], boot: [3, 30], sole: [3, 31] };
function painter(ctx, source, dx, dy) {
  return (shade, x, y, w = 1, h = 1) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      ctx.drawImage(source, ...SHADE[shade], 1, 1, dx + x + i, dy + y + j, 1, 1);
    }
  };
}

const gripHand = (dot, x, y) => { dot('skin', x - 1, y, 3, 1); dot('skinShade', x - 1, y + 1, 3, 1); };

// A leg bent from the hip to the raised boot.
function raisedLeg(dot, hipX, boot) {
  const tx = boot.x + 2, ty = boot.y - 1, n = Math.max(Math.abs(tx - hipX), Math.abs(ty - 25), 1);
  for (let i = 0; i <= n; i++) {
    const x = Math.round(hipX + (tx - hipX) * i / n), y = Math.round(25 + (ty - 25) * i / n);
    dot('edge', x - 2, y); dot('denim', x - 1, y, 2, 1); dot('denimShade', x + 1, y); dot('edge', x + 2, y);
  }
}

// The boot on the blade's step; side views add a toe in the facing direction.
function raisedBoot(dot, boot, dir) {
  const { x, y } = boot;
  dot('edge', x, y - 1); dot('denim', x + 1, y - 1, 4, 1); dot('edge', x + 5, y - 1);
  for (const [shade, row] of [['boot', 0], ['sole', 1]]) {
    dot('edge', x, y + row); dot(shade, x + 1, y + row, 4, 1); dot('edge', x + 5, y + row);
  }
  dot('edge', x + 1, y + 2, 4, 1);
  if (dir === 'left') dot('edge', x - 1, y, 1, 2);
  if (dir === 'right') dot('edge', x + 6, y, 1, 2);
}

/** Shovel only: the parts that sit in front of the shaft (hands, raised boot). */
export function composeDigOverlay(ctx, source, dir, phase, dx = 0, dy = 0) {
  const pose = toolBodyPose('shovel', dir, phase);
  // Facing away, the whole body is already drawn in front of the shovel.
  if (dir === 'up') return pose;
  const dot = painter(ctx, source, dx, dy);
  if (pose.boot) raisedBoot(dot, pose.boot, dir);
  gripHand(dot, pose.hand.x, pose.hand.y);
  gripHand(dot, pose.support.x, pose.support.y);
  return pose;
}

// Copies source artwork; every shade is sampled, not a new literal color.
// The source is a 16x32 neutral frame, with sy locating its direction row.
export function composeToolBody(ctx, source, sy, tool, dir, phase, dx = 0, dy = 0) {
  const pose = toolBodyPose(tool, dir, phase);
  const copy = (x, y, w, h, tx, ty) => ctx.drawImage(source, x, sy + y, w, h,
    dx + tx, dy + ty, w, h);
  const dot = painter(ctx, source, dx, dy);
  const boot = pose.boot;
  if (boot?.side) {
    // Front and back views: one leg stays planted, the other lifts onto the blade.
    const planted = boot.side === 'L' ? 8 : 2;
    copy(planted, 26, 6, 6, planted, 26);
    raisedLeg(dot, boot.side === 'L' ? 4 : 11, boot);
  } else {
    copy(2, 26, 12, 6, 2, 26); // boots stay planted
  }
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
    if (tool === 'shovel') gripHand(dot, hx, hy);
    else ctx.drawImage(source, 7, 12, 1, 1, dx + hx - 1, dy + hy, 3, 2);
  };
  const h = pose.hand;
  arm(dir === 'left' ? 4 : 11, 18 + pose.lean, h.x, h.y);
  // Supporting hand near the grip for heavy tools; the free hand steadies the
  // waist for pouring and scattering. All coordinates stay inside the frame.
  const heavy = ['axe', 'pickaxe', 'hoe', 'scythe'].includes(tool);
  const support = pose.support || (heavy
    ? { x: Math.max(2, h.x - 2), y: h.y + 1 }
    : { x: dir === 'left' ? 11 : 4, y: 23 });
  arm(dir === 'left' ? 10 : 4, 19 + pose.lean, support.x, support.y);
  if (boot) raisedBoot(dot, boot, dir);
  return pose;
}
