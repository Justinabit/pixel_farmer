// =============================================================================
// Zoom, integer pixel scale and screen <-> world projection.
//
// Stardew-style scaling: one art pixel always lands on an exact whole number of
// device pixels,
//     scale = max(1, round(zoom * devicePixelRatio))
// so the world is never stretched by a fraction. The camera, the click test,
// the minimap view box and the weather particles all read the same viewport
// (art pixels) derived from that single scale.
//
// DOM-free: the renderer and the headless tests use these helpers directly.
// =============================================================================

import { clamp, lerp } from '../util.js';
import { PLAYER_DRAW } from './sheets.js';

export const ZOOM_STEPS = Object.freeze([2, 3, 4]);
export const WIDE_VIEWPORT = 640;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 4;

export function isValidZoom(value) {
  const z = Number(value);
  return ZOOM_STEPS.includes(z);
}

export function normalizeZoom(value, width = 0) {
  return isValidZoom(value) ? Number(value) : defaultZoom(width);
}

/** 3x on a desktop viewport, 2x below 640px wide (the historical default). */
export function defaultZoom(width = 0) {
  const w = Number(width) || 0;
  return w > 0 && w < WIDE_VIEWPORT ? 2 : 3;
}

/** True for phone-sized screens or coarse touch pointers below tablet dimensions. */
export function isPhoneViewport(cssW = 0, cssH = 0, coarse = false) {
  const w = Math.max(0, Number(cssW) || 0);
  const h = Math.max(0, Number(cssH) || 0);
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  if (short <= 0 || long <= 0) return !!coarse;
  return (coarse && long <= 960) || (short <= 520 && long <= 960);
}

/**
 * Caps devicePixelRatio and total backing-store canvas pixels so 3x/4x phones
 * do not allocate multi-megapixel canvases for integer-scaled pixel art.
 */
export function effectiveDpr(rawDpr = 1, cssW = 960, cssH = 560, { phone = false, quality = 'normal' } = {}) {
  const raw = Math.max(1, Number(rawDpr) || 1);
  const w = Math.max(1, Number(cssW) || 1);
  const h = Math.max(1, Number(cssH) || 1);
  const low = quality === 'low';
  const cap = low ? (phone ? 1 : 1.5) : 2;
  const maxDim = low ? 1280 : (phone ? 1600 : 2880);
  const maxPixels = low ? 1_000_000 : (phone ? 1_500_000 : 4_200_000);
  let d = Math.min(raw, cap);
  if (w * d > maxDim) d = Math.min(d, maxDim / w);
  if (h * d > maxDim) d = Math.min(d, maxDim / h);
  if (w * h * d * d > maxPixels) d = Math.min(d, Math.sqrt(maxPixels / (w * h)));
  return Math.max(1, Math.floor(d * 100) / 100);
}

/** Whole device pixels per art pixel. */
export function deviceScale(zoom, dpr = 1) {
  const z = Number(zoom) > 0 ? Number(zoom) : MIN_ZOOM;
  const d = Number(dpr) > 0 ? Number(dpr) : 1;
  return Math.max(1, Math.round(z * d));
}

/**
 * Backing-store size and the art-pixel viewport that fits inside it. The blit
 * copies `viewW x viewH` art pixels to `viewW*scale x viewH*scale` device pixels
 * (1:1, no interpolation); anything past the canvas edge is simply clipped.
 */
export function artViewport(cssW, cssH, dpr, scale) {
  const s = Math.max(1, Math.round(scale));
  const deviceW = Math.max(1, Math.round(cssW * dpr));
  const deviceH = Math.max(1, Math.round(cssH * dpr));
  return {
    scale: s,
    deviceW,
    deviceH,
    viewW: Math.ceil(deviceW / s),
    viewH: Math.ceil(deviceH / s),
    // CSS pixels per art pixel (nominal zoom for the current device ratio).
    cssPerArt: s / (Number(dpr) > 0 ? Number(dpr) : 1)
  };
}

// Float guard so a projected tile edge never floors into the previous tile.
const EPSILON = 1e-6;

export function cssToArt(sx, sy, { camX = 0, camY = 0, dpr = 1, scale = 1 } = {}) {
  const s = Math.max(1, Number(scale) || 1);
  const d = Number(dpr) > 0 ? Number(dpr) : 1;
  return { x: (sx * d) / s + camX, y: (sy * d) / s + camY };
}

export function artToCss(ax, ay, { camX = 0, camY = 0, dpr = 1, scale = 1 } = {}) {
  const s = Math.max(1, Number(scale) || 1);
  const d = Number(dpr) > 0 ? Number(dpr) : 1;
  return { x: ((ax - camX) * s) / d, y: ((ay - camY) * s) / d };
}

export function screenToTile(sx, sy, opts = {}) {
  const { tile = 16, cols = Infinity, rows = Infinity } = opts;
  const art = cssToArt(sx, sy, opts);
  const x = Math.floor((art.x + EPSILON) / tile);
  const y = Math.floor((art.y + EPSILON) / tile);
  if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
  return { x, y };
}

export function tileToScreen(tx, ty, opts = {}) {
  const { tile = 16 } = opts;
  return artToCss(tx * tile, ty * tile, opts);
}

/**
 * Camera target in art pixels. Follows the player, eases up near the farmhouse
 * so the roof and chimney stay visible, then guarantees that the farmer's whole
 * 32px sprite (head to feet) stays inside the middle 20%-80% band of the view,
 * whatever the zoom level.
 */
export function cameraTarget({
  x, y, viewW, viewH, worldW, worldH,
  farmhouse = null, tile = 16,
  headroom = PLAYER_DRAW.offsetY, feet = PLAYER_DRAW.h - PLAYER_DRAW.offsetY
} = {}) {
  const targetX = clamp(x - viewW / 2, 0, Math.max(0, worldW - viewW));
  const centeredY = y - viewH / 2;
  let targetY = centeredY;

  if (farmhouse) {
    const left = farmhouse.x * tile;
    const right = (farmhouse.x + farmhouse.w) * tile;
    const top = farmhouse.y * tile;
    const bottom = (farmhouse.y + farmhouse.h) * tile;
    const dx = Math.max(left - x, 0, x - right);
    const dy = Math.max(top - y, 0, y - bottom);
    const distance = Math.max(dx, dy);
    const inner = tile * 3;
    const outer = tile * 8;
    const nearHouse = 1 - clamp((distance - inner) / (outer - inner), 0, 1);
    const easedNear = nearHouse * nearHouse * (3 - 2 * nearHouse);
    const roofTop = farmhouse.y * tile - 16;
    targetY = lerp(centeredY, Math.min(centeredY, roofTop), easedNear);
  }

  // Keep the full sprite in the central band. Near the world edge the outer
  // clamp wins (the camera cannot scroll past the map).
  const boxTop = y - headroom;
  const boxBottom = y + feet;
  targetY = clamp(targetY, boxBottom - viewH * 0.8, boxTop - viewH * 0.2);

  return {
    x: targetX,
    y: clamp(targetY, 0, Math.max(0, worldH - viewH))
  };
}
