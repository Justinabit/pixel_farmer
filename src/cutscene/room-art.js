// =============================================================================
// Sleep cutscene art (Phase 22C): every authored texture and sprite of the
// farmhouse interior diorama, drawn as pixel grids in palette tokens.
//
// One source of truth for both paths:
//   - tools/farmer-sleep-sheet.mjs runs these drawers on a FakeCanvas and
//     writes assets/sprites/farmer_sleep.png (the precached sheet).
//   - src/cutscene/room.js calls the same drawers when the sheet or the theme
//     colours are unavailable, so the diorama never depends on the PNG.
//
// No literal colour values: every colour comes from a theme token via C().
// Pixel helpers mirror the overworld's px(x, y, w, h, colour).
// =============================================================================

import { ramp, OUTLINE_TOKEN } from '../art/palette.js';

/** Sleep sheet layout: 16x32 frames, 4 columns x 6 rows = 64x192. */
export const SLEEP_SHEET = Object.freeze({
  src: './assets/sprites/farmer_sleep.png',
  width: 64, height: 192, frameW: 16, frameH: 32, cols: 4, rows: 6
});

/**
 * Row 0  bedtime  : sit, yawn, lie (under blanket), asleep
 * Row 1  dawn     : asleep, stir, stretch, sit-up
 * Row 2  flop     : heavy step, big yawn, flop (face-first), bounce
 * Row 3  bedhead  : rub eyes, stretch, stand, stretch tall
 * Row 4  room     : hat on hook, dropped boots, dropped tools, door open
 * Row 5  night    : flop-landed, blanket-off sit, asleep (tucked), blanket pull
 */
export const SLEEP_POSES = Object.freeze({
  bedtime: { sit: [0, 0], yawn: [1, 0], lie: [2, 0], asleep: [3, 0] },
  dawn: { asleep: [0, 1], stir: [1, 1], stretch: [2, 1], sitUp: [3, 1] },
  flop: { step: [0, 2], yawn: [1, 2], flop: [2, 2], bounce: [3, 2] },
  bedhead: { rubEyes: [0, 3], stretch: [1, 3], stand: [2, 3], stretchTall: [3, 3] },
  room: { hatHook: [0, 4], boots: [1, 4], tools: [2, 4], doorOpen: [3, 4] },
  night: { flopped: [0, 5], blanketOff: [1, 5], tucked: [2, 5], blanketPull: [3, 5] }
});

/**
 * Palette for the cutscene art. The farmer's own colours follow the walk sheet
 * (straw hat, rust shirt, green apron, brown boots) so the two sheets match.
 */
export function sleepPalette(C) {
  const R = (m, i) => ramp(C, m, i);
  return {
    ink: C(OUTLINE_TOKEN),
    outline: C('--color-outline'),
    white: C('--color-white'),
    cream: C('--color-cream'),
    parchment: C('--color-parchment'),
    parchmentShade: C('--color-parchment-shade'),
    wood1: R('wood', 0), wood2: R('wood', 1), wood3: R('wood', 2), wood4: R('wood', 3), wood5: R('wood', 4),
    stone1: R('stone', 0), stone2: R('stone', 1), stone3: R('stone', 2), stone4: R('stone', 3), stone5: R('stone', 4),
    roof1: R('roof', 0), roof2: R('roof', 1), roof3: R('roof', 2), roof4: R('roof', 3), roof5: R('roof', 4),
    water1: R('water', 0), water2: R('water', 1), water3: R('water', 2), water4: R('water', 3), water5: R('water', 4),
    fol1: R('foliage', 0), fol2: R('foliage', 1), fol3: R('foliage', 2), fol4: R('foliage', 3), fol5: R('foliage', 4),
    gold: C('--color-gold'), hay: C('--color-hay'), red: C('--color-red'),
    skyDay: C('--color-sky-day'), skyDusk: C('--color-sky-dusk'), skyNight: C('--color-sky-night'),
    teal: C('--color-teal'), orange: C('--color-orange'), sand: C('--color-sand'), frost: C('--color-frost'),
    grass3: R('grass', 2), grass4: R('grass', 3),
    // Farmer colours, matched to assets/sprites/farmer.png with theme tokens:
    // golden straw hat, walnut hair, tan skin, orange shirt, green apron, boots.
    hat: C('--color-gold'), hatLight: C('--color-hay'), hatShade: R('wood', 3),
    hair: R('wood', 1), skin: R('wood', 3), skinShade: R('wood', 2),
    shirt: C('--color-orange'), shirtLight: C('--color-summer-accent'), shirtShade: R('wood', 3),
    apron: C('--color-grass-dark'), apronDark: R('foliage', 0), apronLight: R('foliage', 2),
    boot: R('wood', 0), bootLight: R('wood', 1), eye: C(OUTLINE_TOKEN), eyeWhite: C('--color-white'),
    mouth: R('roof', 0),
    blanket: R('roof', 1), blanketLight: R('roof', 3), blanketDark: R('roof', 0), pillow: C('--color-cream')
  };
}

// ---- tiny pixel canvas over a flat Uint32Array (0 = transparent) -----------
function grid(w, h) {
  const data = new Uint32Array(w * h);
  return { w, h, data };
}
function pack(color) {
  if (color === null || color === undefined || color === 0) return 0;
  const s = String(color).replace('#', '');
  const h = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  if (!/^[0-9a-fA-F]{6}/.test(h)) return 0;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
function plot(g, x, y, color) {
  if (x < 0 || y < 0 || x >= g.w || y >= g.h) return;
  g.data[y * g.w + x] = pack(color);
}
function rect(g, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) plot(g, xx, yy, color);
}
/** Copy an existing sprite/frame (as packed data) into a grid offset. */
function blitData(g, src, sx, sy, sw, sh, dx, dy, flip = false) {
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const v = src[(sy + y) * sw + (flip ? sw - 1 - x : x)];
    const tx = dx + x, ty = dy + y;
    if (v && tx >= 0 && ty >= 0 && tx < g.w && ty < g.h) g.data[ty * g.w + tx] = v;
  }
}

// Geometry fallback when a caller has no room block (same numbers as
// data/cutscenes.json `room`; the shipped data always passes the real block).
const DEFAULT_ROOM_FALLBACK = Object.freeze({
  width: 7, depth: 5, height: 2.8,
  door: { x0: 4.875, x1: 5.875, height: 2.06 },
  window: { x0: 1.25, x1: 2.5, y0: 1.31, y1: 2.31 },
  lamp: [2.95, 1.08, 0.5], fire: [6.5, 0.6, 0.7],
  bed: { x0: 0.05, x1: 2.55, z0: 0.2, z1: 1.1, top: 1.35 },
  rug: { x0: 3.0, x1: 5.6, z0: 1.7, z1: 3.4 },
  toolRack: { x0: 6.0, x1: 7.0, y0: 2.13, y1: 2.75 },
  hatHook: [4.66, 2.06, 0.02],
  calendar: { x0: 3.7, x1: 4.5, y0: 1.5, y1: 2.06, z: 0.01 },
  clock: { x0: 5.13, x1: 5.63, y0: 2.38, y1: 2.75, z: 0.01 },
  windowLabel: { x0: 1.2, x1: 2.55, y0: 1.28, y1: 2.35 }
});

