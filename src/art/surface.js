// Small Canvas 2D helpers shared by the procedural art layers. Everything is
// drawn at one art pixel per canvas pixel; no smoothing and no image assets.

import { clamp } from '../util.js';

export function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return canvas;
}

export function painter(ctx) {
  const px = (x, y, w, h, color) => {
    if (!color || w <= 0 || h <= 0) return;
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const outline = (x, y, w, h, color, n = 1) => {
    px(x, y, w, n, color); px(x, y + h - n, w, n, color);
    px(x, y, n, h, color); px(x + w - n, y, n, h, color);
  };
  return { px, outline };
}

/** A tiny LRU-ish cache of pre-rendered pixel sprites keyed by art parameters. */
export function createSpriteCache(limit = 512) {
  const map = new Map();
  return {
    get(key, w, h, draw) {
      let sprite = map.get(key);
      if (sprite) {
        // Refresh recently used entries without allocating a new canvas.
        map.delete(key);
        map.set(key, sprite);
        return sprite;
      }
      const canvas = createCanvas(w, h);
      const tools = painter(canvas.getContext('2d'));
      draw(tools.px, tools.outline, canvas.getContext('2d'));
      sprite = canvas;
      map.set(key, sprite);
      if (map.size > limit) map.delete(map.keys().next().value);
      return sprite;
    },
    clear() { map.clear(); },
    get size() { return map.size; }
  };
}

/** Draw a 2px rounded-corner arc into a tile corner. */
export function cornerArc(px, x, y, color, corner) {
  if (corner === 'nw') { px(x + 1, y + 2, 1, 1, color); px(x + 2, y + 1, 1, 1, color); }
  if (corner === 'ne') { px(x + 13, y + 1, 1, 1, color); px(x + 14, y + 2, 1, 1, color); }
  if (corner === 'se') { px(x + 14, y + 13, 1, 1, color); px(x + 13, y + 14, 1, 1, color); }
  if (corner === 'sw') { px(x + 2, y + 14, 1, 1, color); px(x + 1, y + 13, 1, 1, color); }
}

/** Soft elliptical ground shadow built from horizontal pixel bands. */
export function softShadow(px, x, y, w, color) {
  px(x + 2, y, w - 4, 1, color);
  px(x + 1, y + 1, w - 2, 1, color);
  px(x, y + 2, w, 1, color);
  px(x + 2, y + 3, w - 4, 1, color);
}

/** A small deterministic dither pattern, used instead of square tint patches. */
export function dither(px, x, y, seedKey, colors) {
  for (let i = 0; i < 6; i++) {
    const r = seededUnit(`${seedKey}|${i}`);
    const px0 = x + 1 + Math.floor(seededUnit(`${seedKey}|x|${i}`) * 14);
    const py0 = y + 1 + Math.floor(seededUnit(`${seedKey}|y|${i}`) * 14);
    if (r > 0.35) px(px0, py0, 1, 1, colors[Math.floor(r * colors.length) % colors.length]);
  }
}

function seededUnit(key) {
  // Local FNV/mulberry mix keeps the drawing helpers independent of game RNG.
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
  h = (h + 0x6d2b79f5) >>> 0;
  let t = h;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const clampIndex = (v, max) => clamp(Math.round(v), 0, max);
