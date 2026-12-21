// =============================================================================
// THROWAWAY Phase 22A PROTOTYPE — not shipped, excluded from Vercel & the SW.
// A pixel-art "HD-2D diorama" test: a real perspective camera (the shipped
// src/cutscene/projection.js) over a small 3D room rendered into a low-res
// offscreen buffer (~320x180; portrait keeps the 180px short side). The room
// is raycast per pixel against the five interior planes of a box (floor,
// ceiling, back wall, left wall, right wall), so perspective is exact and
// seam-free by construction; textures are sampled at art-pixel resolution.
// Furniture + farmer are upright billboards depth-tested per pixel against the
// room depth buffer. Lighting (ambient grade, flickering lamp, stove, moonlight
// / dawn shaft, rack-focus dim, vignette, dust motes) is one integer LUT pass.
//
// All art here is PLACEHOLDER procedural pixel art in the game palette; the
// hand-authored textures/sheets arrive in Phase 22C.
// =============================================================================

import { clamp, seededRandom } from '../../src/util.js';
import { readTheme, hexToRgb } from '../../src/theme.js';
import {
  createCamera, setCamera, snapCamera, sampleCameraKeys, cutsceneBuffer, cutsceneScale
} from '../../src/cutscene/projection.js';

const T = 16; // art pixels per tile, same as the overworld

// Room box in tile units (x right, y up, z toward the viewer).
export const ROOM = Object.freeze({
  W: 7, D: 5, H: 2.8,
  window: { x0: 20, x1: 40, y0: 21, y1: 37 },   // back-wall art px (x from left wall, y above floor)
  door: { x0: 78, x1: 94, y0: 0, y1: 33 },
  rug: { x0: 48, x1: 90, z0: 27, z1: 54 },
  lamp: [2.95, 1.08, 0.5]
});

// Test shots: keyed camera moves (pos, target, fov) + pixel-snap anchor.
export const SHOTS = Object.freeze({
  wide: {
    label: 'Wide shot · from the doorway side',
    fov: 42, snap: [3.3, 1.2, 0],
    keys: [
      { t: 0, pos: [5.05, 2.25, 7.3], target: [3.35, 1.1, 0.9] },
      { t: 1, pos: [4.5, 2.05, 6.4], target: [3.25, 1.08, 0.9], ease: 'inOutSine' }
    ]
  },
  bed: {
    label: 'Bed close-up · low angle',
    fov: 38, snap: [1.3, 0.75, 0.7],
    keys: [
      { t: 0, pos: [2.55, 0.95, 4.75], target: [1.32, 0.74, 0.62] },
      { t: 1, pos: [2.2, 0.9, 4.2], target: [1.3, 0.72, 0.62], ease: 'inOutSine' }
    ]
  },
  window: {
    label: 'Window shot · moonlit',
    fov: 36, snap: [1.88, 1.81, 0],
    keys: [
      { t: 0, pos: [2.75, 1.95, 4.9], target: [1.9, 1.78, 0] },
      { t: 1, pos: [2.4, 1.9, 4.4], target: [1.88, 1.76, 0], ease: 'inOutSine' }
    ]
  }
});

export const LOOKS = Object.freeze({
  evening: { amb: [0.66, 0.58, 0.6], lamp: 1.2, shaft: 0.22, shaftColor: 'dusk', sky: 'dusk', weather: 'sun' },
  night: { amb: [0.38, 0.45, 0.64], lamp: 1.3, shaft: 0.6, shaftColor: 'moon', sky: 'night', weather: 'sun' },
  dawn: { amb: [0.74, 0.68, 0.64], lamp: 0, shaft: 1.05, shaftColor: 'gold', sky: 'dawn', weather: 'sun' },
  rain: { amb: [0.42, 0.46, 0.56], lamp: 1.25, shaft: 0.25, shaftColor: 'moon', sky: 'night', weather: 'rain' },
  snow: { amb: [0.42, 0.46, 0.56], lamp: 1.25, shaft: 0.25, shaftColor: 'moon', sky: 'night', weather: 'snow' }
});

function hash2(a, b) { return seededRandom(`${a}|${b}`); }