// ---- room textures ----------------------------------------------------------
// Each returns { w, h, data } packed BGRA (alpha 0 marks the sky/doorway marker).

function hash2(a, b) {
  let h = 2166136261 ^ (a | 0);
  h = Math.imul(h ^ (h >>> 15), 2246822519) ^ Math.imul((b | 0) ^ 0x9e3779b9, 3266489917);
  h ^= h >>> 13; h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Floor: 64x64 plank tile in wood ramp shades with staggered joints. */
export function floorTexture(P) {
  const g = grid(64, 64);
  for (let y = 0; y < 64; y++) {
    const row = Math.floor(y / 4), inRow = y % 4;
    const cRow = pack(row % 2 ? P.wood3 : P.wood2);
    for (let x = 0; x < 64; x++) {
      const offset = (row * 13) % 24;
      const joint = ((x + offset) % 24) === 0;
      let c = cRow;
      if (inRow === 3 || joint) c = pack(P.wood1);
      else if (inRow === 0) c = pack(row % 2 ? P.wood4 : P.wood3);
      else if (hash2(x * 7 + y * 131, 11) > 0.9) c = pack(row % 2 ? P.wood2 : P.wood4);
      if (inRow === 1 && hash2(Math.floor(x / 3), row) > 0.93) c = pack(P.wood3);
      g.data[y * 64 + x] = c;
    }
  }
  return g;
}

/** Rug: woven border, field and centre diamond, 42x27 art pixels. */
export function rugTexture(P) {
  const w = 42, h = 27, g = grid(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const border = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
    const dx = Math.abs(x - (w - 1) / 2), dy = Math.abs(y - (h - 1) / 2);
    let c = pack(P.cream);
    if (border) c = pack((x + y) & 1 ? P.roof2 : P.roof3);
    else if (dx / 12 + dy / 7 < 1) c = pack(P.roof3);
    if (!border && dx / 6 + dy / 3.5 < 1) c = pack(P.roof5);
    // A single fringe row along the near edge.
    if (y === h - 1 && (x & 1) === 0) c = pack(P.parchment);
    g.data[y * w + x] = c;
  }
  return g;
}

/** Generic plank wall: header beams, panel field, baseboard and a plaster seam. */
function wallTexel(P, u, v, tag) {
  const ui = ((u % 64) + 64) % 64;
  if (v < 14) {
    const seam = ui % 4 === 3;
    return (v === 0 || seam) ? P.wood1 : (v === 12 || v === 13 ? P.wood2 : (v === 4 ? P.wood4 : P.wood3));
  }
  if (v < 17) return v === 14 ? P.wood4 : P.wood1;
  const inPost = (ui % 32) >= 30;
  if (inPost) return (ui % 32) === 30 ? P.wood4 : P.wood1;
  if (v >= 43) return P.wood2;
  if (v >= 42) return P.wood1;
  const r = hash2(ui * 97 + v * 13, tag === 'back' ? 1 : tag === 'left' ? 2 : 3);
  if (r > 0.975) return P.stone3;
  if (r > 0.955) return P.cream;
  return v === 41 ? P.stone5 : P.cream;
}

/**
 * Back wall texture (drawn from the `room` block of data/cutscenes.json):
 * window with frame, sill and curtains, the door (closed or open marker),
 * tool rack, picture, calendar, wall clock, hat hook. Art pixels; x from the
 * left wall, y up from the floor.
 */
export function backWallTexture(P, room, doorOpen, calendar = null) {
  room = room && typeof room === 'object' ? room : DEFAULT_ROOM_FALLBACK;
  const T = 16;
  const W = Math.round(room.width * T), H = Math.ceil(room.height * T);
  const g = grid(W, H);
  const win = { x0: Math.round(room.window.x0 * T), x1: Math.round(room.window.x1 * T), y0: Math.round(room.window.y0 * T), y1: Math.round(room.window.y1 * T) };
  const door = { x0: Math.round(room.door.x0 * T), x1: Math.round(room.door.x1 * T), y1: Math.floor(room.door.height * T) };
  const rack = { x0: Math.round(room.toolRack.x0 * T), x1: Math.round(room.toolRack.x1 * T), y0: Math.round(room.toolRack.y0 * T), y1: Math.round(room.toolRack.y1 * T) };
  const cal = { x0: Math.round(room.calendar.x0 * T), x1: Math.round(room.calendar.x1 * T), y0: Math.round(room.calendar.y0 * T), y1: Math.round(room.calendar.y1 * T) };
  const clock = { x0: Math.round(room.clock.x0 * T), x1: Math.round(room.clock.x1 * T), y0: Math.round(room.clock.y0 * T), y1: Math.round(room.clock.y1 * T) };
  const hook = { x: Math.round(room.hatHook[0] * T), y: Math.round(room.hatHook[1] * T) };
  // Picture sits between the calendar and the window, above the bed side.
  const pic = { x0: Math.round(3.05 * T), x1: Math.round(3.75 * T), y0: Math.round(1.55 * T), y1: Math.round(2.25 * T) };

  function texel(xPX, yPX) {
    // Window opening + frame + curtains + sill. The label box is generous so
    // the curtains read as fabric over the plaster.
    if (yPX >= win.y0 - 6 && yPX <= win.y1 + 6 && xPX >= win.x0 - 7 && xPX <= win.x1 + 7) {
      const inWin = xPX >= win.x0 && xPX < win.x1 && yPX >= win.y0 && yPX < win.y1;
      if (inWin) return 0; // sky marker
      const frame = xPX >= win.x0 - 3 && xPX <= win.x1 + 2 && yPX >= win.y0 - 3 && yPX <= win.y1 + 2;
      if (frame) {
        const midX = xPX === Math.round((win.x0 + win.x1) / 2) || xPX === Math.round((win.x0 + win.x1) / 2) - 1;
        const midY = yPX === Math.round((win.y0 + win.y1) / 2) || yPX === Math.round((win.y0 + win.y1) / 2) - 1;
        return midX || midY ? P.wood1 : P.wood2;
      }
      if (yPX >= win.y1 + 3 && yPX <= win.y1 + 5 && xPX >= win.x0 - 5 && xPX <= win.x1 + 4) return yPX === win.y1 + 5 ? P.wood1 : P.wood4;
      const inL = xPX < win.x0 - 3 && xPX >= win.x0 - 7, inR = xPX > win.x1 + 2 && xPX <= win.x1 + 6;
      if ((inL || inR) && yPX >= win.y0 - 6 && yPX <= win.y1 + 4) return ((xPX + (yPX >> 1)) & 1) ? P.roof3 : P.roof2;
      if (yPX > win.y1 + 1 && yPX <= win.y1 + 2 && xPX >= win.x0 - 3 && xPX <= win.x1 + 2) return P.wood4;
    }
    // Door (closed planks or the open doorway marker with a frame).
    if (xPX >= door.x0 - 4 && xPX <= door.x1 + 3 && yPX <= door.y1 + 5) {
      const frame = xPX < door.x0 || xPX >= door.x1 || yPX > door.y1;
      if (frame && yPX <= door.y1 + 5) return (yPX > door.y1 && yPX <= door.y1 + 2) ? P.wood4 : P.wood1;
      if (doorOpen) return 0; // doorway marker
      const lx = xPX - door.x0;
      const seam = lx % 5 === 4 || yPX === 0 || yPX === 16 || yPX === 32;
      if (seam) return P.wood1;
      const panel = (yPX > 2 && yPX < 7) || (yPX > 10 && yPX < 15) || (yPX > 18 && yPX < 23) || (yPX > 26 && yPX < 31);
      return panel ? P.wood3 : P.wood2;
    }
    // Tool rack (right of the door, above the stove).
    if (xPX >= rack.x0 && xPX < rack.x1 && yPX >= rack.y0 && yPX < rack.y1) {
      const px = xPX - rack.x0, py = yPX - rack.y0;
      const rw = rack.x1 - rack.x0, rh = rack.y1 - rack.y0;
      if (py === rh - 1) return P.wood4;
      if (py === rh - 2) return P.wood1;
      if (py === rh - 3 && (px % 4 === 1)) return P.wood1;
      // Small silhouettes of the hanging tools.
      if (py >= 1 && py <= rh - 4) {
        if (px === 2 || px === 3) return py === rh - 4 ? P.wood4 : P.wood3;
        if (py === 2 && px >= 7 && px <= 9) return P.stone4;
        if (px === 8 || px === 9) return P.wood3;
        if (py >= rh - 6 && py <= rh - 4 && px >= 7 && px <= 10) return P.stone3;
        if (px === 12 || px === 13) return P.wood3;
        if (py === rh - 5 && px >= 13 && px <= 15) return P.stone5;
        if (px >= 15 && px <= 16 && py >= 1) return P.wood3;
      }
    }
    // Framed picture.
    if (xPX >= pic.x0 && xPX <= pic.x1 && yPX >= pic.y0 && yPX <= pic.y1) {
      if (xPX === pic.x0 || xPX === pic.x1 || yPX === pic.y0 || yPX === pic.y1) return P.wood1;
      if (xPX === pic.x0 + 1 || xPX === pic.x1 - 1 || yPX === pic.y0 + 1 || yPX === pic.y1 - 1) return P.gold;
      const midX = Math.round((pic.x0 + pic.x1) / 2), midY = Math.round((pic.y0 + pic.y1) / 2);
      if (Math.abs(xPX - midX) < 4 && yPX > midY - 2 && yPX < midY + 3) return P.grass3;
      return P.skyDay;
    }
    // Calendar page: the paper folds edge-on at the midpoint, then reveals
    // the new day. The seven-segment-like 2x3 numerals remain legible at native
    // diorama scale; the red header and framed backing match the room palette.
    if (xPX >= cal.x0 && xPX <= cal.x1 && yPX >= cal.y0 && yPX <= cal.y1) {
      if (xPX === cal.x0 || xPX === cal.x1 || yPX === cal.y0 || yPX === cal.y1) return P.wood1;
      const progress = Math.max(0, Math.min(1, Number(calendar?.progress) || 0));
      const fullW = cal.x1 - cal.x0 - 1;
      const foldW = Math.max(1, Math.round(fullW * Math.abs(progress * 2 - 1)));
      const center = (cal.x0 + cal.x1) >> 1;
      const pageL = center - Math.floor(foldW / 2);
      const pageR = pageL + foldW - 1;
      if (xPX < pageL || xPX > pageR) return P.wood2;
      if (yPX === cal.y0 + 1) return P.wood4;
      if (yPX <= cal.y0 + 3) return P.red;
      const day = Math.max(1, Math.floor(Number(progress < 0.5 ? calendar?.fromDay : calendar?.toDay) || 1)) % 100;
      const glyphs = ['111111', '010101', '110011', '110110', '101101', '111100', '111010', '100101', '101011', '011110'];
      const chars = String(day).padStart(2, '0').slice(-2);
      const innerX = Math.max(cal.x0 + 1, center - 3);
      const col = xPX - innerX;
      const row = yPX - (cal.y0 + 4);
      if (row >= 0 && row < 3 && col >= 0 && col < 6) {
        const digit = Math.floor(col / 3);
        const dx = col % 3;
        const map = glyphs[Number(chars[digit])] || glyphs[0];
        const bit = dx < 2 ? map[row * 2 + dx] : '0';
        return bit === '1' ? P.ink : P.white;
      }
      return P.white;
    }
    // Wall clock.
    if (xPX >= clock.x0 && xPX <= clock.x1 && yPX >= clock.y0 && yPX <= clock.y1) {
      const cx = (clock.x0 + clock.x1) / 2, cy = (clock.y0 + clock.y1) / 2;
      const r = Math.hypot(xPX - cx, yPX - cy);
      if (r > 4.4) return wallTexel(P, xPX, yPX, 'back');
      if (r > 3.3) return P.wood1;
      if (Math.abs(xPX - (cx - 1.5)) < 0.7 && yPX > cy - 2 && yPX < cy + 1) return P.ink;
      if (Math.abs(yPX - (cy + 0.5)) < 0.7 && xPX > cx - 1.5 && xPX < cx + 2) return P.ink;
      return P.cream;
    }
    // Hat hook beside the door.
    if (Math.abs(xPX - hook.x) <= 3 && Math.abs(yPX - hook.y) <= 4) {
      if (yPX === hook.y + 2 && xPX >= hook.x - 2 && xPX <= hook.x + 2) return P.wood3;
      if (yPX === hook.y + 1 && xPX >= hook.x - 2 && xPX <= hook.x + 2) return P.stone4;
      if (yPX === hook.y - 3 && xPX >= hook.x - 1 && xPX <= hook.x + 1) return P.wood4;
    }
    return wallTexel(P, xPX, yPX, 'back');
  }

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g.data[y * W + x] = pack(texel(x, y));
  return g;
}

/**
 * Tiny calendar-only texture layer used by the runtime time-lapse. Unlike
 * backWallTexture(), this redraws only the 10×9 calendar patch, so each fold
 * frame never rebuilds the entire room wall.
 */
export function calendarWallTexture(P, room, calendar = null) {
  room = room && typeof room === 'object' ? room : DEFAULT_ROOM_FALLBACK;
  const T = 16;
  const x0 = Math.round(room.calendar.x0 * T), x1 = Math.round(room.calendar.x1 * T);
  const y0 = Math.round(room.calendar.y0 * T), y1 = Math.round(room.calendar.y1 * T);
  const g = grid(x1 - x0 + 1, y1 - y0 + 1);
  const progress = Math.max(0, Math.min(1, Number(calendar?.progress) || 0));
  const fullW = x1 - x0 - 1;
  const foldW = Math.max(1, Math.round(fullW * Math.abs(progress * 2 - 1)));
  const center = (x0 + x1) >> 1;
  const pageL = center - Math.floor(foldW / 2), pageR = pageL + foldW - 1;
  const day = Math.max(1, Math.floor(Number(progress < 0.5 ? calendar?.fromDay : calendar?.toDay) || 1)) % 100;
  const glyphs = ['111111', '010101', '110011', '110110', '101101', '111100', '111010', '100101', '101011', '011110'];
  const chars = String(day).padStart(2, '0').slice(-2);
  const innerX = Math.max(x0 + 1, center - 3);
  const pic = { x0: Math.round(3.05 * T), x1: Math.round(3.75 * T), y0: Math.round(1.55 * T), y1: Math.round(2.25 * T) };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    // The framed picture is drawn before the calendar in backWallTexture, and
    // occupies two overlapping art pixels; transparent layer pixels preserve it.
    if (x >= pic.x0 && x <= pic.x1 && y >= pic.y0 && y <= pic.y1) continue;
    let color;
    if (x === x0 || x === x1 || y === y0 || y === y1) color = P.wood1;
    else if (x < pageL || x > pageR) color = P.wood2;
    else if (y === y0 + 1) color = P.wood4;
    else if (y <= y0 + 3) color = P.red;
    else {
      const col = x - innerX, row = y - (y0 + 4);
      if (row >= 0 && row < 3 && col >= 0 && col < 6) {
        const digit = Math.floor(col / 3), dx = col % 3;
        const map = glyphs[Number(chars[digit])] || glyphs[0];
        color = dx < 2 && map[row * 2 + dx] === '1' ? P.ink : P.white;
      } else color = P.white;
    }
    g.data[(y - y0) * g.w + (x - x0)] = pack(color);
  }
  return { ...g, x0, y0 };
}

