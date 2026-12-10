// Cached terrain, shore, tilled-soil and deterministic ground decoration.
//
// Two full-world offscreen canvases are used: static terrain (grass, paths,
// sand, water, seasonal details, shore props) and dynamic tilled soil. Each
// tile is painted once and then only repainted when its own signature or a
// neighbour changes. Animated ripples use a pre-rendered sprite; no decoration
// is re-seeded during the frame loop and none of it affects collision.

import { seededRandom, clamp } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './palette.js';
import { createCanvas, painter, createSpriteCache, cornerArc, dither } from './surface.js';

const PRIORITY = { grass: 0, dirt: 0, sand: 1, path: 2, tilled: 3, water: 4 };
const KIND_CODE = { grass: 1, dirt: 2, sand: 3, path: 4, water: 5 };
const CHAR_KIND = { G: 'grass', D: 'dirt', S: 'sand', P: 'path', W: 'water' };
const SIDES = [
  { name: 'n', dx: 0, dy: -1 }, { name: 'e', dx: 1, dy: 0 },
  { name: 's', dx: 0, dy: 1 }, { name: 'w', dx: -1, dy: 0 }
];

function kindOf(ch) { return CHAR_KIND[ch] || 'grass'; }

function ditherGrass(px, x, y, seedKey, colors) {
  // Half the usual speckle candidates keeps the grass field calmer while
  // retaining its seeded texture and deterministic tile signatures.
  for (let i = 0; i < 3; i++) {
    const r = seededRandom(`${seedKey}|${i}`);
    if (r <= 0.35) continue;
    const px0 = x + 1 + Math.floor(seededRandom(`${seedKey}|x|${i}`) * 14);
    const py0 = y + 1 + Math.floor(seededRandom(`${seedKey}|y|${i}`) * 14);
    px(px0, py0, 1, 1, colors[Math.floor(r * colors.length) % colors.length]);
  }
}