export function createDiorama(theme) {
  const C = (token) => theme[token] || theme['--color-ink'];
  const rgb = (token) => { const c = hexToRgb(C(token)); return [c.r / 255, c.g / 255, c.b / 255]; };
  const pack = (token) => {
    const c = hexToRgb(C(token));
    return ((255 << 24) | (c.b << 16) | (c.g << 8) | c.r) >>> 0;
  };
  const P = {
    outline: pack('--color-outline'), ink: pack('--color-ink'), white: pack('--color-white'), cream: pack('--color-cream'),
    wood1: pack('--color-wood-1'), wood2: pack('--color-wood-2'), wood3: pack('--color-wood-3'), wood4: pack('--color-wood-4'), wood5: pack('--color-wood-5'),
    stone1: pack('--color-stone-1'), stone2: pack('--color-stone-2'), stone3: pack('--color-stone-3'), stone4: pack('--color-stone-4'), stone5: pack('--color-stone-5'),
    roof1: pack('--color-roof-1'), roof2: pack('--color-roof-2'), roof3: pack('--color-roof-3'), roof4: pack('--color-roof-4'), roof5: pack('--color-roof-5'),
    water1: pack('--color-water-1'), water2: pack('--color-water-2'), water3: pack('--color-water-3'), water4: pack('--color-water-4'), water5: pack('--color-water-5'),
    gold: pack('--color-gold'), hay: pack('--color-hay'), red: pack('--color-red'),
    skyDay: pack('--color-sky-day'), skyDusk: pack('--color-sky-dusk'), skyNight: pack('--color-sky-night'),
    teal: pack('--color-teal'), orange: pack('--color-orange'),
    fol1: pack('--color-foliage-1'), fol2: pack('--color-foliage-2'), fol3: pack('--color-foliage-3'), fol4: pack('--color-foliage-4'),
    grass3: pack('--color-grass-3'), grass4: pack('--color-grass-4'), sand: pack('--color-sand')
  };
  const LIGHT = {
    gold: rgb('--color-gold'), moon: rgb('--color-water-4'), fire: rgb('--color-orange'), dusk: [0.91, 0.66, 0.42]
  };

  // ---- textures -------------------------------------------------------------
  const floorTex = (() => {
    const data = new Uint32Array(64 * 64);
    for (let y = 0; y < 64; y++) {
      const row = Math.floor(y / 4), inRow = y % 4;
      for (let x = 0; x < 64; x++) {
        const offset = (row * 13) % 24;
        const joint = ((x + offset) % 24) === 0;
        let c = row % 2 ? P.wood3 : P.wood2;
        if (inRow === 3 || joint) c = P.wood1;
        else if (inRow === 0) c = row % 2 ? P.wood4 : P.wood3;
        else if (hash2('f', x * 7 + y * 131) > 0.9) c = row % 2 ? P.wood2 : P.wood4;
        if (inRow === 1 && hash2('k' + Math.floor(x / 3), row) > 0.93) c = P.wood3;
        data[y * 64 + x] = c;
      }
    }
    return { w: 64, h: 64, data };
  })();

  const rugTex = (() => {
    const w = 42, h = 27, data = new Uint32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const border = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
      const dx = Math.abs(x - (w - 1) / 2), dy = Math.abs(y - (h - 1) / 2);
      let c = P.cream;
      if (border) c = ((x + y) & 1) ? P.roof2 : P.roof3;
      else if (dx / 12 + dy / 7 < 1) c = P.roof3;
      if (!border && dx / 6 + dy / 3.5 < 1) c = P.roof5;
      data[y * w + x] = c;
    }
    return { w, h, data };
  })();

  // Pre-baked wall textures: 7 tiles wide (112 px) x 45 px tall, per wall + door state.
  const WALLW = ROOM.W * T, WALLH = Math.ceil(ROOM.H * T);
  function wallTexel(u, v, tag) {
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
    const r = hash2(tag + 'w', ui * 97 + v * 13);
    if (r > 0.975) return P.stone3;
    if (r > 0.955) return P.cream;
    return v === 41 ? P.stone5 : P.cream;
  }
  function backTexel(xPX, yPX, doorOpen) {
    const win = ROOM.window, door = ROOM.door, W = PALLET_WALL;
    if (yPX >= win.y0 - 6 && yPX <= win.y1 + 5 && xPX >= win.x0 - 7 && xPX <= win.x1 + 7) {
      const inWin = xPX >= win.x0 && xPX < win.x1 && yPX >= win.y0 && yPX < win.y1;
      if (inWin) return 0; // sky marker
      const frame = xPX >= win.x0 - 3 && xPX <= win.x1 + 2 && yPX >= win.y0 - 3 && yPX <= win.y1 + 2;
      if (frame) {
        const mid = xPX === Math.floor((win.x0 + win.x1) / 2) || yPX === Math.floor((win.y0 + win.y1) / 2);
        return mid ? P.wood1 : P.wood2;
      }
      if (yPX >= win.y1 + 3 && yPX <= win.y1 + 5 && xPX >= win.x0 - 5 && xPX <= win.x1 + 4) return yPX === win.y1 + 5 ? P.wood1 : P.wood4;
      const inL = xPX < win.x0 - 3 && xPX >= win.x0 - 7, inR = xPX > win.x1 + 2 && xPX <= win.x1 + 6;
      if ((inL || inR) && yPX >= win.y0 - 6 && yPX <= win.y1 + 4) return ((xPX + (yPX >> 1)) & 1) ? P.roof3 : P.roof2;
      if (yPX > win.y1 + 1 && yPX <= win.y1 + 2 && xPX >= win.x0 - 3 && xPX <= win.x1 + 2) return P.wood4; // sill
    }
    if (xPX >= door.x0 - 4 && xPX <= door.x1 + 3 && yPX <= door.y1 + 5) {
      const frame = xPX < door.x0 || xPX >= door.x1 || yPX > door.y1;
      if (frame && yPX <= door.y1 + 3) return (yPX > door.y1) ? P.wood4 : P.wood1;
      if (frame && yPX <= door.y1 + 5) return P.wood1;
      if (doorOpen) return 0; // doorway marker (see skyPass via surf)
      const lx = xPX - door.x0;
      return (lx % 5 === 4 || yPX === 0 || yPX === 16 || yPX === 32) ? P.wood1 : (((yPX > 2 && yPX < 7) || (yPX > 10 && yPX < 15) || (yPX > 18 && yPX < 23) || (yPX > 26 && yPX < 31)) ? P.wood3 : P.wood2);
    }
    // Tool rack (far left).
    if (xPX >= 2 && xPX <= 18 && yPX >= 23 && yPX <= 33) {
      const px = xPX - 2, py = yPX - 23;
      if (py === 0) return P.wood4; if (py === 1) return P.wood1;
      if (py === 2 && (px === 3 || px === 8 || px === 12 || px === 15)) return P.wood1;
      if (py >= 2 && py <= 9) {
        if (px >= 2 && px <= 3) return py === 2 ? P.wood4 : P.wood3;
        if (py === 8 && px >= 4 && px <= 6) return P.stone4;
        if (px >= 7 && px <= 8) return P.wood3;
        if (py >= 3 && py <= 5 && px >= 6 && px <= 9) return P.stone3;
        if (px >= 11 && px <= 12) return P.wood3;
        if (py === 3 && px >= 12 && px <= 15) return P.stone5;
        if (px >= 14 && px <= 15 && py >= 2) return P.wood3;
      }
    }
    // Framed picture.
    if (xPX >= 47 && xPX <= 59 && yPX >= 25 && yPX <= 36) {
      if (xPX === 47 || xPX === 59 || yPX === 25 || yPX === 36) return P.wood1;
      if (xPX === 48 || xPX === 58 || yPX === 26 || yPX === 35) return P.gold;
      if (Math.abs(xPX - 53) < 4 && yPX > 29 && yPX < 33) return P.grass3;
      return P.skyDay;
    }
    // Calendar.
    if (xPX >= 63 && xPX <= 70 && yPX >= 23 && yPX <= 32) {
      if (xPX === 63 || xPX === 70 || yPX === 23 || yPX === 32) return P.wood1;
      if (yPX >= 30) return P.red;
      return (xPX === 66 || yPX === 26) ? P.stone3 : P.white;
    }
    // Wall clock.
    if (xPX >= 14 && xPX <= 21 && yPX >= 36 && yPX <= 43) {
      const r = Math.hypot(xPX - 17.5, yPX - 39.5);
      if (r > 4.2) return W(xPX, yPX);
      if (r > 3.2) return P.wood1;
      if (Math.abs(xPX - 16.5) < 0.6 && yPX > 39 && yPX < 42) return P.ink;
      if (yPX === 39 && xPX > 17 && xPX < 20) return P.ink;
      return P.cream;
    }
    // Hat hook beside the door.
    if (xPX >= 71 && xPX <= 76 && yPX >= 29 && yPX <= 36) {
      if (yPX === 34 && xPX >= 72 && xPX <= 75) return P.cream;
      if (yPX === 33 && xPX >= 71 && xPX <= 76) return P.red;
      if (yPX === 29 && xPX >= 72 && xPX <= 75) return P.gold;
    }
    return W(xPX, yPX);
  }
  function PALLET_WALL(x, y) { return wallTexel(x, y, 'back'); }
  function sideTexel(u, yPX, tag) {
    if (tag === 'right' && u >= 12 && u <= 30) {
      if (yPX === 22 || yPX === 23) return P.wood4;
      if (yPX >= 15 && yPX <= 21) {
        if (u >= 15 && u <= 18) return P.teal;
        if (u >= 21 && u <= 24) return P.hay;
        if (u >= 26 && u <= 28) return P.roof3;
      }
    }
    return wallTexel(u, yPX, tag);
  }
  const walls = {};
  for (const doorOpen of [false, true]) {
    const back = new Uint32Array(WALLW * WALLH);
    for (let y = 0; y < WALLH; y++) for (let x = 0; x < WALLW; x++) back[y * WALLW + x] = backTexel(x, y, doorOpen);
    const left = new Uint32Array(ROOM.D * T * WALLH);
    const right = new Uint32Array(ROOM.D * T * WALLH);
    for (let y = 0; y < WALLH; y++) for (let x = 0; x < ROOM.D * T; x++) {
      left[y * ROOM.D * T + x] = sideTexel(x, y, 'left');
      right[y * ROOM.D * T + x] = sideTexel(x, y, 'right');
    }
    walls[doorOpen ? 1 : 0] = { back, left, right };
  }

  // ---- sky strip for the window + doorway --------------------------------------
  const SKY = 48;
  const skyStatic = (() => {
    // 0 none, 1 star, 2 star big
    const star = new Uint8Array(SKY * SKY);
    for (let y = 0; y < SKY; y++) for (let x = 0; x < SKY; x++) {
      const r = hash2('st', x * 131 + y * 17);
      if (r > 0.955 && y / SKY < 0.66) star[y * SKY + x] = r > 0.988 ? 2 : 1;
    }
    const cloud = new Float32Array(SKY * SKY);
    for (let y = 0; y < SKY; y++) for (let x = 0; x < SKY; x++) cloud[y * SKY + x] = x / (SKY - 1);
    return { star };
  })();
  const skyTex = new Uint32Array(SKY * SKY);
  function buildSky(look, t) {
    const mode = look.sky, weather = look.weather || 'sun';
    const night = mode === 'night', dusk = mode === 'dusk', dawn = mode === 'dawn';
    const moonX = night ? 0.5 + 0.36 * Math.sin(t * 0.6) : dusk ? 0.76 : dawn ? 0.26 : 0.62;
    const moonY = night ? 0.3 : dusk ? 0.42 : 0.42;
    const star = skyStatic.star;
    const cx = t * 0.1;
    for (let y = 0; y < SKY; y++) {
      const v = y / (SKY - 1);
      const base = night ? (v < 0.55 ? P.skyNight : P.water1)
        : dusk ? (v < 0.3 ? P.skyNight : v < 0.7 ? P.water2 : P.skyDusk)
        : dawn ? (v < 0.28 ? P.water4 : v < 0.6 ? P.skyDusk : P.gold)
        : (v < 0.6 ? P.skyDay : P.water4);
      const c1 = Math.sin((v * 9.0 - t * 0.05) * 1.7);
      for (let x = 0; x < SKY; x++) {
        const u = x / (SKY - 1);
        let c = base;
        if (night || dusk) {
          const s = star[y * SKY + x];
          if (s) c = (s === 2 || Math.sin(t * 2.6 + x * 1.7 + y) > 0.2) ? P.white : P.stone4;
        }
        const md = Math.hypot(u - moonX, v - moonY);
        if (md < 0.115) c = night ? P.cream : P.white;
        else if (md < 0.15 && (night || dusk)) c = P.stone4;
        const cloud = Math.sin((u * 6.5 + cx) * 1.3) + c1;
        if (cloud > 1.02 && v > 0.16 && v < 0.62) c = night ? P.water1 : dawn ? P.cream : P.stone5;
        if (weather === 'rain' && ((x * 7 + y * 13 + Math.floor(t * 22 + y * 0.6) * 5) % 23) === 0 && v > 0.12) c = P.water5;
        if (weather === 'snow' && ((x * 11 + y * 5 + Math.floor(t * 7) * 3 + (y >> 1)) % 19) === 0) c = P.white;
        skyTex[y * SKY + x] = c;
      }
    }
  }

  // ---- placeholder sprites (art pixels, alpha 0 = transparent) ----------------
  function makeSprite(w, h, draw) {
    const data = new Uint32Array(w * h);
    const px = (x, y, ww, hh, color) => {
      for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        data[yy * w + xx] = color;
      }
    };
    draw(px);
    return { w, h, data };
  }
  const sprites = {
    bed: makeSprite(40, 26, (px) => {
      px(1, 14, 38, 11, P.wood1); px(2, 15, 36, 9, P.wood2); px(2, 15, 36, 1, P.wood3);
      px(2, 23, 3, 3, P.wood1); px(35, 23, 3, 3, P.wood1);
      px(0, 3, 5, 19, P.wood2); px(1, 3, 2, 19, P.wood3); px(0, 2, 5, 2, P.wood1);
      px(37, 8, 3, 14, P.wood2); px(37, 7, 3, 2, P.wood1);
      px(5, 11, 32, 5, P.white); px(5, 11, 32, 1, P.cream); px(5, 15, 32, 1, P.stone4);
      px(6, 7, 10, 6, P.cream); px(7, 7, 8, 1, P.white); px(6, 12, 10, 1, P.stone4);
      px(16, 9, 21, 8, P.roof3); px(16, 9, 21, 1, P.roof4); px(17, 16, 19, 1, P.roof2);
      for (let x = 18; x < 37; x += 5) px(x, 12, 1, 5, P.roof2);
      px(18, 10, 3, 1, P.roof4); px(26, 10, 3, 1, P.roof4);
    }),
    nightstand: makeSprite(14, 20, (px) => {
      px(1, 9, 12, 10, P.wood1); px(2, 10, 10, 8, P.wood3); px(2, 10, 10, 1, P.wood4);
      px(3, 13, 8, 1, P.wood1); px(6, 12, 2, 1, P.gold);
      px(1, 18, 2, 2, P.wood1); px(11, 18, 2, 2, P.wood1);
      px(5, 7, 4, 2, P.stone2); px(6, 3, 2, 4, P.wood2);
      px(3, 0, 8, 4, P.gold); px(4, 0, 6, 1, P.hay); px(4, 3, 6, 1, P.orange);
    }),
    table: makeSprite(22, 16, (px) => {
      px(1, 4, 20, 3, P.wood1); px(2, 4, 18, 2, P.wood4); px(1, 4, 20, 1, P.wood1);
      px(2, 7, 2, 9, P.wood2); px(18, 7, 2, 9, P.wood2); px(2, 7, 1, 9, P.wood3);
      px(5, 8, 12, 2, P.wood1);
      px(12, 1, 4, 3, P.cream); px(12, 1, 4, 1, P.white); px(15, 2, 1, 1, P.cream);
      px(7, 2, 4, 1, P.wood3); px(7, 3, 4, 1, P.stone4);
    }),
    chest: makeSprite(18, 14, (px) => {
      px(0, 3, 18, 11, P.wood1); px(1, 4, 16, 9, P.wood3); px(1, 4, 16, 1, P.wood4);
      px(1, 8, 16, 1, P.wood1); px(8, 7, 2, 3, P.gold); px(2, 5, 14, 1, P.wood2);
      px(2, 12, 2, 2, P.wood2); px(14, 12, 2, 2, P.wood2);
    }),
    stove: makeSprite(18, 30, (px) => {
      px(1, 8, 16, 22, P.stone2); px(2, 9, 14, 20, P.stone3); px(2, 9, 14, 1, P.stone4);
      for (let y = 13; y < 28; y += 5) px(2, y, 14, 1, P.stone2);
      px(4, 14, 10, 9, P.outline); px(5, 15, 8, 7, P.ink);
      px(5, 24, 12, 6, P.stone1); px(6, 24, 10, 5, P.stone2);
      px(1, 0, 16, 8, P.stone1); px(2, 1, 14, 6, P.stone3); px(8, 0, 2, 30, P.stone2);
      px(6, 3, 6, 3, P.ink); px(5, 0, 8, 1, P.stone4);
    }),
    plant: makeSprite(12, 24, (px) => {
      px(3, 18, 6, 6, P.roof2); px(4, 18, 4, 1, P.roof4); px(2, 17, 8, 2, P.roof3);
      px(5, 10, 2, 8, P.fol1); px(2, 7, 4, 4, P.fol3); px(6, 5, 4, 6, P.fol2);
      px(4, 3, 4, 4, P.fol4); px(3, 8, 1, 2, P.fol1); px(8, 7, 2, 2, P.fol1);
    }),
    farmer: makeSprite(16, 32, (px) => {
      px(4, 2, 8, 7, P.red); px(3, 6, 10, 2, P.red); px(4, 2, 8, 1, P.gold);
      px(5, 8, 6, 4, P.skyDay); px(5, 9, 6, 2, P.cream);
      px(5, 11, 1, 1, P.ink); px(10, 11, 1, 1, P.ink);
      px(4, 13, 8, 8, P.skyDay); px(5, 14, 6, 4, P.white); px(6, 16, 4, 4, P.wood2);
      px(4, 15, 1, 5, P.wood2); px(11, 15, 1, 5, P.wood2);
      px(5, 21, 6, 7, P.wood2); px(5, 22, 2, 6, P.wood3);
      px(4, 28, 4, 3, P.ink); px(9, 28, 4, 3, P.ink);
    })
  };
  // Baked blob shadows, one per sprite footprint (alpha 0..96 packed in A).
  function bakeShadow(w, h) {
    const data = new Uint32Array(w * h);
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = ((x - cx) / (w / 2)) ** 2 + ((y - cy) / (h / 2)) ** 2;
      if (d < 1) data[y * w + x] = (Math.round(96 * (1 - d)) << 24) >>> 0;
    }
    return { w, h, data };
  }

  const cam = createCamera(320, 180);
  let BW = 320, BH = 180;
  let out32 = new Uint32Array(BW * BH);
  const zbuf = new Float32Array(BW * BH);
  const wxA = new Float32Array(BW * BH), wyA = new Float32Array(BW * BH), wzA = new Float32Array(BW * BH);
  const surfA = new Uint8Array(BW * BH); // 0 bg, 1 floor, 2 back, 3 left, 4 right, 5 ceiling, 6 sky, 7 doorway, 10 sprite
  let imageData = null;
  const BG = P.outline;

  function resizeBuffer(w, h) {
    if (w === BW && h === BH && imageData) return;
    BW = w; BH = h;
    cam.width = w; cam.height = h;
    out32 = new Uint32Array(BW * BH);
    imageData = typeof ImageData !== 'undefined'
      ? new ImageData(new Uint8ClampedArray(BW * BH * 4), BW, BH)
      : { data: new Uint8ClampedArray(BW * BH * 4), width: BW, height: BH };
    imageData.data.set(new Uint8Array(out32.buffer));
  }

  function geometryPass(doorOpen) {
    const c = cam, RW = ROOM.W, RD = ROOM.D, RH = ROOM.H;
    const F = c.focal, ox = c.px, oy = c.py, oz = c.pz;
    const rx = c.rx, ry = c.ry, rz = c.rz, ux = c.ux, uy = c.uy, uz = c.uz;
    const fx = c.fx, fy = c.fy, fz = c.fz;
    const cx = c.cx, cy = c.cy;
    const win = ROOM.window, door = ROOM.door, rug = ROOM.rug;
    const wall = walls[doorOpen ? 1 : 0];
    const Dpx = RD * T;
    let i = 0;
    for (let sy = 0; sy < BH; sy++) {
      const vy = cy - (sy + 0.5);
      let dx = fx * F + rx * (0.5 - cx) + ux * vy;
      let dy = fy * F + ry * (0.5 - cx) + uy * vy;
      let dz = fz * F + rz * (0.5 - cx) + uz * vy;
      for (let sx = 0; sx < BW; sx++, i++, dx += rx, dy += ry, dz += rz) {
        let best = 1e9, surf = 0;
        if (dz < -1e-9) {
          const t = -oz / dz;
          if (t > 0) {
            const hx = ox + dx * t, hy = oy + dy * t;
            if (hx >= 0 && hx <= RW && hy >= 0 && hy <= RH) { best = t; surf = 2; }
          }
        }
        if (dy < -1e-9) {
          const t = -oy / dy;
          if (t > 0 && t < best) {
            const hx = ox + dx * t, hz = oz + dz * t;
            if (hx >= 0 && hx <= RW && hz >= 0 && hz <= RD) { best = t; surf = 1; }
          }
        }
        if (dy > 1e-9) {
          const t = (RH - oy) / dy;
          if (t > 0 && t < best) {
            const hx = ox + dx * t, hz = oz + dz * t;
            if (hx >= 0 && hx <= RW && hz >= 0 && hz <= RD) { best = t; surf = 5; }
          }
        }
        if (dx > 1e-9) {
          const t = -ox / dx;
          if (t > 0 && t < best) {
            const hz = oz + dz * t, hy = oy + dy * t;
            if (hz >= 0 && hz <= RD && hy >= 0 && hy <= RH) { best = t; surf = 3; }
          }
        }
        if (dx < -1e-9) {
          const t = (RW - ox) / dx;
          if (t > 0 && t < best) {
            const hz = oz + dz * t, hy = oy + dy * t;
            if (hz >= 0 && hz <= RD && hy >= 0 && hy <= RH) { best = t; surf = 4; }
          }
        }
        if (surf === 0) { out32[i] = BG; zbuf[i] = 1e9; surfA[i] = 0; continue; }
        const wxp = ox + dx * best, wyp = oy + dy * best, wzp = oz + dz * best;
        wxA[i] = wxp; wyA[i] = wyp; wzA[i] = wzp;
        let color;
        if (surf === 1) {
          const fxp = (wxp * T) | 0, fzp = (wzp * T) | 0;
          if (fxp >= rug.x0 && fxp < rug.x1 && fzp >= rug.z0 && fzp < rug.z1) {
            const rx2 = Math.min(rugTex.w - 1, fxp - rug.x0), ry2 = Math.min(rugTex.h - 1, fzp - rug.z0);
            color = rugTex.data[ry2 * rugTex.w + rx2];
          } else color = floorTex.data[((fzp & 63) << 6) | (fxp & 63)];
          if (fxp === 0 || fzp === 0) color = P.wood1; // baseboard contact line
        } else if (surf === 5) {
          const fxp = (wxp * T) | 0, fzp = (wzp * T) | 0;
          color = ((fxp & 31) <= 2) ? P.wood2 : (((fzp % 6) === 5) ? P.wood1 : P.wood3);
        } else if (surf === 2) {
          const xPX = (wxp * T) | 0, yPX = (wyp * T) | 0;
          color = wall.back[yPX * WALLW + xPX];
          if (color === 0) {
            if (xPX >= win.x0 && xPX < win.x1 && yPX >= win.y0 && yPX < win.y1) surf = 6;
            else surf = 7;
          }
        } else if (surf === 3) {
          const u = (wzp * T) | 0, yPX = (wyp * T) | 0;
          color = wall.left[yPX * Dpx + u];
        } else {
          const u = ((RD - wzp) * T) | 0, yPX = (wyp * T) | 0;
          color = wall.right[yPX * Dpx + u];
        }
        out32[i] = color;
        zbuf[i] = best * F;
        surfA[i] = surf;
      }
    }
  }

  function skyPass(doorOpen) {
    const win = ROOM.window, door = ROOM.door;
    const ww = win.x1 - win.x0, wh = win.y1 - win.y0;
    for (let i = 0; i < BW * BH; i++) {
      const s = surfA[i];
      if (s === 6) {
        const u = clamp((wxA[i] * T - win.x0) / ww, 0, 0.9999);
        const v = clamp(1 - (wyA[i] * T - win.y0) / wh, 0, 0.9999);
        out32[i] = skyTex[((v * (SKY - 1)) | 0) * SKY + ((u * (SKY - 1)) | 0)];
      } else if (s === 7) {
        const u = (wxA[i] * T - door.x0) / (door.x1 - door.x0);
        const v = wyA[i] / (door.y1 / T);
        out32[i] = v > 0.7 ? P.grass3 : ((u > 0.28 && u < 0.72) ? P.sand : P.grass4);
      }
    }
  }

  const pTmp = { x: 0, y: 0, depth: 0, scale: 0 };
  function projectWorld(x, y, z, out) {
    const dx = x - cam.px, dy = y - cam.py, dz = z - cam.pz;
    const vz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    if (vz <= cam.near) return false;
    const inv = cam.focal / vz;
    out.x = cam.cx + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * inv;
    out.y = cam.cy - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * inv;
    out.depth = vz;
    out.scale = inv;
    return true;
  }

  const shadowCache = new Map();
  const billboards = [];
  function drawShadow(cxw, czw, rxw, rzw, strength = 1) {
    if (!projectWorld(cxw, 0, czw, pTmp)) return;
    const k = pTmp.scale / T; // buffer px per art px
    const w = Math.max(2, Math.round(rxw * 2 * k)), h = Math.max(2, Math.round(rzw * 2 * k * 0.8));
    const key = `${w}x${h}`;
    let sh = shadowCache.get(key);
    if (!sh) { sh = bakeShadow(w, h); shadowCache.set(key, sh); }
    const x0 = Math.round(pTmp.x - w / 2), y0 = Math.round(pTmp.y - h / 2 + h * 0.12);
    const depth = pTmp.depth - 0.01;
    for (let dy = 0; dy < h; dy++) {
      const yy = y0 + dy;
      if (yy < 0 || yy >= BH) continue;
      for (let dx = 0; dx < w; dx++) {
        const xx = x0 + dx;
        if (xx < 0 || xx >= BW) continue;
        const i = yy * BW + xx;
        if (surfA[i] !== 1) continue;
        if (depth > zbuf[i]) continue;
        const a = ((sh.data[dy * w + dx] >>> 24) / 255) * strength;
        if (a <= 0) continue;
        const c = out32[i];
        const r = (c & 255) * (1 - a), g = ((c >> 8) & 255) * (1 - a), b = ((c >> 16) & 255) * (1 - a);
        out32[i] = (255 << 24) | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
      }
    }
  }

  function drawBillboard(sprite, baseX, baseZ) {
    if (!projectWorld(baseX, 0, baseZ, pTmp)) return;
    // Quantise the sprite scale to quarter art-pixel steps so it almost never changes.
    const k = Math.max(0.25, Math.round((pTmp.scale / T) * 4) / 4);
    const destW = sprite.w * k, destH = sprite.h * k;
    const x0 = Math.round(pTmp.x - destW / 2);
    const y0 = Math.round(pTmp.y - destH);
    const depth = pTmp.depth - 0.02;
    const invK = 1 / k;
    // World axes for the per-pixel world position (used only by the lighting pass).
    const wpp = pTmp.depth / cam.focal / T; // world units per art pixel at this depth (in camera right/up)
    const rx = cam.rx, ry = cam.ry, rz = cam.rz, ux = cam.ux, uy = cam.uy, uz = cam.uz;
    for (let dy = 0; dy < destH; dy++) {
      const ty = (dy * invK) | 0;
      if (ty < 0 || ty >= sprite.h) continue;
      const yy = y0 + dy;
      if (yy < 0 || yy >= BH) continue;
      const row = ty * sprite.w;
      for (let dx = 0; dx < destW; dx++) {
        const tx = (dx * invK) | 0;
        if (tx < 0 || tx >= sprite.w) continue;
        const xx = x0 + dx;
        if (xx < 0 || xx >= BW) continue;
        const texel = sprite.data[row + tx];
        if ((texel >>> 24) === 0) continue;
        const i = yy * BW + xx;
        if (depth > zbuf[i]) continue;
        out32[i] = texel;
        zbuf[i] = depth;
        surfA[i] = 10;
        const o = (tx - sprite.w / 2) * wpp;
        const up = (sprite.h - ty) * wpp;
        wxA[i] = baseX + rx * o + ux * up;
        wyA[i] = ry * o + uy * up;
        wzA[i] = baseZ + rz * o + uz * up;
      }
    }
  }

  // ---- lighting pass -------------------------------------------------------------
  function lightPass(look, t) {
    const flick = 1 + 0.06 * Math.sin(t * 11.3) + 0.035 * Math.sin(t * 17.7 + 1.3);
    const lampK = (look.lamp || 0) * 1.35 * flick;
    const L = ROOM.lamp, lx = L[0], ly = L[1], lz = L[2];
    const shaftK = look.shaft || 0;
    const sc = look.shaftColor === 'gold' ? LIGHT.gold : look.shaftColor === 'dusk' ? LIGHT.dusk : LIGHT.moon;
    const fireK = (look.lamp > 0.2 ? 0.85 : 0.65) * (0.55 + 0.25 * Math.sin(t * 13.1) + 0.15 * Math.sin(t * 23.7));
    const fx = 6.5, fy = 0.6, fz = 0.7;
    const wx0 = ROOM.window.x0 / T, wx1 = ROOM.window.x1 / T, wyMid = 1.8125, wxMid = (wx0 + wx1) / 2;
    const skew = 0.26, spread = 0.2, shaftLen = 2.4, shaftLenInv = 1 / 2.4;
    const fL = look.focusFrom ?? 0, fR = look.focusTo ?? 99, dimK = look.dim ?? 0;
    const vig = look.vignette ?? 0.3;
    const ambR = look.amb[0], ambG = look.amb[1], ambB = look.amb[2];
    const g0 = LIGHT.gold[0], g1 = LIGHT.gold[1], g2 = LIGHT.gold[2];
    const f0 = LIGHT.fire[0] * 0.42, f1 = LIGHT.fire[1] * 0.42, f2 = LIGHT.fire[2] * 0.42;
    const s0 = sc[0] * shaftK, s1 = sc[1] * shaftK, s2 = sc[2] * shaftK;
    const vigW = BW / 2, vigH = BH / 2;
    const doShaft = shaftK > 0.001;
    for (let y = 0; y < BH; y++) {
      const ny = (y - vigH) / vigH;
      const vy = 1 - vig * ny * ny * 0.85;
      const rowBase = y * BW;
      for (let x = 0; x < BW; x++) {
        const i = rowBase + x;
        const s = surfA[i];
        if (s === 0) continue;
        const wxp = wxA[i], wyp = wyA[i], wzp = wzA[i];
        let lr = ambR, lg = ambG, lb = ambB;
        if (lampK > 0.001) {
          const ax = wxp - lx, ay = wyp - ly, az = wzp - lz;
          const att = lampK / (1 + (ax * ax + ay * ay + az * az) * 1.2);
          lr += att * g0; lg += att * g1; lb += att * g2;
        }
        {
          const ax = wxp - fx, ay = wyp - fy, az = wzp - fz;
          const att = fireK / (1 + (ax * ax + ay * ay + az * az) * 2.4);
          lr += att * f0; lg += att * f1; lb += att * f2;
        }
        if (doShaft) {
          let att = 0;
          if (s === 2) {
            const ddx = (wxp - wxMid) * 0.8, ddy = wyp - wyMid;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < 1) att = 0.34 * (1 - d2);
          } else if (s !== 6 && wzp >= -0.02 && wzp <= shaftLen) {
            const u = wxp - skew * wzp;
            if (u >= wx0 && u <= wx1 + spread * wzp) {
              const k = 1 - wzp * shaftLenInv;
              att = (s === 1 ? 1 : 0.62) * k * k * 0.92;
            }
          }
          if (att > 0.0005) { lr += att * s0; lg += att * s1; lb += att * s2; }
        }
        const nx = (x - vigW) / vigW;
        const v = vy * (1 - vig * nx * nx * 0.7);
        lr *= v; lg *= v; lb *= v;
        if (dimK > 0.001) {
          const z = zbuf[i];
          let f = 1;
          if (fL > 0 && z < fL) { const ff = (z - fL * 0.55) / (fL * 0.45); if (ff < f) f = ff; }
          if (fR < 90 && z > fR) { const ff = 1 - (z - fR) * 0.72; if (ff < f) f = ff; }
          if (f < 0.999) {
            const k = (f < 0 ? 1 : 1 - f) * dimK;
            lr += (lr * 0.32 - lr) * k; lg += (lg * 0.32 - lg) * k; lb += (lb * 0.34 - lb) * k;
          }
        }
        const c = out32[i];
        const r255 = (c & 255) * lr;
        const g255 = ((c >> 8) & 255) * lg;
        const b255 = ((c >> 16) & 255) * lb;
        out32[i] = (255 << 24)
          | (((b255 > 255 ? 255 : b255) | 0) << 16)
          | (((g255 > 255 ? 255 : g255) | 0) << 8)
          | ((r255 > 255 ? 255 : r255) | 0);
      }
    }
  }

  function dustPass(look, t) {
    const shaftK = look.shaft || 0;
    if (shaftK <= 0.02) return;
    const sc = look.shaftColor === 'gold' ? LIGHT.gold : LIGHT.moon;
    const skew = 0.26;
    for (let n = 0; n < 24; n++) {
      const bx = 1.35 + hash2('mx' + n, 0) * 1.35;
      const bz = 0.3 + hash2('mz' + n, 0) * 1.8;
      const by = 0.25 + hash2('my' + n, 0) * 1.55;
      const z = bz + Math.cos(t * 0.41 + n * 1.3) * 0.12;
      const x = bx + Math.sin(t * 0.5 + n) * 0.1;
      const y = by + Math.sin(t * 0.72 + n * 2.1) * 0.08;
      if (!projectWorld(x + skew * z, y, z, pTmp)) continue;
      const sx = Math.round(pTmp.x), sy = Math.round(pTmp.y);
      if (sx < 0 || sy < 0 || sx >= BW || sy >= BH) continue;
      const i = sy * BW + sx;
      if (pTmp.depth > zbuf[i]) continue;
      const a = shaftK * 0.55 * (0.5 + 0.5 * Math.sin(t * 1.7 + n * 3.3));
      const c = out32[i];
      const r = Math.min(255, (c & 255) + sc[0] * 255 * a);
      const g = Math.min(255, ((c >> 8) & 255) + sc[1] * 255 * a);
      const b = Math.min(255, ((c >> 16) & 255) + sc[2] * 255 * a);
      out32[i] = (((255 << 24) | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0);
    }
  }

  // Scene billboards (placeholder layout; final layout lands in Phase 22C).
  const SCENE = [
    { shadow: [1.3, 0.62, 1.05, 0.5] },
    { shadow: [2.95, 0.5, 0.42, 0.32] },
    { shadow: [4.15, 2.8, 0.75, 0.36] },
    { shadow: [6.4, 2.9, 0.55, 0.32] },
    { shadow: [6.5, 0.72, 0.42, 0.4] },
    { shadow: [0.55, 3.65, 0.3, 0.28] }
  ];
  const ITEMS = [
    { s: sprites.stove, x: 6.5, z: 1.1 },
    { s: sprites.bed, x: 1.3, z: 1.12 },
    { s: sprites.nightstand, x: 2.95, z: 0.85 },
    { s: sprites.farmer, x: 4.45, z: 1.95 },
    { s: sprites.table, x: 4.15, z: 3.1 },
    { s: sprites.chest, x: 6.4, z: 3.2 },
    { s: sprites.plant, x: 0.55, z: 3.9 }
  ];

  /** Render one frame into `imageData`. Returns { data, width, height }. */
  function render(shotName, t, lookName = 'evening', clock = 0, opts = {}) {
    const shot = SHOTS[shotName] || SHOTS.wide;
    const look = LOOKS[lookName] || LOOKS.evening;
    const bufW = opts.width || BW, bufH = opts.height || BH;
    resizeBuffer(bufW, bufH);
    const fov = sampleCameraKeys(shot.keys, t, shot.fov, track);
    setCamera(cam, track[0], track[1], track[2], track[3], track[4], track[5], fov, BW, BH);
    snapCamera(cam, shot.snap[0], shot.snap[1], shot.snap[2]);
    buildSky(look, clock);
    geometryPass(false);
    skyPass(false);
    for (const sc of SCENE) drawShadow(sc.shadow[0], sc.shadow[1], sc.shadow[2], sc.shadow[3]);
    for (const it of ITEMS) {
      const dx = it.x - cam.px, dy = -cam.py, dz = it.z - cam.pz;
      it.depth = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    }
    billboards.length = 0;
    for (const it of ITEMS) billboards.push(it);
    billboards.sort((a, b) => b.depth - a.depth);
    for (const it of billboards) drawBillboard(it.s, it.x, it.z);
    lightPass(look, clock);
    dustPass(look, clock);
    // Copy the 32-bit frame into the RGBA ImageData view.
    new Uint32Array(imageData.data.buffer).set(out32);
    return imageData;
  }
  const track = new Float64Array(6);

  function summarize(times, extra = {}) {
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    return { ...extra, frames: times.length, avgMs: +avg.toFixed(2), p50: +times[Math.floor(times.length * 0.5)].toFixed(2),
      p95: +times[Math.floor(times.length * 0.95)].toFixed(2), max: +times[times.length - 1].toFixed(2) };
  }
  function bench(shotName = 'wide', frames = 120, extra = {}) {
    const times = [];
    for (let n = 0; n < frames; n++) {
      const t0 = performance.now();
      render(shotName, (n % 60) / 59, n % 2 ? 'night' : 'evening', n / 60, extra);
      times.push(performance.now() - t0);
    }
    return summarize(times, { buffer: `${extra.width || BW}x${extra.height || BH}` });
  }

  return {
    render, bench, get imageData() { return imageData; }, resizeBuffer,
    get width() { return BW; }, get height() { return BH; }, cam
  };
}

