// Stepped-alpha warm light for actual building windows and lantern props.
// Rectangular halos keep the 16-bit look and avoid CSS/canvas gradients.

import { alphaOf } from '../theme.js';

function glow(ctx, rect, color, highlight, strength, reduced) {
  const pulse = reduced ? 1 : 0.94 + Math.sin((rect.x + rect.y) * 0.07) * 0.03;
  const a = Math.max(0, Math.min(1, strength * pulse));
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const steps = [
    [10, 7, 0.035],
    [6, 4, 0.065],
    [3, 2, 0.11]
  ];
  for (const [padX, padY, opacity] of steps) {
    ctx.fillStyle = alphaOf(color, a * opacity);
    ctx.fillRect(Math.floor(cx - rect.w / 2 - padX), Math.floor(cy - rect.h / 2 - padY),
      Math.ceil(rect.w + padX * 2), Math.ceil(rect.h + padY * 2));
  }
  ctx.fillStyle = alphaOf(color, a * 0.72);
  ctx.fillRect(Math.floor(rect.x), Math.floor(rect.y), rect.w, rect.h);
  ctx.fillStyle = alphaOf(highlight, a * 0.2);
  ctx.fillRect(Math.floor(rect.x + 1), Math.floor(rect.y + 1), Math.max(1, rect.w - 2), 1);
}

export function drawLighting(ctx, art, data, C, phase, t, reduced) {
  if (!phase || phase.alpha <= 0.01) return;
  const color = C('--color-gold');
  const highlight = C('--color-white');
  const strength = Math.max(0, Math.min(1, phase.nightStrength ?? phase.alpha / 0.48));
  for (const st of data.structures) {
    for (const rect of art.buildings.windowRects(st)) {
      glow(ctx, rect, color, highlight, strength, reduced);
    }
    for (const rect of art.buildings.porchLanterns(st)) {
      glow(ctx, rect, color, highlight, strength * 1.15, reduced);
    }
  }
  for (const rect of art.scenery.lights) {
    glow(ctx, rect, color, highlight, strength * 1.18, reduced);
  }
}
