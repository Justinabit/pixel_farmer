// =============================================================================
// Canvas 2D renderer — Stardew-style top-down pixel world.
// EVERY sprite is drawn procedurally from small pixel rects and every color
// comes from the @theme palette read via getComputedStyle().
//
// The world is WIDE, so a smooth camera follows the player and only the tiles
// on screen are drawn (viewport culling). The scene renders at 1 art pixel per
// pixel into an offscreen buffer, then blits with imageSmoothingEnabled=false
// so sprites stay crisp at any zoom.
// =============================================================================

import { seededRandom, clamp, lerp } from './util.js';
import { readTheme, alphaOf } from './theme.js';
import * as Growth from './systems/growth.js';
import * as Time from './systems/time.js';
import * as Economy from './systems/economy.js';

const FONT = '"Pixelify Sans", "Courier New", monospace';
const OBJECT_NAMES = {
  tree: 'Tree', stump: 'Stump', branch: 'Branch', bush: 'Bush',
  weed: 'Weeds', rock: 'Rock', berryBush: 'Berry Bush',
  flower: 'Wild Flower', herb: 'Wild Herb'
};

// =============================================================================
// drawWorldScene: the pure drawing core (no DOM). `ctx` draws in ART PIXELS
// with (0,0) at the top-left of `view` (a rect of the world in art pixels).
// Used by createRenderer below and by headless preview tooling.
// =============================================================================
export function drawWorldScene(ctx, game, data, theme, t, fx, view, opts = {}) {
  const TILE = data.config.world.tile;
  const COLS = data.config.world.cols;
  const ROWS = data.config.world.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;
  const s = game.s;
  const reduced = !!opts.reducedMotion;

  const C = (token) => theme[token] || theme['--color-ink'];
  _ctx = ctx;
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const outline = (x, y, w, h, color, tt = 1) => {
    px(x, y, w, tt, color); px(x, y + h - tt, w, tt, color);
    px(x, y, tt, h, color); px(x + w - tt, y, tt, h, color);
  };
  const label = (text, cx, cy, size, color, bg) => {
    ctx.font = `${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (bg) {
      const w = ctx.measureText(text).width + 6;
      px(cx - w / 2, cy - size / 2 - 2, w, size + 3, bg);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
  };

  ctx.save();
  ctx.translate(-Math.round(view.x), -Math.round(view.y));
  ctx.beginPath();
  ctx.rect(view.x, view.y, view.w, view.h);
  ctx.clip();

  // Visible tile range (with margin for overhanging sprites).
  const x0 = Math.max(0, Math.floor(view.x / TILE) - 1);
  const y0 = Math.max(0, Math.floor(view.y / TILE) - 2);
  const x1 = Math.min(COLS, Math.ceil((view.x + view.w) / TILE) + 1);
  const y1 = Math.min(ROWS, Math.ceil((view.y + view.h) / TILE) + 2);

  const season = Time.seasonInfo(s, data);
  const phase = Time.dayPhase(s);
  const night = phase.alpha > 0.2;

  // ---- terrain -------------------------------------------------------------
  const grassBase = C(season.grassToken);
  const grassAccent = C(season.accentToken);
  const grassDark = C('--color-grass-dark');

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const ch = s.terrain[y * COLS + x];
      const bx = x * TILE, by = y * TILE;
      if (ch === 'W') {
        // ---- animated water -------------------------------------------------
        px(bx, by, TILE, TILE, C('--color-water'));
        const wave = Math.sin(t * 1.4 + x * 0.9 + y * 1.3);
        px(bx + 2 + ((Math.sin(t * 0.8 + y * 2.1) + 1) * 3), by + 4 + Math.round(wave * 2), 5, 1, alphaOf(C('--color-water-dark'), 0.7));
        px(bx + 8 + ((Math.sin(t * 0.6 + x * 1.7) + 1) * 2), by + 11, 4, 1, alphaOf(C('--color-water-dark'), 0.6));
        if (seededRandom(`pf|wave|${x}|${y}`) > 0.72) {
          const sx = bx + ((t * 5 + x * 11) % 13);
          const sy = by + ((t * 3 + y * 7) % 13);
          px(sx, sy, 2, 1, alphaOf(C('--color-frost'), 0.85));
        }
        // shore foam where water meets land
        const up = y > 0 && s.terrain[(y - 1) * COLS + x] !== 'W';
        const dn = y < ROWS - 1 && s.terrain[(y + 1) * COLS + x] !== 'W';
        const lf = x > 0 && s.terrain[y * COLS + x - 1] !== 'W';
        const rt = x < COLS - 1 && s.terrain[y * COLS + x + 1] !== 'W';
        const foam = alphaOf(C('--color-frost'), 0.65);
        if (up) px(bx, by, TILE, 2, foam);
        if (dn) px(bx, by + TILE - 2, TILE, 2, foam);
        if (lf) px(bx, by, 2, TILE, foam);
        if (rt) px(bx + TILE - 2, by, 2, TILE, foam);
        continue;
      }
      if (ch === 'S') {
        px(bx, by, TILE, TILE, C('--color-sand'));
        const h = seededRandom(`pf|sand|${x}|${y}`);
        if (h > 0.5) px(bx + 3, by + 5, 2, 1, alphaOf(C('--color-hay'), 0.8));
        if (h > 0.75) px(bx + 10, by + 10, 2, 1, alphaOf(C('--color-hay'), 0.8));
        continue;
      }
      if (ch === 'P') {
        px(bx, by, TILE, TILE, C('--color-soil'));
        const h = seededRandom(`pf|path|${x}|${y}`);
        if (h > 0.4) px(bx + 3, by + 4, 3, 2, alphaOf(C('--color-soil-dark'), 0.55));
        if (h > 0.7) px(bx + 9, by + 10, 3, 2, alphaOf(C('--color-soil-dark'), 0.55));
        if (h < 0.18) px(bx + 6, by + 8, 2, 2, alphaOf(C('--color-hay'), 0.35));
        continue;
      }
      if (ch === 'D') {
        px(bx, by, TILE, TILE, alphaOf(C('--color-soil'), 0.9));
        const h = seededRandom(`pf|dirt|${x}|${y}`);
        if (h > 0.55) px(bx + 4, by + 6, 2, 2, alphaOf(C('--color-soil-dark'), 0.5));
        continue;
      }
      // ---- grass ------------------------------------------------------------
      px(bx, by, TILE, TILE, grassBase);
      const h = seededRandom(`pf|grass|${x}|${y}`);
      if (h < 0.18) px(bx, by, TILE, TILE, alphaOf(grassAccent, 0.12));
      if (h > 0.62) {
        px(bx + 3, by + 6, 1, 3, alphaOf(grassDark, 0.55));
        px(bx + 5, by + 5, 1, 4, alphaOf(grassDark, 0.55));
        px(bx + 7, by + 7, 1, 2, alphaOf(grassDark, 0.55));
      }
      if (h > 0.84) {
        px(bx + 10, by + 9, 1, 3, alphaOf(grassDark, 0.5));
        px(bx + 12, by + 11, 1, 2, alphaOf(grassDark, 0.5));
      }
      if (h > 0.965 && season.grassToken !== '--color-frost') {
        px(bx + 11, by + 10, 2, 2, C('--color-gold'));
        px(bx + 12, by + 9, 1, 1, C('--color-white'));
      }
      if (h < 0.02 && season.grassToken !== '--color-frost') {
        px(bx + 4, by + 10, 2, 2, C('--color-berry'));
        px(bx + 5, by + 9, 1, 1, C('--color-white'));
      }
    }
  }

  // ---- plot borders / locked fields ---------------------------------------
  for (const plot of data.plots) {
    const bx = plot.x * TILE, by = plot.y * TILE;
    const bw = plot.w * TILE, bh = plot.h * TILE;
    if (s.expansions.includes(plot.id)) {
      outline(bx, by, bw, bh, alphaOf(C('--color-cream'), 0.28), 1);
    } else {
      // Locked field: dark wilds + a sign with the price.
      for (let y = plot.y; y < plot.y + plot.h; y++) {
        for (let x = plot.x; x < plot.x + plot.w; x++) {
          if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
          px(x * TILE, y * TILE, TILE, TILE, alphaOf(C('--color-ink'), 0.22));
        }
      }
      outline(bx, by, bw, bh, alphaOf(C('--color-wood-dark'), 0.9), 1);
      const cost = Economy.expansionCost(data, s, plot);
      label(`${plot.name.toUpperCase()}  LV ${plot.requiredLevel}  ${cost}g`,
        bx + bw / 2, by + bh / 2, 8, C('--color-cream'), C('--color-wood-dark'));
    }
  }

  // ---- tilled soil + crops -------------------------------------------------
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const tile = s.tiles[y * COLS + x];
      const bx = x * TILE, by = y * TILE;
      if (tile.tilled) {
        px(bx, by, TILE, TILE, tile.watered ? C('--color-soil-wet') : C('--color-soil'));
        outline(bx, by, TILE, TILE, C('--color-soil-dark'), 2);
        for (let i = 0; i < 3; i++) px(bx + 3 + i * 4, by + 5, 2, 6, alphaOf(C('--color-soil-dark'), 0.45));
        if (tile.watered) {
          px(bx + 3, by + 12, 2, 1, C('--color-sky-day'));
          px(bx + 11, by + 3, 2, 1, C('--color-sky-day'));
        }
        if (tile.fert) {
          const f = tile.fert === 'quality' ? C('--color-gold') : C('--color-hay');
          px(bx + 2, by + 2, 2, 2, f);
          px(bx + 12, by + 12, 2, 2, f);
        }
      }
      if (tile.crop) {
        const crop = data.cropsById[tile.crop.id];
        if (crop) {
          const stage = Growth.stageOf(data, tile);
          drawCropSprite(px, bx, by, crop, stage, reduced ? 0 : t, x * 7 + y * 13, tile.crop.withered, C);
          if (Growth.isMature(data, tile) && !tile.crop.withered) {
            const bob = Math.sin(t * 3 + x) > 0 ? 0 : 1;
            px(bx + 12, by + 1 + bob, 2, 2, C('--color-gold'));
            px(bx + 13, by + bob, 1, 1, C('--color-white'));
          }
        }
      }
    }
  }

  // ---- y-sorted entities (structures, objects, characters) ------------------
  const entities = [];

  for (const st of data.structures) {
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => drawStructure(px, outline, label, st, TILE, C, t, night, reduced)
    });
  }

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const obj = s.tiles[y * COLS + x]?.object;
      if (!obj) continue;
      entities.push({
        y: y * TILE + TILE,
        draw: () => drawObject(px, x * TILE, y * TILE, obj, t, C, x * 3 + y * 13, reduced)
      });
    }
  }

  for (const npc of data.npcs) {
    if (npc.x < x0 - 1 || npc.x > x1 + 1 || npc.y < y0 - 2 || npc.y > y1 + 1) continue;
    entities.push({
      y: npc.y * TILE + TILE,
      draw: () => {
        const bob = reduced ? 0 : (Math.sin(t * 1.8 + npc.x) > 0.6 ? -1 : 0);
        drawCharacter(px, npc.x * TILE, npc.y * TILE, npc.palette, npc.dir || 'down', bob, t, null, C, reduced);
      }
    });
  }

  const p = s.player;
  const swing = fx.find((f) => f.kind === 'swing');
  entities.push({
    y: p.y * TILE + TILE,
    draw: () => drawPlayerEntity(px, p, C, t, swing, reduced)
  });

  entities.sort((a, b) => a.y - b.y);
  for (const e of entities) e.draw();

  // ---- facing tile highlight ----------------------------------------------
  const f = game.facingTile();
  if (f.x >= 0 && f.y >= 0 && f.x < COLS && f.y < ROWS) {
    outline(f.x * TILE, f.y * TILE, TILE, TILE, alphaOf(C('--color-white'), 0.85), 1);
  }

  // ---- day / night tint + warm windows ------------------------------------
  if (phase.alpha > 0) px(view.x - TILE, view.y - TILE, view.w + TILE * 2, view.h + TILE * 2, alphaOf(C(phase.tint), phase.alpha));
  if (night) {
    for (const st of data.structures) {
      if (st.id === 'house' || st.id === 'house2' || st.id === 'house3') {
        const wx = (st.x + 1) * TILE + 4, wy = (st.y + st.h - 2) * TILE - 8;
        px(wx, wy, 8, 7, alphaOf(C('--color-gold'), 0.5));
        px(wx + (st.w - 3) * TILE, wy, 8, 7, alphaOf(C('--color-gold'), 0.5));
      }
    }
  }

  // ---- particles + floating text -------------------------------------------
  drawFx(px, fx, TILE, C, t, p);

  ctx.restore();
}

// ---- sprite pieces ----------------------------------------------------------

function drawCropSprite(px, bx, by, crop, stage, t, seed, withered, C) {
  const maxStage = Math.max(1, crop.stages - 1);
  const p = stage / maxStage;
  const leaf = withered ? C('--color-stone') : C(crop.palette.leaf);
  const fruit = withered ? C('--color-stone') : C(crop.palette.fruit);
  const stem = withered ? C('--color-stone') : C('--color-grass-dark');
  const sway = p > 0.25 ? Math.round(Math.sin(t * 1.9 + seed) * 1) : 0;
  const cx = bx + 8 + sway;
  const ground = by + 14;
  const h = 3 + Math.round(p * 7);

  if (crop.form === 'root') {
    px(cx - 2, ground - 3, 5, 3, fruit);
    px(cx - 3, ground - 2, 1, 2, fruit);
    px(cx + 2, ground - 2, 1, 2, fruit);
    px(cx, ground - 3 - h, 2, h, stem);
    px(cx - 4, ground - 3 - h, 4, 2, leaf);
    px(cx + 1, ground - 2 - h, 4, 2, leaf);
    if (p > 0.6) px(cx - 2, ground - 5 - h, 5, 2, leaf);
  } else if (crop.form === 'bush') {
    px(cx - 4, ground - 5, 9, 5, leaf);
    px(cx - 5, ground - 4, 2, 3, leaf);
    px(cx + 4, ground - 4, 2, 3, leaf);
    px(cx, ground - 5 - h, 2, h, stem);
    px(cx - 3, ground - 6 - h, 3, 2, leaf);
    px(cx + 1, ground - 6 - h, 3, 2, leaf);
    if (p > 0.55) {
      px(cx - 3, ground - 4, 2, 2, fruit);
      px(cx + 2, ground - 6, 2, 2, fruit);
      if (p > 0.85) px(cx, ground - 8, 2, 2, fruit);
    }
  } else if (crop.form === 'vine') {
    px(cx, ground - 2 - h * 2, 2, h * 2, stem);
    px(cx - 4, ground - 4 - h, 4, 2, leaf);
    px(cx + 1, ground - 6 - h, 4, 2, leaf);
    if (p > 0.35) px(cx - 5, ground - 8 - h, 4, 2, leaf);
    if (p > 0.55) {
      px(cx + 2, ground - 5 - h, 3, 3, fruit);
      if (p > 0.85) px(cx - 4, ground - 9 - h, 3, 3, fruit);
    }
  } else { // tree crop
    px(cx - 1, ground - 4 - h, 3, h + 4, C('--color-wood-dark'));
    px(cx - 5, ground - 7 - h, 11, 6, leaf);
    px(cx - 3, ground - 10 - h, 7, 4, leaf);
    if (p > 0.55) {
      px(cx - 4, ground - 6 - h, 2, 2, fruit);
      px(cx + 3, ground - 9 - h, 2, 2, fruit);
      if (p > 0.85) px(cx, ground - 4 - h, 2, 2, fruit);
    }
  }
}

function drawObject(px, bx, by, obj, t, C, seed, reduced) {
  const sway = reduced ? 0 : Math.round(Math.sin(t * 0.9 + seed) * 1);
  const damaged = (obj.hp ?? 1) < 2;
  switch (obj.kind) {
    case 'tree': {
      // shadow
      px(bx + 1, by + 13, 14, 3, alphaOf(C('--color-ink'), 0.18));
      // trunk
      px(bx + 7, by + 4, 3, 12, C('--color-wood-dark'));
      px(bx + 8, by + 4, 1, 12, C('--color-wood'));
      px(bx + 6, by + 12, 5, 2, C('--color-wood-dark'));
      // layered canopy (gently swaying) — tall rounded tree, distinct from bushes
      px(bx + 0 + sway, by + 1, 16, 8, C('--color-grass-dark'));
      px(bx + 2 + sway, by - 4, 12, 7, C('--color-grass-dark'));
      px(bx + 4 + sway, by - 7, 8, 4, C('--color-grass-dark'));
      px(bx + 1 + sway, by + 2, 14, 5, C('--color-leaf'));
      px(bx + 3 + sway, by - 2, 10, 5, C('--color-leaf'));
      px(bx + 5 + sway, by - 5, 6, 3, C('--color-leaf'));
      px(bx + 3 + sway, by + 4, 3, 2, alphaOf(C('--color-leaf'), 0.65));
      px(bx + 9 + sway, by - 1, 3, 2, alphaOf(C('--color-white'), 0.28));
      if (seededRandom(`pf|treef|${seed}`) > 0.55) {
        px(bx + 4 + sway, by + 1, 2, 2, C('--color-gold'));
        px(bx + 11 + sway, by - 3, 2, 2, C('--color-orange'));
        px(bx + 8 + sway, by + 5, 2, 2, C('--color-red'));
      }
      if (damaged) {
        px(bx + 8, by + 8, 2, 1, C('--color-cream'));
        px(bx + 7, by + 11, 1, 1, C('--color-cream'));
      }
      break;
    }
    case 'stump': {
      px(bx + 3, by + 11, 11, 3, alphaOf(C('--color-ink'), 0.18));
      px(bx + 5, by + 6, 7, 7, C('--color-wood-dark'));
      px(bx + 5, by + 5, 7, 3, C('--color-wood'));
      px(bx + 7, by + 6, 3, 1, C('--color-hay'));
      if (damaged) px(bx + 8, by + 8, 1, 2, C('--color-cream'));
      break;
    }
    case 'branch': {
      px(bx + 3, by + 10, 11, 2, C('--color-wood-dark'));
      px(bx + 5, by + 8, 7, 2, C('--color-wood'));
      px(bx + 11, by + 7, 2, 3, C('--color-wood-dark'));
      break;
    }
    case 'rock': {
      px(bx + 2, by + 11, 13, 3, alphaOf(C('--color-ink'), 0.18));
      px(bx + 3, by + 6, 11, 7, C('--color-stone'));
      px(bx + 5, by + 4, 7, 4, C('--color-stone'));
      px(bx + 5, by + 6, 3, 2, C('--color-white'));
      px(bx + 4, by + 11, 9, 2, alphaOf(C('--color-ink'), 0.25));
      if (damaged) {
        px(bx + 8, by + 7, 1, 3, C('--color-ink'));
        px(bx + 9, by + 9, 2, 1, C('--color-ink'));
      }
      break;
    }
    case 'bush':
    case 'berryBush': {
      px(bx + 2, by + 12, 12, 3, alphaOf(C('--color-ink'), 0.15));
      px(bx + 3 + sway, by + 7, 11, 7, C('--color-grass-dark'));
      px(bx + 5 + sway, by + 5, 7, 5, C('--color-leaf'));
      px(bx + 6 + sway, by + 7, 3, 2, alphaOf(C('--color-leaf'), 0.8));
      if (obj.kind === 'berryBush') {
        px(bx + 5 + sway, by + 8, 2, 2, C('--color-red'));
        px(bx + 10 + sway, by + 6, 2, 2, C('--color-red'));
        px(bx + 11 + sway, by + 10, 2, 2, C('--color-berry'));
      }
      break;
    }
    case 'weed': {
      px(bx + 3 + sway, by + 5, 2, 9, C('--color-grass-dark'));
      px(bx + 7 - sway, by + 3, 2, 11, C('--color-leaf'));
      px(bx + 11 + sway, by + 6, 2, 8, C('--color-grass-dark'));
      px(bx + 7 - sway, by + 2, 2, 2, C('--color-gold'));
      break;
    }
    case 'flower': {
      const head = [C('--color-berry'), C('--color-gold'), C('--color-red'), C('--color-white')][obj.v % 4];
      px(bx + 8, by + 7, 1, 7, C('--color-grass-dark'));
      px(bx + 6, by + 9, 2, 1, C('--color-leaf'));
      px(bx + 7 + sway, by + 4, 3, 3, head);
      px(bx + 8 + sway, by + 5, 1, 1, C('--color-gold'));
      break;
    }
    case 'herb': {
      px(bx + 5 + sway, by + 6, 2, 7, C('--color-teal'));
      px(bx + 8 - sway, by + 5, 2, 8, C('--color-teal'));
      px(bx + 6 + sway, by + 4, 4, 3, C('--color-sprout'));
      break;
    }
    default: break;
  }
}

function drawStructure(px, outline, label, st, TILE, C, t, night, reduced) {
  const bx = st.x * TILE, by = st.y * TILE;
  const bw = st.w * TILE, bh = st.h * TILE;
  switch (st.id) {
    case 'house': {
      // foundation + walls (planks)
      px(bx + 2, by + 22, bw - 4, bh - 22, C('--color-cream'));
      for (let i = 0; i < 5; i++) px(bx + 2, by + 26 + i * 11, bw - 4, 1, alphaOf(C('--color-wood'), 0.35));
      px(bx + 2, by + bh - 6, bw - 4, 6, C('--color-stone'));
      // roof (stepped shingles)
      for (let i = 0; i < 5; i++) {
        px(bx + i * 5, by + 18 - i * 4, bw - i * 10, 5, C('--color-red'));
        px(bx + i * 5, by + 22 - i * 4, bw - i * 10, 1, C('--color-wood-dark'));
        for (let k = 0; k < 6 - i; k++) {
          px(bx + i * 5 + k * 14 + 3, by + 19 - i * 4, 1, 3, alphaOf(C('--color-wood-dark'), 0.45));
        }
      }
      px(bx + 2, by + 22, bw - 4, 2, C('--color-wood-dark'));
      // chimney + animated smoke
      px(bx + bw - 26, by + 2, 10, 16, C('--color-stone'));
      px(bx + bw - 27, by + 1, 12, 3, C('--color-wood-dark'));
      if (!reduced) {
        for (let i = 0; i < 3; i++) {
          const ph = (t * 0.35 + i * 0.33) % 1;
          const sy = by + 2 - ph * 18;
          const sx = bx + bw - 24 + Math.sin(t * 0.9 + i * 2) * 4;
          px(sx, sy, 3 + i, 3 + i, alphaOf(C('--color-frost'), 0.5 * (1 - ph)));
        }
      }
      // door
      px(bx + bw / 2 - 8, by + bh - 24, 16, 24, C('--color-wood-dark'));
      px(bx + bw / 2 - 6, by + bh - 22, 12, 22, C('--color-wood'));
      px(bx + bw / 2 - 4, by + bh - 20, 8, 8, alphaOf(C('--color-wood-dark'), 0.5));
      px(bx + bw / 2 + 3, by + bh - 12, 2, 2, C('--color-gold'));
      // windows (warm light at night)
      const glass = night ? C('--color-gold') : C('--color-sky-day');
      for (const wx of [bx + 12, bx + bw - 30]) {
        px(wx, by + 30, 18, 14, C('--color-wood-dark'));
        px(wx + 2, by + 32, 14, 10, glass);
        px(wx + 8, by + 32, 2, 10, C('--color-wood-dark'));
        px(wx + 2, by + 36, 14, 2, C('--color-wood-dark'));
        px(wx - 1, by + 44, 20, 3, C('--color-wood'));
        px(wx + 2, by + 43, 4, 2, C('--color-berry'));
        px(wx + 10, by + 43, 4, 2, C('--color-leaf'));
      }
      break;
    }
    case 'house2':
    case 'house3': {
      const roof = st.id === 'house2' ? C('--color-teal') : C('--color-hay');
      px(bx + 1, by + 14, bw - 2, bh - 14, C('--color-cream'));
      px(bx + 1, by + bh - 4, bw - 2, 4, C('--color-stone'));
      for (let i = 0; i < 3; i++) {
        px(bx + 2 + i * 3, by + 12 - i * 4, bw - 4 - i * 6, 5, roof);
        px(bx + 2 + i * 3, by + 16 - i * 4, bw - 4 - i * 6, 1, C('--color-wood-dark'));
      }
      px(bx + bw / 2 - 5, by + bh - 16, 10, 16, C('--color-wood'));
      px(bx + bw / 2 + 2, by + bh - 9, 1, 1, C('--color-gold'));
      const glass = night ? C('--color-gold') : C('--color-sky-day');
      px(bx + 6, by + 20, 9, 7, C('--color-wood-dark'));
      px(bx + 7, by + 21, 7, 5, glass);
      px(bx + bw - 15, by + 20, 9, 7, C('--color-wood-dark'));
      px(bx + bw - 14, by + 21, 7, 5, glass);
      break;
    }
    case 'stall': {
      px(bx + 2, by + 16, bw - 4, 18, C('--color-wood'));
      px(bx + 2, by + 29, bw - 4, 5, C('--color-wood-dark'));
      px(bx + 4, by + 21, 10, 8, C('--color-gold'));
      px(bx + 16, by + 19, 9, 10, C('--color-red'));
      px(bx + 30, by + 22, 10, 7, C('--color-leaf'));
      px(bx + 42, by + 20, 8, 9, C('--color-orange'));
      // striped awning
      for (let i = 0; i < 8; i++) {
        px(bx + i * 6, by + 4, 6, 8, i % 2 ? C('--color-cream') : C('--color-red'));
        px(bx + i * 6, by + 12, 6, 2, C('--color-wood-dark'));
      }
      px(bx, by + 2, bw, 3, C('--color-wood-dark'));
      label('MARKET', bx + bw / 2, by + 8, 6, C('--color-cream'), C('--color-wood-dark'));
      break;
    }
    case 'bin': {
      px(bx + 1, by + 3, 14, 12, C('--color-wood-dark'));
      for (let i = 0; i < 3; i++) px(bx + 2, by + 5 + i * 3, 12, 1, C('--color-wood'));
      px(bx, by + 2, 16, 3, C('--color-soil'));
      px(bx + 3, by + 1, 3, 2, C('--color-leaf'));
      px(bx + 10, by, 3, 3, C('--color-leaf'));
      break;
    }
    case 'well': {
      px(bx + 2, by + 8, 12, 8, C('--color-stone'));
      px(bx + 3, by + 9, 10, 2, C('--color-water-dark'));
      px(bx + 3, by + 2, 2, 8, C('--color-wood-dark'));
      px(bx + 11, by + 2, 2, 8, C('--color-wood-dark'));
      px(bx + 1, by, 14, 3, C('--color-red'));
      px(bx + 7, by + 3, 2, 5, C('--color-wood'));
      break;
    }
    default:
      px(bx, by + bh - TILE, bw, TILE, C('--color-wood-dark'));
      break;
  }
}

// ---- characters -------------------------------------------------------------
function drawCharacter(px, bx, by, palette, dir, bob, t, walk, C, reduced) {
  const shirt = C(palette.shirt);
  const hair = C(palette.hair);
  const hat = C(palette.hat);
  const skin = C('--color-cream');
  const dark = C('--color-ink');
  const step = walk ? (Math.sin(walk) > 0 ? 1 : -1) : 0;

  // shadow
  px(bx + 4, by + 17, 8, 2, alphaOf(dark, 0.18));
  // legs (walk cycle)
  px(bx + 4 + (dir === 'left' ? -step : 0), by + 13 + bob, 3, 4, dark);
  px(bx + 9 + (dir === 'right' ? step : 0), by + 13 + bob, 3, 4, dark);
  // body + arms
  px(bx + 3, by + 7 + bob, 10, 7, shirt);
  px(bx + 2, by + 8 + bob, 2, 5, shirt);
  px(bx + 12, by + 8 + bob, 2, 5, shirt);
  px(bx + 3, by + 12 + bob, 10, 2, alphaOf(dark, 0.22));
  // head
  px(bx + 4, by + 2 + bob, 8, 6, skin);
  px(bx + 3, by + 1 + bob, 10, 3, hair);
  // straw hat with band
  px(bx + 2, by + 0 + bob, 12, 2, hat);
  px(bx + 5, by - 1 + bob, 6, 1, hat);
  px(bx + 3, by + 1 + bob, 10, 1, alphaOf(C('--color-red'), 0.75));
  // face
  if (dir === 'down' || dir === 'left' || dir === 'right') {
    px(bx + 5, by + 5 + bob, 1, 1, dark);
    px(bx + 10, by + 5 + bob, 1, 1, dark);
    if (dir === 'down' && !reduced && Math.sin(t * 0.7 + bx) > 0.985) {
      px(bx + 5, by + 5 + bob, 1, 1, skin);
      px(bx + 10, by + 5 + bob, 1, 1, skin);
    }
  }
  if (dir === 'left') px(bx + 3, by + 5 + bob, 1, 1, dark);
  if (dir === 'right') px(bx + 12, by + 5 + bob, 1, 1, dark);
  if (dir === 'up') px(bx + 5, by + 2 + bob, 6, 3, hair);
}

let lastPlayerPos = null;
let walkPhase = 0;

function drawPlayerEntity(px, p, C, t, swing, reduced) {
  let moving = false;
  if (lastPlayerPos) {
    moving = Math.abs(lastPlayerPos.x - p.x) + Math.abs(lastPlayerPos.y - p.y) > 0.0025;
  }
  lastPlayerPos = { x: p.x, y: p.y };
  if (!reduced) walkPhase += moving ? 0.28 : -walkPhase * 0.2;
  const bob = moving && !reduced ? (Math.sin(walkPhase * 2) > 0 ? -1 : 0) : 0;
  const bx = Math.round(p.x * 16 - 8);
  const by = Math.round(p.y * 16 - 12);
  drawCharacter(px, bx, by,
    { shirt: '--color-teal', hair: '--color-wood-dark', hat: '--color-gold' },
    p.dir, bob, t, moving ? walkPhase : 0, C, reduced);

  // tool swing arc
  if (swing) {
    const k = 1 - clamp((swing.life ?? 0) / (swing.maxLife || 0.3), 0, 1);
    const ang = -1.2 + k * 2.2;
    const reach = 10;
    const sx = bx + 8 + Math.cos(ang) * reach;
    const sy = by + 8 + Math.sin(ang) * reach;
    const tool = swing.tool || 'hoe';
    const col = tool === 'axe' ? C('--color-wood')
      : tool === 'pickaxe' ? C('--color-stone')
        : tool === 'wateringCan' ? C('--color-sky-day')
          : tool === 'scythe' ? C('--color-frost')
            : tool === 'seed' ? C('--color-leaf')
              : tool === 'fertilizer' ? C('--color-hay') : C('--color-soil');
    px(sx, sy, 3, 3, col);
    px(sx + 1, sy - 4, 1, 5, C('--color-wood-dark'));
    px(bx + 8 + Math.cos(ang) * (reach - 4), by + 8 + Math.sin(ang) * (reach - 4), 2, 2, alphaOf(col, 0.6));
  }
}

// ---- particles & floating text ----------------------------------------------
function drawFx(px, fx, TILE, C, t, p) {
  for (const f of fx) {
    if (f.kind === 'cursor') {
      const a = clamp(f.life / (f.maxLife || 1), 0, 1);
      px(f.x * TILE, f.y * TILE, TILE, 1, alphaOf(C('--color-gold'), a));
      px(f.x * TILE, f.y * TILE + TILE - 1, TILE, 1, alphaOf(C('--color-gold'), a));
      px(f.x * TILE, f.y * TILE, 1, TILE, alphaOf(C('--color-gold'), a));
      px(f.x * TILE + TILE - 1, f.y * TILE, 1, TILE, alphaOf(C('--color-gold'), a));
      continue;
    }
    if (f.kind === 'swing') continue;
    const ax = f.x * TILE + 8;
    const ay = f.y * TILE + 4;
    const a = clamp(f.life / (f.maxLife || 1), 0, 1);
    if (f.text) {
      const col = f.kind === 'cash' ? C('--color-gold')
        : f.kind === 'xp' ? C('--color-white') : C('--color-cream');
      const size = f.kind === 'cash' ? 8 : 7;
      ctxFontText(px, f.text, ax, ay, size, col, a, C('--color-ink'));
    } else {
      const col = f.kind === 'water' ? C('--color-sky-day')
        : f.kind === 'harvest' ? C('--color-gold')
          : f.kind === 'chip' ? C('--color-wood')
            : f.kind === 'spark' ? C('--color-stone')
              : f.kind === 'leaf' ? C('--color-leaf')
                : f.kind === 'till' ? C('--color-soil-dark') : C('--color-leaf');
      px(ax + (f.ox || 0), ay + (f.oy || 0), 2, 2, alphaOf(col, a));
    }
  }
}

// Floating text needs fillText; drawWorldScene's px helper can't do it, so the
// text renderer is passed via a tiny closure trick: the scene binds ctx here.
let _ctx = null;
function ctxFontText(px, text, x, y, size, color, a, shadow) {
  if (!_ctx) return;
  _ctx.font = `${size}px ${FONT}`;
  _ctx.textAlign = 'center';
  _ctx.textBaseline = 'middle';
  _ctx.fillStyle = alphaOf(shadow, a * 0.85);
  _ctx.fillText(text, x + 1, y + 1);
  _ctx.globalAlpha = a;
  _ctx.fillStyle = color;
  _ctx.fillText(text, x, y);
  _ctx.globalAlpha = 1;
}

// =============================================================================
// createRenderer: browser glue — camera, offscreen blit, minimap, resize.
// =============================================================================
export function createRenderer(canvas, data, opts = {}) {
  const TILE = data.config.world.tile;
  const COLS = data.config.world.cols;
  const ROWS = data.config.world.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;

  const dctx = canvas.getContext('2d', { alpha: false });
  const offscreen = document.createElement('canvas');
  const ctx = offscreen.getContext('2d');
  _ctx = ctx;

  let theme = readTheme();
  let cssW = 0, cssH = 0, dpr = 1, zoom = 3;
  let viewW = 0, viewH = 0;
  // camera (art pixels, top-left of the viewport)
  const cam = { x: 0, y: 0, tx: 0, ty: 0 };
  let lastT = 0;
  let ambient = [];
  let minimapTimer = 0;

  const C = (token) => theme[token] || theme['--color-ink'];

  function resize(force = false) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const nw = Math.max(320, Math.round(rect.width || 960));
    const nh = Math.max(240, Math.round(rect.height || 560));
    const ndpr = Math.min(window.devicePixelRatio || 1, 2);
    theme = readTheme();
    if (!force && nw === cssW && nh === cssH && ndpr === dpr) return;
    cssW = nw;
    cssH = nh;
    dpr = ndpr;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    zoom = cssW < 640 ? 2 : 3;
    viewW = Math.ceil(cssW / zoom);
    viewH = Math.ceil(cssH / zoom);
    offscreen.width = viewW;
    offscreen.height = viewH;
    ctx.imageSmoothingEnabled = false;
    dctx.imageSmoothingEnabled = false;
    _ctx = ctx;
    ambient = [];
  }

  function screenToTile(sx, sy) {
    const ax = sx / zoom + cam.x;
    const ay = sy / zoom + cam.y;
    const x = Math.floor(ax / TILE);
    const y = Math.floor(ay / TILE);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return { x, y };
  }
  function tileToScreen(tx, ty) {
    return { x: (tx * TILE - cam.x) * zoom, y: (ty * TILE - cam.y) * zoom };
  }

  // ---- ambient life: rain / snow / petals / leaves / fireflies / butterflies
  function updateAmbient(game, dt) {
    const s = game.s;
    const phase = Time.dayPhase(s);
    const season = Time.seasonInfo(s, data).name;
    let kind = 'butterfly';
    if (s.weather === 'rain') kind = 'rain';
    else if (s.weather === 'snow') kind = 'snow';
    else if (phase.name === 'Night' || phase.name === 'Dusk') kind = 'firefly';
    else if (season === 'Spring') kind = 'petal';
    else if (season === 'Autumn') kind = 'leaf';

    const want = kind === 'rain' ? 90 : kind === 'snow' ? 60 : kind === 'firefly' ? 26 : 16;
    ambient = ambient.filter((a) => a.kind === kind && a.life > 0
      && a.x > cam.x - 60 && a.x < cam.x + viewW + 60
      && a.y > cam.y - 60 && a.y < cam.y + viewH + 60);
    while (ambient.length < want) {
      ambient.push({
        kind,
        x: cam.x + Math.random() * viewW,
        y: cam.y + Math.random() * viewH,
        vx: kind === 'rain' ? -30 : kind === 'leaf' ? 8 + Math.random() * 8 : (Math.random() - 0.5) * 6,
        vy: kind === 'rain' ? 190 : kind === 'snow' ? 16 + Math.random() * 10
          : kind === 'petal' ? 12 + Math.random() * 8 : kind === 'firefly' ? 0 : -2 + Math.random() * 4,
        life: 4 + Math.random() * 6,
        ph: Math.random() * 6.28
      });
    }
    for (const a of ambient) {
      a.life -= dt;
      if (a.kind === 'firefly') {
        a.x += Math.sin(a.ph + performance.now() / 700) * 12 * dt;
        a.y += Math.cos(a.ph + performance.now() / 900) * 8 * dt;
      } else if (a.kind === 'butterfly') {
        a.x += Math.sin(a.ph + performance.now() / 500) * 18 * dt;
        a.y += Math.cos(a.ph * 2 + performance.now() / 640) * 12 * dt;
      } else {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
      }
    }
  }

  function drawAmbient() {
    for (const a of ambient) {
      const sx = a.x, sy = a.y;
      switch (a.kind) {
        case 'rain':
          ctx.fillStyle = alphaOf(C('--color-sky-day'), 0.55);
          ctx.fillRect(Math.round(sx), Math.round(sy), 1, 5);
          break;
        case 'snow':
          ctx.fillStyle = alphaOf(C('--color-white'), 0.85);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          break;
        case 'petal':
          ctx.fillStyle = alphaOf(C('--color-berry'), 0.8);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          break;
        case 'leaf':
          ctx.fillStyle = alphaOf(C('--color-orange'), 0.8);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          break;
        case 'firefly': {
          const blink = (Math.sin(a.ph + performance.now() / 300) + 1) / 2;
          ctx.fillStyle = alphaOf(C('--color-gold'), 0.25 + blink * 0.75);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          break;
        }
        case 'butterfly': {
          const flap = Math.sin(a.ph + performance.now() / 120) > 0 ? 2 : 1;
          const col = Math.sin(a.ph) > 0 ? C('--color-berry') : C('--color-sky-day');
          ctx.fillStyle = col;
          ctx.fillRect(Math.round(sx), Math.round(sy), flap, 2);
          ctx.fillRect(Math.round(sx) + 3, Math.round(sy), flap, 2);
          break;
        }
        default: break;
      }
    }
  }

  function render(game, t, fx) {
    const dt = Math.min(0.1, lastT ? t - lastT : 1 / 60);
    lastT = t;
    const s = game.s;

    // smooth camera toward the player
    cam.tx = clamp(s.player.x * TILE - viewW / 2, 0, Math.max(0, WORLD_W - viewW));
    cam.ty = clamp(s.player.y * TILE - viewH / 2, 0, Math.max(0, WORLD_H - viewH));
    const k = 1 - Math.exp(-9 * dt);
    cam.x = lerp(cam.x, cam.tx, k);
    cam.y = lerp(cam.y, cam.ty, k);

    if (!opts.reducedMotion) updateAmbient(game, dt);
    else ambient = [];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = C('--color-grass-dark');
    ctx.fillRect(0, 0, viewW, viewH);

    drawWorldScene(ctx, game, data, theme, t, fx,
      { x: cam.x, y: cam.y, w: viewW, h: viewH },
      { reducedMotion: opts.reducedMotion });
    if (!opts.reducedMotion) drawAmbient();

    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.imageSmoothingEnabled = false;
    dctx.fillStyle = C('--color-wood-dark');
    dctx.fillRect(0, 0, canvas.width, canvas.height);
    dctx.drawImage(offscreen, 0, 0, viewW, viewH, 0, 0, canvas.width, canvas.height);

    // minimap at ~4 Hz
    minimapTimer += dt;
    if (opts.minimap && minimapTimer > 0.22) {
      minimapTimer = 0;
      drawMinimap(game, opts.minimap);
    }
  }

  function drawMinimap(game, mc) {
    const mctx = mc.getContext && mc.getContext('2d');
    if (!mctx) return;
    const w = mc.width, h = mc.height;
    const s = game.s;
    const sx = w / COLS, sy = h / ROWS;
    mctx.imageSmoothingEnabled = false;
    mctx.fillStyle = C('--color-ink');
    mctx.fillRect(0, 0, w, h);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const ch = s.terrain[y * COLS + x];
        mctx.fillStyle = ch === 'W' ? C('--color-water')
          : ch === 'S' ? C('--color-sand')
            : ch === 'P' ? C('--color-soil')
              : ch === 'D' ? C('--color-soil')
                : C('--color-grass');
        mctx.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx), Math.ceil(sy));
        const obj = s.tiles[y * COLS + x]?.object;
        if (obj && obj.kind === 'tree') {
          mctx.fillStyle = C('--color-grass-dark');
          mctx.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx), Math.ceil(sy));
        } else if (obj && obj.kind === 'rock') {
          mctx.fillStyle = C('--color-stone');
          mctx.fillRect(Math.floor(x * sx), Math.floor(y * sy), Math.ceil(sx), Math.ceil(sy));
        }
      }
    }
    for (const st of data.structures) {
      mctx.fillStyle = st.id === 'house' ? C('--color-red') : C('--color-wood');
      mctx.fillRect(Math.floor(st.x * sx), Math.floor(st.y * sy), Math.ceil(st.w * sx), Math.ceil(st.h * sy));
    }
    // player + view box
    mctx.fillStyle = C('--color-white');
    mctx.strokeStyle = C('--color-white');
    mctx.lineWidth = 1;
    mctx.strokeRect(
      (cam.x / TILE) * sx, (cam.y / TILE) * sy,
      (viewW / TILE) * sx, (viewH / TILE) * sy
    );
    mctx.fillStyle = C('--color-gold');
    mctx.fillRect(Math.floor(s.player.x * sx) - 1, Math.floor(s.player.y * sy) - 1, 3, 3);
  }

  resize();
  return {
    resize, render, screenToTile, tileToScreen, drawMinimap,
    refreshTheme: () => { theme = readTheme(); },
    setReducedMotion: (v) => { opts.reducedMotion = !!v; },
    get zoom() { return zoom; },
    get camera() { return { ...cam }; }
  };
}