/** Side walls: planks, with a small shelf on the right wall. */
export function sideWallTexture(P, room, side) {
  room = room && typeof room === 'object' ? room : DEFAULT_ROOM_FALLBACK;
  const T = 16;
  const L = Math.round(room.depth * T), H = Math.ceil(room.height * T);
  const g = grid(L, H);
  for (let y = 0; y < H; y++) for (let u = 0; u < L; u++) {
    let c = wallTexel(P, u, y, side);
    if (side === 'right' && u >= 12 && u <= 30) {
      if (y === 22 || y === 23) c = P.wood4;
      else if (y >= 15 && y <= 21) {
        if (u >= 15 && u <= 18) c = P.teal;
        else if (u >= 21 && u <= 24) c = P.hay;
        else if (u >= 26 && u <= 28) c = P.roof3;
      }
    }
    g.data[y * L + u] = pack(c);
  }
  return g;
}

/** Ceiling: 64x64 tile of beams, 32 px apart, lighter between them. */
export function ceilingTexture(P) {
  const g = grid(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const c = (x % 32) <= 2 ? P.wood2 : (y % 6 === 5 ? P.wood1 : P.wood3);
    g.data[y * 64 + x] = pack(c);
  }
  return g;
}

// ---- sprites (art pixels; anchored bottom-centre by the billboard pass) -----