export function createTerrainArt(data, theme, C) {
  const TILE = data.config.world.tile;
  const COLS = data.config.world.cols;
  const ROWS = data.config.world.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;
  const COUNT = COLS * ROWS;
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);

  const terrainCanvas = createCanvas(WORLD_W, WORLD_H);
  const soilCanvas = createCanvas(WORLD_W, WORLD_H);
  const tctx = terrainCanvas.getContext('2d');
  const sctx = soilCanvas.getContext('2d');
  const tp = painter(tctx);
  const sp = painter(sctx);
  const sprites = createSpriteCache(32);

  const staticSig = new Int32Array(COUNT).fill(-1);
  const soilSig = new Int32Array(COUNT).fill(-1);
  const dirtyStatic = new Set(Array.from({ length: COUNT }, (_, i) => i));
  const dirtySoil = new Set(Array.from({ length: COUNT }, (_, i) => i));
  const waterAnim = new Map();

  let seasonName = null;
  let seasonal = seasonPalette('Spring', C);
  let terrainRef = null;
  let worldSeed = null;

  function inWorld(x, y) { return x >= 0 && y >= 0 && x < COLS && y < ROWS; }
  function chAt(game, x, y) {
    if (!inWorld(x, y)) return null;
    return game.s.terrain[y * COLS + x] || 'G';
  }
  function tileAt(game, x, y) {
    if (!inWorld(x, y)) return null;
    return game.s.tiles[y * COLS + x] || null;
  }
  function isTilled(game, x, y) { return !!tileAt(game, x, y)?.tilled; }

  function waterOpenness(game, x, y) {
    let open = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (chAt(game, x + dx, y + dy) === 'W') open++;
      }
    }
    return open;
  }

  function baseColor(game, x, y, ch) {
    const kind = kindOf(ch);
    if (kind === 'water') return R('water', 2);
    if (kind === 'sand') return C('--color-sand');
    if (kind === 'path') return R('soil', 3);
    if (kind === 'dirt') return R('soil', 2);
    return seasonal.grass;
  }

  function drawStaticTransitions(px, game, x, y, bx, by) {
    const ch = chAt(game, x, y);
    const myKind = kindOf(ch);
    const myPriority = PRIORITY[myKind];
    const high = {};
    for (const side of SIDES) {
      const nx = x + side.dx, ny = y + side.dy;
      const nch = chAt(game, nx, ny);
      if (!nch) continue;
      const nKind = kindOf(nch);
      if (PRIORITY[nKind] <= myPriority || nKind === myKind) continue;
      const col = baseColor(game, nx, ny, nch);
      high[side.name] = col;
      if (side.name === 'n') {
        px(bx + 2, by, 12, 2, col);
        px(bx + 3, by + 2, 10, 1, alphaOf(col, 0.45));
      } else if (side.name === 's') {
        px(bx + 2, by + 14, 12, 2, col);
        px(bx + 3, by + 13, 10, 1, alphaOf(col, 0.4));
      } else if (side.name === 'w') {
        px(bx, by + 2, 2, 12, col);
        px(bx + 2, by + 3, 1, 10, alphaOf(col, 0.45));
      } else {
        px(bx + 14, by + 2, 2, 12, col);
        px(bx + 13, by + 3, 1, 10, alphaOf(col, 0.4));
      }
    }
    // Convex corners become 2x2 rounded blocks of the higher-priority tile.
    if (high.n && high.w) px(bx, by, 2, 2, high.n === high.w ? high.n : alphaOf(ink, 0.2));
    if (high.n && high.e) px(bx + 14, by, 2, 2, high.n === high.e ? high.n : alphaOf(ink, 0.2));
    if (high.s && high.e) px(bx + 14, by + 14, 2, 2, high.s === high.e ? high.s : alphaOf(ink, 0.2));
    if (high.s && high.w) px(bx, by + 14, 2, 2, high.s === high.w ? high.s : alphaOf(ink, 0.2));
  }

  function drawGrassTile(px, game, x, y, bx, by, key) {
    const variant = Math.floor(seededRandom(`${key}|grass|${x}|${y}`) * 9);
    const r = seededRandom(`${key}|grassdetail|${x}|${y}`);
    const shade = seasonal.shade;
    const lit = seasonal.leaf;
    ditherGrass(px, bx, by, `${key}|grassspeck|${x}|${y}`, [
      alphaOf(shade, 0.22), alphaOf(lit, 0.24), alphaOf(R('grass', 4), 0.3)
    ]);

    // Short tuft: three blades with a top-left highlight and right-side shadow.
    const drawTuft = (tx, ty, scale = 1) => {
      px(tx, ty + 2, 1, 2, shade);
      px(tx + 1, ty, 1, 4, shade);
      px(tx + 2, ty + 1, 1, 3, shade);
      px(tx + 1, ty, 1, 2, lit);
      px(tx + 2, ty + 1, 1, 1, R('grass', 4));
      if (scale > 1) px(tx + 4, ty + 2, 1, 2, alphaOf(shade, 0.65));
    };

    if (variant === 0) {
      drawTuft(bx + 3, by + 6, 1);
      drawTuft(bx + 10, by + 10, 1);
    } else if (variant === 1) {
      // Clover: three rounded leaflets and a tiny stem.
      px(bx + 7, by + 9, 1, 4, shade);
      px(bx + 4, by + 7, 3, 2, R('foliage', 1));
      px(bx + 5, by + 6, 2, 2, lit);
      px(bx + 8, by + 6, 3, 2, R('foliage', 1));
      px(bx + 9, by + 7, 2, 2, lit);
      px(bx + 6, by + 10, 3, 2, R('foliage', 2));
      if (seasonal.name === 'Spring' && r > 0.8) px(bx + 7, by + 5, 2, 2, seasonal.bloom);
    } else if (variant === 2) {
      // Pebbles with a soft shadow and lit top-left face.
      px(bx + 3, by + 11, 5, 2, alphaOf(ink, 0.14));
      px(bx + 4, by + 9, 4, 3, R('stone', 0));
      px(bx + 4, by + 9, 3, 2, R('stone', 3));
      px(bx + 5, by + 9, 1, 1, R('stone', 4));
      px(bx + 11, by + 5, 2, 2, R('stone', 1));
      px(bx + 11, by + 5, 1, 1, R('stone', 4));
    } else if (variant === 3) {
      // Decorative ground flowers form a low, two-bloom cluster; forageable
      // flowers remain taller with a single dark-outlined blossom.
      px(bx + 7, by + 9, 1, 5, shade);
      px(bx + 12, by + 10, 1, 4, shade);
      px(bx + 5, by + 11, 2, 1, lit);
      px(bx + 8, by + 12, 2, 1, lit);
      px(bx + 5, by + 7, 2, 2, seasonal.bloom);
      px(bx + 11, by + 8, 2, 2, seasonal.bloom);
      px(bx + 6, by + 7, 1, 1, C('--color-gold'));
      px(bx + 12, by + 8, 1, 1, C('--color-white'));
    } else {
      drawTuft(bx + 2, by + 3, 1);
      drawTuft(bx + 11, by + 8, 1);
      px(bx + 7, by + 12, 2, 1, alphaOf(seasonal.accent, 0.7));
    }

    // Seasonal ground details keep all four seasons visually distinct.
    if (seasonal.name === 'Spring') {
      if (r > 0.86) {
        px(bx + 12, by + 3, 2, 1, seasonal.bloom);
        px(bx + 13, by + 4, 1, 1, C('--color-white'));
      }
    } else if (seasonal.name === 'Summer') {
      if (r > 0.62) {
        px(bx + 12, by + 3, 1, 4, shade);
        px(bx + 11, by + 2, 3, 2, R('wood', 4));
        px(bx + 12, by + 2, 1, 1, C('--color-gold'));
      }
      if (r < 0.12) px(bx + 5, by + 12, 1, 2, C('--color-white'));
    } else if (seasonal.name === 'Autumn') {
      px(bx + 2 + Math.floor(r * 9), by + 3 + Math.floor(r * 7), 3, 1, R('roof', 3));
      px(bx + 9, by + 11, 2, 1, seasonal.bloom);
      px(bx + 12, by + 7, 1, 2, seasonal.dormant);
      if (r > 0.8) px(bx + 4, by + 12, 2, 1, C('--color-hay'));
    } else {
      px(bx + 2, by + 2, 3, 1, C('--color-white'));
      px(bx + 10, by + 12, 4, 1, seasonal.bloom);
      px(bx + 6, by + 6, 1, 1, R('water', 4));
      px(bx + 12, by + 4, 1, 2, seasonal.dormant);
    }
  }

  function drawPathTile(px, game, x, y, bx, by, key) {
    dither(px, bx, by, `${key}|path|${x}|${y}`, [
      alphaOf(R('soil', 1), 0.35), alphaOf(R('soil', 4), 0.28), alphaOf(R('stone', 3), 0.3)
    ]);
    const r = seededRandom(`${key}|pathpebble|${x}|${y}`);
    if (r > 0.45) {
      px(bx + 3, by + 5, 3, 2, R('stone', 1));
      px(bx + 3, by + 5, 2, 1, R('stone', 4));
    }
    if (r < 0.3) {
      px(bx + 10, by + 10, 3, 1, R('wood', 4));
      px(bx + 12, by + 9, 1, 2, R('wood', 3));
    }
    px(bx + 1, by + 14, 3, 1, alphaOf(R('soil', 0), 0.45));
  }

  function drawDirtTile(px, game, x, y, bx, by, key) {
    dither(px, bx, by, `${key}|dirt|${x}|${y}`, [
      alphaOf(R('soil', 0), 0.3), alphaOf(R('soil', 4), 0.3), alphaOf(R('stone', 2), 0.22)
    ]);
    const r = seededRandom(`${key}|dirtclod|${x}|${y}`);
    if (r > 0.55) {
      px(bx + 4, by + 9, 4, 2, R('soil', 1));
      px(bx + 4, by + 9, 3, 1, R('soil', 4));
    }
    if (r < 0.18) px(bx + 11, by + 4, 2, 2, R('stone', 2));
  }

  function drawSandTile(px, game, x, y, bx, by, key) {
    dither(px, bx, by, `${key}|sand|${x}|${y}`, [
      alphaOf(R('soil', 4), 0.25), alphaOf(C('--color-cream'), 0.5), alphaOf(R('wood', 4), 0.2)
    ]);
    const r = seededRandom(`${key}|shell|${x}|${y}`);
    if (r > 0.78) {
      px(bx + 4, by + 10, 4, 2, C('--color-cream'));
      px(bx + 5, by + 9, 2, 1, C('--color-white'));
      px(bx + 6, by + 10, 1, 2, R('wood', 4));
    }
    if (r < 0.14) px(bx + 11, by + 4, 3, 1, R('soil', 4));
  }

  function drawReeds(px, bx, by, key, x, y) {
    const r = seededRandom(`${key}|reed|${x}|${y}`);
    if (r < 0.48) return;
    const ox = r > 0.74 ? 10 : 3;
    px(bx + ox, by + 3, 1, 11, R('grass', 1));
    px(bx + ox + 2, by + 5, 1, 9, R('grass', 0));
    px(bx + ox - 1, by + 7, 2, 1, R('foliage', 2));
    px(bx + ox + 1, by + 9, 2, 1, R('foliage', 2));
    px(bx + ox - 1, by + 1, 3, 3, R('wood', 3));
    px(bx + ox, by + 1, 1, 2, R('wood', 4));
    if (r > 0.88) px(bx + ox + 2, by + 2, 2, 3, R('wood', 3));
  }

  function drawWaterTile(px, game, x, y, bx, by, key, index) {
    const open = waterOpenness(game, x, y);
    const depth = clamp((open - 13) / 11, 0, 1);
    const shallow = open < 17;
    // Continuous horizontal bands replace tile-sized color blocks; depth is
    // carried by sparse deterministic speckles rather than square tints.
    px(bx, by, TILE, TILE, R('water', 2));
    px(bx, by + 1, TILE, 4, alphaOf(R('water', 4), 0.18));
    px(bx, by + 6, TILE, 5, alphaOf(R('water', 0), 0.16));
    px(bx, by + 12, TILE, 3, alphaOf(R('water', 1), 0.16));
    for (let i = 0; i < 8; i++) {
      const r = seededRandom(`${key}|depth|${x}|${y}|${i}`);
      if (r > depth * 0.72) continue;
      const dx = 1 + Math.floor(seededRandom(`${key}|depthx|${x}|${y}|${i}`) * 13);
      const dy = 2 + Math.floor(seededRandom(`${key}|depthy|${x}|${y}|${i}`) * 11);
      px(bx + dx, by + dy, 2, 1, alphaOf(R('water', 0), 0.22));
    }
    dither(px, bx, by, `${key}|watergrain|${x}|${y}`, [
      alphaOf(R('water', 5), 0.18), alphaOf(R('water', 1), 0.2)
    ]);

    const north = chAt(game, x, y - 1);
    const south = chAt(game, x, y + 1);
    const west = chAt(game, x - 1, y);
    const east = chAt(game, x + 1, y);
    const foam = alphaOf(R('water', 5), 0.82);
    const foamSoft = alphaOf(C('--color-white'), 0.55);
    if (north && north !== 'W') {
      px(bx + 1, by, 5, 1, foam); px(bx + 7, by, 4, 1, foamSoft); px(bx + 12, by, 3, 1, foam);
      px(bx + 2, by + 1, 3, 1, foamSoft);
    }
    if (south && south !== 'W') {
      px(bx + 2, by + 15, 4, 1, foam); px(bx + 8, by + 15, 6, 1, foamSoft);
      px(bx + 10, by + 14, 3, 1, foam);
    }
    if (west && west !== 'W') {
      px(bx, by + 2, 1, 4, foam); px(bx, by + 8, 1, 5, foamSoft);
      px(bx + 1, by + 4, 1, 3, foamSoft);
    }
    if (east && east !== 'W') {
      px(bx + 15, by + 3, 1, 4, foam); px(bx + 15, by + 9, 1, 4, foamSoft);
      px(bx + 14, by + 11, 1, 2, foam);
    }

    // Static ripple strokes; moving highlights are added from a cached sprite.
    const r1 = seededRandom(`${key}|ripple|${x}|${y}`);
    px(bx + 2 + Math.floor(r1 * 7), by + 5, 5, 1, alphaOf(R('water', 4), 0.62));
    px(bx + 8 + Math.floor(r1 * 4), by + 12, 4, 1, alphaOf(R('water', 5), 0.45));

    // Lily pads occur only in shallow, quieter water and never affect movement.
    const lily = seededRandom(`${key}|lily|${x}|${y}`);
    if (shallow && lily > 0.84) {
      const lx = bx + 3 + Math.floor(lily * 5), ly = by + 5;
      px(lx, ly, 6, 4, R('foliage', 0));
      px(lx + 1, ly, 4, 3, R('foliage', 2));
      px(lx + 1, ly, 2, 1, R('foliage', 4));
      px(lx + 5, ly + 1, 1, 2, R('water', 2));
      if (lily > 0.95) px(lx + 2, ly - 1, 2, 2, seasonal.bloom);
    }

    waterAnim.set(index, {
      x, y,
      phase: seededRandom(`${key}|anim|${x}|${y}`),
      ox: 2 + Math.floor(seededRandom(`${key}|animox|${x}|${y}`) * 6),
      oy: 4 + Math.floor(seededRandom(`${key}|animoy|${x}|${y}`) * 8)
    });
  }

  function drawStaticTile(game, x, y) {
    const index = y * COLS + x;
    const bx = x * TILE, by = y * TILE;
    const ch = chAt(game, x, y);
    const kind = kindOf(ch);
    const key = `${worldSeed}|${seasonName}`;
    tctx.clearRect(bx, by, TILE, TILE);
    const px = tp.px;
    px(bx, by, TILE, TILE, baseColor(game, x, y, ch));

    if (kind === 'grass') drawGrassTile(px, game, x, y, bx, by, key);
    else if (kind === 'path') drawPathTile(px, game, x, y, bx, by, key);
    else if (kind === 'dirt') drawDirtTile(px, game, x, y, bx, by, key);
    else if (kind === 'sand') drawSandTile(px, game, x, y, bx, by, key);
    else drawWaterTile(px, game, x, y, bx, by, key, index);

    if (kind !== 'water') {
      const nearWater = SIDES.some((s) => chAt(game, x + s.dx, y + s.dy) === 'W');
      if (nearWater && (kind === 'sand' || kind === 'grass')) drawReeds(px, bx, by, key, x, y);
      waterAnim.delete(index);
    }
    drawStaticTransitions(px, game, x, y, bx, by);
  }

  function soilRamp(tile, i) { return R(tile?.watered ? 'soilWet' : 'soil', i); }

  function drawTilledTile(px, game, x, y, tile, bx, by) {
    const n = isTilled(game, x, y - 1), e = isTilled(game, x + 1, y);
    const s = isTilled(game, x, y + 1), w = isTilled(game, x - 1, y);
    const body = soilRamp(tile, 2);
    const dark = soilRamp(tile, 0);
    const trough = soilRamp(tile, 1);
    const ridge = soilRamp(tile, 3);
    const lit = soilRamp(tile, 4);
    px(bx, by, TILE, TILE, body);

    // Rounded corners show the underlying terrain where the plot ends.
    if (!n && !w) sctx.clearRect(bx, by, 2, 2);
    if (!n && !e) sctx.clearRect(bx + 14, by, 2, 2);
    if (!s && !e) sctx.clearRect(bx + 14, by + 14, 2, 2);
    if (!s && !w) sctx.clearRect(bx, by + 14, 2, 2);

    // Connected outline: only exposed edges get a dark colored rim.
    if (!n) px(bx + 2, by, 12, 1, dark);
    if (!s) px(bx + 2, by + 15, 12, 1, dark);
    if (!w) px(bx, by + 2, 1, 12, dark);
    if (!e) px(bx + 15, by + 2, 1, 12, dark);
    if (!n && !w) cornerArc(px, bx, by, dark, 'nw');
    if (!n && !e) cornerArc(px, bx, by, dark, 'ne');
    if (!s && !e) cornerArc(px, bx, by, dark, 'se');
    if (!s && !w) cornerArc(px, bx, by, dark, 'sw');

    // Furrows continue seamlessly into tilled neighbours.
    const horizontal = w || e || (!n && !s);
    for (let i = 0; i < 3; i++) {
      if (horizontal) {
        const fy = by + 4 + i * 4;
        const x0 = w ? bx : bx + 2;
        const x1 = e ? bx + TILE : bx + TILE - 2;
        px(x0, fy, x1 - x0, 2, trough);
        px(x0, fy - 1, x1 - x0, 1, ridge);
        px(x0 + 1, fy + 2, Math.max(1, x1 - x0 - 2), 1, alphaOf(lit, 0.55));
      } else {
        const fx = bx + 4 + i * 4;
        const y0 = n ? by : by + 2;
        const y1 = s ? by + TILE : by + TILE - 2;
        px(fx, y0, 2, y1 - y0, trough);
        px(fx - 1, y0, 1, y1 - y0, ridge);
        px(fx + 2, y0 + 1, 1, Math.max(1, y1 - y0 - 2), alphaOf(lit, 0.55));
      }
    }

    if (tile.watered) {
      const wetKey = `${worldSeed}|wet|${x}|${y}`;
      const r = seededRandom(wetKey);
      px(bx + 2 + Math.floor(r * 8), by + 12, 4, 1, alphaOf(R('water', 3), 0.6));
      px(bx + 9, by + 2 + Math.floor(r * 7), 3, 1, R('water', 4));
      px(bx + 5, by + 7, 2, 1, alphaOf(R('water', 5), 0.75));
      px(bx + 1, by + 1, 14, 1, alphaOf(R('water', 4), 0.18));
    } else {
      px(bx + 2, by + 2, 12, 1, alphaOf(lit, 0.4));
    }
    if (tile.fert) {
      const f = tile.fert === 'quality' ? C('--color-gold') : C('--color-hay');
      px(bx + 3, by + 3, 1, 1, f);
      px(bx + 12, by + 12, 2, 1, f);
      px(bx + 5, by + 13, 1, 1, f);
    }

    // Water outranks tilled soil; blend a shore strip into the plot edge.
    for (const side of SIDES) {
      const nx = x + side.dx, ny = y + side.dy;
      if (chAt(game, nx, ny) !== 'W') continue;
      const col = R('water', 2);
      if (side.name === 'n') px(bx + 2, by, 12, 2, col);
      if (side.name === 's') px(bx + 2, by + 14, 12, 2, col);
      if (side.name === 'w') px(bx, by + 2, 2, 12, col);
      if (side.name === 'e') px(bx + 14, by + 2, 2, 12, col);
    }
  }

  function drawTilledStrips(px, game, x, y, bx, by) {
    const myKind = kindOf(chAt(game, x, y));
    if (PRIORITY[myKind] >= PRIORITY.tilled) return;
    const n = isTilled(game, x, y - 1), e = isTilled(game, x + 1, y);
    const s = isTilled(game, x, y + 1), w = isTilled(game, x - 1, y);
    const color = (tx, ty) => soilRamp(tileAt(game, tx, ty), 2);
    const edge = (tx, ty) => soilRamp(tileAt(game, tx, ty), 0);
    if (n) { px(bx + 2, by, 12, 2, color(x, y - 1)); px(bx + 3, by + 2, 10, 1, alphaOf(edge(x, y - 1), 0.45)); }
    if (s) { px(bx + 2, by + 14, 12, 2, color(x, y + 1)); px(bx + 3, by + 13, 10, 1, alphaOf(edge(x, y + 1), 0.4)); }
    if (w) { px(bx, by + 2, 2, 12, color(x - 1, y)); px(bx + 2, by + 3, 1, 10, alphaOf(edge(x - 1, y), 0.45)); }
    if (e) { px(bx + 14, by + 2, 2, 12, color(x + 1, y)); px(bx + 13, by + 3, 1, 10, alphaOf(edge(x + 1, y), 0.4)); }
    if (n && w) px(bx, by, 2, 2, color(x, y - 1));
    if (n && e) px(bx + 14, by, 2, 2, color(x, y - 1));
    if (s && w) px(bx, by + 14, 2, 2, color(x, y + 1));
    if (s && e) px(bx + 14, by + 14, 2, 2, color(x, y + 1));
  }

  function drawSoilCell(game, x, y) {
    const bx = x * TILE, by = y * TILE;
    const tile = tileAt(game, x, y);
    sctx.clearRect(bx, by, TILE, TILE);
    if (tile?.tilled) drawTilledTile(sp.px, game, x, y, tile, bx, by);
    else drawTilledStrips(sp.px, game, x, y, bx, by);
  }

  function markDirty(set, x, y) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!inWorld(x + dx, y + dy)) continue;
        set.add((y + dy) * COLS + x + dx);
      }
    }
  }

  function staticSignature(game, x, y) {
    const ch = chAt(game, x, y);
    let sig = KIND_CODE[kindOf(ch)] || 1;
    for (const side of SIDES) {
      const nch = chAt(game, x + side.dx, y + side.dy);
      if (nch) sig = (sig * 7 + (KIND_CODE[kindOf(nch)] || 1)) | 0;
    }
    return sig;
  }

  function soilSignature(game, x, y) {
    const tile = tileAt(game, x, y);
    let sig = PRIORITY[kindOf(chAt(game, x, y))] << 8;
    if (tile?.tilled) sig |= 1;
    if (tile?.watered) sig |= 2;
    if (tile?.fert === 'quality') sig |= 4;
    else if (tile?.fert) sig |= 8;
    if (isTilled(game, x, y - 1)) sig |= 16;
    if (isTilled(game, x + 1, y)) sig |= 32;
    if (isTilled(game, x, y + 1)) sig |= 64;
    if (isTilled(game, x - 1, y)) sig |= 128;
    return sig;
  }

  function invalidateAll() {
    for (let i = 0; i < COUNT; i++) { dirtyStatic.add(i); dirtySoil.add(i); }
    staticSig.fill(-1);
    soilSig.fill(-1);
    waterAnim.clear();
  }

  function sync(game, nextSeason, bounds) {
    const seed = game.s.worldSeed ?? 0;
    if (nextSeason !== seasonName || terrainRef !== game.s.terrain || worldSeed !== seed) {
      seasonName = nextSeason;
      seasonal = seasonPalette(nextSeason, C);
      terrainRef = game.s.terrain;
      worldSeed = seed;
      sprites.clear();
      invalidateAll();
    }
    const x0 = Math.max(0, (bounds.x0 ?? 0) - 2);
    const y0 = Math.max(0, (bounds.y0 ?? 0) - 2);
    const x1 = Math.min(COLS, (bounds.x1 ?? COLS) + 2);
    const y1 = Math.min(ROWS, (bounds.y1 ?? ROWS) + 2);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * COLS + x;
        const ss = staticSignature(game, x, y);
        const ds = soilSignature(game, x, y);
        if (ss !== staticSig[i]) { staticSig[i] = ss; markDirty(dirtyStatic, x, y); }
        if (ds !== soilSig[i]) { soilSig[i] = ds; markDirty(dirtySoil, x, y); }
      }
    }
    let budget = 900;
    for (const i of dirtyStatic) {
      const x = i % COLS, y = Math.floor(i / COLS);
      if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
      drawStaticTile(game, x, y);
      dirtyStatic.delete(i);
      if (--budget <= 0) break;
    }
    budget = 900;
    for (const i of dirtySoil) {
      const x = i % COLS, y = Math.floor(i / COLS);
      if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
      drawSoilCell(game, x, y);
      dirtySoil.delete(i);
      if (--budget <= 0) break;
    }
  }

  function drawLayer(ctx, canvas, view) {
    const x = clamp(Math.floor(view.x), 0, Math.max(0, WORLD_W - 1));
    const y = clamp(Math.floor(view.y), 0, Math.max(0, WORLD_H - 1));
    const w = Math.max(1, Math.min(Math.ceil(view.w) + 2, WORLD_W - x));
    const h = Math.max(1, Math.min(Math.ceil(view.h) + 2, WORLD_H - y));
    ctx.drawImage(canvas, x, y, w, h, x, y, w, h);
  }

  function drawStatic(ctx, view) { drawLayer(ctx, terrainCanvas, view); }
  function drawSoil(ctx, view) { drawLayer(ctx, soilCanvas, view); }

  function drawAnimated(ctx, view, t, reduced) {
    if (reduced || !waterAnim.size) return;
    const ripple = sprites.get('water-ripple', 8, 2, (px) => {
      px(0, 0, 3, 1, alphaOf(R('water', 5), 0.8));
      px(4, 1, 3, 1, alphaOf(R('water', 4), 0.72));
      px(7, 0, 1, 1, alphaOf(C('--color-white'), 0.65));
    });
    for (const a of waterAnim.values()) {
      const bx = a.x * TILE, by = a.y * TILE;
      if (bx < view.x - TILE || bx > view.x + view.w || by < view.y - TILE || by > view.y + view.h) continue;
      const drift = Math.round((t * 5 + a.phase * 11) % 10) - 5;
      ctx.drawImage(ripple, bx + a.ox + drift, by + a.oy, ripple.width, ripple.height);
    }
  }

  return {
    sync, drawStatic, drawSoil, drawAnimated, invalidateAll,
    invalidateTile(x, y) { markDirty(dirtyStatic, x, y); markDirty(dirtySoil, x, y); },
    get canvases() { return { terrain: terrainCanvas, soil: soilCanvas }; },
    get stats() {
      return { dirtyStatic: dirtyStatic.size, dirtySoil: dirtySoil.size, waterTiles: waterAnim.size };
    }
  };
}
