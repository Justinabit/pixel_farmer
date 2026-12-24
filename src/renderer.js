// =============================================================================
// Canvas 2D renderer — Stardew-style top-down pixel world.
// Original sheets have procedural fallbacks; scenery is drawn from small
// pixel rects. Every drawing color comes from the @theme palette.
//
// The world is WIDE, so a smooth camera follows the player and only the tiles
// on screen are drawn (viewport culling). The scene renders at 1 art pixel per
// pixel into an offscreen buffer, then blits with imageSmoothingEnabled=false
// so sprites stay crisp at any zoom.
// =============================================================================

import { clamp, lerp, seededRandom } from './util.js';
import { readTheme, alphaOf } from './theme.js';
import { ramp, seasonPalette, OUTLINE_TOKEN } from './art/palette.js';
import { createTerrainArt } from './art/terrain.js';
import { createArtSprites } from './art/sprites.js';
import { createBuildingArt } from './art/buildings.js';
import { createSceneryLayer } from './art/scenery.js';
import { createCharacterArt } from './art/characters.js';
import {createItemArt,worldItemId,dropItemId} from './art/items.js';
import {createItemToolArt,ITEM_TOOL_GRIP} from './art/item-tools.js';
import { createNpcArt, npcFrame } from './art/npcs.js';
import { createHelperArt, helperFrame } from './art/helper.js';
import * as Festivals from './systems/festivals.js';
import { createEffectArt } from './art/effects.js';
import { drawLighting } from './art/lighting.js';
import {
  playerFrame, playerRect, canopyFadeAlpha, frameRect, PLAYER_DRAW
} from './art/sheets.js';
import {
  defaultZoom, isValidZoom, deviceScale, artViewport,
  effectiveDpr, isPhoneViewport,
  screenToTile as projectScreenToTile,
  tileToScreen as projectTileToScreen,
  cameraTarget
} from './art/view.js';
import { createFallingTreeArt } from './art/falling-trees.js';
import { TREE_FALL, treeFallFrame } from './systems/world-fx.js';
import { createToolActionArt } from './art/tool-actions.js';
import { toolBodyPose, toolBodyFrame, toolOverlayFrame, carryHand } from './art/farmer-tools.js';
import { fishingPose, fishingBodyFrame, FISHING_COLS } from './art/farmer-fishing.js';
import { toolPose } from './systems/tool-action.js';
import { idlePose, handMotion, walkFps } from './art/farmer-motion.js';
import * as Growth from './systems/growth.js';
import * as Time from './systems/time.js';
import * as Economy from './systems/economy.js';

const FONT = '"Pixelify Sans", "Pixelify Sans Fallback", "Trebuchet MS", Verdana, "DejaVu Sans", sans-serif';

// The ramp lookup is rebound once per scene draw. Drawing helpers can then
// ask for a material shade without carrying a theme object through every call.
let _rampC = null;
const R = (material, index) => (_rampC ? ramp(_rampC, material, index) : '');