/**
 * Bed: timber frame, mattress, pillow and patchwork quilt. 40x26 art pixels.
 * `variant` composes the sleeper in the wider bed sprite (a 16px frame is too
 * narrow for someone lying down): 0 nobody, 1 lying (head on pillow, eyes
 * open), 2 asleep (eyes closed + Zzz), 3 flop (sprawled face-down), 4 bounce
 * (startled mid-bounce), 5 blanket pulled to the chin, 6 sit-up (torso up).
 */
export function bedSprite(P, variant = 0) {
  const g = grid(40, 26);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  const lift = variant === 4 ? -1 : 0;

  // 1. Bed base: timber frame, mattress, pillow.
  px(1, 14, 38, 11, P.wood1); px(2, 15, 36, 9, P.wood2); px(2, 15, 36, 1, P.wood4);
  px(2, 23, 3, 3, P.wood1); px(35, 23, 3, 3, P.wood1);
  px(0, 3, 5, 19, P.wood2); px(1, 3, 2, 19, P.wood3); px(0, 2, 5, 2, P.wood1);
  px(37, 8, 3, 14, P.wood2); px(37, 7, 3, 2, P.wood1);
  px(5, 10, 32, 6, P.white); px(5, 10, 32, 1, P.cream); px(5, 15, 32, 1, P.stone4);
  px(5, 7, 11, 6, P.pillow); px(6, 7, 9, 1, P.white); px(5, 12, 11, 1, P.stone4);

  // 2. Quilt laid across the foot of the bed (flat: nobody's in bed).
  const flatQuilt = () => {
    px(16, 8, 21, 8, P.blanket); px(16, 8, 21, 1, P.blanketLight); px(17, 15, 19, 1, P.blanketDark);
    for (let x = 18; x < 37; x += 5) px(x, 11, 1, 5, P.blanketDark);
    px(18, 9, 3, 1, P.blanketLight); px(26, 9, 3, 1, P.blanketLight);
  };

  // 3. Sleeper poses that lie UNDER the quilt (head on pillow, body covered).
  const underHead = (eyes) => {
    px(6, 4 + lift, 8, 2, P.hair); px(6, 3 + lift, 8, 1, P.hat); px(7, 3 + lift, 3, 1, P.hatLight);
    px(6, 6 + lift, 8, 3, P.skin); px(7, 6 + lift, 6, 1, P.skin);
    if (eyes === 'closed') { px(7, 7, 2, 1, P.eye); px(11, 7, 2, 1, P.eye); px(9, 8, 2, 1, P.mouth); }
    else if (eyes === 'open') { px(7, 7, 1, 2, P.eye); px(11, 7, 1, 2, P.eye); px(9, 9, 2, 1, P.mouth); }
    else { px(7, 7, 2, 1, P.eye); px(7, 6, 1, 1, P.eye); px(10, 7, 2, 1, P.eye); px(11, 6, 1, 1, P.eye); }
  };

  if (variant === 0) {
    flatQuilt();
  } else if (variant === 1 || variant === 2 || variant === 8) {
    underHead(variant === 1 ? 'open' : 'closed');
    px(14, 5 + lift, 23, 2, P.blanket); px(15, 5 + lift, 21, 1, P.blanketLight);
    px(14, 6 + lift, 23, 1, P.blanketDark);
    if (variant === 2) {
      px(26, 2, 3, 1, P.cream); px(27, 3, 1, 1, P.cream); px(26, 4, 3, 1, P.cream);
      px(31, 0, 2, 1, P.cream); px(32, 1, 1, 1, P.cream); px(31, 2, 2, 1, P.cream);
    }
  } else if (variant === 5 || variant === 6) {
    // Tucked (5): blanket to the chin. Sit-up (6): torso above the quilt.
    if (variant === 6) {
      px(6, 4, 8, 2, P.hair); px(6, 3, 8, 1, P.hat); px(7, 3, 3, 1, P.hatLight);
      px(6, 6, 8, 4, P.skin); px(7, 7, 1, 2, P.eye); px(12, 7, 1, 2, P.eye); px(8, 9, 4, 1, P.mouth);
      px(5, 10, 10, 2, P.shirt); px(6, 10, 8, 1, P.shirtLight); px(7, 11, 6, 2, P.apron);
      px(15, 9, 22, 4, P.blanket); px(16, 9, 20, 1, P.blanketLight); px(16, 12, 20, 1, P.blanketDark);
      for (let x = 19; x < 37; x += 5) px(x, 10, 1, 3, P.blanketDark);
    } else {
      underHead('closed');
      px(6, 8, 8, 1, P.blanket); px(6, 8, 8, 1, P.blanketLight);
      px(14, 3 + lift, 23, 3, P.blanket); px(15, 3 + lift, 21, 1, P.blanketLight);
      px(15, 5 + lift, 21, 1, P.blanketDark);
      for (let x = 18; x < 37; x += 5) px(x, 4, 1, 3, P.blanketDark);
      if (variant === 5) { px(6, 9, 2, 1, P.eye); px(10, 9, 2, 1, P.eye); }
    }
  } else if (variant === 3 || variant === 4) {
    // Flop / bounce: ON TOP of the quilt, sprawled face-down, one boot kicked up.
    flatQuilt();
    px(4, 11 + lift, 10, 4, P.shirt); px(5, 11 + lift, 8, 1, P.shirtLight); px(6, 13 + lift, 7, 2, P.apron);
    px(0, 12 + lift, 4, 2, P.skin); px(14, 11 + lift, 4, 3, P.skin);
    px(4, 9 + lift, 7, 2, P.hair); px(4, 8 + lift, 7, 1, P.hat); px(5, 8 + lift, 3, 1, P.hatLight);
    px(24, (variant === 4 ? 4 : 6), 3, 4, P.boot); px(24, (variant === 4 ? 4 : 6), 2, 1, P.bootLight);
    px(16, 7 + lift, 21, 1, P.blanketLight);
    if (variant === 4) { px(19, 4, 2, 1, P.white); px(30, 3, 2, 1, P.white); px(35, 5, 2, 1, P.white); }
  } else if (variant === 7) {
    // Blanket slid off the foot of the bed (after sit-up) while the farmer stands.
    flatQuilt();
  }
  return g;
}

