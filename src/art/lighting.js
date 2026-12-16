// Stepped-alpha warm light for actual building windows and lantern props.
// Rectangular halos keep the 16-bit look and avoid CSS/canvas gradients.

import { alphaOf } from '../theme.js';

const GLOW_STEPS = [
  [10, 7, 0.035],
  [6, 4, 0.065],
  [3, 2, 0.11]
];
const GLOW_STEPS_LOW = [
  [7, 5, 0.055],
  [3, 2, 0.11]
];

function glow(ctx, rect, color, highlight, strength, reduced, steps) {
  const pulse = reduced ? 1 : 0.94 + Math.sin((rect.x + rect.y) * 0.07) * 0.03;
  const a = Math.max(0, Math.min(1, strength * pulse));
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  for (let i = 0; i < steps.length; i++) {
    const [padX, padY, opacity] = steps[i];
    ctx.fillStyle = alphaOf(color, a * opacity);
    ctx.fillRect(Math.floor(cx - rect.w / 2 - padX), Math.floor(cy - rect.h / 2 - padY),
      Math.ceil(rect.w + padX * 2), Math.ceil(rect.h + padY * 2));
  }
  ctx.fillStyle = alphaOf(color, a * 0.72);
  ctx.fillRect(Math.floor(rect.x), Math.floor(rect.y), rect.w, rect.h);
  ctx.fillStyle = alphaOf(highlight, a * 0.2);
  ctx.fillRect(Math.floor(rect.x + 1), Math.floor(rect.y + 1), Math.max(1, rect.w - 2), 1);
}

function inView(rect, view) {
  if (!view) return true;
  const pad = 12;
  return rect.x + rect.w + pad >= view.x && rect.x - pad <= view.x + view.w
    && rect.y + rect.h + pad >= view.y && rect.y - pad <= view.y + view.h;
}

export function drawLighting(ctx, art, data, C, phase, t, reduced, view = null, lowQuality = false) {
  if (!phase || phase.lightStrength <= 0) return;
  const color = C('--color-gold');
  const highlight = C('--color-white');
  const strength = Math.max(0, Math.min(1, phase.lightStrength));
  const steps = lowQuality ? GLOW_STEPS_LOW : GLOW_STEPS;
  for (const st of data.structures) {
    for (const rect of art.buildings.windowRects(st)) {
      if (inView(rect, view)) glow(ctx, rect, color, highlight, strength, reduced, steps);
    }
    for (const rect of art.buildings.porchLanterns(st)) {
      if (inView(rect, view)) glow(ctx, rect, color, highlight, strength * 1.15, reduced, steps);
    }
  }
  for (const rect of art.scenery.lights) {
    if (inView(rect, view)) glow(ctx, rect, color, highlight, strength * 1.18, reduced, steps);
  }
}
