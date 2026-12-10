// =============================================================================
// Canvas 2D renderer. EVERY sprite is drawn procedurally from small pixel rects
// and every color comes from the @theme palette read via getComputedStyle().
// TODO: each draw*() function below is a drop-in point for a real pixel-art
// spritesheet / tile atlas if real art assets are added later.
// =============================================================================

import { seededRandom, clamp } from './util.js';
import { readTheme, alphaOf } from './theme.js';
import * as Growth from './systems/growth.js';
import * as Time from './systems/time.js';
import * as Economy from './systems/economy.js';

const FONT = '"Pixelify Sans", "Courier New", monospace';

export function createRenderer(canvas, data) {
  const TILE = data.config.world.tile;
  const COLS = data.config.world.cols;
  const ROWS = data.config.world.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;

  // Draw the whole world at 1 art pixel : 1 canvas pixel into an offscreen
  // buffer, then blit it with imageSmoothingEnabled=false. This keeps sprites
  // perfectly crisp even at fractional zoom (a plain scaled transform would
  // anti-alias the pixel edges).
  const dctx = canvas.getContext('2d', { alpha: false });
  const offscreen = document.createElement('canvas');
  offscreen.width = WORLD_W;
  offscreen.height = WORLD_H;
  const ctx = offscreen.getContext('2d');

  let theme = readTheme();
  let cssW = 0, cssH = 0, dpr = 1, zoom = 2, ox = 0, oy = 0;
  let lastPlayer = null;

  const C = (token) => theme[token] || theme['--color-ink'];

  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function outline(x, y, w, h, color, t = 1) {
    px(x, y, w, t, color); px(x, y + h - t, w, t, color);
    px(x, y, t, h, color); px(x + w - t, y, t, h, color);
  }
  function label(text, cx, cy, size, color, bg) {
    ctx.font = `${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (bg) {
      const w = ctx.measureText(text).width + 6;
      px(cx - w / 2, cy - size / 2 - 2, w, size + 3, bg);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
  }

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
    zoom = clamp(Math.min(cssW / WORLD_W, cssH / WORLD_H) * 0.98, 1, 6);
    ox = Math.floor((cssW - WORLD_W * zoom) / 2);
    oy = Math.floor((cssH - WORLD_H * zoom) / 2);
    ctx.imageSmoothingEnabled = false;
    dctx.imageSmoothingEnabled = false;
  }

  function screenToTile(sx, sy) {
    const ax = (sx - ox) / zoom;
    const ay = (sy - oy) / zoom;
    const x = Math.floor(ax / TILE);
    const y = Math.floor(ay / TILE);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
    return { x, y };
  }
  function tileToScreen(tx, ty) {
    return { x: ox + tx * TILE * zoom, y: oy + ty * TILE * zoom };
  }

  // ---- ground -------------------------------------------------------------
  function drawGround(game, t) {
    const season = Time.seasonInfo(game.s, data);
    const base = C(season.grassToken);
    const accent = C(season.accentToken);
    const dark = C('--color-grass-dark');
    px(0, 0, WORLD_W, WORLD_H, base);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const h = seededRandom(`pf|grass|${x}|${y}`);
        const bx = x * TILE, by = y * TILE;
        if (h < 0.2) px(bx, by, TILE, TILE, alphaOf(accent, 0.12));
        if (h > 0.86) {
          px(bx + 4, by + 6, 1, 3, alphaOf(dark, 0.55));
          px(bx + 6, by + 5, 1, 4, alphaOf(dark, 0.55));
          px(bx + 8, by + 7, 1, 2, alphaOf(dark, 0.55));
        }
        if (h > 0.975 && season.grassToken !== '--color-frost') {
          px(bx + 11, by + 10, 2, 2, C('--color-gold'));
          px(bx + 12, by + 9, 1, 1, C('--color-white'));
        }
      }
    }
    // Dirt paths
    for (const p of data.config.paths) {
      px(p.x * TILE, p.y * TILE, p.w * TILE, p.h * TILE, C('--color-soil'));
      for (let x = p.x; x < p.x + p.w; x++) {
        for (let y = p.y; y < p.y + p.h; y++) {
          if (seededRandom(`pf|path|${x}|${y}`) > 0.65) {
            px(x * TILE + 3, y * TILE + 6, 2, 2, C('--color-soil-dark'));
            px(x * TILE + 10, y * TILE + 10, 2, 2, C('--color-soil-dark'));
          }
        }
      }
    }
  }

  function drawPlots(game) {
    for (const plot of data.plots) {
      if (game.s.expansions.includes(plot.id)) {
        outline(plot.x * TILE, plot.y * TILE, plot.w * TILE, plot.h * TILE,
          alphaOf(C('--color-cream'), 0.4), 1);
        continue;
      }
      const bx = plot.x * TILE, by = plot.y * TILE;
      const bw = plot.w * TILE, bh = plot.h * TILE;
      px(bx, by, bw, bh, alphaOf(C('--color-ink'), 0.3));
      outline(bx, by, bw, bh, alphaOf(C('--color-wood-dark'), 0.9), 1);
      const cost = Economy.expansionCost(data, game.s, plot);
      label(`${plot.name.toUpperCase()}  LV ${plot.requiredLevel}  ${cost}g`,
        bx + bw / 2, by + bh / 2, 7, C('--color-cream'), C('--color-wood-dark'));
    }
  }

  function drawSoil(game) {
    const s = game.s;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const tile = s.tiles[y * COLS + x];
        if (!tile.tilled) continue;
        const bx = x * TILE, by = y * TILE;
        px(bx, by, TILE, TILE, tile.watered ? C('--color-soil-wet') : C('--color-soil'));
        outline(bx, by, TILE, TILE, C('--color-soil-dark'), 2);
        for (let i = 0; i < 3; i++) {
          px(bx + 3 + i * 4, by + 5, 2, 6, alphaOf(C('--color-soil-dark'), 0.45));
        }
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
    }
  }

  function drawCrops(game, t) {
    const s = game.s;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const tile = s.tiles[y * COLS + x];
        if (!tile.crop) continue;
        const crop = data.cropsById[tile.crop.id];
        if (!crop) continue;
        const stage = Growth.stageOf(data, tile);
        drawCropSprite(x * TILE, y * TILE, crop, stage, t, x * 7 + y * 13, tile.crop.withered);
        if (Growth.isMature(data, tile) && !tile.crop.withered) {
          const bob = Math.sin(t * 3 + x) > 0 ? 0 : 1;
          px(x * TILE + 12, y * TILE + 1 + bob, 2, 2, C('--color-gold'));
          px(x * TILE + 13, y * TILE + bob, 1, 1, C('--color-white'));
        }
      }
    }
  }

  // TODO: replace with a per-crop spritesheet row (stages x frames).
  function drawCropSprite(bx, by, crop, stage, t, seed, withered) {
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
    } else { // tree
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

  // ---- structures & decoration -------------------------------------------
  // TODO: replace each of these with real building sprites from an atlas.
  function drawFence() {
    const wood = C('--color-wood');
    const dark = C('--color-wood-dark');
    for (let x = 0; x < COLS; x++) {
      for (const y of [0, ROWS - 1]) {
        px(x * TILE + 2, y * TILE + 6, 3, 10, dark);
        px(x * TILE + 1, y * TILE + 5, 5, 2, wood);
        px(x * TILE + 5, y * TILE + 8, 11, 2, wood);
      }
    }
    for (let y = 1; y < ROWS - 1; y++) {
      for (const x of [0, COLS - 1]) {
        px(x * TILE + 6, y * TILE + 4, 3, 10, dark);
        px(x * TILE + 5, y * TILE + 3, 5, 2, wood);
      }
    }
  }

  function drawHouse() {
    const s = data.structures.find((v) => v.id === 'house');
    const bx = s.x * TILE, by = s.y * TILE;
    const bw = s.w * TILE, bh = s.h * TILE;
    px(bx + 2, by + 18, bw - 4, bh - 18, C('--color-cream'));
    px(bx + 2, by + 18, bw - 4, 2, C('--color-wood-dark'));
    // stepped roof
    for (let i = 0; i < 5; i++) {
      px(bx + i * 3, by + 17 - i * 3, bw - i * 6, 4, C('--color-red'));
      px(bx + i * 3, by + 20 - i * 3, bw - i * 6, 1, C('--color-wood-dark'));
    }
    px(bx + 34, by + 2, 6, 12, C('--color-wood-dark'));
    px(bx + 33, by + 1, 8, 3, C('--color-stone'));
    // door
    px(bx + 19, by + 32, 11, 16, C('--color-wood-dark'));
    px(bx + 21, by + 34, 7, 14, C('--color-wood'));
    px(bx + 26, by + 41, 2, 2, C('--color-gold'));
    // windows
    px(bx + 6, by + 26, 9, 8, C('--color-wood-dark'));
    px(bx + 7, by + 27, 7, 6, C('--color-sky-day'));
    px(bx + 33, by + 26, 9, 8, C('--color-wood-dark'));
    px(bx + 34, by + 27, 7, 6, C('--color-sky-day'));
    label('HOME', bx + bw / 2, by + 24, 6, C('--color-cream'), C('--color-wood-dark'));
  }

  function drawStall() {
    const s = data.structures.find((v) => v.id === 'stall');
    const bx = s.x * TILE, by = s.y * TILE;
    const bw = s.w * TILE;
    px(bx + 2, by + 14, bw - 4, 18, C('--color-wood'));
    px(bx + 2, by + 27, bw - 4, 5, C('--color-wood-dark'));
    px(bx + 4, by + 20, 10, 8, C('--color-gold'));
    px(bx + 18, by + 18, 9, 10, C('--color-red'));
    px(bx + 31, by + 21, 10, 7, C('--color-leaf'));
    // striped awning
    for (let i = 0; i < 8; i++) {
      px(bx + i * 6, by + 4, 6, 7, i % 2 ? C('--color-cream') : C('--color-red'));
      px(bx + i * 6, by + 11, 6, 2, C('--color-wood-dark'));
    }
    px(bx, by + 2, bw, 3, C('--color-wood-dark'));
    label('MARKET', bx + bw / 2, by + 7, 6, C('--color-cream'), C('--color-wood-dark'));
  }

  function drawBin() {
    const s = data.structures.find((v) => v.id === 'bin');
    const bx = s.x * TILE, by = s.y * TILE;
    px(bx + 1, by + 3, 14, 12, C('--color-wood-dark'));
    for (let i = 0; i < 3; i++) px(bx + 2, by + 5 + i * 3, 12, 1, C('--color-wood'));
    px(bx, by + 2, 16, 3, C('--color-soil'));
    px(bx + 3, by + 1, 3, 2, C('--color-leaf'));
    px(bx + 10, by, 3, 3, C('--color-leaf'));
  }

  function drawTree(bx, by, t, seed) {
    px(bx + 6, by + 8, 4, 8, C('--color-wood-dark'));
    px(bx + 2, by + 1, 12, 8, C('--color-grass-dark'));
    px(bx + 4, by - 2, 8, 4, C('--color-leaf'));
    px(bx + 1, by + 5, 3, 3, C('--color-grass-dark'));
    px(bx + 12, by + 5, 3, 3, C('--color-grass-dark'));
    if (Math.sin(t * 0.8 + seed) > 0.7) px(bx + 10, by + 4, 2, 2, C('--color-gold'));
  }

  function drawRock(bx, by) {
    px(bx + 3, by + 8, 10, 6, C('--color-stone'));
    px(bx + 5, by + 6, 7, 3, C('--color-stone'));
    px(bx + 5, by + 9, 3, 2, C('--color-white'));
  }

  function drawSign(bx, by, text) {
    px(bx + 7, by + 9, 2, 7, C('--color-wood-dark'));
    px(bx + 1, by + 3, 14, 8, C('--color-wood-dark'));
    px(bx + 2, by + 4, 12, 6, C('--color-wood'));
    label(text, bx + 8, by + 7, 5, C('--color-cream'));
  }

  function drawDecor(t) {
    drawFence();
    drawTree(4 * TILE, 1 * TILE, t, 1);
    drawTree(6 * TILE, 1 * TILE, t, 3);
    drawTree(12 * TILE, 1 * TILE, t, 5);
    drawRock(13 * TILE, 2 * TILE);
    drawTree(18 * TILE, 2 * TILE, t, 7);
    drawRock(18 * TILE, 12 * TILE);
    drawHouse();
    drawStall();
    drawBin();
    drawSign(4 * TILE, 3 * TILE, 'BED');
    drawSign(18 * TILE, 3 * TILE, 'SHOP');
    drawSign(15 * TILE, 9 * TILE, 'COMP');
  }

  // ---- characters ---------------------------------------------------------
  // TODO: replace with a character spritesheet (4 facings x walk frames).
  function drawCharacter(bx, by, palette, dir, bob, t) {
    const shirt = C(palette.shirt);
    const hair = C(palette.hair);
    const hat = C(palette.hat);
    const skin = C('--color-cream');
    const dark = C('--color-ink');
    px(bx + 4, by + 14 + bob, 3, 4, dark);
    px(bx + 9, by + 14 + bob, 3, 4, dark);
    px(bx + 3, by + 8 + bob, 10, 7, shirt);
    px(bx + 2, by + 9 + bob, 2, 4, shirt);
    px(bx + 12, by + 9 + bob, 2, 4, shirt);
    px(bx + 4, by + 3 + bob, 8, 6, skin);
    px(bx + 3, by + 1 + bob, 10, 3, hair);
    px(bx + 2, by + 0 + bob, 12, 2, hat);
    px(bx + 5, by - 1 + bob, 6, 1, hat);
    if (dir === 'down' || dir === 'left' || dir === 'right') {
      px(bx + 5, by + 6 + bob, 1, 1, dark);
      px(bx + 10, by + 6 + bob, 1, 1, dark);
    }
    if (dir === 'left') px(bx + 3, by + 6 + bob, 1, 1, dark);
    if (dir === 'right') px(bx + 12, by + 6 + bob, 1, 1, dark);
    if (Math.sin(t * 2 + bx) > 0.95) px(bx + 13, by + 3 + bob, 2, 2, C('--color-white'));
  }

  function drawNPCs(game, t) {
    data.npcs.forEach((npc, i) => {
      const bob = Math.sin(t * 1.8 + i * 2) > 0.6 ? -1 : 0;
      drawCharacter(npc.x * TILE, npc.y * TILE, npc.palette, i % 2 ? 'left' : 'down', bob, t);
    });
  }

  function drawPlayer(game, t) {
    const p = game.s.player;
    let moving = false;
    if (lastPlayer) moving = Math.abs(lastPlayer.x - p.x) + Math.abs(lastPlayer.y - p.y) > 0.002;
    lastPlayer = { x: p.x, y: p.y };
    const bob = moving ? (Math.sin(t * 12) > 0 ? -1 : 0) : 0;
    drawCharacter(Math.round(p.x * TILE - TILE / 2), Math.round(p.y * TILE - TILE / 2),
      { shirt: '--color-teal', hair: '--color-wood-dark', hat: '--color-gold' }, p.dir, bob, t);
  }

  function drawFacing(game) {
    const f = game.facingTile();
    if (f.x < 0 || f.y < 0 || f.x >= COLS || f.y >= ROWS) return;
    outline(f.x * TILE, f.y * TILE, TILE, TILE, alphaOf(C('--color-white'), 0.85), 1);
  }

  function drawDayNight(game) {
    const phase = Time.dayPhase(game.s);
    if (phase.alpha > 0) px(0, 0, WORLD_W, WORLD_H, alphaOf(C(phase.tint), phase.alpha));
  }

  function drawFx(fx) {
    for (const f of fx) {
      if (f.kind === 'cursor') {
        outline(f.x * TILE, f.y * TILE, TILE, TILE, C('--color-gold'), 1);
        continue;
      }
      const ax = f.x * TILE + 8;
      const ay = f.y * TILE + 4;
      const a = clamp(f.life / (f.maxLife || 1), 0, 1);
      if (f.text) {
        const col = f.kind === 'cash' ? C('--color-gold')
          : f.kind === 'xp' ? C('--color-white') : C('--color-cream');
        ctx.font = `7px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = alphaOf(C('--color-ink'), a * 0.85);
        ctx.fillText(f.text, ax + 1, ay + 1);
        ctx.fillStyle = col;
        ctx.fillText(f.text, ax, ay);
      } else {
        const col = f.kind === 'water' ? C('--color-sky-day')
          : f.kind === 'harvest' ? C('--color-gold')
            : f.kind === 'till' ? C('--color-soil-dark') : C('--color-leaf');
        px(ax + f.ox, ay + f.oy, 2, 2, alphaOf(col, a));
      }
    }
  }

  function render(game, t, fx) {
    // 1) world at 1:1 into the offscreen buffer
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();

    drawGround(game, t);
    drawPlots(game);
    drawSoil(game);
    drawCrops(game, t);
    drawDecor(t);
    drawNPCs(game, t);
    drawPlayer(game, t);
    drawFacing(game);
    drawDayNight(game);
    drawFx(fx);
    ctx.restore();

    // 2) nearest-neighbour blit to the visible, DPR-aware canvas
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.imageSmoothingEnabled = false;
    dctx.fillStyle = C('--color-wood-dark');
    dctx.fillRect(0, 0, canvas.width, canvas.height);
    dctx.drawImage(
      offscreen,
      Math.round(ox * dpr), Math.round(oy * dpr),
      WORLD_W * zoom * dpr, WORLD_H * zoom * dpr
    );
  }

  resize();
  return { resize, render, screenToTile, tileToScreen, refreshTheme: () => { theme = readTheme(); }, get zoom() { return zoom; } };
}