/** Nightstand with a small lamp. 14x20. */
export function nightstandSprite(P, lit = true) {
  const g = grid(14, 20);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  px(1, 9, 12, 10, P.wood1); px(2, 10, 10, 8, P.wood3); px(2, 10, 10, 1, P.wood4);
  px(3, 13, 8, 1, P.wood1); px(6, 12, 2, 1, P.gold);
  px(1, 18, 2, 2, P.wood1); px(11, 18, 2, 2, P.wood1);
  px(5, 7, 4, 2, P.stone2); px(6, 3, 2, 4, P.wood2);
  px(3, 0, 8, 4, lit ? P.gold : P.stone2);
  px(4, 0, 6, 1, lit ? P.hay : P.stone3);
  px(4, 3, 6, 1, lit ? P.orange : P.wood1);
  return g;
}

/** Table with a bowl and bread. 22x16. */
export function tableSprite(P) {
  const g = grid(22, 16);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  px(1, 4, 20, 3, P.wood1); px(2, 4, 18, 2, P.wood4); px(1, 4, 20, 1, P.wood1);
  px(2, 7, 2, 9, P.wood2); px(18, 7, 2, 9, P.wood2); px(2, 7, 1, 9, P.wood3);
  px(5, 8, 12, 2, P.wood1);
  px(12, 1, 4, 3, P.cream); px(12, 1, 4, 1, P.white); px(15, 2, 1, 1, P.parchmentShade);
  px(7, 2, 4, 1, P.wood3); px(7, 3, 4, 1, P.stone4);
  return g;
}

/** Chest. 18x14. */
export function chestSprite(P) {
  const g = grid(18, 14);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  px(0, 3, 18, 11, P.wood1); px(1, 4, 16, 9, P.wood3); px(1, 4, 16, 1, P.wood4);
  px(1, 8, 16, 1, P.wood1); px(8, 7, 2, 3, P.gold); px(2, 5, 14, 1, P.wood2);
  px(2, 12, 2, 2, P.wood2); px(14, 12, 2, 2, P.wood2);
  return g;
}

/** Stone stove with a hearth mouth. 18x30. */
export function stoveSprite(P) {
  const g = grid(18, 30);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  px(1, 8, 16, 22, P.stone2); px(2, 9, 14, 20, P.stone3); px(2, 9, 14, 1, P.stone4);
  for (let y = 13; y < 28; y += 5) px(2, y, 14, 1, P.stone2);
  px(4, 14, 10, 9, P.outline); px(5, 15, 8, 7, P.ink);
  px(5, 24, 12, 6, P.stone1); px(6, 24, 10, 5, P.stone2);
  px(1, 0, 16, 8, P.stone1); px(2, 1, 14, 6, P.stone3); px(8, 0, 2, 30, P.stone2);
  px(6, 3, 6, 3, P.ink); px(5, 0, 8, 1, P.stone4);
  return g;
}

