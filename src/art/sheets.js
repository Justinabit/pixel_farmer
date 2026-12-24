// =============================================================================
// Farmer sprite sheet: loading, frame layout and player geometry.
//
// The sheet (assets/sprites/farmer.png, 64x128) is a 4x4 grid of 16x32 frames
// with a transparent background:
//   columns 0-3 = distinct contact/passing/opposite-contact/passing poses
//   rows        = 0 down, 1 left, 2 right, 3 up
//
// Loading is optional by design. If the file is missing, slow or has the wrong
// size, the loader resolves to a sheet that is simply not ready, warns exactly
// once, and the renderer keeps drawing the procedural farmer. Nothing here
// throws, blocks the loop or blanks the canvas.
// =============================================================================

import { walkFps } from './farmer-motion.js';

export const FARMER_SHEET = Object.freeze({
  src: './assets/sprites/farmer.png',
  width: 64,
  height: 128,
  frameW: 16,
  frameH: 32,
  cols: 4,
  rows: 4,
  // Default cadence matches six art pixels of planted-foot travel per frame.
  walkFps: walkFps()
});

/** Row order of the sheet: 0 down, 1 left, 2 right, 3 up. */
export const DIRECTION_ROWS = Object.freeze({ down: 0, left: 1, right: 2, up: 3 });

export const PLAYER_DRAW = Object.freeze({
  w: 16,
  h: 32,
  // The feet stay on the tile they always were: 16 wide centred on x,
  // 8 art pixels of the 32px frame below the tile origin.
  offsetX: 8,
  offsetY: 24
});

// Hand positions inside a 16x32 frame, used to line up held tools and swings.
export const PLAYER_HANDS = Object.freeze({
  down: Object.freeze({ x: 13, y: 21 }),
  left: Object.freeze({ x: 7, y: 21 }),
  right: Object.freeze({ x: 8, y: 21 }),
  up: Object.freeze({ x: 13, y: 22 })
});

// Grip point inside the 14x14 procedural tool sprites.
export const TOOL_GRIP = Object.freeze({ x: 7, y: 8 });

export function rowForDirection(dir) {
  return Object.prototype.hasOwnProperty.call(DIRECTION_ROWS, dir)
    ? DIRECTION_ROWS[dir] : DIRECTION_ROWS.down;
}

export function handForDirection(dir) {
  return PLAYER_HANDS[dir] || PLAYER_HANDS.down;
}

/**
 * Walk column at a given amount of *elapsed walking time* (seconds), so the
 * cycle depends on time and not on the screen refresh rate. Idle and reduced
 * motion always show the standing frame 0.
 */
export function walkColumn(walkSeconds = 0, moving = true, reducedMotion = false, fps = FARMER_SHEET.walkFps) {
  if (!moving || reducedMotion) return 0;
  const seconds = Number.isFinite(walkSeconds) ? Math.max(0, walkSeconds) : 0;
  const step = Math.floor(seconds * fps);
  return ((step % FARMER_SHEET.cols) + FARMER_SHEET.cols) % FARMER_SHEET.cols;
}

export function playerFrame({ dir = 'down', moving = false, walkSeconds = 0, reducedMotion = false, fps = FARMER_SHEET.walkFps } = {}) {
  return { row: rowForDirection(dir), col: walkColumn(walkSeconds, moving, reducedMotion, fps) };
}

/** Top-left corner of the 16x32 player sprite: x = round(x*16 - 8), y = round(y*16 - 24). */
export function playerOrigin(x, y, tile = 16) {
  return {
    x: Math.round(x * tile - PLAYER_DRAW.offsetX),
    y: Math.round(y * tile - PLAYER_DRAW.offsetY)
  };
}

/** Full 32px-tall sprite box in art pixels; used for canopy fading and sorting. */
export function playerRect(x, y, tile = 16) {
  const origin = playerOrigin(x, y, tile);
  return { x: origin.x, y: origin.y, w: PLAYER_DRAW.w, h: PLAYER_DRAW.h };
}

/**
 * Canopy fade: a tree crown that covers any part of the farmer's full 32px
 * height becomes translucent. Returns 1 when nothing overlaps.
 */
