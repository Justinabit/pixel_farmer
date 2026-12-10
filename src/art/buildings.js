// Pre-rendered buildings and non-blocking village/field props. Window and
// lantern rectangles are exposed so the lighting pass can align warm night
// glows to the real art rather than guessing from structure bounds.

import { seededRandom } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, softShadow, dither } from './surface.js';

export function createBuildingArt(data, theme, C) {
  const TILE = data.config.world.tile;
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(128);

  function boundsFor(st) {
    const bw = st.w * TILE, bh = st.h * TILE;
    if (st.id === 'house') return { w: bw + 16, h: bh + 32, ox: -8, oy: -16 };
    if (st.id === 'house2' || st.id === 'house3') return { w: bw + 12, h: bh + 24, ox: -6, oy: -12 };
    if (st.id === 'stall') return { w: bw + 8, h: bh + 20, ox: -4, oy: -12 };
    if (st.id === 'well') return { w: 24, h: 28, ox: -4, oy: -12 };
    return { w: 24, h: 24, ox: -4, oy: -8 };
  }

  function wallTexture(px, x, y, w, h, key) {
    dither(px, x, y, key, [
      alphaOf(R('wood', 3), 0.18), alphaOf(R('soil', 4), 0.14), alphaOf(C('--color-white'), 0.3)
    ]);
  }

  function windowFrame(px, x, y, w, h, glass, seasonal, night) {
    px(x - 1, y - 1, w + 2, h + 2, R('wood', 0));
    px(x, y, w, h, R('wood', 2));
    px(x + 1, y + 1, w - 2, h - 2, glass);
    px(x + 1, y + 1, w - 2, 1, night ? C('--color-white') : C('--color-white'));
    px(x + Math.floor(w / 2), y, 2, h, R('wood', 0));
    px(x, y + Math.floor(h / 2), w, 1, R('wood', 0));
    // Flower box beneath each window, with season-specific blooms.
    px(x - 2, y + h + 1, w + 4, 4, R('wood', 0));
    px(x - 1, y + h + 2, w + 2, 2, R('wood', 3));
    for (let i = 0; i < 4; i++) {
      px(x + i * (w / 4) + 1, y + h, 2, 2, R('foliage', 1));
      px(x + i * (w / 4) + 1, y + h - 1, 1, 1, seasonal.bloom);
    }
    if (night) px(x + 1, y + 1, 2, 2, alphaOf(C('--color-white'), 0.65));
  }

  function drawFarmhouse(px, ctx, st, b, seasonal, night, seasonName) {
    const w = b.w, h = b.h;
    const wallX = 10, wallY = 38, wallW = w - 20, wallH = h - 48;
    softShadow(px, 4, h - 8, w - 8, alphaOf(ink, 0.2));
    // Stone foundation and plaster walls with subtle speckles.
    px(wallX - 2, wallY + wallH - 8, wallW + 4, 10, R('stone', 0));
    px(wallX, wallY, wallW, wallH - 6, C('--color-cream'));
    wallTexture(px, wallX + 2, wallY + 4, wallW - 4, wallH - 12, `farm-wall|${seasonName}`);
    // Timber framing: dark posts, diagonal braces and sill beams.
    for (const x of [wallX + 2, wallX + wallW / 2 - 2, wallX + wallW - 5]) {
      px(x, wallY + 2, 4, wallH - 8, R('wood', 0));
      px(x + 1, wallY + 3, 1, wallH - 10, R('wood', 2));
    }
    for (const y of [wallY + 2, wallY + 34, wallY + wallH - 10]) {
      px(wallX + 2, y, wallW - 4, 3, R('wood', 0));
      px(wallX + 3, y, wallW - 6, 1, R('wood', 3));
    }
    for (let i = 0; i < 8; i++) {
      const yy = wallY + 8 + i * 5;
      px(wallX + 6, yy, 1, 3, R('wood', 1));
      px(wallX + 7, yy + 2, 2, 1, R('wood', 1));
      px(w - 18, yy, 1, 3, R('wood', 1));
      px(w - 20, yy + 2, 2, 1, R('wood', 1));
    }

    // Broad shingled roof with a 8px overhang and dark eave.
    for (let row = 0; row < 6; row++) {
      const rx = 2 + row * 5;
      const ry = 30 - row * 5;
      const rw = w - 4 - row * 10;
      px(rx, ry, rw, 6, R('roof', 0));
      px(rx + 1, ry, rw - 2, 4, R('roof', 1 + (row % 2)));
      px(rx + 2, ry, Math.max(3, Math.floor(rw / 3)), 1, R('roof', 4));
      for (let sx = rx + 4; sx < rx + rw - 3; sx += 9) {
        px(sx, ry + 1, 1, 3, alphaOf(R('roof', 0), 0.7));
        px(sx + 4, ry + 4, 3, 1, alphaOf(R('roof', 0), 0.45));
      }
    }
    px(2, 30, w - 4, 3, R('roof', 0));
    px(4, 30, w - 8, 1, R('roof', 4));
    if (seasonName === 'Winter') {
      px(4, 28, w - 8, 2, C('--color-white'));
      px(16, 8, w - 32, 1, C('--color-white'));
    }

    // Chimney, cap and three soft smoke puffs.
    px(w - 36, 2, 12, 28, R('stone', 0));
    px(w - 35, 3, 10, 26, R('stone', 2));
    px(w - 35, 3, 3, 26, R('stone', 4));
    px(w - 38, 0, 16, 4, R('wood', 0));
    px(w - 36, 1, 12, 1, R('stone', 4));
    for (let i = 0; i < 3; i++) {
      px(w - 33 + i * 3, -1 - i * 5, 4 + i, 3 + i, alphaOf(C('--color-white'), 0.32 - i * 0.07));
    }

    // Porch, door step, framed door and brass knob.
    px(wallX + 30, h - 18, w - 60, 8, R('wood', 0));
    px(wallX + 32, h - 17, w - 64, 5, R('wood', 3));
    px(w / 2 - 14, h - 12, 28, 5, R('stone', 0));
    px(w / 2 - 12, h - 11, 24, 3, R('stone', 3));
    px(w / 2 - 10, wallY + 42, 20, 36, R('wood', 0));
    px(w / 2 - 8, wallY + 44, 16, 34, R('wood', 2));
    px(w / 2 - 8, wallY + 44, 3, 34, R('wood', 3));
    px(w / 2 - 5, wallY + 48, 10, 9, R('wood', 1));
    px(w / 2 + 4, wallY + 64, 2, 2, C('--color-gold'));

    const glass = night ? C('--color-gold') : C('--color-sky-day');
    windowFrame(px, 20, 46, 18, 14, glass, seasonal, night);
    windowFrame(px, w - 38, 46, 18, 14, glass, seasonal, night);
    // Porch lanterns flank the door; lighting uses their real positions.
    for (const lx of [w / 2 - 22, w / 2 + 18]) {
      px(lx, wallY + 48, 4, 8, R('wood', 0));
      px(lx + 1, wallY + 49, 2, 5, night ? C('--color-gold') : C('--color-cream'));
      px(lx, wallY + 47, 4, 2, R('stone', 1));
    }
  }

  function drawCottage(px, st, b, seasonal, night, seasonName) {
    const w = b.w, h = b.h;
    const isTeal = st.id === 'house2';
    softShadow(px, 3, h - 7, w - 6, alphaOf(ink, 0.18));
    const wallY = isTeal ? 28 : 26;
    px(7, wallY, w - 14, h - wallY - 6, isTeal ? C('--color-cream') : R('stone', 3));
    wallTexture(px, 9, wallY + 3, w - 18, h - wallY - 12, `cottage-wall|${st.id}|${seasonName}`);
    if (!isTeal) {
      for (let y = wallY + 4; y < h - 10; y += 6) {
        for (let x = 9 + ((y / 6) % 2) * 5; x < w - 10; x += 11) {
          px(x, y, 8, 1, alphaOf(R('stone', 0), 0.35));
          px(x, y + 1, 1, 4, alphaOf(R('stone', 0), 0.25));
        }
      }
    }
    // Timber corners and a horizontal beam.
    px(7, wallY, 4, h - wallY - 6, R('wood', 0));
    px(w - 11, wallY, 4, h - wallY - 6, R('wood', 0));
    px(9, wallY + 22, w - 18, 3, R('wood', 0));
    px(10, wallY + 22, w - 20, 1, R('wood', 3));

    // Distinct roof shapes: steep teal gable vs low golden thatch.
    const roof = isTeal ? [R('water', 1), R('water', 2), R('water', 3), R('water', 4), R('water', 5)]
      : [R('wood', 1), R('wood', 2), C('--color-hay'), C('--color-hay'), C('--color-cream')];
    for (let row = 0; row < (isTeal ? 5 : 4); row++) {
      const inset = row * (isTeal ? 5 : 4);
      const rx = 3 + inset;
      const ry = (isTeal ? 26 : 24) - row * 5;
      px(rx, ry, w - 6 - inset * 2, 6, roof[0]);
      px(rx + 1, ry, w - 8 - inset * 2, 4, roof[2]);
      px(rx + 2, ry, Math.max(3, (w - 12 - inset * 2) / 3), 1, roof[4]);
      for (let sx = rx + 4; sx < rx + w - 10 - inset * 2; sx += 8) px(sx, ry + 1, 1, 3, alphaOf(roof[0], 0.55));
    }
    if (seasonName === 'Winter') px(5, isTeal ? 24 : 22, w - 10, 2, C('--color-white'));

    if (isTeal) {
      // Round attic window, chimney and a small lean-to.
      px(w / 2 - 5, 9, 10, 9, R('wood', 0));
      px(w / 2 - 4, 10, 8, 7, night ? C('--color-gold') : C('--color-sky-day'));
      px(w / 2, 10, 1, 7, R('wood', 0));
      px(w - 24, 0, 8, 16, R('stone', 0));
      px(w - 23, 1, 6, 14, R('stone', 3));
      px(w - 25, 0, 10, 3, R('wood', 0));
      px(w - 22, wallY + 28, 16, h - wallY - 34, R('wood', 1));
      px(w - 20, wallY + 30, 12, h - wallY - 38, R('wood', 3));
    } else {
      // Dormer, woodpile and warm shutters.
      px(w / 2 - 8, 8, 16, 14, R('wood', 0));
      px(w / 2 - 6, 10, 12, 10, night ? C('--color-gold') : C('--color-sky-day'));
      px(w / 2 - 9, 7, 18, 3, R('roof', 0));
      px(w / 2, 10, 1, 10, R('wood', 0));
      for (let i = 0; i < 3; i++) {
        px(10, h - 15 + i * 3, 14, 2, R('wood', 0));
        px(11, h - 15 + i * 3, 12, 1, R('wood', 3));
      }
      px(7, wallY + 8, 4, 12, R('water', 1));
      px(w - 11, wallY + 8, 4, 12, R('water', 1));
    }

    // Arched / plank door and two framed cottage windows.
    px(w / 2 - 7, h - 28, 14, 22, R('wood', 0));
    px(w / 2 - 5, h - 27, 10, 21, isTeal ? R('wood', 2) : R('wood', 3));
    px(w / 2 + 2, h - 18, 2, 2, C('--color-gold'));
    const glass = night ? C('--color-gold') : C('--color-sky-day');
    for (const wx of [14, w - 28]) {
      px(wx - 1, wallY + 7, 12, 10, R('wood', 0));
      px(wx, wallY + 8, 10, 8, glass);
      px(wx + 4, wallY + 8, 1, 8, R('wood', 0));
      px(wx, wallY + 11, 10, 1, R('wood', 0));
      px(wx - 2, wallY + 17, 14, 3, R('wood', 0));
      px(wx - 1, wallY + 16, 4, 2, seasonal.bloom);
      px(wx + 7, wallY + 16, 4, 2, seasonal.bloom);
    }
  }

  function drawStall(px, ctx, st, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 3, h - 7, w - 6, alphaOf(ink, 0.2));
    // Counter, support posts and plank texture.
    px(5, h - 24, w - 10, 18, R('wood', 0));
    px(7, h - 22, w - 14, 14, R('wood', 2));
    for (let i = 0; i < 4; i++) px(8, h - 20 + i * 3, w - 16, 1, alphaOf(R('wood', 4), 0.55));
    px(5, 12, 4, h - 16, R('wood', 0));
    px(w - 9, 12, 4, h - 16, R('wood', 0));
    px(6, 12, 2, h - 18, R('wood', 3));
    px(w - 8, 12, 1, h - 18, R('wood', 3));
    // Striped awning with scalloped edge and a hanging MARKET board.
    for (let i = 0; i < 9; i++) {
      const stripe = i % 2 ? C('--color-cream') : R('roof', 2);
      px(3 + i * ((w - 6) / 9), 8, Math.ceil((w - 6) / 9), 11, stripe);
      px(3 + i * ((w - 6) / 9), 18, Math.ceil((w - 6) / 9), 2, R('roof', 0));
      px(5 + i * ((w - 6) / 9), 20, Math.ceil((w - 6) / 9) - 4, 2, stripe);
    }
    px(2, 6, w - 4, 3, R('wood', 0));
    px(4, 6, w - 8, 1, R('wood', 4));
    px(w / 2 - 20, 2, 40, 9, R('wood', 0));
    px(w / 2 - 18, 3, 36, 7, C('--color-cream'));
    const glyphs = {
      M: ['101', '111', '111', '101', '101'],
      A: ['010', '101', '111', '101', '101'],
      R: ['110', '101', '110', '101', '101'],
      K: ['101', '110', '100', '110', '101'],
      E: ['111', '100', '110', '100', '111'],
      T: ['111', '010', '010', '010', '010']
    };
    const word = 'MARKET';
    const letterStart = Math.floor(w / 2) - 12;
    for (let i = 0; i < word.length; i++) {
      const rows = glyphs[word[i]];
      for (let row = 0; row < rows.length; row++) {
        for (let col = 0; col < rows[row].length; col++) {
          if (rows[row][col] === '1') px(letterStart + i * 4 + col, 4 + row, 1, 1, ink);
        }
      }
    }

    // Crates of produce: distinct shapes and colors, no image assets.
    const crate = (x, y, color, accent) => {
      px(x, y, 13, 10, R('wood', 0));
      px(x + 1, y + 1, 11, 8, R('wood', 3));
      px(x + 2, y - 2, 3, 3, color);
      px(x + 6, y - 3, 3, 4, color);
      px(x + 9, y - 1, 3, 2, color);
      px(x + 2, y - 2, 1, 1, accent);
      px(x + 7, y - 2, 1, 1, accent);
    };
    crate(9, h - 26, C('--color-gold'), C('--color-white'));
    crate(25, h - 26, R('roof', 2), C('--color-white'));
    crate(41, h - 26, seasonal.leaf, C('--color-white'));
    // Hanging scale and a folded cloth.
    px(w - 20, 22, 2, 8, R('stone', 1));
    px(w - 24, 29, 10, 2, R('stone', 1));
    px(w - 26, 31, 4, 3, R('stone', 3));
    px(w - 18, 31, 4, 3, R('stone', 3));
    px(8, h - 9, 16, 4, C('--color-cream'));
    px(10, h - 10, 12, 2, seasonal.bloom);
  }

  function drawBin(px, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 2, h - 5, w - 4, alphaOf(ink, 0.18));
    px(4, 7, 16, 13, R('wood', 0));
    px(5, 8, 14, 11, R('wood', 2));
    for (let i = 0; i < 4; i++) {
      px(5, 9 + i * 3, 14, 1, R('wood', 1));
      px(6, 10 + i * 3, 12, 1, R('wood', 4));
    }
    px(3, 5, 18, 4, R('wood', 0));
    px(4, 5, 16, 2, R('wood', 4));
    px(6, 2, 4, 4, seasonal.leaf);
    px(12, 1, 5, 5, R('foliage', 1));
    px(13, 2, 3, 2, seasonal.bloom);
    px(8, 4, 3, 2, R('soil', 2));
    // Little trowel leaning against the slats.
    px(20, 8, 1, 10, R('wood', 1));
    px(19, 17, 3, 3, R('stone', 2));
    if (seasonName === 'Winter') px(5, 4, 14, 1, C('--color-white'));
  }

  function drawWell(px, b, seasonal, seasonName) {
    const w = b.w, h = b.h;
    softShadow(px, 2, h - 5, w - 4, alphaOf(ink, 0.2));
    // Round stone basin, water and mortar lines.
    px(3, 14, 18, 10, R('stone', 0));
    px(4, 15, 16, 8, R('stone', 2));
    px(5, 15, 14, 2, R('stone', 4));
    px(6, 18, 12, 3, R('water', 1));
    px(7, 18, 10, 1, R('water', 4));
    for (let x = 5; x < 19; x += 5) px(x, 20, 1, 3, alphaOf(R('stone', 0), 0.6));
    // Posts, shingled roof, crank and bucket.
    px(3, 4, 3, 12, R('wood', 0));
    px(18, 4, 3, 12, R('wood', 0));
    px(4, 4, 1, 11, R('wood', 3));
    px(19, 4, 1, 11, R('wood', 3));
    for (let i = 0; i < 3; i++) {
      px(1 + i * 3, 8 - i * 3, 22 - i * 6, 4, R('roof', 0));
      px(2 + i * 3, 8 - i * 3, 20 - i * 6, 2, R('roof', 2));
    }
    px(6, 8, 12, 2, R('wood', 1));
    px(11, 8, 1, 8, R('wood', 4));
    px(9, 15, 6, 5, R('wood', 0));
    px(10, 16, 4, 3, R('wood', 3));
    px(20, 10, 2, 5, R('stone', 1));
    px(18, 12, 3, 2, R('stone', 3));
    if (seasonName === 'Winter') px(3, 1, 18, 1, C('--color-white'));
  }

  function structure(st, seasonName = 'Spring', night = false) {
    const b = boundsFor(st);
    const seasonal = seasonPalette(seasonName, C);
    const key = `structure|${st.id}|${seasonName}|${night ? 1 : 0}`;
    const canvas = cache.get(key, b.w, b.h, (px, outline, ctx) => {
      if (st.id === 'house') drawFarmhouse(px, ctx, st, b, seasonal, night, seasonName);
      else if (st.id === 'house2' || st.id === 'house3') drawCottage(px, st, b, seasonal, night, seasonName);
      else if (st.id === 'stall') drawStall(px, ctx, st, b, seasonal, seasonName);
      else if (st.id === 'bin') drawBin(px, b, seasonal, seasonName);
      else if (st.id === 'well') drawWell(px, b, seasonal, seasonName);
      else { px(2, b.h - TILE, b.w - 4, TILE, R('wood', 0)); }
    });
    return { canvas, ...b };
  }

  function windowRects(st) {
    const b = boundsFor(st);
    const bx = st.x * TILE + b.ox, by = st.y * TILE + b.oy;
    if (st.id === 'house') {
      return [20, b.w - 38].map((x) => ({ x: bx + x + 1, y: by + 47, w: 16, h: 12, kind: 'window' }));
    }
    if (st.id === 'house2' || st.id === 'house3') {
      return [14, b.w - 28].map((x) => ({ x: bx + x, y: by + (st.id === 'house2' ? 36 : 34), w: 10, h: 8, kind: 'window' }));
    }
    return [];
  }

  function porchLanterns(st) {
    const b = boundsFor(st);
    if (st.id !== 'house') return [];
    const bx = st.x * TILE + b.ox, by = st.y * TILE + b.oy;
    return [b.w / 2 - 22, b.w / 2 + 18].map((x) => ({ x: bx + x + 1, y: by + 87, w: 2, h: 5, kind: 'lantern' }));
  }

  function prop(kind, variant = 0, seasonName = 'Spring') {
    const seasonal = seasonPalette(seasonName, C);
    const dims = kind === 'lantern' ? [12, 20] : kind === 'signpost' ? [18, 20] : kind === 'barrel' ? [14, 16] : [16, 16];
    const key = `prop|${kind}|${variant % 3}|${seasonName}`;
    return cache.get(key, dims[0], dims[1], (px) => {
      if (kind === 'fenceV') {
        // A sturdy center post with short side rails reads as a fence corner
        // segment, not a ladder of repeated rungs.
        softShadow(px, 1, 14, 14, alphaOf(ink, 0.12));
        px(6, 2, 4, 13, R('wood', 0));
        px(7, 3, 2, 11, R('wood', 3));
        for (const y of [5, 10]) {
          px(1, y, 6, 2, R('wood', 0)); px(10, y, 5, 2, R('wood', 0));
          px(1, y, 5, 1, R('wood', 4)); px(10, y, 4, 1, R('wood', 3));
        }
        px(6, 2, 4, 1, R('wood', 4));
        if (seasonName === 'Winter') { px(1, 5, 5, 1, C('--color-white')); px(10, 5, 4, 1, C('--color-white')); }
      } else if (kind === 'fence') {
        softShadow(px, 1, 14, 14, alphaOf(ink, 0.12));
        if (variant % 3 === 2) {
          px(2, 5, 2, 10, R('wood', 0)); px(12, 5, 2, 10, R('wood', 0));
          px(3, 5, 1, 9, R('wood', 3)); px(13, 5, 1, 9, R('wood', 3));
        } else {
          px(2, 4, 3, 11, R('wood', 0)); px(11, 4, 3, 11, R('wood', 0));
          px(3, 4, 1, 10, R('wood', 3)); px(12, 4, 1, 10, R('wood', 3));
          px(2, 6, 12, 2, R('wood', 1)); px(2, 10, 12, 2, R('wood', 1));
          px(3, 6, 10, 1, R('wood', 4)); px(3, 10, 10, 1, R('wood', 3));
          if (variant % 3 === 1) px(7, 3, 2, 12, R('wood', 0));
        }
        if (seasonName === 'Winter') { px(2, 3, 12, 1, C('--color-white')); px(2, 7, 12, 1, C('--color-white')); }
      } else if (kind === 'lantern') {
        softShadow(px, 2, 18, 8, alphaOf(ink, 0.16));
        px(5, 7, 2, 11, R('wood', 0)); px(5, 7, 1, 10, R('wood', 3));
        px(3, 3, 6, 7, R('stone', 0)); px(4, 4, 4, 5, C('--color-gold'));
        px(4, 4, 2, 2, C('--color-white')); px(3, 2, 6, 2, R('wood', 0));
        px(2, 1, 8, 1, R('wood', 3)); px(4, 10, 4, 2, R('stone', 1));
      } else if (kind === 'barrel') {
        softShadow(px, 1, 14, 12, alphaOf(ink, 0.16));
        px(2, 3, 10, 12, R('wood', 0)); px(3, 4, 8, 10, R('wood', 2));
        px(3, 4, 2, 10, R('wood', 4)); px(10, 4, 1, 10, R('wood', 1));
        px(2, 5, 10, 2, R('stone', 1)); px(2, 11, 10, 2, R('stone', 1));
        px(3, 2, 8, 2, R('wood', 4)); px(4, 1, 6, 1, R('wood', 3));
      } else {
        softShadow(px, 3, 18, 12, alphaOf(ink, 0.14));
        px(7, 5, 2, 13, R('wood', 0)); px(7, 5, 1, 12, R('wood', 3));
        px(1, 3, 15, 6, R('wood', 0)); px(2, 4, 13, 4, R('wood', 4));
        px(13, 5, 3, 2, R('wood', 4)); px(3, 5, 3, 1, R('wood', 1));
        px(3, 7, 5, 1, R('wood', 1)); px(4, 11, 3, 2, seasonal.leaf);
      }
    });
  }

  return {
    structure, windowRects, porchLanterns, prop, boundsFor, cache,
    get size() { return cache.size; }
  };
}