/** Potted plant. 12x24. */
export function plantSprite(P) {
  const g = grid(12, 24);
  const px = (x, y, w, h, c) => rect(g, x, y, w, h, c);
  px(3, 18, 6, 6, P.roof2); px(4, 18, 4, 1, P.roof4); px(2, 17, 8, 2, P.roof3);
  px(5, 10, 2, 8, P.fol1); px(2, 7, 4, 4, P.fol3); px(6, 5, 4, 6, P.fol2);
  px(4, 3, 4, 4, P.fol4); px(3, 8, 1, 2, P.fol1); px(8, 7, 2, 2, P.fol1);
  return g;
}

// ---- farmer sleep poses (16x32 frames) --------------------------------------
// Drawn from the same silhouette/palette as assets/sprites/farmer.png: straw
// hat, dark hair, tan face, rust shirt, green apron, brown boots.

function farmerHead(g, P, x, y, opts = {}) {
  const px = (a, b, w, h, c) => rect(g, x + a, y + b, w, h, c);
  const { hat = true, hatTilt = 0, eyes = 'open', blush = false, bedhead = false } = opts;
  // Head block 10 wide, 9 tall.
  px(2, 2, 6, 2, P.hat); px(1, 4, 8, 2, P.hat); px(0, 5, 10, 1, P.hatShade);
  px(2, 2, 4, 1, P.hatLight); px(1, 4, 3, 1, P.hatLight);
  if (hat) {
    px(2, 1, 6, 1, P.hat); px(3, 0, 4, 1, P.hatLight); px(1, 3, 8, 1, P.hatShade);
    if (hatTilt) { px(0 + hatTilt, 2, 2, 1, P.hat); px(8 - hatTilt, 2, 2, 1, P.hatShade); }
  } else {
    px(2, 1, 6, 2, P.hair); px(1, 3, 8, 2, P.hair);
  }
  if (bedhead) {
    px(0, 1, 2, 2, P.hair); px(8, 0, 2, 2, P.hair); px(3, 0, 1, 1, P.hair);
    px(0, 4, 1, 2, P.hair); px(9, 3, 1, 2, P.hair);
  }
  // Face.
  px(2, 5, 6, 4, P.skin); px(1, 6, 1, 3, P.skinShade); px(8, 6, 1, 3, P.skinShade);
  px(2, 9, 6, 1, P.skinShade);
  // Eyes.
  if (eyes === 'open' || eyes === 'wide') {
    const ey = eyes === 'wide' ? 5 : 6;
    px(3, ey, 1, 2, P.eye); px(6, ey, 1, 2, P.eye);
    px(3, ey, 1, 1, P.eyeWhite); px(6, ey, 1, 1, P.eyeWhite);
    px(3, ey + 1, 1, 1, P.eye); px(6, ey + 1, 1, 1, P.eye);
  } else if (eyes === 'closed' || eyes === 'squint') {
    px(3, 7, 2, 1, P.eye); px(6, 7, 2, 1, P.eye);
  } else if (eyes === 'happy') {
    px(3, 7, 2, 1, P.eye); px(3, 6, 1, 1, P.eye); px(6, 7, 2, 1, P.eye); px(7, 6, 1, 1, P.eye);
  }
  if (blush) { px(2, 8, 1, 1, P.orange); px(8, 8, 1, 1, P.orange); }
  return g;
}

function farmerBody(g, P, x, y, pose = 'stand') {
  const px = (a, b, w, h, c) => rect(g, x + a, y + b, w, h, c);
  if (pose === 'stand') {
    // Torso: rust shirt, green apron bib, straps.
    px(3, 11, 10, 9, P.shirt); px(4, 11, 8, 1, P.shirtLight); px(4, 12, 2, 8, P.apron);
    px(9, 12, 2, 8, P.apronDark); px(4, 14, 8, 1, P.apronDark); px(5, 19, 6, 1, P.apronDark);
    px(2, 12, 1, 6, P.shirtLight); px(12, 12, 1, 6, P.shirt); px(2, 18, 1, 1, P.skin); px(12, 18, 1, 1, P.skin);
    px(4, 20, 3, 7, P.apronDark); px(8, 20, 3, 7, P.apron);
    px(4, 27, 4, 4, P.boot); px(8, 27, 4, 4, P.boot); px(5, 27, 2, 1, P.bootLight); px(9, 27, 2, 1, P.bootLight);
  } else if (pose === 'sit') {
    // Seated on the bed edge: torso upright, knees forward, boots on the floor.
    px(4, 11, 9, 10, P.shirt); px(5, 11, 7, 1, P.shirtLight); px(6, 12, 5, 8, P.apron);
    px(10, 13, 1, 6, P.apronDark); px(5, 15, 7, 1, P.apronDark);
    px(3, 12, 1, 6, P.shirtLight); px(12, 12, 1, 5, P.shirt); px(3, 18, 1, 1, P.skin); px(12, 17, 1, 1, P.skin);
    px(4, 21, 9, 4, P.apronDark); px(5, 21, 8, 2, P.apron);
    px(4, 25, 4, 5, P.boot); px(9, 25, 4, 5, P.boot); px(5, 25, 2, 1, P.bootLight); px(10, 25, 2, 1, P.bootLight);
    px(4, 29, 4, 1, P.wood1); px(9, 29, 4, 1, P.wood1);
  } else if (pose === 'lie') {
    // Lying in bed: only the head and the blanket ridge show.
    return;
  } else if (pose === 'flop') {
    // Face-first: arms forward, body flat, one boot kicked up.
    px(2, 14, 12, 7, P.shirt); px(3, 14, 10, 1, P.shirtLight); px(4, 16, 9, 4, P.apron);
    px(5, 19, 6, 1, P.apronDark);
    px(0, 16, 3, 2, P.skin); px(12, 16, 3, 2, P.skin);
    px(3, 21, 3, 8, P.apronDark); px(9, 21, 3, 8, P.apron);
    px(2, 27, 4, 3, P.boot); px(9, 26, 4, 4, P.boot); px(10, 26, 2, 1, P.bootLight);
  }
  return g;
}

/** Stretch arms: raised for a yawn or a dawn stretch. */
function farmerArms(g, P, mode, x = 0, y = 0) {
  const px = (a, b, w, h, c) => rect(g, x + a, y + b, w, h, c);
  if (mode === 'yawn') {
    px(1, 5, 3, 6, P.shirtLight); px(1, 4, 3, 1, P.skin); px(12, 5, 3, 6, P.shirt); px(12, 4, 3, 1, P.skin);
    px(2, 3, 1, 1, P.skin); px(13, 3, 1, 1, P.skin);
  } else if (mode === 'up') {
    px(0, 2, 3, 9, P.shirtLight); px(13, 2, 3, 9, P.shirt); px(0, 1, 3, 1, P.skin); px(13, 1, 3, 1, P.skin);
  } else if (mode === 'stretch') {
    px(1, 3, 3, 8, P.shirtLight); px(12, 3, 3, 8, P.shirt); px(2, 2, 1, 1, P.skin); px(13, 2, 1, 1, P.skin);
  }
  return g;
}