// ---- page glue (browser only) -------------------------------------------------
if (typeof document !== 'undefined' && document.getElementById('proto-canvas')) {
  const theme = readTheme();
  const dio = createDiorama(theme);
  const canvas = document.getElementById('proto-canvas');
  const ctx = canvas.getContext('2d');
  const buf = document.createElement('canvas');
  const bctx = buf.getContext('2d');
  const qs = new URLSearchParams(location.search);
  let shot = qs.get('shot') || 'wide';
  let look = qs.get('look') || 'evening';
  let playing = true, t = 0, last = performance.now(), clock = 0;
  const title = document.getElementById('proto-title');

  function bufferFor() {
    // Portrait viewports get a taller buffer with the same 180px short side.
    const r = canvas.parentElement.getBoundingClientRect();
    return cutsceneBuffer(r.width, r.height);
  }
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect();
    const b = cutsceneBuffer(r.width, r.height);
    const scale = cutsceneScale(b.width, b.height, r.width, r.height);
    canvas.width = b.width * scale; canvas.height = b.height * scale;
    canvas.style.width = `${b.width * scale}px`; canvas.style.height = `${b.height * scale}px`;
    buf.width = b.width; buf.height = b.height;
    ctx.imageSmoothingEnabled = false;
    dio.resizeBuffer(b.width, b.height);
    paint();
  }
  function paint() {
    const img = dio.render(shot, t, look, clock, { width: buf.width, height: buf.height });
    bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
    if (title) title.textContent = `${SHOTS[shot].label} · t=${t.toFixed(2)} · ${look} · ${buf.width}x${buf.height} @${canvas.width / buf.width}x`;
  }
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) { t += dt / 6; if (t > 1) t = 0; clock += dt; }
    paint();
    requestAnimationFrame(loop);
  }
  window.addEventListener('resize', resize);
  document.querySelectorAll('[data-shot]').forEach((b) => b.addEventListener('click', () => { shot = b.dataset.shot; t = 0; }));
  document.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => { look = b.dataset.look; }));
  document.getElementById('proto-play')?.addEventListener('click', () => { playing = !playing; });
  window.__proto = {
    dio, shots: Object.keys(SHOTS), looks: Object.keys(LOOKS),
    set(shotName, lookName, tValue) { shot = shotName; look = lookName; if (tValue !== undefined) t = tValue; playing = false; paint(); },
    bench: (name, frames) => dio.bench(name || 'wide', frames || 120),
    // Full pipeline: low-res render + putImageData + nearest-neighbour blit to the visible canvas.
    benchFull(name = 'wide', frames = 120) {
      const times = [];
      for (let n = 0; n < frames; n++) {
        const tv = (n % 60) / 59;
        const t0 = performance.now();
        const img = dio.render(name, tv, n % 2 ? 'night' : 'evening', n / 60, { width: buf.width, height: buf.height });
        bctx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(buf, 0, 0, canvas.width, canvas.height);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      return { frames, buffer: `${buf.width}x${buf.height}`, canvas: `${canvas.width}x${canvas.height}`, avgMs: +avg.toFixed(2),
        p50: +times[Math.floor(frames * 0.5)].toFixed(2), p95: +times[Math.floor(frames * 0.95)].toFixed(2), max: +times[frames - 1].toFixed(2) };
    },
    // Real animation pacing: count rAF callbacks and measure intervals for `ms`.
    pace(ms = 2000) {
      return new Promise((resolve) => {
        playing = true;
        const gaps = [];
        let prev = 0, count = 0;
        const start = performance.now();
        const tick = (now) => {
          if (prev) gaps.push(now - prev);
          prev = now; count++;
          if (now - start < ms) requestAnimationFrame(tick);
          else {
            gaps.sort((a, b) => a - b);
            resolve({ frames: count, seconds: +(ms / 1000).toFixed(2), fps: +(count / (ms / 1000)).toFixed(1),
              p50GapMs: +(gaps[Math.floor(gaps.length * 0.5)] || 0).toFixed(2),
              p95GapMs: +(gaps[Math.floor(gaps.length * 0.95)] || 0).toFixed(2) });
          }
        };
        requestAnimationFrame(tick);
      });
    },
    // Current frame as a PNG data URL (optionally integer-upscaled to 1280x720).
    frameDataURL(outW = 1280, outH = 720) {
      const img = dio.render(shot, t, look, clock, { width: buf.width, height: buf.height });
      const src = document.createElement('canvas');
      src.width = buf.width; src.height = buf.height;
      src.getContext('2d').putImageData(img, 0, 0);
      const out = document.createElement('canvas');
      out.width = outW; out.height = outH;
      const c2 = out.getContext('2d');
      c2.imageSmoothingEnabled = false;
      c2.drawImage(src, 0, 0, buf.width, buf.height, 0, 0, outW, outH);
      return out.toDataURL('image/png');
    }
  };
  resize();
  requestAnimationFrame(loop);
}
