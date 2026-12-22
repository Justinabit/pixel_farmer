// =============================================================================
// Farmhouse interior diorama renderer (Phase 22C).
//
// A hand-written perspective camera (src/cutscene/projection.js) over a small
// 3D room rasterised per pixel into a low-res offscreen buffer (~320x180;
// portrait keeps the 180 px short side). The room box is raycast against its
// five interior planes (floor, ceiling, back / left / right walls) so the
// perspective is exact and seam-free. Furniture and the farmer are upright
// billboards depth-tested per pixel; blob shadows land only on the floor; one
// integer-clamped lighting pass adds ambient grade, flickering lamp, stove
// glow, the moon/dawn shaft on wall + floor, rack-focus dim and vignette;
// dust motes drift in the shaft; the window (and the open doorway) show a live
// 48x48 sky strip: stars, moon arc, drifting clouds, rain / snow on the glass.
//
// Everything is driven by the `room` block and per-segment camera/look keys of
// data/cutscenes.json:
//   room.js renderRoom(frame)  where frame = {
//     buffer: { width, height }, room, camera: def.camera, look: def.look,
//     t: segment progress 0..1, clock: seconds, timelapse, weather, day,
//     doorOpen, hatOnHook, toolsDropped, bootsDropped, sleeper, ...
//   }
// No literal colours: all art comes from src/cutscene/room-art.js (palette
// tokens) and the optional farmer_sleep.png sheet; when the sheet is missing
// the same pixel grids are drawn in memory.
// =============================================================================

import { clamp, seededRandom } from '../util.js';
import { readTheme, hexToRgb } from '../theme.js';
import {
  createCamera, setCamera, snapCamera, sampleCameraKeys, sampleLookKeys, ease
} from './projection.js';
import {
  SLEEP_SHEET, SLEEP_POSES, sleepPalette, floorTexture, rugTexture, backWallTexture, sideWallTexture,
  ceilingTexture, bedSprite, nightstandSprite, tableSprite, chestSprite, stoveSprite, plantSprite,
  sleepFrame, calendarWallTexture
} from './room-art.js';

const T = 16; // art pixels per farm tile
const SKY = 48;
// Geometry fallback (same numbers as data/cutscenes.json `room`); the game
// always passes the real room block, tests may pass null.
const DEFAULT_ROOM = Object.freeze({
  width: 7, depth: 5, height: 2.8,
  door: { x0: 4.875, x1: 5.875, height: 2.06 },
  window: { x0: 1.25, x1: 2.5, y0: 1.31, y1: 2.31 },
  lamp: [2.95, 1.08, 0.5], fire: [6.5, 0.6, 0.7],
  rug: { x0: 3.0, x1: 5.6, z0: 1.7, z1: 3.4 },
  toolRack: { x0: 6.0, x1: 7.0, y0: 2.13, y1: 2.75 },
  hatHook: [4.66, 2.06, 0.02],
  calendar: { x0: 3.94, x1: 4.44, y0: 1.5, y1: 2.06, z: 0.01 },
  clock: { x0: 5.13, x1: 5.63, y0: 2.38, y1: 2.75, z: 0.01 }
});

const DEFAULT_LOOK = Object.freeze({
  amb: [0.62, 0.56, 0.6], lamp: 1.05, shaft: 0.22, shaftColor: 'dusk', sky: 'dusk', fire: 1,
  flood: 0, focusFrom: 0, focusTo: 99, dim: 0, vignette: 0.3, weather: 'sun'
});

// Furniture layout (tile units in the room box).
const LAYOUT = Object.freeze({
  bed: [1.3, 1.12], nightstand: [2.95, 0.85], stove: [6.5, 1.1],
  table: [4.15, 3.1], chest: [6.4, 3.2], plant: [0.55, 3.9]
});
// The composed bed sprite is 40x26 art pixels: at 1.15x it reads as a real bed
// (hat rail ~1.6 tiles tall) next to the 1.9-tile farmer.
const BED_SCALE = 1.15;
const SHADOWS = Object.freeze([
  [1.3, 0.62, 1.05, 0.5], [2.95, 0.5, 0.42, 0.32], [4.15, 2.8, 0.75, 0.36],
  [6.4, 2.9, 0.55, 0.32], [6.5, 0.72, 0.42, 0.4], [0.55, 3.65, 0.3, 0.28]
]);

// Light colours derived from the palette (no literals): gold lamp, water-blue
// moon, orange fire, sky-dusk amber.
function lightColours(theme) {
  const rgb = (token) => { const c = hexToRgb(theme[token] || theme['--color-ink']); return [c.r / 255, c.g / 255, c.b / 255]; };
  return { gold: rgb('--color-gold'), moon: rgb('--color-water-4'), fire: rgb('--color-orange'), dusk: rgb('--color-sky-dusk') };
}