/** Blanket over a sleeper: a mound with patchwork quilting, 26x12, anchored to the bed. */
function blanketMound(g, P, x, y, lift = 0) {
  const px = (a, b, w, h, c) => rect(g, x + a, y + b, w, h, c);
  px(0, 4 - lift, 26, 8 + lift, P.blanket); px(1, 3 - lift, 24, 2, P.blanketLight);
  px(1, 11, 24, 1, P.blanketDark); px(0, 6, 26, 1, P.blanketDark);
  for (let i = 3; i < 26; i += 6) px(i, 4 - lift, 1, 8 + lift, P.blanketDark);
  px(2, 5 - lift, 3, 1, P.blanketLight); px(14, 5 - lift, 3, 1, P.blanketLight);
  return g;
}

/**
 * Draw one 16x32 sleep-sheet frame. `P` is the sleep palette, `frame` a
 * [col, row]. Every cell leaves the outer margin transparent.
 */
export function sleepFrame(P, col, row) {
  const g = grid(16, 32);
  const key = Object.keys(SLEEP_POSES).find((k) => {
    const map = SLEEP_POSES[k];
    return Object.values(map).some(([c, r]) => c === col && r === row);
  });
  const name = key ? Object.keys(SLEEP_POSES[key]).find((n) => {
    const [c, r] = SLEEP_POSES[key][n]; return c === col && r === row;
  }) : '';

  // Row 4: room props.
  if (row === 4) {
    if (name === 'hatHook') {
      // Straw hat hanging on the wall hook (hook itself is on the wall texture).
      rect(g, 3, 9, 10, 2, P.hat); rect(g, 4, 8, 8, 1, P.hatLight); rect(g, 5, 6, 6, 3, P.hat);
      rect(g, 6, 5, 4, 1, P.hatLight); rect(g, 4, 11, 8, 1, P.hatShade); rect(g, 7, 12, 2, 2, P.red);
      rect(g, 5, 8, 1, 1, P.hatShade); rect(g, 9, 7, 1, 1, P.hatShade);
    } else if (name === 'boots') {
      rect(g, 3, 24, 3, 6, P.boot); rect(g, 2, 28, 5, 2, P.boot); rect(g, 4, 24, 1, 4, P.bootLight);
      rect(g, 9, 24, 3, 6, P.boot); rect(g, 8, 28, 5, 2, P.boot); rect(g, 10, 24, 1, 4, P.bootLight);
      rect(g, 3, 26, 2, 1, P.wood3); rect(g, 9, 26, 2, 1, P.wood3);
    } else if (name === 'tools') {
      // A hoe, an axe and a watering can leaning together.
      rect(g, 2, 10, 1, 18, P.wood2); rect(g, 1, 27, 3, 2, P.stone4);
      rect(g, 5, 12, 1, 16, P.wood2); rect(g, 4, 12, 4, 3, P.stone3); rect(g, 4, 12, 2, 1, P.stone5);
      rect(g, 9, 20, 5, 5, P.water3); rect(g, 10, 19, 3, 1, P.water5); rect(g, 13, 21, 2, 1, P.stone4);
      rect(g, 10, 25, 1, 3, P.stone3); rect(g, 12, 25, 1, 3, P.stone3);
    } else if (name === 'doorOpen') {
      // A door leaf swung open with warm light spilling through (drawn in-world
      // on the doorway marker in room.js; this frame is the standalone icon).
      rect(g, 4, 3, 8, 26, P.wood2); rect(g, 5, 4, 2, 24, P.wood4); rect(g, 4, 3, 8, 1, P.wood1);
      rect(g, 4, 28, 8, 1, P.wood1); rect(g, 9, 15, 1, 2, P.gold); rect(g, 7, 8, 2, 3, P.gold);
      rect(g, 7, 20, 2, 3, P.gold);
    }
    return g;
  }

  // Row 5: night poses.
  if (row === 5) {
    if (name === 'flopped') {
      // Sprawled face-down across the bed: head at left, arms out, one boot up.
      rect(g, 1, 24, 14, 6, P.pillow); rect(g, 2, 24, 12, 1, P.white); rect(g, 1, 29, 14, 1, P.stone4);
      rect(g, 2, 21, 7, 4, P.shirt); rect(g, 3, 21, 5, 1, P.shirtLight); rect(g, 4, 23, 3, 2, P.apron);
      rect(g, 1, 26, 2, 2, P.skin); rect(g, 2, 22, 4, 2, P.hair); rect(g, 2, 21, 2, 1, P.hat);
      rect(g, 8, 18, 7, 7, P.blanket); rect(g, 9, 18, 5, 1, P.blanketLight);
      rect(g, 10, 19, 1, 5, P.blanketDark); rect(g, 13, 19, 1, 5, P.blanketDark);
      rect(g, 12, 16, 3, 2, P.boot);
      return g;
    }
    farmerHead(g, P, 2, 4, { eyes: 'closed', blush: true });
    if (name === 'blanketOff') {
      farmerBody(g, P, 2, 4, 'sit');
      farmerArms(g, P, 'yawn', 2, 4);
      // Quilt slipped down to the lap, hanging over the bed edge.
      rect(g, 2, 23, 12, 4, P.blanket); rect(g, 3, 23, 10, 1, P.blanketLight); rect(g, 2, 26, 12, 1, P.blanketDark);
      rect(g, 6, 24, 1, 2, P.blanketDark); rect(g, 10, 24, 1, 2, P.blanketDark);
    } else if (name === 'tucked') {
      // Head on the pillow, blanket up to the chin, eyes closed.
      rect(g, 2, 9, 12, 3, P.pillow); rect(g, 3, 9, 10, 1, P.white);
      rect(g, 1, 12, 14, 30 - 12, P.blanket); rect(g, 2, 12, 12, 1, P.blanketLight);
      rect(g, 4, 14, 1, 16, P.blanketDark); rect(g, 9, 14, 1, 16, P.blanketDark);
      rect(g, 11, 12, 1, 18, P.blanketDark);
      rect(g, 5, 14, 2, 1, P.blanketLight); rect(g, 7, 14, 1, 1, P.blanketLight);
    } else if (name === 'blanketPull') {
      // Mid-pull: the quilt lifts towards the chin.
      rect(g, 2, 8, 12, 3, P.pillow); rect(g, 3, 8, 10, 1, P.white);
      rect(g, 1, 16, 14, 14, P.blanket); rect(g, 2, 16, 12, 1, P.blanketLight); rect(g, 1, 16, 14, 1, P.blanketDark);
      rect(g, 5, 18, 1, 12, P.blanketDark); rect(g, 10, 18, 1, 12, P.blanketDark);
      rect(g, 3, 19, 2, 1, P.blanketLight);
    }
    return g;
  }

  // Rows 0-3: the farmer.
  if (row === 0) {
    if (name === 'sit') {
      farmerHead(g, P, 2, 3, { eyes: 'closed' });
      farmerBody(g, P, 2, 4, 'sit');
      return g;
    }
    if (name === 'yawn') {
      farmerHead(g, P, 2, 3, { eyes: 'squint' });
      farmerBody(g, P, 2, 4, 'sit');
      farmerArms(g, P, 'yawn', 2, 4);
      // Open mouth.
      rect(g, 7, 15, 2, 2, P.eye);
      return g;
    }
    if (name === 'lie') {
      // In bed, lying down: pillow strip at the bottom, head at left, the
      // blanket ridge covering the body across the lower half of the frame.
      rect(g, 1, 24, 14, 6, P.pillow); rect(g, 2, 24, 12, 1, P.white); rect(g, 1, 29, 14, 1, P.stone4);
      rect(g, 1, 17, 7, 7, P.skin); rect(g, 2, 15, 5, 3, P.hair); rect(g, 2, 14, 5, 1, P.hat);
      rect(g, 3, 18, 2, 1, P.eye); rect(g, 3, 21, 2, 1, P.mouth); rect(g, 7, 18, 1, 3, P.skinShade);
      rect(g, 8, 18, 7, 6, P.blanket); rect(g, 9, 18, 5, 1, P.blanketLight);
      rect(g, 10, 19, 1, 5, P.blanketDark); rect(g, 13, 19, 1, 5, P.blanketDark);
      return g;
    }
    if (name === 'asleep') {
      // Asleep: head resting on the pillow, eyes closed, a soft smile.
      rect(g, 1, 24, 14, 6, P.pillow); rect(g, 2, 24, 12, 1, P.white); rect(g, 1, 29, 14, 1, P.stone4);
      rect(g, 2, 16, 7, 8, P.skin); rect(g, 3, 14, 5, 3, P.hair); rect(g, 2, 13, 6, 1, P.hat);
      rect(g, 2, 13, 2, 1, P.hatLight);
      rect(g, 4, 19, 2, 1, P.eye); rect(g, 4, 22, 2, 1, P.mouth); rect(g, 8, 18, 1, 3, P.skinShade);
      rect(g, 9, 19, 6, 6, P.blanket); rect(g, 10, 19, 4, 1, P.blanketLight);
      rect(g, 11, 20, 1, 5, P.blanketDark); rect(g, 13, 20, 1, 5, P.blanketDark);
      // Zzz rising from the sleeper.
      rect(g, 12, 12, 3, 1, P.cream); rect(g, 13, 13, 1, 1, P.cream); rect(g, 12, 14, 3, 1, P.cream);
      rect(g, 9, 8, 2, 1, P.cream); rect(g, 10, 9, 1, 1, P.cream); rect(g, 9, 10, 2, 1, P.cream);
      return g;
    }
  }
  if (row === 1) {
    farmerHead(g, P, 2, 4, { eyes: name === 'asleep' ? 'closed' : name === 'stir' ? 'squint' : 'open', bedhead: name === 'stretch' || name === 'sitUp' });
    if (name === 'asleep') {
      farmerBody(g, P, 2, 4, 'sit');
      rect(g, 2, 24, 12, 4, P.blanket); rect(g, 3, 24, 10, 1, P.blanketLight);
      return g;
    }
    if (name === 'stir') {
      farmerBody(g, P, 2, 4, 'sit');
      rect(g, 2, 24, 12, 4, P.blanket); rect(g, 3, 24, 10, 1, P.blanketLight);
      // Rub eyes: a fist at one eye.
      rect(g, 8, 10, 2, 2, P.skin);
      return g;
    }
    if (name === 'stretch') {
      farmerBody(g, P, 2, 4, 'sit');
      farmerArms(g, P, 'up', 2, 4);
      rect(g, 7, 15, 2, 2, P.eye); // a contented open yawn
      return g;
    }
    if (name === 'sitUp') {
      farmerBody(g, P, 2, 4, 'sit');
      rect(g, 5, 15, 6, 2, P.apron); rect(g, 6, 16, 4, 1, P.apronDark);
      return g;
    }
  }
  if (row === 2) {
    if (name === 'step') {
      farmerHead(g, P, 2, 4, { eyes: 'closed' });
      farmerBody(g, P, 2, 4, 'stand');
      // Heavy step: one boot forward, arms loose.
      rect(g, 2, 22, 3, 6, P.shirt); rect(g, 11, 22, 3, 6, P.shirt);
      return g;
    }
    if (name === 'yawn') {
      farmerHead(g, P, 2, 4, { eyes: 'squint' });
      farmerBody(g, P, 2, 4, 'stand');
      farmerArms(g, P, 'yawn', 2, 4);
      rect(g, 7, 16, 2, 2, P.eye);
      return g;
    }
    if (name === 'flop') {
      farmerHead(g, P, 2, 5, { eyes: 'squint' });
      farmerBody(g, P, 2, 4, 'flop');
      return g;
    }
    if (name === 'bounce') {
      farmerHead(g, P, 2, 6, { eyes: 'closed' });
      farmerBody(g, P, 2, 5, 'flop');
      // Startled bounce: limbs kick up, a little dust of the mattress.
      rect(g, 1, 16, 2, 3, P.skin); rect(g, 13, 15, 2, 3, P.skin);
      rect(g, 4, 30, 2, 1, P.white); rect(g, 10, 30, 2, 1, P.white);
      return g;
    }
  }
  if (row === 3) {
    farmerHead(g, P, 2, 4, { eyes: name === 'rubEyes' ? 'closed' : 'open', bedhead: name !== 'stand' });
    farmerBody(g, P, 2, 4, 'stand');
    if (name === 'rubEyes') {
      rect(g, 4, 10, 2, 2, P.skin); rect(g, 10, 10, 2, 2, P.skin);
    } else if (name === 'stretch' || name === 'stretchTall') {
      farmerBody(g, P, 2, 3 + (name === 'stretchTall' ? -1 : 0), 'stand');
      farmerHead(g, P, 2, 4 + (name === 'stretchTall' ? -1 : 0), { eyes: 'squint', bedhead: true });
      if (name === 'stretch') farmerArms(g, P, 'stretch', 2, 4);
      else farmerArms(g, P, 'up', 2, 3);
    } else if (name === 'stand') {
      // A wider hat-tug: hands on the brim.
      rect(g, 2, 9, 2, 2, P.skin); rect(g, 12, 9, 2, 2, P.skin);
    }
  }
  return g;
}