export function canopyFadeAlpha(playerBox, canopyBox, hiddenAlpha = 0.42) {
  if (!playerBox || !canopyBox) return 1;
  const overlaps = playerBox.x < canopyBox.x + canopyBox.w
    && playerBox.x + playerBox.w > canopyBox.x
    && playerBox.y < canopyBox.y + canopyBox.h
    && playerBox.y + playerBox.h > canopyBox.y;
  return overlaps ? hiddenAlpha : 1;
}

export function frameRect(dir, col, sheet = FARMER_SHEET) {
  const columns = Math.max(1, sheet.cols | 0);
  const c = ((Math.floor(col) % columns) + columns) % columns;
  return {
    sx: c * sheet.frameW,
    sy: rowForDirection(dir) * sheet.frameH,
    sw: sheet.frameW,
    sh: sheet.frameH
  };
}

/** Top-left of a held/swung tool so its grip sits in the farmer's hand. */
export function toolOrigin(dir, origin, offset = { x: 0, y: 0 }) {
  const hand = handForDirection(dir);
  return {
    x: origin.x + hand.x - TOOL_GRIP.x + (offset.x || 0),
    y: origin.y + hand.y - TOOL_GRIP.y + (offset.y || 0)
  };
}

// ---- loader -----------------------------------------------------------------

export function createSheetState(overrides = {}) {
  return {
    ready: false,
    status: 'idle',
    image: null,
    warning: '',
    ...FARMER_SHEET,
    ...overrides
  };
}

export function sheetWarning(reason, src = FARMER_SHEET.src) {
  const name = String(src).split('?')[0].split('/').pop();
  const fallback = name === 'items.png' ? 'using CSS and procedural item fallbacks'
    : name.startsWith('npc_') ? 'drawing the built-in villager instead'
    : name === 'farmer_tools.png' ? 'drawing the built-in tool poses instead'
    : name === 'farmer_sleep.png' ? 'drawing the built-in sleep poses instead'
    : name === 'farmer_idle.png'
    ? 'using the walk sheet for idle poses' : 'drawing the built-in farmer instead';
  return `[PixelFarmer] ${name} ${reason}; ${fallback}.`;
}

function defaultImageFactory() {
  return typeof Image === 'function' ? new Image() : null;
}

function defaultWarn(message) {
  if (typeof console !== 'undefined' && console.warn) console.warn(message);
}

/**
 * Load the sheet with a relative URL. Always resolves (never rejects) with the
 * sheet state: `status` is one of 'idle' | 'loading' | 'ready' | 'failed' |
 * 'unavailable'. The first failure path logs exactly one warning.
 */
export function loadFarmerSheet(options = {}) {
  const {
    layout = FARMER_SHEET,
    src = layout.src,
    sheet = createSheetState({ ...layout, src }),
    createImage = defaultImageFactory,
    warn = defaultWarn,
    timeoutMs = 4000
  } = options;

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const finish = (status, reason = '') => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (status === 'ready') {
        sheet.status = 'ready';
        sheet.ready = true;
        sheet.warning = '';
        resolve(sheet);
        return;
      }
      sheet.status = status;
      sheet.ready = false;
      sheet.image = null;
      if (reason) {
        sheet.warning = sheetWarning(reason, src);
        warn(sheet.warning);
      }
      resolve(sheet);
    };

    let img = null;
    try { img = createImage(); } catch { img = null; }
    if (!img) {
      // No Image constructor (headless tests): not an error, just unavailable.
      finish('unavailable');
      return;
    }

    sheet.status = 'loading';
    sheet.src = src;

    img.onload = () => {
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      if (w !== sheet.width || h !== sheet.height) {
        finish('failed', `is ${w}x${h}, expected ${sheet.width}x${sheet.height}`);
        return;
      }
      sheet.image = img;
      finish('ready');
    };
    img.onerror = () => finish('failed', `could not be loaded from ${src}`);
    if (timeoutMs > 0) {
      timer = setTimeout(() => finish('failed', 'did not finish loading'), timeoutMs);
    }
    try {
      img.src = src;
    } catch {
      finish('failed', `could not be loaded from ${src}`);
    }
  });
}