function hash2(a, b) {
  return seededRandom(`pf|room|${a}|${b}`);
}
function packHex(color) {
  const s = String(color || '').replace('#', '');
  const h = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  if (!/^[0-9a-fA-F]{6}/.test(h)) return 0;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * Create the diorama renderer for one theme. Buffers (packed pixels, depth,
 * world positions, surface tags) are allocated once per buffer size and reused
 * every frame, so the loop stays allocation-free.
 */
export function createDiorama(theme, { sheet = null } = {}) {
  const P = sleepPalette((t) => theme[t] || theme['--color-ink']);
  const LIGHT = lightColours(theme);
  const rgbInk = hexToRgb(theme['--color-outline'] || theme['--color-ink'] || '');
  const BG = ((255 << 24) | (rgbInk.b << 16) | (rgbInk.g << 8) | rgbInk.r) >>> 0;

  // ---- textures (built once; rebuilt never, room geometry is fixed) ---------
  let room = null;
  let walls = null;
  let tex = null;

  function setRoom(nextRoom) {
    const r = nextRoom && typeof nextRoom === 'object' ? nextRoom : DEFAULT_ROOM;
    if (room && r === room) return;
    room = r;
    tex = {
      floor: floorTexture(P), rug: rugTexture(P), ceiling: ceilingTexture(P),
      left: sideWallTexture(P, r, 'left'), right: sideWallTexture(P, r, 'right'),
      backClosed: backWallTexture(P, r, false), backOpen: backWallTexture(P, r, true),
      calendarBacks: new Map(), calendarBase: ''
    };
    walls = { 0: { back: tex.backClosed }, 1: { back: tex.backOpen } };
  }

  // ---- sky strip -------------------------------------------------------------
  const skyTex = new Uint32Array(SKY * SKY);
  const starMap = (() => {
    const star = new Uint8Array(SKY * SKY);
    for (let y = 0; y < SKY; y++) for (let x = 0; x < SKY; x++) {
      const r = hash2('st', x * 131 + y * 17);
      if (r > 0.955 && y / SKY < 0.66) star[y * SKY + x] = r > 0.988 ? 2 : 1;
    }
    return star;
  })();
  let lastSkyKey = '';
  function buildSky(look, t, weather) {
    const mode = look.sky || 'night';
    const night = mode === 'night', dusk = mode === 'dusk', dawn = mode === 'dawn';
    // The sky strip is static in shape; quantise the clock so slow motion
    // reuses the previous strip while timelapse updates every frame.
    const tq = Math.round((t || 0) * 30) / 30;
    const key = `${mode}|${weather}|${tq}`;
    if (key === lastSkyKey) return;
    lastSkyKey = key;
    const moonX = night ? 0.5 + 0.36 * Math.sin(tq * 0.6) : dusk ? 0.76 : dawn ? 0.26 : 0.62;
    const moonY = night ? 0.3 : 0.42;
    const cx = tq * 0.1;
    for (let y = 0; y < SKY; y++) {
      const v = y / (SKY - 1);
      const base = night ? (v < 0.55 ? P.skyNight : P.water1)
        : dusk ? (v < 0.3 ? P.skyNight : v < 0.7 ? P.water2 : P.skyDusk)
          : dawn ? (v < 0.28 ? P.water4 : v < 0.6 ? P.skyDusk : P.gold)
            : (v < 0.6 ? P.skyDay : P.water4);
      const c1 = Math.sin((v * 9.0 - tq * 0.05) * 1.7);
      for (let x = 0; x < SKY; x++) {
        const u = x / (SKY - 1);
        let c = base;
        if (night || dusk) {
          const s = starMap[y * SKY + x];
          if (s) c = (s === 2 || Math.sin(tq * 2.6 + x * 1.7 + y) > 0.2) ? P.white : P.stone4;
        }
        const md = Math.hypot(u - moonX, v - moonY);
        if (md < 0.115) c = night ? P.cream : P.white;
        else if (md < 0.15 && (night || dusk)) c = P.stone4;
        const cloud = Math.sin((u * 6.5 + cx) * 1.3) + c1;
        if (cloud > 1.02 && v > 0.16 && v < 0.62) c = night ? P.water1 : dawn ? P.cream : P.stone5;
        if (weather === 'rain' && ((x * 7 + y * 13 + Math.floor(tq * 22 + y * 0.6) * 5) % 23) === 0 && v > 0.12) c = P.water5;
        if (weather === 'snow' && ((x * 11 + y * 5 + Math.floor(tq * 7) * 3 + (y >> 1)) % 19) === 0) c = P.white;
        skyTex[y * SKY + x] = packTokenHex(c);
      }
    }
  }
  // P holds CSS colour strings (room-art uses palette tokens), so texels pack on
  // the fly; geometry only packs a handful per frame (sky strip + doorway).
  const packTokenHex = packHex;

  // ---- sprites (composed from room-art; sheet frames override the farmer) ----
  let sprites = null;
  let sheetFrames = null; // Map "group.pose" -> { w, h, data } read from farmer_sleep.png
  /**
   * Read the packed frames out of a loaded farmer_sleep.png image once, so the
   * billboard pass can blit them like any other sprite. A failed or missing
   * image simply leaves `sheetFrames` null and the pixel grids are used.
   */
  function ingestSheet(state) {
    if (!state || !state.ready || !state.image || typeof document === 'undefined') return false;
    if (sheetFrames) return true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = SLEEP_SHEET.width; canvas.height = SLEEP_SHEET.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(state.image, 0, 0, SLEEP_SHEET.width, SLEEP_SHEET.height);
      const px = ctx.getImageData(0, 0, SLEEP_SHEET.width, SLEEP_SHEET.height).data;
      const map = new Map();
      const forFrame = (col, row) => {
        const data = new Uint32Array(SLEEP_SHEET.frameW * SLEEP_SHEET.frameH);
        for (let y = 0; y < SLEEP_SHEET.frameH; y++) for (let x = 0; x < SLEEP_SHEET.frameW; x++) {
          const si = ((row * SLEEP_SHEET.frameH + y) * SLEEP_SHEET.width + col * SLEEP_SHEET.frameW + x) * 4;
          const a = px[si + 3];
          data[y * SLEEP_SHEET.frameW + x] = a
            ? (((a << 24) | (px[si + 2] << 16) | (px[si + 1] << 8) | px[si]) >>> 0) : 0;
        }
        return { w: SLEEP_SHEET.frameW, h: SLEEP_SHEET.frameH, data };
      };
      for (const group of Object.keys(SLEEP_POSES)) {
        for (const pose of Object.keys(SLEEP_POSES[group])) {
          const [col, row] = SLEEP_POSES[group][pose];
          map.set(`${group}.${pose}`, forFrame(col, row));
        }
      }
      sheetFrames = map;
      sprites = null;
      return true;
    } catch { return false; }
  }
  function buildSprites() {
    const make = (g) => ({ w: g.w, h: g.h, data: g.data });
    const bedVariants = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => make(bedSprite(P, v)));
    sprites = {
      bed: bedVariants,
      nightstand: make(nightstandSprite(P, true)),
      nightstandOff: make(nightstandSprite(P, false)),
      table: make(tableSprite(P)),
      chest: make(chestSprite(P)),
      stove: make(stoveSprite(P)),
      plant: make(plantSprite(P)),
      // Room props and farmer poses: the loaded sheet's frames when available,
      // otherwise the identical pixel grids drawn in memory.
      farmer: new Map(),
      props: new Map()
    };
    for (const group of Object.keys(SLEEP_POSES)) {
      for (const pose of Object.keys(SLEEP_POSES[group])) {
        const key = `${group}.${pose}`;
        const frame = sheetFrames?.get(key) || sleepFrame(P, SLEEP_POSES[group][pose][0], SLEEP_POSES[group][pose][1]);
        if (group === 'room') sprites.props.set(pose, frame);
        else sprites.farmer.set(key, frame);
      }
    }
  }

  // ---- buffers ---------------------------------------------------------------
  const cam = createCamera(320, 180);
  let BW = 320, BH = 180;
  let out32 = new Uint32Array(BW * BH);
  // Every per-pixel buffer is re-sized together with the output so a taller
  // portrait buffer (180x390) never reads past the end of a landscape array.
  let zbuf = new Float32Array(BW * BH);
  let wxA = new Float32Array(BW * BH), wyA = new Float32Array(BW * BH), wzA = new Float32Array(BW * BH);
  let surfA = new Uint8Array(BW * BH); // 0 bg, 1 floor, 2 back, 3 left, 4 right, 5 ceiling, 6 sky, 7 doorway, 10 sprite
  let imageData = null;
  let rgba32 = null;
  const track = new Float64Array(6);
  const pTmp = { x: 0, y: 0, depth: 0, scale: 0 };
  const shadowCache = new Map();
  const lookOut = {};

  function ensureBuffers(w, h) {
    if (w === BW && h === BH && imageData) return;
    BW = w; BH = h;
    cam.width = w; cam.height = h;
    out32 = new Uint32Array(BW * BH);
    zbuf = new Float32Array(BW * BH);
    wxA = new Float32Array(BW * BH); wyA = new Float32Array(BW * BH); wzA = new Float32Array(BW * BH);
    surfA = new Uint8Array(BW * BH);
    imageData = typeof ImageData !== 'undefined'
      ? new ImageData(new Uint8ClampedArray(BW * BH * 4), BW, BH)
      : { data: new Uint8ClampedArray(BW * BH * 4), width: BW, height: BH };
    rgba32 = new Uint32Array(imageData.data.buffer);
  }

  // ---- passes ----------------------------------------------------------------
  function geometryPass(doorOpen, calendar = null) {
    const c = cam, RW = room.width, RD = room.depth, RH = room.height;
    const F = c.focal, ox = c.px, oy = c.py, oz = c.pz;
    const rx = c.rx, ry = c.ry, rz = c.rz, ux = c.ux, uy = c.uy, uz = c.uz;
    const fx = c.fx, fy = c.fy, fz = c.fz;
    const cx = c.cx, cy = c.cy;
    const win = { x0: Math.round(room.window.x0 * T), x1: Math.round(room.window.x1 * T), y0: Math.round(room.window.y0 * T), y1: Math.round(room.window.y1 * T) };
    const door = { x0: Math.round(room.door.x0 * T), x1: Math.round(room.door.x1 * T), y1: Math.floor(room.door.height * T) };
    const rug = { x0: Math.round(room.rug.x0 * T), x1: Math.round(room.rug.x1 * T), z0: Math.round(room.rug.z0 * T), z1: Math.round(room.rug.z1 * T) };
    const baseBack = walls[doorOpen ? 1 : 0].back;
    let back = baseBack;
    if (calendar) {
      const progress = clamp(Number(calendar.progress) || 0, 0, 1);
      const step = Math.round(progress * 8);
      const fromDay = Math.max(1, Math.floor(Number(calendar.fromDay) || 1));
      const toDay = Math.max(1, Math.floor(Number(calendar.toDay) || fromDay + 1));
      const base = `${doorOpen ? 1 : 0}:${fromDay}:${toDay}`;
      if (tex.calendarBase !== base) {
        tex.calendarBacks.clear();
        tex.calendarBase = base;
      }
      const key = `${base}:${step}`;
      if (!tex.calendarBacks.has(key)) {
        const layer = calendarWallTexture(P, room, { fromDay, toDay, progress: step / 8 });
        const data = new Uint32Array(baseBack.data);
        for (let y = 0; y < layer.h; y++) {
          const src = y * layer.w, dst = (layer.y0 + y) * baseBack.w + layer.x0;
          for (let x = 0; x < layer.w; x++) if (layer.data[src + x] !== 0) data[dst + x] = layer.data[src + x];
        }
        tex.calendarBacks.set(key, { w: baseBack.w, h: baseBack.h, data });
      }
      back = tex.calendarBacks.get(key);
    }
    const left = tex.left, right = tex.right, floorT = tex.floor, rugT = tex.rug, ceilT = tex.ceiling;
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
            const rx2 = Math.min(rugT.w - 1, fxp - rug.x0), rz2 = Math.min(rugT.h - 1, fzp - rug.z0);
            color = rugT.data[rz2 * rugT.w + rx2];
          } else color = floorT.data[((fzp & 63) << 6) | (fxp & 63)];
          if (fxp === 0 || fzp === 0) color = packTokenHex(P.wood1);
        } else if (surf === 5) {
          const fxp = (wxp * T) | 0, fzp = (wzp * T) | 0;
          color = ceilT.data[((fzp & 63) << 6) | (fxp & 63)];
        } else if (surf === 2) {
          const xPX = (wxp * T) | 0, yPX = (wyp * T) | 0;
          color = back.data[Math.min(back.h - 1, yPX) * back.w + Math.min(back.w - 1, xPX)];
          if (color === 0) {
            if (xPX >= win.x0 && xPX < win.x1 && yPX >= win.y0 && yPX < win.y1) surf = 6;
            else surf = 7;
          }
        } else if (surf === 3) {
          const u = (wzp * T) | 0, yPX = (wyp * T) | 0;
          color = left.data[Math.min(left.h - 1, yPX) * Dpx + Math.min(Dpx - 1, u)];
        } else {
          const u = ((RD - wzp) * T) | 0, yPX = (wyp * T) | 0;
          color = right.data[Math.min(right.h - 1, yPX) * Dpx + Math.min(Dpx - 1, u)];
        }
        out32[i] = color;
        zbuf[i] = best * F;
        surfA[i] = surf;
      }
    }
  }

  function skyPass(doorOpen, look) {
    const win = room.window, door = room.door;
    const wx0 = Math.round(win.x0 * T), wx1 = Math.round(win.x1 * T);
    const wy0 = Math.round(win.y0 * T), wy1 = Math.round(win.y1 * T);
    const dx0 = Math.round(door.x0 * T), dx1 = Math.round(door.x1 * T), dy1 = Math.floor(door.height * T);
    const ww = Math.max(1, wx1 - wx0), wh = Math.max(1, wy1 - wy0);
    const flood = look.flood || 0;
    for (let i = 0; i < BW * BH; i++) {
      const s = surfA[i];
      if (s === 6) {
        const u = clamp((wxA[i] * T - wx0) / ww, 0, 0.9999);
        const v = clamp(1 - (wyA[i] * T - wy0) / wh, 0, 0.9999);
        out32[i] = skyTex[((v * (SKY - 1)) | 0) * SKY + ((u * (SKY - 1)) | 0)];
      } else if (s === 7) {
        // The open doorway: the evening sky over the porch path. `flood` washes
        // it to bright morning light at dawn.
        const u = clamp((wxA[i] * T - dx0) / Math.max(1, dx1 - dx0), 0, 0.9999);
        const v = clamp(wyA[i] / Math.max(0.01, dy1 / T), 0, 0.9999);
        let c;
        if (v > 0.74) {
          c = packTokenHex(u > 0.3 && u < 0.7 ? P.sand : P.grass3);
        } else {
          const sv = clamp(0.55 + v * 0.4, 0, 0.9999);
          c = skyTex[((sv * (SKY - 1)) | 0) * SKY + ((u * (SKY - 1)) | 0)];
        }
        if (flood > 0.01) {
          c = mixPacked(c, packTokenHex(P.cream), clamp(flood * 0.8, 0, 0.8));
        }
        out32[i] = c;
      }
    }
  }
  function mixPacked(a, b, k) {
    const r = (a & 255) + (((b & 255) - (a & 255)) * k);
    const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * k);
    const bl = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * k);
    return ((255 << 24) | ((bl | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
  }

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

  function bakeShadow(w, h) {
    const data = new Uint32Array(w * h);
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = ((x - cx) / (w / 2)) ** 2 + ((y - cy) / (h / 2)) ** 2;
      if (d < 1) data[y * w + x] = (Math.round(96 * (1 - d)) << 24) >>> 0;
    }
    return { w, h, data };
  }
  function drawShadow(cxw, czw, rxw, rzw, strength = 1) {
    if (!projectWorld(cxw, 0, czw, pTmp)) return;
    const k = pTmp.scale / T;
    const w = Math.max(2, Math.round(rxw * 2 * k)), h = Math.max(2, Math.round(rzw * 2 * k * 0.8));
    const key = `${w}x${h}`;
    let sh = shadowCache.get(key);
    if (!sh) { sh = bakeShadow(w, h); if (shadowCache.size > 48) shadowCache.clear(); shadowCache.set(key, sh); }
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

  function drawBillboard(sprite, baseX, baseZ, baseY = 0, opts = {}) {
    if (!sprite) return;
    if (!projectWorld(baseX, baseY, baseZ, pTmp)) return;
    // Quantise the sprite scale to quarter art-pixel steps so it almost never changes.
    // Quarter-step quantised projection scale, times the sprite's own size
    // factor (the composed bed is drawn 1.15x larger than its 1:1 art pixels).
    const k = Math.max(0.25, Math.round((pTmp.scale / T) * 4) / 4) * (opts.scaleMul || 1);
    const destW = sprite.w * k, destH = sprite.h * k;
    const x0 = Math.round(pTmp.x - destW / 2);
    const y0 = Math.round(pTmp.y - destH - (opts.lift || 0));
    const depth = pTmp.depth - 0.02;
    const invK = 1 / k;
    const wpp = pTmp.depth / cam.focal / T;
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
        wyA[i] = baseY + ry * o + uy * up;
        wzA[i] = baseZ + rz * o + uz * up;
      }
    }
  }

  // ---- lighting ---------------------------------------------------------------
  // Integer-clamped output: every channel is multiplied by the summed light and
  // clamped to 0..255 once. A small LUT of 0..2.99 rounded to 1/32 covers the
  // usual range, so the inner loops stay cheap on a throttled phone.
  const LUT_SIZE = 96; // light * 32, index 0..95
  const lut = new Uint8Array(LUT_SIZE * 256);
  function buildLut() {
    for (let li = 0; li < LUT_SIZE; li++) {
      const l = li / 32;
      for (let c = 0; c < 256; c++) {
        const v = (c * l) | 0;
        lut[li * 256 + c] = v > 255 ? 255 : v;
      }
    }
  }
  buildLut();

  function lightPass(look, t, dimAmount, lampDim = 0, reduced = false) {
    const flick = reduced ? 1 : 1 + 0.06 * Math.sin(t * 11.3) + 0.035 * Math.sin(t * 17.7 + 1.3);
    const lampK = (look.lamp || 0) * 1.35 * flick * (1 - clamp(Number(lampDim) || 0, 0, 1));
    const L = room.lamp || DEFAULT_ROOM.lamp, lx = L[0], ly = L[1], lz = L[2];
    const shaftK = look.shaft || 0;
    const sc = look.shaftColor === 'gold' ? LIGHT.gold : look.shaftColor === 'dusk' ? LIGHT.dusk : LIGHT.moon;
    const firePos = room.fire || DEFAULT_ROOM.fire;
    const fireFlicker = reduced ? 0.7 : (0.55 + 0.25 * Math.sin(t * 13.1) + 0.15 * Math.sin(t * 23.7));
    const fireK = (look.fire != null ? look.fire : 1) * (look.lamp > 0.2 ? 0.85 : 0.65) * fireFlicker;
    const fx = firePos[0], fy = firePos[1], fz = firePos[2];
    const wx0 = room.window.x0, wx1 = room.window.x1;
    const wyMid = (room.window.y0 + room.window.y1) / 2, wxMid = (wx0 + wx1) / 2;
    const skew = 0.26, spread = 0.2, shaftLen = 2.4, shaftLenInv = 1 / 2.4;
    const fL = look.focusFrom ?? 0, fR = look.focusTo ?? 99, dimK = look.dim ?? 0;
    const vig = look.vignette ?? 0.3;
    const ambR = look.amb[0], ambG = look.amb[1], ambB = look.amb[2];
    const g0 = LIGHT.gold[0], g1 = LIGHT.gold[1], g2 = LIGHT.gold[2];
    const f0 = LIGHT.fire[0] * 0.42, f1 = LIGHT.fire[1] * 0.42, f2 = LIGHT.fire[2] * 0.42;
    const s0 = sc[0] * shaftK, s1 = sc[1] * shaftK, s2 = sc[2] * shaftK;
    const vigW = BW / 2, vigH = BH / 2;
    const doShaft = shaftK > 0.001;
    const doDim = dimK > 0.001;
    const doLamp = lampK > 0.001;
    const lampD = 1.2, fireD = 2.4;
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
        if (doLamp) {
          const ax = wxp - lx, ay = wyp - ly, az = wzp - lz;
          const att = lampK / (1 + (ax * ax + ay * ay + az * az) * lampD);
          lr += att * g0; lg += att * g1; lb += att * g2;
        }
        {
          const ax = wxp - fx, ay = wyp - fy, az = wzp - fz;
          const att = fireK / (1 + (ax * ax + ay * ay + az * az) * fireD);
          lr += att * f0; lg += att * f1; lb += att * f2;
        }
        if (doShaft) {
          let att = 0;
          if (s === 2) {
            const ddx = (wxp - wxMid) * 0.8, ddy = wyp - wyMid;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < 1) att = 0.34 * (1 - d2);
          } else if (s !== 6 && s !== 7 && wzp >= -0.02 && wzp <= shaftLen) {
            const u = wxp - skew * wzp;
            if (u >= wx0 && u <= wx1 + spread * wzp) {
              const k = 1 - wzp * shaftLenInv;
              att = (s === 1 ? 1 : 0.62) * k * k * 0.92;
            }
          }
          if (att > 0.0005) { lr += att * s0; lg += att * s1; lb += att * s2; }
        }
        if (look.flood > 0.01 && s !== 6) {
          const fk = look.flood;
          lr += fk * 0.32; lg += fk * 0.28; lb += fk * 0.18;
        }
        const nx = (x - vigW) / vigW;
        const v = vy * (1 - vig * nx * nx * 0.7);
        lr *= v; lg *= v; lb *= v;
        if (doDim && dimAmount > 0.001) {
          const z = zbuf[i];
          let f = 1;
          if (fL > 0 && z < fL) { const ff = (z - fL * 0.55) / (fL * 0.45); if (ff < f) f = ff; }
          if (fR < 90 && z > fR) { const ff = 1 - (z - fR) * 0.72; if (ff < f) f = ff; }
          if (f < 0.999) {
            const k = (f < 0 ? 1 : 1 - f) * dimK * dimAmount;
            lr += (lr * 0.32 - lr) * k; lg += (lg * 0.32 - lg) * k; lb += (lb * 0.34 - lb) * k;
          }
        }
        const c = out32[i];
        const r = lutIdx(lr), g = lutIdx(lg), b = lutIdx(lb);
        out32[i] = (255 << 24) | (lut[b * 256 + ((c >> 16) & 255)] << 16)
          | (lut[g * 256 + ((c >> 8) & 255)] << 8) | lut[r * 256 + (c & 255)];
      }
    }
  }
  function lutIdx(v) {
    if (v <= 0) return 0;
    const idx = (v * 32) | 0;
    return idx >= LUT_SIZE ? LUT_SIZE - 1 : idx;
  }

  // Low-quality phones keep the authored ambient colour grade but omit the
  // per-pixel point-light/shaft/focus math. Silhouettes, shadows, lamp sprites
  // and all choreography remain intact; the expensive full shader is retained
  // for Normal quality.
  function lowQualityLightPass(look) {
    const ri = lutIdx(look.amb[0]), gi = lutIdx(look.amb[1]), bi = lutIdx(look.amb[2]);
    for (let i = 0; i < out32.length; i++) {
      if (surfA[i] === 0) continue;
      const c = out32[i];
      out32[i] = (255 << 24) | (lut[bi * 256 + ((c >> 16) & 255)] << 16)
        | (lut[gi * 256 + ((c >> 8) & 255)] << 8) | lut[ri * 256 + (c & 255)];
    }
  }

  function dustPass(look, t, reduced = false) {
    if (reduced) return;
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
      out32[i] = ((255 << 24) | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;
    }
  }

  // ---- frame composition -------------------------------------------------------
  /**
   * Render one frame of the interior diorama.
   * `frame`: see the header. Returns the reusable ImageData.
   */
  function renderRoom(frame) {
    if (!sprites) buildSprites();
    setRoom(frame.room);
    const bufW = frame.width || BW, bufH = frame.height || BH;
    ensureBuffers(bufW, bufH);
    const def = frame.camera && typeof frame.camera === 'object' ? frame.camera : null;
    const fov = def ? sampleCameraKeys(def.keys, frame.t, def.fov || 42, track) : 42;
    if (def) {
      setCamera(cam, track[0], track[1], track[2], track[3], track[4], track[5], fov, BW, BH);
      if (Array.isArray(def.snap)) snapCamera(cam, def.snap[0], def.snap[1], def.snap[2]);
    }
    // Look track: numeric/array fields interpolate; string fields (sky,
    // shaftColor) pick the key at or before t.
    const look = sampleLook(frame.look, frame.t, lookOut);
    const weather = frame.weather || 'sun';
    const clock = frame.clock || 0;
    buildSky(look, clock, weather);
    const doorOpen = !!frame.doorOpen;
    geometryPass(doorOpen, frame.calendar || null);
    skyPass(doorOpen, look);
    for (const sc of SHADOWS) drawShadow(sc[0], sc[1], sc[2], sc[3]);
    if (frame.doorOpen && frame.doorLight) drawShadow(5.35, 1.6, 0.5, 0.5, 0);
    // Collect billboards, sort far-to-near by view depth.
    const items = [];
    const push = (sprite, x, z, extra) => {
      if (!sprite) return;
      const baseY = extra?.baseY || 0;
      const dx = x - cam.px, dy = baseY - cam.py, dz = z - cam.pz;
      items.push({ sprite, x, z, baseY, depth: dx * cam.fx + dy * cam.fy + dz * cam.fz, extra });
    };
    push(sprites.stove, LAYOUT.stove[0], LAYOUT.stove[1]);
    const bedVariant = frame.bedVariant || 0;
    push(sprites.bed[bedVariant] || sprites.bed[0], LAYOUT.bed[0], LAYOUT.bed[1], { scaleMul: BED_SCALE });
    push(frame.lampLit === false ? sprites.nightstandOff : sprites.nightstand, LAYOUT.nightstand[0], LAYOUT.nightstand[1]);
    push(sprites.table, LAYOUT.table[0], LAYOUT.table[1]);
    push(sprites.chest, LAYOUT.chest[0], LAYOUT.chest[1]);
    push(sprites.plant, LAYOUT.plant[0], LAYOUT.plant[1]);
    if (frame.hatOnHook) push(sprites.props.get('hatHook'), (room.hatHook?.[0] ?? 4.66), 0.04, { baseY: Math.max(0, (room.hatHook?.[1] ?? 2.06) - 1.65), yBase: true });
    if (frame.toolsDropped) push(sprites.props.get('tools'), 5.55, 1.35);
    if (frame.bootsDropped) push(sprites.props.get('boots'), 4.75, 1.55);
    if (frame.farmer) {
      const f = frame.farmer;
      const key = `${f.group}.${f.pose}`;
      const sprite = sprites.farmer.get(key) || sprites.farmer.get('bedtime.sit');
      push(sprite, f.x, f.z, { lift: f.lift || 0 });
    }
    items.sort((a, b) => b.depth - a.depth);
    for (const it of items) drawBillboard(it.sprite, it.x, it.z, it.baseY, it.extra || {});
    if (frame.lowQuality) lowQualityLightPass(look);
    else lightPass(look, clock, frame.dimAmount != null ? frame.dimAmount : 1, frame.lampDim || 0, !!frame.reduced);
    dustPass(look, clock, !!frame.reduced || !!frame.lowQuality);
    rgba32.set(out32);
    return imageData;
  }

  /**
   * Sample a look track at progress t. Numeric and array fields lerp between
   * keys (via blend below); string fields (sky / shaftColor / weather) take the
   * key at or before t so the sky changes cleanly at its key.
   */
  function sampleLook(trackDef, t, out) {
    for (const k of Object.keys(out)) delete out[k];
    Object.assign(out, DEFAULT_LOOK);
    if (!trackDef || !Array.isArray(trackDef.keys) || !trackDef.keys.length) return out;
    const keys = trackDef.keys;
    if (keys.length === 1) { Object.assign(out, keys[0]); return out; }
    const p = clamp(t, 0, 1);
    let i = 0;
    while (i < keys.length - 2 && p > keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1];
    const span = Math.max(1e-9, b.t - a.t);
    const k = ease(b.ease || 'inOutSine', clamp((p - a.t) / span, 0, 1));
    for (const key of Object.keys(b)) {
      if (key === 't' || key === 'ease') continue;
      const va = a[key], vb = b[key];
      if (typeof vb === 'number' && typeof va === 'number') out[key] = va + (vb - va) * k;
      else if (Array.isArray(vb) && Array.isArray(va)) {
        const arr = out[key] || (out[key] = []);
        for (let j = 0; j < vb.length; j++) arr[j] = (va[j] ?? 0) + ((vb[j] ?? 0) - (va[j] ?? 0)) * k;
      } else out[key] = vb;
    }
    // String fields switch at the key boundary when the two keys differ (the
    // sky type / shaft colour never cross-fade), otherwise hold.
    for (const key of Object.keys(b)) {
      if (typeof b[key] === 'string') out[key] = k >= 0.5 ? b[key] : (a[key] ?? b[key]);
    }
    return out;
  }

  return {
    renderRoom, setRoom, buildSprites, ingestSheet,
    get imageData() { return imageData; },
    get width() { return BW; }, get height() { return BH; }, cam
  };
}