// Art caches are keyed by the state object, never stored on it, so the save
// format stays byte-for-byte unchanged. A theme change creates a fresh cache.
const SCENE_ART = new WeakMap();
const THEME_KEYS = new WeakMap();
function itemAtlasRect(atlas,id) {
  if (!atlas?.ready || !atlas.image) return null;
  if (atlas.validIds && typeof atlas.validIds.has === 'function' && !atlas.validIds.has(id)) return null;
  return atlas.map?.items?.[id] || null;
}
function themeKeyOf(theme) {
  if (theme && typeof theme === 'object') {
    const hit = THEME_KEYS.get(theme);
    if (hit !== undefined) return hit;
    const key = Object.values(theme).join('|');
    THEME_KEYS.set(theme, key);
    return key;
  }
  return '';
}
function getSceneArt(game, data, theme, C) {
  let byTheme = SCENE_ART.get(game.s);
  if (!byTheme) { byTheme = new Map(); SCENE_ART.set(game.s, byTheme); }
  const themeKey = themeKeyOf(theme);
  let art = byTheme.get(themeKey);
  if (!art) {
    const buildings = createBuildingArt(data, theme, C);
    const sprites = createArtSprites(data, theme, C);
    const items=createItemArt(data,C);
    art = {
      items,
      itemTools:createItemToolArt(items,C),
      terrain: createTerrainArt(data, theme, C),
      sprites,
      fallingTrees: createFallingTreeArt(sprites),
      buildings,
      scenery: createSceneryLayer(data, theme, C, buildings),
      characters: createCharacterArt(data, theme, C),
      npcs: createNpcArt(data, theme, C),
      helper: createHelperArt(data, theme, C),
      effects: createEffectArt(theme, C),
      toolActions: createToolActionArt(C),
      motion: { lastX: null, lastY: null, lastT: 0, walk: 0, moving: false }
    };
    byTheme.set(themeKey, art);
    if (byTheme.size > 2) byTheme.delete(byTheme.keys().next().value);
  }
  return art;
}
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
  const lowQuality = opts.quality === 'low';

  const C = (token) => theme[token] || theme['--color-ink'];
  _rampC = C;
  _ctx = ctx;
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const outline = (x, y, w, h, color, tt = 1) => {
    px(x, y, w, tt, color); px(x, y + h - tt, w, tt, color);
    px(x, y, tt, h, color); px(x + w - tt, y, tt, h, color);
  };
  const textQueue = Array.isArray(opts.textQueue) ? opts.textQueue : null;
  const label = (text, cx, cy, size, color, bg) => {
    if (textQueue) {
      textQueue.push({ text, wx: cx, wy: cy, kind: 'sign', color, bg: bg || C('--color-wood-1'), alpha: 1 });
      return;
    }
    const drawSize = Math.max(9, size);
    ctx.font = `700 ${drawSize}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (bg) {
      const w = ctx.measureText(text).width + 8;
      px(cx - w / 2 - 1, cy - drawSize / 2 - 3, w + 2, drawSize + 6, C(OUTLINE_TOKEN));
      px(cx - w / 2, cy - drawSize / 2 - 2, w, drawSize + 4, bg);
    } else {
      ctx.fillStyle = C(OUTLINE_TOKEN);
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) ctx.fillText(text, cx + ox, cy + oy);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, cx, cy);
  };

  ctx.save();
  ctx.imageSmoothingEnabled = false;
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
  const p = s.player;
  const action = game.toolAction;
  const targetTile = game.facingTile();
  const playerBox = playerRect(p.x, p.y, TILE);

  // ---- cached terrain layer ------------------------------------------------
  const art = getSceneArt(game, data, theme, C);
  const motion = art.motion;
  const motionDt = Math.min(0.1, motion.lastT ? t - motion.lastT : 1 / 60);
  motion.lastT = t;
  if (motion.lastX !== null) {
    const moved = Math.abs(motion.lastX - p.x) + Math.abs(motion.lastY - p.y) > 0.0025;
    motion.still = moved ? 0 : (motion.still ?? 1) + motionDt;
    motion.moving = motion.still < 0.05;
  }
  motion.lastX = p.x;
  motion.lastY = p.y;
  // Walk frames advance on elapsed walking time at a speed-matched cadence, so
  // the cycle is independent of the refresh rate; idle and reduced motion hold
  // the standing frame. The clock resets whenever the farmer stops.
  if (reduced || action) { motion.moving = false; motion.walk = 0; }
  else if (motion.moving) motion.walk += motionDt;
  else motion.walk = 0;
  const facing = playerFrame({
    dir: p.dir, moving: motion.moving, walkSeconds: motion.walk, reducedMotion: reduced,
    fps: walkFps(data.config.player.speed, TILE)
  });
  const walkFrame = facing.col;
  const idle = idlePose(t, reduced, motion.moving || !!action);
  const idleFrame = idle.breathe ? 1 : 0;
  const heldTool = game.resolveTool ? game.resolveTool().tool : null;
  // The sheet is optional: without it (headless tests, failed load) the
  // procedural farmer below keeps working exactly as before.
  const sheet = opts.playerSheet && opts.playerSheet.ready && opts.playerSheet.image
    ? opts.playerSheet : null;

  const idleSheet = !motion.moving && opts.playerIdleSheet?.ready && opts.playerIdleSheet.image
    ? opts.playerIdleSheet : null;
  const handOffset = handMotion(p.dir, walkFrame, motion.moving, idle.breathe);

  art.terrain.sync(game, season.name, { x0, y0, x1, y1 });
  art.scenery.sync(game, season.name);
  art.terrain.drawStatic(ctx, view);
  art.terrain.drawAnimated(ctx, view, t, reduced);
  art.scenery.draw(ctx, view);
  if (phase.alpha < 0.42 && !lowQuality) drawCloudShadows(ctx, C, view, reduced ? 0 : t, s.weather === 'rain');

  // ---- plot borders / locked fields ---------------------------------------
  // The dark wilds tint and the border sit under objects and trees; the price
  // sign is deferred until after the entity pass so it always stays readable.
  const lockedSigns = [];
  const lockedTint = alphaOf(C(OUTLINE_TOKEN), 0.22);
  for (const plot of data.plots) {
    const bx = plot.x * TILE, by = plot.y * TILE;
    const bw = plot.w * TILE, bh = plot.h * TILE;
    if (s.expansions.includes(plot.id)) {
      outline(bx, by, bw, bh, alphaOf(C('--color-cream'), 0.28), 1);
    } else {
      // Single clipped rect instead of hundreds of per-tile fills.
      const lx0 = Math.max(plot.x, x0), ly0 = Math.max(plot.y, y0);
      const lx1 = Math.min(plot.x + plot.w, x1), ly1 = Math.min(plot.y + plot.h, y1);
      if (lx1 > lx0 && ly1 > ly0) {
        px(lx0 * TILE, ly0 * TILE, (lx1 - lx0) * TILE, (ly1 - ly0) * TILE, lockedTint);
      }
      outline(bx, by, bw, bh, alphaOf(R('wood', 1), 0.9), 1);
      const cost = Economy.expansionCost(data, s, plot);
      lockedSigns.push({
        text: `${plot.name.toUpperCase()}  LV ${plot.requiredLevel}  ${cost}g`,
        cx: bx + bw / 2, cy: by + bh / 2
      });
    }
  }

  // ---- cached tilled soil --------------------------------------------------
  art.terrain.drawSoil(ctx, view);

  // ---- y-sorted entities (crops, structures, objects, characters) ----------
  const entities = [];
  const shakeMap = new Map();
  for (const f of fx) {
    if ((f.physics && !f.shake) || !['chip', 'spark', 'rockChip', 'leaf', 'water'].includes(f.kind) || typeof f.x !== 'number') continue;
    const key = `${Math.floor(f.originX ?? f.x)},${Math.floor(f.originY ?? f.y)}`;
    const a = clamp(f.life / (f.maxLife || 1), 0, 1);
    shakeMap.set(key, Math.max(shakeMap.get(key) || 0, a));
  }

  for (const st of data.structures) {
    const building = art.buildings.structure(st, season.name, false);
    const litBuilding = phase.lightStrength > 0
      ? art.buildings.structure(st, season.name, true) : null;
    const bx = st.x * TILE + building.ox;
    const by = st.y * TILE + building.oy;
    entities.push({
      y: (st.y + st.h) * TILE,
      draw: () => {
        ctx.drawImage(building.canvas, bx, by, building.canvas.width, building.canvas.height);
        if (!litBuilding) return;
        ctx.save();
        ctx.globalAlpha = phase.lightStrength;
        ctx.drawImage(litBuilding.canvas, bx, by, litBuilding.canvas.width, litBuilding.canvas.height);
        ctx.restore();
      }
    });
  }

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const obj = s.tiles[y * COLS + x]?.object;
      if (!obj) continue;
      const bx = x * TILE, by = y * TILE;
      const parts = art.sprites.objectParts(obj.kind, obj.v ?? (x * 3 + y * 13), (obj.hp ?? 1) < 2, season.name, obj.tier);
      const shake = reduced ? 0 : (shakeMap.get(`${x},${y}`) || 0);
      const sx = Math.round(Math.sin(shake * 42 + x) * 2 * shake);
      const sy = Math.round(Math.cos(shake * 36 + y) * shake);
      entities.push({
        y: y * TILE + TILE,
        draw: () => {
          ctx.drawImage(parts.base, bx + parts.ox + sx, by + parts.oy + sy, parts.base.width, parts.base.height);
          if (!parts.canopy) return;
          // Fade a canopy that occludes the farmer or the tile being targeted.
          const canopyX = bx + parts.ox + sx;
          const canopyY = by + parts.oy + sy;
          const canopyRight = canopyX + parts.canopy.width;
          const canopyBottom = canopyY + parts.canopy.height;
          const targetX = targetTile.x * TILE, targetY = targetTile.y * TILE;
          const coversTarget = targetTile.x >= 0 && targetTile.y >= 0
            && targetX < canopyRight && targetX + TILE > canopyX
            && targetY < canopyBottom && targetY + TILE > canopyY;
          // The farmer is now 32px tall, so fading is tested against the whole
          // sprite box (head to feet), not just the tile under the feet.
          const crown = { x: canopyX, y: canopyY, w: parts.canopy.width, h: parts.canopy.height };
          const fadeForPlayer = canopyFadeAlpha(playerBox, crown);
          ctx.save();
          ctx.globalAlpha = coversTarget ? 0.42 : fadeForPlayer;
          ctx.drawImage(parts.canopy, canopyX, canopyY, parts.canopy.width, parts.canopy.height);
          ctx.restore();
        }
      });
    }
  }

  // The original object is already removed and rewards already granted. This
  // y-sorted snapshot has no collision and cannot mutate or delay gameplay.
  if (!reduced) for (const f of fx) {
    if (f.kind !== 'fallingTree') continue;
    const pivotX = Math.round(f.x * TILE + 8), pivotY = Math.round(f.y * TILE + 12);
    if (pivotX + 48 < view.x || pivotX - 48 > view.x + view.w
      || pivotY + 48 < view.y || pivotY - 48 > view.y + view.h) continue;
    const sprite = art.fallingTrees.frame(f.variant, f.season || season.name, f.direction, treeFallFrame(f.age || 0));
    const bounds = { x: pivotX + sprite.bounds.x, y: pivotY + sprite.bounds.y,
      w: sprite.bounds.right - sprite.bounds.x, h: sprite.bounds.bottom - sprite.bounds.y };
    const targetBox = { x: targetTile.x * TILE, y: targetTile.y * TILE, w: TILE, h: TILE };
    const fade = Math.min(canopyFadeAlpha(playerBox, bounds, 0.58), canopyFadeAlpha(targetBox, bounds));
    entities.push({ y: f.y * TILE + TILE, draw: () => {
      ctx.save();
      ctx.globalAlpha = fade * clamp(f.life / TREE_FALL.fade, 0, 1);
      ctx.drawImage(sprite.canvas, pivotX - 48, pivotY - 48, sprite.canvas.width, sprite.canvas.height);
      ctx.restore();
    } });
  }

  for (const npc of game.npcs || data.npcs) {
    if (npc.x < x0 - 1 || npc.x > x1 + 1 || npc.y < y0 - 2 || npc.y > y1 + 1) continue;
    const live = !!game.npcs;
    const npcIdle = reduced ? 0 : idlePose(npc.idle ?? t).breathe ? 1 : 0;
    const f = npcFrame(npc, reduced);
    const npcSheet = opts.npcSheets?.[npc.id];
    const ready = npcSheet?.ready && npcSheet.image;
    const nx = Math.round((npc.x + (live ? 0 : 0.5)) * TILE - 8);
    const ny = Math.round((npc.y + (live ? 0 : 0.5)) * TILE - 24);
    // The sheet's column zero is also the resting stance. Idle breathing uses
    // the identical procedural authoring, keeping boots grounded and clocks
    // paused with panels, without an extra idle asset or a sheet-load flash.
    const procedural = !ready || (!npc.moving && npcIdle);
    const npcSprite = procedural ? art.npcs.sprite(npc.id, npc.dir, f.sx / 16, npcIdle, reduced) : null;
    entities.push({
      y: (npc.y + (live ? 0 : 0.5)) * TILE + TILE,
      draw: () => {
        if (procedural) ctx.drawImage(npcSprite, nx, ny, 16, 32);
        else ctx.drawImage(npcSheet.image, f.sx, f.sy, f.sw, f.sh, nx, ny, 16, 32);
      }
    });
  }

  // ---- Phase 16: hired farmhand + loot it left on the ground ---------------
  const helperActor = game.helperActor;
  if (helperActor) {
    const hf = helperFrame(helperActor, reduced);
    const helperIdle = reduced ? 0 : idlePose(helperActor.idle ?? t).breathe ? 1 : 0;
    const helperSprite = art.helper.sprite(helperActor.dir, hf.sx / 16, helperIdle, reduced);
    const hbx = Math.round(helperActor.x * TILE - 8);
    const hby = Math.round(helperActor.y * TILE - 24);
    entities.push({
      y: helperActor.y * TILE + TILE,
      draw: () => {
        px(hbx + 4, hby + 31, 12, 2, alphaOf(C(OUTLINE_TOKEN), 0.18));
        ctx.drawImage(helperSprite, hbx, hby, 16, 32);
      }
    });
  }
  const atlas = opts.itemAtlas;
  for (const gi of game.s.ground || []) {
    const id = dropItemId(data, gi.itemId);
    const icon = art.items.icon(id) || art.effects.drop(gi.itemId);
    const rect = itemAtlasRect(atlas,id);
    const gxc = Math.round((gi.x + 0.5) * TILE);
    const gyc = Math.round((gi.y + 0.75) * TILE);
    const bob = reduced ? 0 : Math.sin(t * 2.4 + gi.x * 1.7 + gi.y) * 1.5;
    entities.push({
      y: (gi.y + 1) * TILE,
      draw: () => {
        px(gxc - 4, gyc + 4, 8, 2, alphaOf(C(OUTLINE_TOKEN), 0.16));
        if (rect) {
          ctx.drawImage(atlas.image, rect.x, rect.y, 32, 32, gxc - 16, gyc - 16 - bob, 32, 32);
        } else {
          ctx.drawImage(icon, Math.round(gxc - icon.width / 2), Math.round(gyc - icon.height / 2 - bob));
        }
      }
    });
  }

  const swing = fx.find((f) => f.kind === 'swing');
  const playerProfile = {
    id: 'player', isPlayer: true, moving: motion.moving, blink: idle.blink,
    palette: {
      shirt: '--color-sky-day', shirtLight: '--color-white',
      overalls: '--color-wood-2', overallsLight: '--color-wood-4',
      overallsDark: '--color-wood-1', hair: '--color-water-1', hat: '--color-red'
    }
  };
  // The procedural farmer is only built when the sheet is unavailable.
  const playerSprite = sheet
    ? null
    : art.characters.sprite(playerProfile, p.dir, walkFrame, idleFrame, null, reduced);
  const swingFrame = () => (reduced ? 1
    : clamp(Math.floor((1 - clamp((swing.life ?? 0) / (swing.maxLife || 0.3), 0, 1)) * 4), 0, 3));

  entities.push({
    // Sorted by the feet so trees and buildings overlap by ground position.
    // The extra 20px of sprite height never enters collision.
    y: p.y * TILE + TILE,
    draw: () => {
      const bx = Math.round(p.x * TILE - 8);
      const by = Math.round(p.y * TILE - 24);
      // Ground marker, still under the feet at its old world position.
      px(bx + 4, by + 31, 12, 2, alphaOf(C(OUTLINE_TOKEN), 0.18));

      // ---- Phase 15: fishing cast / reel frames (farmer_fishing.png) ------
      const fishPhase = game.fishing?.phase || 'idle';
      if (fishPhase === 'cast' || fishPhase === 'game') {
        const col = fishPhase === 'cast'
          ? (game.fishing.t < ((data.fishing?.castSeconds ?? 0.5) * 0.45)
            ? FISHING_COLS.windup : FISHING_COLS.cast)
          : FISHING_COLS.reel;
        const fPose = fishingPose(p.dir, col);
        const rodSpr = art.itemTools.pose(worldItemId(game, 'rod'), 'rod', p.dir, Math.min(3, col));
        const drawFishingRod = () => {
          if (!rodSpr) return;
          ctx.drawImage(rodSpr,
            bx + fPose.hand.x - ITEM_TOOL_GRIP.x,
            by + fPose.hand.y - ITEM_TOOL_GRIP.y, rodSpr.width, rodSpr.height);
        };
        const fsheet = opts.playerFishingSheet?.ready && opts.playerFishingSheet.image
          ? opts.playerFishingSheet : null;
        if (fsheet) {
          const fr = fishingBodyFrame(p.dir, col);
          if (p.dir === 'up') drawFishingRod();
          ctx.drawImage(fsheet.image, fr.sx, fr.sy, fr.sw, fr.sh, bx, by, PLAYER_DRAW.w, PLAYER_DRAW.h);
          if (p.dir !== 'up') drawFishingRod();
        } else {
          // Sheet missing: keep the standing body and just show the rod grip.
          const bodySheet = idleSheet || sheet;
          if (bodySheet) {
            const bodyColumn = idleSheet ? (idle.breathe ? 1 : 0) + (idle.blink ? 2 : 0) : facing.col;
            const fr = frameRect(p.dir, bodyColumn, bodySheet);
            if (p.dir === 'up') drawFishingRod();
            ctx.drawImage(bodySheet.image, fr.sx, fr.sy, fr.sw, fr.sh, bx, by, PLAYER_DRAW.w, PLAYER_DRAW.h);
            if (p.dir !== 'up') drawFishingRod();
          } else {
            drawFishingRod();
          }
        }
        return;
      }

      if (action) {
        const phase = toolPose(action.elapsed, reduced, action.tool);
        const dir = action.dir;
        const pose = toolBodyPose(action.tool, dir, phase);
        const toolsSheet = opts.playerToolSheet?.ready && opts.playerToolSheet.image
          ? opts.playerToolSheet : null;
        const drawActionBody = () => {
          if (toolsSheet) {
            const frame = toolBodyFrame(action.tool, dir, phase);
            ctx.drawImage(toolsSheet.image, frame.sx, frame.sy, frame.sw, frame.sh,
              bx, by, PLAYER_DRAW.w, PLAYER_DRAW.h);
          } else {
            const body = art.toolActions.body(action.tool, dir, phase);
            ctx.drawImage(body, bx, by, body.width, body.height);
          }
        };
        const id = worldItemId(game, action.tool);
        const spr = action.tool === 'shovel' ? art.itemTools.dig(id, dir, phase)
          : art.itemTools.pose(id, action.tool, dir, phase);
        const drawActionTool = () => ctx.drawImage(spr,
          bx + pose.hand.x - ITEM_TOOL_GRIP.x,
          by + pose.hand.y - ITEM_TOOL_GRIP.y, spr.width, spr.height);
        // Some poses keep hands or a boot in front of the tool.
        const drawActionOverlay = () => {
          const front = toolOverlayFrame(action.tool, dir, phase);
          if (!front) return;
          if (toolsSheet) {
            ctx.drawImage(toolsSheet.image, front.sx, front.sy, front.sw, front.sh,
              bx, by, PLAYER_DRAW.w, PLAYER_DRAW.h);
          } else {
            const over = art.toolActions.overlay(action.tool, dir, phase);
            ctx.drawImage(over, bx, by, over.width, over.height);
          }
        };
        if (dir === 'up') drawActionTool();
        drawActionBody();
        if (dir !== 'up') { drawActionTool(); drawActionOverlay(); }
        return;
      }

      if (!sheet) {
        // ---- fallback: the existing code-drawn farmer, unchanged ----------
        // The old sprite is 22px tall and was anchored 12px lower than the
        // 32px frame, so keep its original coordinates exactly.
        const fy = by + 12;
        const tool=swing?.tool||heldTool;
        const held=tool&&art.itemTools.pose(worldItemId(game,tool),tool,p.dir,swing?swingFrame():0);
        const bob=motion.moving?[0,-1,0,-1][walkFrame]:(idleFrame?-1:0);
        const arm=motion.moving?[1,0,-1,-1][walkFrame]:0;
        const hand={x:p.dir==='left'?1:14,y:27+bob+(p.dir==='left'?arm:-arm)};
        const drawHeld=()=>{if(held)ctx.drawImage(held,bx+hand.x-32,by+hand.y-32,64,64)};
        if(p.dir==='up')drawHeld();
        ctx.drawImage(playerSprite, bx - 2, fy + 1, playerSprite.width, playerSprite.height);
        if(p.dir!=='up')drawHeld();
        return;
      }

      // ---- sheet-drawn farmer, 16x32 at native size ----------------------
      const drawTool = () => {
        const tool=swing?.tool||heldTool;if(!tool)return;
        const spr=art.itemTools.pose(worldItemId(game,tool),tool,p.dir,swing?swingFrame():0);
        if(!spr)return;
        const hand=carryHand(p.dir);
        ctx.drawImage(spr,bx+hand.x+handOffset.x-32,by+hand.y+handOffset.y-32,spr.width,spr.height);
      };

      const bodySheet = idleSheet || sheet;
      const bodyColumn = idleSheet ? (idle.breathe ? 1 : 0) + (idle.blink ? 2 : 0) : facing.col;
      const frame = frameRect(p.dir, bodyColumn, bodySheet);
      // Facing up, the tool is behind the body.
      const behindBody = p.dir === 'up';
      if (behindBody) drawTool();
      ctx.drawImage(bodySheet.image, frame.sx, frame.sy, frame.sw, frame.sh,
        bx, by, PLAYER_DRAW.w, PLAYER_DRAW.h);
      if (!behindBody) drawTool();
    }
  });

  // ---- crops join the same y-sorted pass ----------------------------------
  // Tall crops rise above their tile, so they are sorted by their feet (the
  // tile bottom) and can overlap the farmer and objects correctly in both
  // directions. The sprite is bottom-aligned to the tile, exactly as in the
  // approved sample sheet.
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const tile = s.tiles[y * COLS + x];
      if (!tile.crop) continue;
      const crop = data.cropsById[tile.crop.id];
      if (!crop) continue;
      const bx = x * TILE, by = y * TILE;
      const stage = Growth.stageOf(data, tile);
      // A harvested regrowing plant keeps its own leafy regrowth look until it
      // ripens again; a ripe plant shows its produce as usual.
      const regrowing = Growth.isRegrowing(data, tile)
        && !Growth.isMature(data, tile) && !tile.crop.withered;
      const sprite = art.sprites.cropSprite(crop, stage, tile.crop.withered, season.name, regrowing);
      const sway = reduced || stage === 0 ? 0 : Math.round(Math.sin(t * 1.9 + x * 7 + y * 13));
      const ripe = Growth.isMature(data, tile) && !tile.crop.withered;
      const bob = ripe && !reduced ? (Math.sin(t * 3 + x) > 0 ? 0 : 1) : 0;
      const frame = ripe && !reduced ? (Math.sin(t * 4 + x) > 0 ? 1 : 0) : 0;
      const star = ripe ? art.sprites.sparkle(frame) : null;
      const dy = by + TILE - sprite.height;
      entities.push({
        y: by + TILE,
        draw: () => {
          ctx.drawImage(sprite, bx + sway, dy, sprite.width, sprite.height);
          if (star) ctx.drawImage(star, bx + 9, dy + 2 + bob, star.width, star.height);
        }
      });
    }
  }

  entities.sort((a, b) => a.y - b.y);
  for (const e of entities) e.draw();

  // Locked-field signs are drawn last so they read above objects and trees.
  for (const sign of lockedSigns) {
    label(sign.text, sign.cx, sign.cy, 8, C('--color-cream'), R('wood', 1));
  }

  // ---- facing tile highlight & sprinkler previews --------------------------
  const f = targetTile;
  const preview = game.sprinklerPreview ? game.sprinklerPreview(f.x, f.y) : null;
  const ht = opts.hoverTile;
  const hoverPrev = (ht && game.sprinklerHoverPreview && !(preview && ht.x === f.x && ht.y === f.y))
    ? game.sprinklerHoverPreview(ht.x, ht.y) : null;
  if (hoverPrev) {
    const tint = C(hoverPrev.tintToken || '--color-water-4');
    const hFill = alphaOf(tint, 0.28);
    const hEdge = alphaOf(tint, 0.88);
    for (const tilePos of hoverPrev.tiles) {
      px(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, hFill);
      outline(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, hEdge, 1);
    }
    outline(hoverPrev.x * TILE, hoverPrev.y * TILE, TILE, TILE, C('--color-white'), 1);
    label(`${hoverPrev.name} (${hoverPrev.tiles.length} tiles)`,
      hoverPrev.x * TILE + TILE / 2, hoverPrev.y * TILE - 7, 7, C('--color-white'), C('--color-wood-1'));
  }

  if (preview && f.x >= 0 && f.y >= 0 && f.x < COLS && f.y < ROWS) {
    const fillColor = preview.ok ? alphaOf(C('--color-leaf'), 0.32) : alphaOf(C('--color-red'), 0.34);
    const edgeColor = preview.ok ? alphaOf(C(preview.tintToken || '--color-grass-5'), 0.94) : alphaOf(C('--color-roof-4'), 0.95);
    for (const tilePos of preview.tiles) {
      px(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, fillColor);
      outline(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, edgeColor, 1);
    }
    const ghostParts = art.sprites.objectParts('sprinkler', 0, false, season.name, preview.tier);
    ctx.save();
    ctx.globalAlpha = preview.ok ? 0.78 : 0.55;
    ctx.drawImage(ghostParts.base, f.x * TILE + ghostParts.ox, f.y * TILE + ghostParts.oy,
      ghostParts.base.width, ghostParts.base.height);
    ctx.restore();
    px(f.x * TILE, f.y * TILE, TILE, TILE, preview.ok ? alphaOf(C('--color-leaf'), 0.22) : alphaOf(C('--color-red'), 0.28));
    outline(f.x * TILE, f.y * TILE, TILE, TILE, preview.ok ? C('--color-grass-5') : C('--color-roof-4'), 1);
    if (!preview.ok) {
      for (let d = 3; d < TILE - 3; d += 2) {
        px(f.x * TILE + d, f.y * TILE + d, 2, 2, C('--color-white'));
        px(f.x * TILE + TILE - 2 - d, f.y * TILE + d, 2, 2, C('--color-white'));
      }
      label(preview.reason, f.x * TILE + TILE / 2, f.y * TILE - 7, 7, C('--color-white'), C('--color-roof-1'));
    } else {
      label(`Place ${preview.name} (${preview.tiles.length} tiles)`, f.x * TILE + TILE / 2, f.y * TILE - 7, 7, C('--color-white'), C('--color-grass-1'));
    }
  } else if (f.x >= 0 && f.y >= 0 && f.x < COLS && f.y < ROWS) {
    // Phase 23A: an upgraded scythe shows what its swing covers. Tiles it will
    // cut get gold corners, so the cue is a shape and not colour alone. The
    // Shovel (Phase 24C) marks what it would dig up the same way.
    const sweep = game.scythePreview ? game.scythePreview() : null;
    const dig = !sweep && game.shovelPreview ? game.shovelPreview() : null;
    const area = sweep || dig;
    if (area) {
      const fill = alphaOf(C('--color-cream'), 0.14), edge = alphaOf(C('--color-cream'), 0.6);
      for (const tilePos of area.tiles) {
        px(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, fill);
        outline(tilePos.x * TILE, tilePos.y * TILE, TILE, TILE, edge, 1);
      }
    }
    outline(f.x * TILE, f.y * TILE, TILE, TILE, alphaOf(C('--color-white'), 0.85), 1);
    // Drawn last so the facing outline never hides the marks on that tile.
    const marked = sweep ? [...sweep.ripe, ...sweep.weeds, ...sweep.withered] : dig ? dig.crops : [];
    for (const tilePos of marked) {
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        // A 5px L in gold on the tile edge, backed by ink one pixel inside it.
        const cx = tilePos.x * TILE + (sx > 0 ? 0 : TILE - 1), cy = tilePos.y * TILE + (sy > 0 ? 0 : TILE - 1);
        const bar = (inset, color) => {
          px(sx > 0 ? cx + inset : cx - inset - 4, cy + inset * sy, 5, 1, color);
          px(cx + inset * sx, sy > 0 ? cy + inset : cy - inset - 4, 1, 5, color);
        };
        bar(1, C(OUTLINE_TOKEN));
        bar(0, C('--color-gold'));
      }
    }
    // Digging a ripe crop loses the harvest: flag it with a "!" badge.
    for (const crop of dig ? dig.crops : []) {
      if (crop.stage !== 'ripe') continue;
      const mx = crop.x * TILE + 5, my = crop.y * TILE + 8;
      px(mx + 1, my, 4, 8, C(OUTLINE_TOKEN));
      px(mx, my + 1, 6, 6, C(OUTLINE_TOKEN));
      px(mx + 1, my + 1, 4, 6, C('--color-red'));
      px(mx + 2, my + 2, 2, 2, C('--color-white'));
      px(mx + 2, my + 5, 2, 1, C('--color-white'));
    }
  }

  // ---- Phase 15: fishing line, bobber and castable-shore highlight --------
  {
    const held = game.resolveTool ? game.resolveTool().tool : null;
    const f = game.fishing || { phase: 'idle' };
    const pPos = s.player;
    const pbx = Math.round(pPos.x * TILE - 8);
    const pby = Math.round(pPos.y * TILE - 24);
    if (held === 'rod' && f.phase === 'idle') {
      // Dashed corners (pattern, not colour alone) mark the water you can cast.
      const px0 = Math.floor(pPos.x);
      const py0 = Math.floor(pPos.y);
      const markColor = alphaOf(C('--color-white'), 0.85);
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const wx = px0 + dx;
        const wy = py0 + dy;
        if (wx < 0 || wy < 0 || wx >= COLS || wy >= ROWS) continue;
        if (game.s.terrain[wy * COLS + wx] !== 'W') continue;
        const ox = wx * TILE;
        const oy = wy * TILE;
        for (const [cx, cy] of [[ox + 1, oy + 1], [ox + TILE - 5, oy + 1],
          [ox + 1, oy + TILE - 5], [ox + TILE - 5, oy + TILE - 5]]) {
          px(cx, cy, 4, 1, markColor);
          px(cx, cy + 1, 1, 3, markColor);
          px(cx + 3, cy + 1, 1, 3, markColor);
          px(cx, cy + 4, 4, 1, markColor);
        }
      }
    }
    if (f.phase !== 'idle' && (f.phase === 'wait' || f.phase === 'bite' || f.phase === 'game')) {
      const wx = Math.round(f.x * TILE + TILE / 2);
      const wy = Math.round(f.y * TILE + TILE / 2);
      // Line from the farmer's grip to the bobber (stepped, 1px).
      const grip = fishingPose(pPos.dir, FISHING_COLS.hold).hand;
      const hx = pbx + grip.x;
      const hy = pby + grip.y;
      const steps = Math.max(Math.abs(wx - hx), Math.abs(wy - hy), 1);
      const lineColor = alphaOf(C('--color-cream'), 0.75);
      for (let i = 0; i <= steps; i++) {
        px(Math.round(hx + (wx - hx) * i / steps),
          Math.round(hy + (wy - hy) * i / steps), 1, 1, lineColor);
      }
      // Bobber: outlined float; it dips while the bite window is open.
      const dip = f.phase === 'bite' ? (reduced ? 1 : (Math.sin(t * 16) > 0 ? 2 : 0)) : 0;
      const by0 = wy + dip;
      px(wx - 2, by0 - 4, 5, 1, C(OUTLINE_TOKEN));
      px(wx - 3, by0 - 3, 7, 3, C(OUTLINE_TOKEN));
      px(wx - 2, by0 - 3, 5, 1, C('--color-red'));
      px(wx - 2, by0 - 2, 5, 1, C('--color-cream'));
      px(wx - 2, by0 - 1, 5, 1, C('--color-roof-4'));
      px(wx - 2, by0, 5, 1, C(OUTLINE_TOKEN));
      if (f.phase === 'bite') {
        // Attention cue: an exclamation above the bobber (motion-independent).
        ctxFontText(px, '!', wx, by0 - 10, 10, C('--color-white'), 1, C(OUTLINE_TOKEN));
      }
    }
  }

  // ---- Phase 17: festival bunting across the village square ---------------
  // Static flags strung over the plaza — only drawn on festival day, never
  // animated (reduced-motion and low-quality safe by construction).
  const festivalNow = Festivals.activeToday(data, s);
  if (festivalNow) {
    const bx0 = 47 * TILE;
    const bx1 = 64 * TILE;
    const by = 19 * TILE - 7;
    if (!(bx1 < view.x || bx0 > view.x + view.w || by > view.y + view.h || by + 10 < view.y)) {
      const rope = C('--color-wood-1');
      px(bx0, by, bx1 - bx0, 1, rope);
      const flagColors = [
        C('--color-berry'), C('--color-sky-day'),
        C('--color-hay'), C('--color-leaf')
      ];
      for (let i = 0; i * 10 + 6 < bx1 - bx0; i++) {
        const fx0 = bx0 + 2 + i * 10;
        ctx.fillStyle = flagColors[i % flagColors.length];
        ctx.beginPath();
        ctx.moveTo(fx0, by + 1);
        ctx.lineTo(fx0 + 6, by + 1);
        ctx.lineTo(fx0 + 3, by + 7);
        ctx.closePath();
        ctx.fill();
        px(fx0 + 3, by + 7, 1, 1, C(OUTLINE_TOKEN));
      }
    }
  }

  // ---- day / night tint + warm windows ------------------------------------
  for (const overlay of phase.overlays) {
    px(view.x - TILE, view.y - TILE, view.w + TILE * 2, view.h + TILE * 2,
      alphaOf(C(overlay.tint), overlay.alpha));
  }
  drawLighting(ctx, art, data, C, phase, t, reduced, view, lowQuality);

  // ---- particles + floating text -------------------------------------------
  const uprooted = (f, turn) => art.sprites.uprootedSprite(data.cropsById[f.crop], f.stage,
    f.withered, season.name, f.regrowing, turn);
  drawFx(ctx, px, fx, TILE, C, t, p, art.effects, reduced, art.items, opts.itemAtlas, data, textQueue, uprooted);

  ctx.restore();
}

// ---- sprite pieces ----------------------------------------------------------

function drawCloudShadows(ctx, C, view, t, rain) {
  const band = 96;
  const travel = band * 5;
  const offset = ((t * (rain ? 5 : 2.4)) % travel) - 64;
  ctx.save();
  ctx.fillStyle = alphaOf(C('--color-sky-night'), rain ? 0.055 : 0.028);
  for (let i = -1; i < 6; i++) {
    const x = view.x + offset + i * band;
    const y = view.y + 18 + ((i * 37) % Math.max(28, view.h - 24));
    ctx.fillRect(Math.floor(x), Math.floor(y), 58, 12);
    ctx.fillRect(Math.floor(x + 10), Math.floor(y - 4), 42, 4);
    ctx.fillRect(Math.floor(x + 4), Math.floor(y + 12), 18, 3);
  }
  ctx.restore();
}

// ---- particles & floating text ----------------------------------------------
function drawFx(ctx, px, fx, TILE, C, t, p, effects, reduced, items, atlas, data, textQueue = null, uprooted = null) {
  for (const f of fx) {
    const a = clamp(f.life / (f.maxLife || 1), 0, 1);
    if (f.kind === 'cursor') {
      px(f.x * TILE, f.y * TILE, TILE, 1, alphaOf(C('--color-gold'), a));
      px(f.x * TILE, f.y * TILE + TILE - 1, TILE, 1, alphaOf(C('--color-gold'), a));
      px(f.x * TILE, f.y * TILE, 1, TILE, alphaOf(C('--color-gold'), a));
      px(f.x * TILE + TILE - 1, f.y * TILE, 1, TILE, alphaOf(C('--color-gold'), a));
      continue;
    }
    if (f.kind === 'swing' || f.kind === 'fallingTree') continue;
    const ax = f.x * TILE;
    const ay = f.y * TILE + 4;
    if (f.text) {
      const col = f.kind === 'cash' ? C('--color-gold')
        : f.kind === 'xp' ? C('--color-white')
          : f.kind === 'energy' ? C('--color-sprout') : C('--color-cream');
      // Stay at full opacity for the first 70% of floatLife, then fade smoothly.
      const fadeWindow = Math.max(0.25, (f.maxLife || 1) * 0.3);
      const textAlpha = clamp(f.life / fadeWindow, 0, 1);
      if (textQueue) {
        textQueue.push({ text: f.text, wx: ax, wy: ay, kind: 'float', fxKind: f.kind, color: col, alpha: textAlpha });
        continue;
      }
      const size = f.kind === 'cash' || f.kind === 'energy' ? 10 : 9;
      ctxFontText(px, f.text, ax, ay, size, col, textAlpha, C(OUTLINE_TOKEN));
      continue;
    }
    const height = reduced ? 0 : (f.z || 0);
    const opacity = f.physics ? clamp(f.life / Math.min(f.maxLife, 0.35), 0, 1) : a;
    if (f.kind === 'drop') {
      const id=dropItemId(data,f.itemId),icon=items.icon(id)||effects.drop(f.itemId);
      const rect=itemAtlasRect(atlas,id);
      px(ax - 3, ay + 2, 6, 1, alphaOf(C(OUTLINE_TOKEN), 0.16));
      ctx.save();
      ctx.globalAlpha = f.stage === 'static' ? clamp(f.life / 0.15, 0, 1) : 1;
      if(rect)ctx.drawImage(atlas.image,rect.x,rect.y,32,32,Math.round(ax-16),Math.round(ay-height-16),32,32);
      else ctx.drawImage(icon, Math.round(ax-icon.width/2), Math.round(ay-height-icon.height/2),icon.width,icon.height);
      ctx.restore();
      continue;
    }
    if (f.kind === 'uproot') {
      if (!uprooted || !data.cropsById[f.crop]) continue;
      // The plant tumbles in quarter turns around its middle, starting from
      // exactly where it stood (its ground row sits 4px above the tile bottom).
      const turn = reduced ? 0 : Math.floor((f.age || 0) * 9) * (f.spin || 1);
      const sprite = uprooted(f, turn);
      const base = f.y * TILE + 8, upright = turn % 2 ? sprite.width : sprite.height;
      px(ax - 3, base - 1, 6, 1, alphaOf(C(OUTLINE_TOKEN), opacity * 0.16));
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(sprite, Math.round(ax - sprite.width / 2),
        Math.round(base + 1 - height - (upright + sprite.height) / 2), sprite.width, sprite.height);
      ctx.restore();
      continue;
    }
    const frame = reduced ? 0 : ((Math.floor((f.age ?? t) * 12 + (f.phase || 0)) % 2) + 2) % 2;
    const sprite = effects.particle(f.kind, frame);
    const flutter = !reduced && f.physics && f.kind === 'leaf'
      ? Math.sin(f.age * 6 + f.phase) * 2 : 0;
    if (f.physics && f.kind !== 'dust') px(ax - 1, ay + 2, 3, 1,
      alphaOf(C(OUTLINE_TOKEN), opacity * 0.12));
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.drawImage(sprite, Math.round(ax + (f.ox || 0) + flutter - 4), Math.round(ay + (f.oy || 0) - height - 4),
      sprite.width, sprite.height);
    ctx.restore();
  }
}

// Floating text needs fillText; drawWorldScene's px helper can't do it, so the
// text renderer is passed via a tiny closure trick: the scene binds ctx here.
let _ctx = null;
function ctxFontText(px, text, x, y, size, color, a, shadow) {
  if (!_ctx) return;
  x = Math.round(x); y = Math.round(y);
  _ctx.font = `700 ${size}px ${FONT}`;
  _ctx.textAlign = 'center';
  _ctx.textBaseline = 'middle';
  _ctx.fillStyle = alphaOf(shadow, a * 0.92);
  for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) {
    _ctx.fillText(text, x + ox, y + oy);
  }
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
  const farmhouse = data.structures.find((structure) => structure.id === 'house');

  const dctx = canvas.getContext('2d', { alpha: false });
  const offscreen = document.createElement('canvas');
  const ctx = offscreen.getContext('2d');
  _ctx = ctx;

  let theme = readTheme();
  let cssW = 0, cssH = 0, dpr = 1;
  // zoom is the user setting (2/3/4); 0 means "follow the viewport default".
  let zoom = isValidZoom(opts.zoom) ? Number(opts.zoom) : 0;
  // scale = a whole number of device pixels per art pixel. Never fractional.
  let scale = deviceScale(zoom || 3, 1);
  let viewW = 0, viewH = 0;
  // camera (art pixels, top-left of the viewport)
  const cam = { x: 0, y: 0, tx: 0, ty: 0 };
  let lastT = 0;
  let ambient = [];
  let minimapTimer = 0;
  let hoverTile = null;
  let textScale = Number(opts.textScale) > 0 ? Number(opts.textScale) : 1;
  let quality = opts.quality === 'low' ? 'low' : 'normal';
  let minimapCache = null;
  let minimapCacheKey = '';
  let minimapCacheAt = 0;

  const C = (token) => theme[token] || theme['--color-ink'];
  _rampC = C;

  function resize(force = false) {
    const rect = canvas.parentElement.getBoundingClientRect();
    // Skip transient 0x0 frames (e.g. hidden screen or mid-rotation) once sized.
    if (cssW > 0 && cssH > 0 && (rect.width < 1 || rect.height < 1)) return;
    const nw = Math.max(160, Math.round(rect.width || 960));
    const nh = Math.max(120, Math.round(rect.height || 560));
    // Cap DPR and total backing-store pixels sensibly on phones and in Low quality.
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const phone = isPhoneViewport(nw, nh, coarse);
    const ndpr = effectiveDpr(window.devicePixelRatio || 1, nw, nh, { phone, quality });
    theme = readTheme();
    if (!force && nw === cssW && nh === cssH && ndpr === dpr) return;
    cssW = nw;
    cssH = nh;
    dpr = ndpr;
    if (!zoom) zoom = defaultZoom(cssW);
    const view = artViewport(cssW, cssH, dpr, deviceScale(zoom, dpr));
    scale = view.scale;
    canvas.width = view.deviceW;
    canvas.height = view.deviceH;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    // The offscreen buffer holds exactly one art pixel per buffer pixel; the
    // blit below copies it at an integer scale, so nothing is interpolated.
    viewW = view.viewW;
    viewH = view.viewH;
    offscreen.width = viewW;
    offscreen.height = viewH;
    ctx.imageSmoothingEnabled = false;
    dctx.imageSmoothingEnabled = false;
    _ctx = ctx;
    ambient = [];
  }

  // Clicks are in CSS pixels; the projection divides by the same integer scale.
  function screenToTile(sx, sy) {
    return projectScreenToTile(sx, sy, {
      camX: cam.x, camY: cam.y, dpr, scale, tile: TILE, cols: COLS, rows: ROWS
    });
  }
  function tileToScreen(tx, ty) {
    return projectTileToScreen(tx, ty, { camX: cam.x, camY: cam.y, dpr, scale, tile: TILE });
  }

  /** Applies the Zoom setting immediately, without reloading the page. */
  function setZoom(value) {
    if (!isValidZoom(value)) return false;
    const next = Number(value);
    if (next === zoom) return true;
    zoom = next;
    resize(true);
    return true;
  }

  // ---- ambient life: deterministic layered rain, snow and seasonal drift ---
  let ambientKind = '';
  let ambientSeed = null;
  let ambientClock = 0;
  let ambientLightStrength = 0;

  function ambientValue(seed, kind, index, salt) {
    return seededRandom(`pf|ambient|${seed}|${kind}|${index}|${salt}`);
  }

  function spawnAmbient(a, index, game, kind, cycle = 0) {
    const seed = game.s.worldSeed ?? 0;
    const xRoll = ambientValue(seed + cycle, kind, index, 'x');
    const yRoll = ambientValue(seed + cycle, kind, index, 'y');
    a.kind = kind;
    a.x = cam.x - 24 + xRoll * (viewW + 48);
    a.y = cam.y - 24 + yRoll * (viewH + 48);
    a.layer = Math.floor(ambientValue(seed, kind, index, 'layer') * 3);
    a.ph = ambientValue(seed, kind, index, 'phase') * Math.PI * 2;
    a.cycle = cycle;
    a.vx = kind === 'rain' ? -34 - a.layer * 10
      : kind === 'leaf' ? 7 + xRoll * 9
        : kind === 'snow' ? -3 + xRoll * 6 : 0;
    a.vy = kind === 'rain' ? 185 + a.layer * 26
      : kind === 'snow' ? 13 + (2 - a.layer) * 5
        : kind === 'petal' ? 10 + xRoll * 8 : 0;
    a.life = 6 + yRoll * 5;
  }

  function updateAmbient(game, t, dt) {
    const s = game.s;
    const phase = Time.dayPhase(s);
    ambientLightStrength = phase.lightStrength;
    const season = Time.seasonInfo(s, data).name;
    let kind = 'butterfly';
    if (s.weather === 'rain') kind = 'rain';
    else if (s.weather === 'snow') kind = 'snow';
    else if (phase.lightStrength > 0) kind = 'firefly';
    else if (season === 'Spring') kind = 'petal';
    else if (season === 'Autumn') kind = 'leaf';

    const low = quality === 'low';
    const want = kind === 'rain' ? (low ? 32 : 96)
      : kind === 'snow' ? (low ? 24 : 64)
        : kind === 'firefly' ? (low ? 10 : 26)
          : (low ? 6 : 16);
    if (kind !== ambientKind || ambientSeed !== s.worldSeed || ambient.length !== want) {
      ambientKind = kind;
      ambientSeed = s.worldSeed;
      ambient = Array.from({ length: want }, (_, i) => {
        const a = {};
        spawnAmbient(a, i, game, kind);
        return a;
      });
    }
    ambientClock = t;
    for (let i = 0; i < ambient.length; i++) {
      const a = ambient[i];
      a.life -= dt;
      if (a.kind === 'firefly') {
        a.x += Math.sin(a.ph + t * 0.9) * 8 * dt;
        a.y += Math.cos(a.ph + t * 0.7) * 5 * dt;
      } else if (a.kind === 'butterfly') {
        a.x += Math.sin(a.ph + t * 1.4) * 12 * dt;
        a.y += Math.cos(a.ph * 2 + t * 1.1) * 8 * dt;
      } else {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
      }
      const margin = 30;
      const outside = a.x < cam.x - margin || a.x > cam.x + viewW + margin
        || a.y < cam.y - margin || a.y > cam.y + viewH + margin;
      if (a.life <= 0 || outside) spawnAmbient(a, i, game, kind, (a.cycle || 0) + 1);
    }
  }

  function drawAmbient(t) {
    for (const a of ambient) {
      const sx = a.x - cam.x;
      const sy = a.y - cam.y;
      const layerAlpha = a.layer === 0 ? 0.42 : a.layer === 1 ? 0.6 : 0.78;
      switch (a.kind) {
        case 'rain': {
          const len = a.layer === 0 ? 3 : a.layer === 1 ? 5 : 7;
          ctx.fillStyle = alphaOf(C(a.layer === 0 ? '--color-sky-day' : '--color-white'), layerAlpha);
          ctx.fillRect(Math.round(sx), Math.round(sy), 1, len);
          ctx.fillRect(Math.round(sx - 1), Math.round(sy + len), 1, 1);
          // A tiny, two-pixel splash where a drop reaches the lower screen edge.
          if (sy > viewH - 12 && a.layer > 0) {
            ctx.fillStyle = alphaOf(C('--color-water-5'), layerAlpha * 0.72);
            ctx.fillRect(Math.round(sx - 2), Math.round(viewH - 3), 2, 1);
            ctx.fillRect(Math.round(sx + 1), Math.round(viewH - 3), 2, 1);
          }
          break;
        }
        case 'snow': {
          ctx.fillStyle = alphaOf(C('--color-white'), layerAlpha);
          const x = Math.round(sx), y = Math.round(sy);
          ctx.fillRect(x, y, a.layer === 2 ? 2 : 1, a.layer === 2 ? 2 : 1);
          if (a.layer === 2) {
            ctx.fillRect(x - 1, y + 1, 1, 1);
            ctx.fillRect(x + 2, y + 1, 1, 1);
          }
          break;
        }
        case 'petal':
          ctx.fillStyle = alphaOf(C('--color-spring-bloom'), 0.5 + a.layer * 0.12);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          ctx.fillRect(Math.round(sx + Math.sin(a.ph + t) * 2), Math.round(sy + 2), 1, 1);
          break;
        case 'leaf':
          ctx.fillStyle = alphaOf(C('--color-autumn-bloom'), 0.52 + a.layer * 0.12);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          ctx.fillRect(Math.round(sx + Math.cos(a.ph + t) * 2), Math.round(sy + 2), 2, 1);
          break;
        case 'firefly': {
          const blink = (Math.sin(a.ph + t * 3) + 1) / 2;
          ctx.fillStyle = alphaOf(C('--color-gold'), (0.2 + blink * 0.75) * ambientLightStrength);
          ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
          break;
        }
        case 'butterfly': {
          const flap = Math.sin(a.ph + t * 7) > 0 ? 2 : 1;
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
    const firstFrame = !lastT;
    const dt = Math.min(0.1, lastT ? t - lastT : 1 / 60);
    lastT = t;
    const s = game.s;

    // Follow the player, easing a little higher while close to the farmhouse
    // so its overhanging roof and chimney stay in view near spawn. The same
    // target also guarantees the farmer's full 32px sprite sits in the middle
    // 20%-80% band of the view at every zoom.
    const target = cameraTarget({
      x: s.player.x * TILE,
      y: s.player.y * TILE,
      viewW,
      viewH,
      worldW: WORLD_W,
      worldH: WORLD_H,
      farmhouse,
      tile: TILE
    });
    cam.tx = target.x;
    cam.ty = target.y;
    const k = 1 - Math.exp(-9 * dt);
    if (firstFrame) {
      cam.x = Math.round(cam.tx);
      cam.y = Math.round(cam.ty);
    } else {
      // Rendering, clicks, particles and minimap all share this pixel camera.
      cam.x = Math.round(lerp(cam.x, cam.tx, k));
      cam.y = Math.round(lerp(cam.y, cam.ty, k));
    }

    if (!opts.reducedMotion) updateAmbient(game, t, dt);
    else ambient = [];

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = R('grass', 1);
    ctx.fillRect(0, 0, viewW, viewH);

    const textQueue = [];
    drawWorldScene(ctx, game, data, theme, t, fx,
      { x: cam.x, y: cam.y, w: viewW, h: viewH },
      { reducedMotion: opts.reducedMotion, quality, playerSheet: opts.playerSheet,
        playerIdleSheet: opts.playerIdleSheet, playerToolSheet: opts.playerToolSheet,
        playerFishingSheet: opts.playerFishingSheet, npcSheets: opts.npcSheets, itemAtlas:opts.itemAtlas, hoverTile, textQueue });
    if (!opts.reducedMotion) drawAmbient(t);

    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.imageSmoothingEnabled = false;
    if (viewW * scale < canvas.width || viewH * scale < canvas.height) {
      dctx.fillStyle = R('wood', 1);
      dctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    dctx.drawImage(offscreen, 0, 0, viewW, viewH, 0, 0, viewW * scale, viewH * scale);

    // Draw world signs, sprinkler preview labels, and floating text in native
    // CSS-pixel space after blitting so they stay crisp, legible at 2x/3x/4x
    // zoom, never darkened by night tint, and scaled with the Text size setting.
    if (textQueue.length) {
      dctx.save();
      dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dctx.textAlign = 'center';
      dctx.textBaseline = 'middle';
      const ink = C(OUTLINE_TOKEN);
      for (const item of textQueue) {
        if (item.alpha <= 0.01) continue;
        const baseCss = item.kind === 'float'
          ? (item.fxKind === 'cash' || item.fxKind === 'energy' ? 16 : 15)
          : 13;
        const fontPx = Math.round(clamp(baseCss * textScale, 12, 24));
        dctx.font = `700 ${fontPx}px ${FONT}`;
        let sx = Math.round((item.wx - cam.x) * scale / dpr);
        const sy = Math.round((item.wy - cam.y) * scale / dpr);
        const metrics = dctx.measureText(item.text);
        const padX = item.kind === 'sign' ? 8 : 5;
        const padY = item.kind === 'sign' ? 4 : 2;
        const boxW = Math.ceil(metrics.width) + padX * 2;
        const boxH = fontPx + padY * 2;
        if (sy + boxH < 0 || sy - boxH > cssH) continue;
        sx = clamp(sx, Math.ceil(boxW / 2) + 6, Math.max(Math.ceil(boxW / 2) + 6, cssW - Math.ceil(boxW / 2) - 6));
        dctx.globalAlpha = item.alpha;
        if (item.kind === 'sign') {
          const bx = Math.round(sx - boxW / 2);
          const by = Math.round(sy - boxH / 2);
          dctx.fillStyle = ink;
          dctx.fillRect(bx - 2, by - 2, boxW + 4, boxH + 4);
          dctx.fillStyle = item.bg || R('wood', 1);
          dctx.fillRect(bx, by, boxW, boxH);
          dctx.fillStyle = item.color;
          dctx.fillText(item.text, sx, sy + 0.5);
        } else {
          // Dark pill backing + thick outline so floating text reads cleanly
          // over snow, bright grass, dirt, and night sky alike.
          dctx.fillStyle = alphaOf(ink, 0.72);
          dctx.fillRect(Math.round(sx - boxW / 2), Math.round(sy - boxH / 2), boxW, boxH);
          if (typeof dctx.strokeText === 'function') {
            dctx.lineWidth = 3;
            dctx.lineJoin = 'round';
            dctx.strokeStyle = ink;
            dctx.strokeText(item.text, sx, sy + 0.5);
          }
          dctx.fillStyle = item.color;
          dctx.fillText(item.text, sx, sy + 0.5);
        }
      }
      dctx.restore();
    }

    // minimap at ~4 Hz (or ~1.5 Hz on low quality; skipped while hidden)
    minimapTimer += dt;
    const minimapInterval = quality === 'low' ? 0.6 : 0.22;
    if (opts.minimap && minimapTimer > minimapInterval && !opts.minimap.classList?.contains('hidden')) {
      minimapTimer = 0;
      drawMinimap(game, opts.minimap, t);
    }
  }

  function paintMinimapBase(game, bctx, w, h, sx, sy) {
    const s = game.s;
    const water = R('water', 2), sand = C('--color-sand'), soil = R('soil', 2);
    const grass = R('grass', 2), tree = R('grass', 1), rock = R('stone', 2);
    bctx.imageSmoothingEnabled = false;
    bctx.fillStyle = C(OUTLINE_TOKEN);
    bctx.fillRect(0, 0, w, h);
    for (let y = 0; y < ROWS; y++) {
      const py = Math.floor(y * sy);
      const ph = Math.ceil(sy);
      for (let x = 0; x < COLS; x++) {
        const ch = s.terrain[y * COLS + x];
        bctx.fillStyle = ch === 'W' ? water : ch === 'S' ? sand : (ch === 'P' || ch === 'D') ? soil : grass;
        const px0 = Math.floor(x * sx);
        const pw = Math.ceil(sx);
        bctx.fillRect(px0, py, pw, ph);
        const obj = s.tiles[y * COLS + x]?.object;
        if (obj && obj.kind === 'tree') {
          bctx.fillStyle = tree;
          bctx.fillRect(px0, py, pw, ph);
        } else if (obj && obj.kind === 'rock') {
          bctx.fillStyle = rock;
          bctx.fillRect(px0, py, pw, ph);
        }
      }
    }
    for (const st of data.structures) {
      bctx.fillStyle = st.id === 'house' ? R('roof', 2) : R('wood', 2);
      bctx.fillRect(Math.floor(st.x * sx), Math.floor(st.y * sy), Math.ceil(st.w * sx), Math.ceil(st.h * sy));
    }
  }

  function drawMinimap(game, mc, now = 0) {
    const mctx = mc.getContext && mc.getContext('2d');
    if (!mctx) return;
    const w = mc.width, h = mc.height;
    const s = game.s;
    const sx = w / COLS, sy = h / ROWS;
    const canCache = typeof document !== 'undefined' && typeof mctx.drawImage === 'function';
    if (canCache) {
      const key = `${w}x${h}|${s.worldSeed}|${s.time.day}|${s.expansions.length}|${themeKeyOf(theme)}`;
      const stale = !minimapCache || minimapCacheKey !== key || (now > 0 && now - minimapCacheAt > 1.5);
      if (stale) {
        if (!minimapCache) minimapCache = document.createElement('canvas');
        if (minimapCache.width !== w || minimapCache.height !== h) {
          minimapCache.width = w;
          minimapCache.height = h;
        }
        const bctx = minimapCache.getContext('2d');
        if (bctx) paintMinimapBase(game, bctx, w, h, sx, sy);
        minimapCacheKey = key;
        minimapCacheAt = now;
      }
      mctx.imageSmoothingEnabled = false;
      mctx.drawImage(minimapCache, 0, 0);
    } else {
      paintMinimapBase(game, mctx, w, h, sx, sy);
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

  function setQuality(value) {
    const next = value === 'low' ? 'low' : 'normal';
    if (next === quality) return;
    quality = next;
    ambient = [];
    minimapCacheKey = '';
    resize(true);
  }

  resize();
  return {
    resize, render, screenToTile, tileToScreen, drawMinimap, setZoom, setQuality,
    setHoverTile: (tile) => { hoverTile = tile && Number.isInteger(tile.x) && Number.isInteger(tile.y) ? tile : null; },
    setTextScale: (s) => { const n = Number(s); if (Number.isFinite(n) && n > 0) textScale = n; },
    refreshTheme: () => { theme = readTheme(); minimapCacheKey = ''; },
    setReducedMotion: (v) => { opts.reducedMotion = !!v; },
    get zoom() { return zoom; },
    get scale() { return scale; },
    get quality() { return quality; },
    get viewport() { return { w: viewW, h: viewH, cssW, cssH, dpr, scale }; },
    get camera() { return { ...cam }; }
  };
}
