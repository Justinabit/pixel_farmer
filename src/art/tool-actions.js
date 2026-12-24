// Crisp, original action tools and image-free body fallback. Tools share the
// exact grip coordinate exported with the authored body-sheet geometry.
import { createSpriteCache } from './surface.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { toolBodyPose } from './farmer-tools.js';

export function createToolActionArt(C) {
  const cache = createSpriteCache(192);
  const ink = C(OUTLINE_TOKEN);
  const R = (m, n) => ramp(C, m, n);
  const stroke = (px, x0, y0, x1, y1, color, width = 1) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      px(Math.round(x0 + (x1 - x0) * i / steps) - Math.floor(width / 2),
        Math.round(y0 + (y1 - y0) * i / steps) - Math.floor(width / 2), width, width, color);
    }
  };

  function tool(tool, dir, phase) {
    return cache.get(`action-tool|${tool}|${dir}|${phase}`, 24, 24, (px) => {
      const sign = dir === 'left' ? -1 : 1;
      if (tool === 'wateringCan') {
        // The loop handle encloses the grip at 12,12; the spout points forward.
        px(9, 9, 8, 7, ink); px(10, 10, 6, 5, R('water', 2));
        px(10, 10, 2, 4, R('water', 4)); px(10, 10, 5, 1, R('water', 5));
        px(9, 7, 6, 4, ink); px(10, 8, 4, 2, R('stone', 4));
        px(11, 10, 4, 5, ink); px(12, 11, 2, 3, R('wood', 3));
        const ty = dir === 'up' ? (phase === 2 ? 2 : 5) : phase === 2 ? 16 : 12;
        const tx = dir === 'up' ? 13 : sign < 0 ? 3 : 21;
        const startX = dir === 'up' ? 13 : sign < 0 ? 9 : 16;
        stroke(px, startX, dir === 'up' ? 9 : 13, tx, ty, ink, 3);
        stroke(px, startX, dir === 'up' ? 9 : 13, tx, ty, R('stone', 4));
        px(tx - 1, ty - 1, 3, 3, R('stone', 2));
      } else if (tool === 'seed' || tool === 'fertilizer') {
        px(8, 7, 9, 10, ink); px(9, 8, 7, 8, tool === 'seed' ? C('--color-hay') : R('soil', 3));
        px(9, 8, 2, 7, tool === 'seed' ? C('--color-cream') : R('soil', 4));
        px(9, 7, 7, 2, R('wood', 2));
        if (tool === 'seed') {
          px(12, 11, 1, 4, R('foliage', 0)); px(10, 10, 2, 2, R('foliage', 3));
          px(13, 9, 2, 3, R('foliage', 2));
        } else {
          px(11, 10, 4, 4, C('--color-cream')); px(12, 11, 2, 2, R('soil', 1));
        }
        px(12, 12, 1, 1, R('wood', 3)); // hand grips the packet, not empty air
      } else {
        const vectors = {
          down: [[3, -7], [0, -9], [1, 8], [4, 3]],
          up: [[3, -6], [0, -9], [0, -8], [3, -3]],
          left: [[-5, -6], [-1, -9], [-8, 2], [-4, -1]],
          right: [[5, -6], [1, -9], [8, 2], [4, -1]]
        };
        const [vx, vy] = (vectors[dir] || vectors.down)[phase];
        const hx = 12 + vx, hy = 12 + vy;
        stroke(px, 12 - Math.sign(vx) * 2, 12 - Math.sign(vy) * 2, hx, hy, ink, 3);
        stroke(px, 12, 12, hx, hy, R('wood', 3));
        px(12, 12, 1, 1, R('wood', 4));
        if (tool === 'axe') {
          px(hx - 3, hy - 2, 7, 5, ink); px(hx - 2, hy - 1, 5, 3, R('stone', 2));
          px(hx - 3, hy - 1, 2, 3, R('stone', 5)); px(hx - 2, hy - 1, 4, 1, R('stone', 4));
        } else if (tool === 'pickaxe') {
          stroke(px, hx - 4, hy + 1, hx, hy - 1, ink, 3);
          stroke(px, hx, hy - 1, hx + 4, hy + 2, ink, 3);
          stroke(px, hx - 4, hy, hx, hy - 1, R('stone', 5));
          stroke(px, hx, hy - 1, hx + 4, hy + 1, R('stone', 3));
        } else if (tool === 'hoe') {
          px(hx - 3, hy - 1, 6, 4, ink); px(hx - 2, hy, 4, 2, R('stone', 3));
          px(hx - 2, hy, 4, 1, R('stone', 5));
        } else if (tool === 'shovel') {
          px(hx - 3, hy - 2, 6, 6, ink); px(hx - 2, hy - 1, 4, 4, R('stone', 3));
          px(hx - 2, hy - 1, 2, 4, R('stone', 4)); px(hx - 1, hy + 3, 2, 1, R('stone', 5));
        } else {
          stroke(px, hx - 5, hy + 3, hx - 2, hy - 2, ink, 3);
          stroke(px, hx - 2, hy - 2, hx + 3, hy - 2, ink, 3);
          stroke(px, hx - 5, hy + 2, hx - 2, hy - 2, R('stone', 4));
          stroke(px, hx - 2, hy - 2, hx + 3, hy - 2, R('stone', 5));
        }
      }
    });
  }

  const raisedBoot = (px, boot) => {
    px(boot.x, boot.y - 1, 6, 4, ink); px(boot.x + 1, boot.y, 4, 2, R('wood', 2));
  };

  function body(tool, dir, phase) {
    return cache.get(`action-body|${tool}|${dir}|${phase}`, 16, 32, (px) => {
      const { hand: h, lean, support, boot } = toolBodyPose(tool, dir, phase);
      // Boots stay planted (all motion is above the feet) except in the
      // Shovel's press, which lifts one leg onto the blade.
      if (boot?.side !== 'L') { px(4, 25, 3, 6, R('wood', 2)); px(3, 30, 4, 2, ink); }
      if (boot?.side !== 'R') { px(9, 25, 3, 6, R('wood', 3)); px(9, 30, 4, 2, ink); }
      if (boot?.side) stroke(px, boot.side === 'L' ? 5 : 10, 25, boot.x + 2, boot.y - 1, R('wood', 2), 3);
      px(3, 16 + lean, 10, 10, ink); px(4, 17 + lean, 8, 8, C('--color-white'));
      px(5, 20 + lean, 6, 6, R('wood', 2)); px(6, 21 + lean, 4, 3, R('wood', 3));
      px(4, 6 + lean, 8, 10, ink); px(5, 7 + lean, 6, 8, C('--color-cream'));
      if (dir === 'up') px(4, 7 + lean, 8, 8, R('wood', 1));
      else {
        const eyes = dir === 'left' ? [5] : dir === 'right' ? [10] : [5, 10];
        for (const x of eyes) px(x, 11 + lean, 1, 1, ink);
      }
      px(3, 3 + lean, 10, 5, ink); px(4, 3 + lean, 8, 4, C('--color-red'));
      px(2, 7 + lean, 12, 2, ink); px(3, 7 + lean, 10, 1, C('--color-red'));
      stroke(px, dir === 'left' ? 4 : 11, 18 + lean, h.x, h.y, ink, 3);
      stroke(px, dir === 'left' ? 4 : 11, 18 + lean, h.x, h.y, C('--color-white'));
      px(h.x - 1, h.y, 3, 2, C('--color-cream'));
      if (support) {
        stroke(px, dir === 'left' ? 10 : 4, 19 + lean, support.x, support.y, ink, 3);
        px(support.x - 1, support.y, 3, 2, C('--color-cream'));
      }
      if (boot) raisedBoot(px, boot);
    });
  }

  /** Image-free twin of the sheet's overlay rows (hands and raised boot). */
  function overlay(tool, dir, phase) {
    return cache.get(`action-overlay|${tool}|${dir}|${phase}`, 16, 32, (px) => {
      const { hand: h, support, boot } = toolBodyPose(tool, dir, phase);
      if (dir === 'up' || !support) return;
      if (boot) raisedBoot(px, boot);
      for (const at of [h, support]) px(at.x - 1, at.y, 3, 2, C('--color-cream'));
    });
  }
  return { tool, body, overlay, cache };
}