// Re-exported for tests/tools that want the same sheet lookup as the diorama.
export { SLEEP_POSES, sampleLookKeys };

// =============================================================================
// Stage: the bridge between the cutscene director's viewState and the diorama.
// Owns the offscreen buffer, the optional farmer_sleep.png image, and the
// per-frame staging (sleeper pose, hat on hook, open door, weather, calendar).
// `view.js` calls stage.draw(view, realDt) for interior segments; a missing
// sheet or a canvas error falls back to the flat cover.
// =============================================================================

import { cutsceneBuffer, cutsceneScale } from './projection.js';
import { loadFarmerSheet } from '../art/sheets.js';

const SHEET_CACHE = new Map();
function sheetFor(theme) {
  // One load attempt per page; failures are remembered so nothing retries.
  const key = SLEEP_SHEET.src;
  if (!SHEET_CACHE.has(key)) SHEET_CACHE.set(key, loadFarmerSheet({ layout: SLEEP_SHEET }));
  return SHEET_CACHE.get(key);
}

/**
 * Create the stage. `getState()` returns { theme, room, weather, dayNumber,
 * season, phaseT } (live game info); `isReduced()` the reduced-motion flag.
 */
export function createStage({ getState, onReady = () => {} } = {}) {
  const state0 = getState?.() || {};
  let theme = state0.theme || readTheme();
  let diorama = null;
  let sheetState = null;
  let sheetRequested = false;
  let buffer = null;
  let bufferCtx = null;
  let lastW = 0, lastH = 0, lastScale = 0;
  let clock = 0;
  let lastPerf = { renderMs: 0, uploadMs: 0, presentMs: 0 };
  const dim = { amount: 0 };
  // Transition memory so cues (sit, lie, flop, lamp click) read naturally from
  // the segment progress without the director sending each pose.
  let lastSegment = '';
  let segStartClock = 0;
  let segT = 0;
  let cueMemory = {};

  function ensureDiorama() {
    if (!diorama) {
      diorama = createDiorama(theme, {});
      if (sheetState?.ready) diorama.ingestSheet(sheetState);
    }
    return diorama;
  }
  function requestSheet() {
    if (sheetRequested) return;
    sheetRequested = true;
    sheetFor(theme).then((st) => {
      sheetState = st;
      if (diorama && st?.ready) diorama.ingestSheet(st);
      onReady(st);
    }).catch(() => {});
  }
  function warm() { requestSheet(); }

  function resize(canvas, cssW, cssH) {
    const state = getState?.() || state0;
    const full = cutsceneBuffer(cssW, cssH);
    // Low quality uses a compact 40 px short-side target on phones, then
    // integer nearest-neighbour enlargement preserves framing while keeping the
    // per-pixel raycast buffer tiny. Normal retains 180 px and the full shader.
    const b = state.quality === 'low'
      ? { width: Math.max(32, Math.floor(full.width / 4.5)), height: Math.max(32, Math.floor(full.height / 4.5)) }
      : full;
    const scale = cutsceneScale(b.width, b.height, cssW, cssH);
    // Mirror the main renderer: device pixel ratio capped at 2, so one buffer
    // pixel lands on an exact whole number of backing-store pixels (scale*dpr)
    // and the CSS box is an integer multiple of the buffer (scale CSS px).
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const bw = Math.round(b.width * scale * dpr), bh = Math.round(b.height * scale * dpr);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    canvas.style.width = `${b.width * scale}px`;
    canvas.style.height = `${b.height * scale}px`;
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.margin = 'auto';
    if (lastW !== b.width || lastH !== b.height) {
      lastW = b.width; lastH = b.height;
      buffer = buffer || document.createElement('canvas');
      buffer.width = b.width; buffer.height = b.height;
      bufferCtx = buffer.getContext('2d');
      bufferCtx.imageSmoothingEnabled = false;
    }
    lastScale = scale * dpr;
    return { width: b.width, height: b.height, scale: lastScale, cssScale: scale };
  }

  /**
   * Compose the staged state for a director viewState. Returns the frame
   * descriptor passed to diorama.renderRoom(), or null when the view is not an
   * interior shot (world camera / day card / off mode).
   */
  function frameFor(view, realDt) {
    const live = getState?.() || {};
    const interior = view.interior;
    if (!interior || view.mode === 'off' || !interior.camera) return null;
    const seg = interior.segmentId || view.segmentId || '';
    if (seg !== lastSegment) {
      lastSegment = seg;
      segStartClock = clock;
      segT = 0;
      cueMemory = {};
    }
    // Cues seen so far in this segment (from the director's per-segment list).
    const localT = clamp(view.segmentT || 0, 0, 1);
    const cues = interior.cues || [];
    const passed = (name) => {
      const c = cues.find((x) => x.cue === name);
      if (!c) return false;
      // Cue offsets are absolute times inside the show; segment start is the
      // first cue's anchor, so compare normalized progress instead.
      const dur = Math.max(1e-6, (cues[cues.length - 1]?.at ?? 0) - (cues[0]?.at ?? 0));
      void dur;
      return view.elapsed + 1e-6 >= c.at;
    };
    const now = passed;
    const room = live.room || state0.room || DEFAULT_ROOM;
    const look = interior.look || null;
    const timed = interior.timed || {};
    const elapsedInSeg = view.segmentElapsed ?? (view.elapsed - (timed.start || 0));
    const scene = {
      weather: live.weather || 'sun',
      hatOnHook: false, toolsDropped: false, bootsDropped: false,
      doorOpen: false, bedVariant: 0, farmer: null,
      dimAmount: 1, lampLit: true, lampDim: 0
    };
    // Per-shot staging. Cues drive the poses; everything is a pure function of
    // elapsed time so skipping and fast-forward land in the right pose.
    if (seg === 'wide') {
      scene.doorOpen = !now('doorClose');
      scene.hatOnHook = now('toolRack');
      if (now('enter')) {
        const k = clamp((elapsedInSeg - relCue(cues, 'enter', timed) * (timed.dur || 1)) / Math.max(0.2, (timed.dur || 1) * 0.55), 0, 1);
        scene.farmer = { group: 'bedhead', pose: 'stand', x: 5.35 - k * 0.25, z: 0.72 + k * 0.35 };
      }
    } else if (seg === 'toBed') {
      scene.hatOnHook = now('hangHat');
      if (now('sit')) {
        // Sitting on the bed edge: yawn while seated.
        const yawn = now('yawn');
        scene.bedVariant = 1;
        scene.farmer = { group: yawn ? 'bedtime' : 'bedtime', pose: yawn ? 'yawn' : 'sit', x: 1.55, z: 1.62 };
      } else {
        // Walk from the door to the bed; hang the hat on the way past.
        const sitAt = cues.find((c) => c.cue === 'sit')?.at ?? timed.end;
        const k = clamp((view.elapsed - timed.start) / Math.max(0.2, sitAt - timed.start), 0, 1);
        scene.bedVariant = 0;
        scene.farmer = { group: 'bedhead', pose: 'stand', x: 5.0 - k * 3.25, z: 1.6 - k * 0.15 };
      }
    } else if (seg === 'bedCloseUp') {
      const segDur = Math.max(0.2, timed.dur || 1);
      const tLocal = clamp(interior.tFixed != null ? interior.tFixed : elapsedInSeg / segDur, 0.001, 1);
      const lieAt = relCue(cues, 'lieDown', timed);
      const pullAt = relCue(cues, 'blanketPull', timed);
      const lampAt = relCue(cues, 'lampOff', timed);
      if (tLocal < lieAt) { scene.bedVariant = 1; scene.farmer = { group: 'bedtime', pose: 'lie', x: 1.55, z: 1.62 }; }
      else if (tLocal < pullAt) { scene.bedVariant = 1; }
      else if (tLocal < lampAt) { scene.bedVariant = 5; }
      else { scene.bedVariant = 8; }
      scene.lampDim = tLocal >= lampAt ? 1 : 0;
      scene.lampLit = scene.lampDim < 1;
    } else if (seg === 'highWide') {
      scene.doorOpen = !now('doorClose');
      scene.toolsDropped = now('dropTools');
      scene.bootsDropped = now('bootsOff');
      scene.lampLit = now('lampOn');
      scene.lampDim = scene.lampLit ? 0 : 1;
      if (now('stumble') && !now('bootsOff')) scene.farmer = { group: 'flop', pose: 'step', x: 5.2, z: 2.4 };
      else if (now('lampOn')) scene.farmer = { group: 'bedhead', pose: 'stand', x: 4.45, z: 1.95 };
      scene.bedVariant = 0;
    } else if (seg === 'flop') {
      scene.toolsDropped = true; scene.bootsDropped = true; scene.hatOnHook = true;
      scene.lampLit = true; scene.lampDim = 0;
      const segDur = Math.max(0.2, timed.dur || 1);
      const tLocal = clamp(interior.tFixed != null ? interior.tFixed : elapsedInSeg / segDur, 0.001, 1);
      const yawnAt = relCue(cues, 'bigYawn', timed);
      const flopAt = relCue(cues, 'flop', timed);
      const bounceAt = relCue(cues, 'bedBounce', timed);
      if (tLocal < yawnAt) scene.farmer = { group: 'flop', pose: 'step', x: 3.4 - tLocal * 2.0, z: 2.9 - tLocal * 0.9 };
      else if (tLocal < flopAt) scene.farmer = { group: 'flop', pose: 'yawn', x: 2.3, z: 1.9 };
      else if (tLocal < flopAt + 0.04) scene.bedVariant = 3;
      else if (tLocal < Math.max(bounceAt, flopAt + 0.06)) scene.bedVariant = 4;
      else scene.bedVariant = 8;
    } else if (seg === 'dawn') {
      const segDur = Math.max(0.2, timed.dur || 1);
      const tLocal = clamp(interior.tFixed != null ? interior.tFixed : elapsedInSeg / segDur, 0.001, 1);
      const stirAt = relCue(cues, 'stir', timed) || relCue(cues, 'bedhead', timed);
      const stretchAt = relCue(cues, 'stretch', timed);
      const sitAt = relCue(cues, 'sitUp', timed);
      const slideAt = relCue(cues, 'blanketSlide', timed);
      scene.bedVariant = 8;
      if (tLocal >= sitAt) {
        scene.bedVariant = 7;
        scene.farmer = { group: 'bedhead', pose: tLocal >= slideAt ? 'rubEyes' : 'stretch', x: 1.72, z: 1.72 };
      } else if (tLocal >= stretchAt) {
        scene.bedVariant = 6;
        scene.farmer = { group: 'dawn', pose: 'stretch', x: 1.62, z: 1.72 };
      } else if (tLocal >= stirAt) {
        scene.bedVariant = 8;
        scene.farmer = { group: 'dawn', pose: 'stir', x: 1.45, z: 1.6 };
      }
    } else if (seg === 'toDoor') {
      scene.bedVariant = 7;
      const segDur = Math.max(0.2, timed.dur || 1);
      const tLocal = clamp(interior.tFixed != null ? interior.tFixed : elapsedInSeg / segDur, 0.001, 1);
      const openAt = relCue(cues, 'doorOpenBright', timed);
      scene.doorOpen = tLocal >= openAt;
      const k = clamp(tLocal / Math.max(0.05, openAt), 0, 1);
      scene.farmer = { group: 'bedhead', pose: 'stand', x: 1.95 + k * 3.15, z: 1.8 - k * 0.35 };
    } else if (seg === 'window') {
      // The Zzz glyphs are the DOM/canvas overlay from view.js, so the bed
      // sprite here is the quiet sleeper (variant 8).
      scene.bedVariant = 8;
      scene.toolsDropped = view.type === 'type2';
      scene.bootsDropped = view.type === 'type2';
      scene.hatOnHook = view.type === 'type1';
      scene.lampLit = view.type === 'type2';
      scene.lampDim = scene.lampLit ? 0 : 1;
      // Timelapse progress across the window segment drives the sky + calendar.
      const tl = interior.timelapse || null;
      scene.timelapse = tl ? clamp((view.segmentT - (tl.from || 0)) / Math.max(1e-6, (tl.to ?? 1) - (tl.from || 0)), 0, 1) : 0;
      scene.calendarFlip = tl ? scene.timelapse >= (tl.calendarFlip ?? 0.5) : false;
      const flipAt = tl?.calendarFlip ?? 0.5;
      const calendarProgress = clamp((scene.timelapse - (flipAt - 0.12)) / 0.24, 0, 1);
      const nextDay = Math.max(1, Number(view.day?.day || live.dayNumber) || 1);
      const fromDay = Math.max(1, Number(view.day?.previousDay) || nextDay - 1);
      scene.calendar = { fromDay, toDay: nextDay, progress: calendarProgress };
    }
    const dayNum = live.dayNumber || 1;
    const frame = {
      width: lastW || 320, height: lastH || 180,
      room, camera: interior.camera, look, t: interior.tFixed != null ? interior.tFixed : (view.reduced ? 1 : view.segmentT), clock,
      timelapse: scene.timelapse || 0, weather: scene.weather, day: dayNum,
      doorOpen: scene.doorOpen, hatOnHook: scene.hatOnHook,
      toolsDropped: scene.toolsDropped, bootsDropped: scene.bootsDropped,
      bedVariant: scene.bedVariant, farmer: scene.farmer,
      dimAmount: scene.dimAmount, reduced: !!view.reduced, lowQuality: live.quality === 'low',
      lampLit: scene.lampLit, lampDim: scene.lampDim, calendarFlip: scene.calendarFlip, calendar: scene.calendar
    };
    return frame;
  }
  function relCue(cues, name, timed) {
    const c = cues.find((x) => x.cue === name);
    if (!c || !timed || !timed.dur) return 0;
    return clamp((c.at - timed.start) / timed.dur, 0, 1);
  }

  /**
   * Draw a frame for the director viewState into `canvas` (full bleed). Returns
   * true when the diorama drew (interior), false for world / card frames.
   */
  function draw(view, realDt, canvas, cssW, cssH) {
    clock += Math.max(0, Math.min(0.25, realDt || 0));
    const frame = frameFor(view, realDt);
    if (!frame) return false;
    requestSheet();
    const d = ensureDiorama();
    const sz = resize(canvas, cssW, cssH);
    frame.width = sz.width; frame.height = sz.height;
    const now = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
    let t0 = now();
    const img = d.renderRoom(frame);
    let t1 = now();
    bufferCtx.putImageData(img, 0, 0);
    let t2 = now();
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(buffer, 0, 0, sz.width, sz.height, 0, 0, sz.width * sz.scale, sz.height * sz.scale);
    let t3 = now();
    lastPerf = { renderMs: t1 - t0, uploadMs: t2 - t1, presentMs: t3 - t2 };
    return true;
  }

  return {
    warm, draw, resize, frameFor,
    get performance() { return { ...lastPerf }; },
    refreshTheme: (next) => {
      theme = next || readTheme();
      diorama = null; // rebuilt lazily with the new palette
    },
    get sheet() { return sheetState; },
    get clock() { return clock; }
  };
}
