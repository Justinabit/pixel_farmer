// Crop + tilled-soil art, shared by the runtime and the sample previews.
//
// Approved sample authoring. `sprites.js` delegates its crop sprites here and
// `terrain.js` paints its tilled tiles with `drawSoilTile`; `tools/crop-samples.mjs`
// renders the same functions into the preview sheet. Every resolved colour
// comes from styles/theme.css via C; shading is a blend between two palette
// colours, never a literal value.
//
// Geometry: a crop sprite is 16px wide. Short crops are 20px tall; the tall
// crops (corn, tomato, starfruit) rise above their tile. The ground row is
// height-4, so a sprite's bottom always lands on the tile bottom and the plant
// base sits at the same world height as the current art.
//
// Stages: phaseForStage() names the readable phases. Produce is drawn only on
// the final (ripe) stage; earlier stages show only leaves, flowers and buds.

import { clamp } from '../util.js';
import { mixColors } from '../theme.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, cornerArc } from './surface.js';

export const CROP_PHASES = Object.freeze(['sprout', 'young', 'growing', 'forming', 'ripe']);

/** Sprite height per crop id. Tall crops rise above their tile. */
export const CROP_HEIGHTS = Object.freeze({ corn: 28, tomato: 28, starfruit: 28 });
export const CROP_GROUND_MARGIN = 4;

export function spriteHeight(crop) {
  return CROP_HEIGHTS[crop.id] || 20;
}

/**
 * Map a numeric stage to the readable phase names used by the samples:
 * sprout, young, growing, flowering/forming, ripe. The final stage is always
 * ripe; the stage before it is forming; the first is always sprout.
 */
export function phaseForStage(crop, stage) {
  const max = Math.max(1, crop.stages - 1);
  const s = clamp(Math.round(stage), 0, max);
  if (s <= 0) return 'sprout';
  if (s >= max) return 'ripe';
  if (s === max - 1) return 'forming';
  if (s === 1) return 'young';
  return 'growing';
}

const lerp = (a, b, t) => a + (b - a) * t;

export function createCropSampleArt(C) {
  const ink = C(OUTLINE_TOKEN);
  const white = C('--color-white');
  const R = (material, index) => ramp(C, material, index);
  const mix = (a, b, t) => mixColors(a, b, t);
  const cache = createSpriteCache(512);

  // A four-tone ramp derived from one palette colour: body, lit face, shade
  // and the shared dark outline. This keeps every crop hue token-driven.
  function T(base) {
    return {
      body: base,
      light: mix(base, white, 0.42),
      dark: mix(base, ink, 0.4),
      line: ink
    };
  }

  function parts(crop) {
    const leaf = C(crop.palette.leaf);
    const fruit = C(crop.palette.fruit);
    const stemBase = mix(leaf, ink, 0.28);
    return {
      leaf: T(leaf),
      fruit: T(fruit),
      stem: T(stemBase),
      wood: T(R('wood', 2)),
      soil: T(R('soil', 2)),
      frost: T(C('--color-frost')),
      white: T(C('--color-white')),
      gold: T(C('--color-gold')),
      hay: T(C('--color-hay')),
      stone: T(R('stone', 2))
    };
  }

  // ---- small drawing helpers ------------------------------------------------
  function leaf(px, x, y, w, h, t) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    px(x, y, w, h, t.line);
    if (w > 2 && h > 2) px(x + 1, y + 1, w - 2, h - 2, t.body);
    else if (w > 2) px(x + 1, y + 1, w - 2, 1, t.body);
    else if (h > 2) px(x + 1, y + 1, 1, h - 2, t.body);
    px(x + 1, y + 1, 1, 1, t.light);
    if (w > 3) px(x + w - 2, y + 1, 1, 1, t.dark);
    if (h > 3) px(x + 1, y + h - 2, 1, 1, t.dark);
  }

  function bulb(px, cx, ground, w, h, t) {
    const x = cx - Math.floor(w / 2);
    const y = ground - h;
    px(x, y, w, h, t.line);
    px(x + 1, y + 1, w - 2, h - 2, t.body);
    px(x + 1, y + 1, Math.max(1, Math.floor(w / 3)), 1, t.light);
    px(x + 1, y + 1, 1, Math.max(1, Math.floor(h / 3)), t.light);
    px(x + w - 2, y + h - 2, 1, 1, t.dark);
  }

  function stem(px, x, yTop, yBottom, w, t) {
    px(x, yTop, w, yBottom - yTop, t.line);
    px(x + (w > 1 ? 1 : 0), yTop, Math.max(1, w - 1), yBottom - yTop, t.body);
  }

  function frond(px, x, yTop, yBottom, t) {
    px(x, yTop, 1, yBottom - yTop, t.body);
    px(x, yTop, 1, 1, t.light);
    px(x - 1, yTop + 2, 1, 1, t.body);
    px(x + 1, yTop + 3, 1, 1, t.body);
  }

  function flower(px, cx, y, t, center) {
    px(cx, y - 1, 1, 1, t.body);
    px(cx - 1, y, 1, 1, t.body);
    px(cx + 1, y, 1, 1, t.body);
    px(cx, y + 1, 1, 1, t.body);
    px(cx, y, 1, 1, center || t.light);
  }

  function starFruit(px, cx, y, t) {
    px(cx, y - 2, 1, 5, t.body);
    px(cx - 2, y, 5, 1, t.body);
    px(cx - 1, y - 1, 3, 3, t.body);
    px(cx, y, 1, 1, t.light);
    px(cx - 2, y, 1, 1, t.line);
    px(cx + 2, y, 1, 1, t.line);
    px(cx, y - 2, 1, 1, t.line);
    px(cx, y + 2, 1, 1, t.line);
  }

  // ---- sprouts: one unique silhouette per crop ------------------------------
  function drawSprout(px, crop, G) {
    const p = parts(crop);
    switch (crop.id) {
      case 'turnip': // two round cotyledons on a short stem
        px(7, G - 2, 2, 2, p.stem.line); px(8, G - 2, 1, 1, p.stem.body);
        px(5, G - 4, 2, 2, p.leaf.line); px(6, G - 3, 1, 1, p.leaf.body); px(6, G - 4, 1, 1, p.leaf.light);
        px(9, G - 4, 2, 2, p.leaf.line); px(10, G - 3, 1, 1, p.leaf.body); px(10, G - 4, 1, 1, p.leaf.light);
        break;
      case 'potato': // single pointed shoot, one small side leaf
        px(7, G - 4, 1, 4, p.stem.line); px(7, G - 4, 1, 3, p.stem.body);
        px(7, G - 5, 1, 1, p.leaf.body); px(6, G - 3, 2, 1, p.leaf.line); px(6, G - 3, 1, 1, p.leaf.body);
        break;
      case 'winterRoot': // pale blade with a frost dot
        px(7, G - 5, 1, 5, p.stem.line); px(7, G - 5, 1, 4, p.leaf.body);
        px(7, G - 5, 1, 1, p.frost.body); px(8, G - 3, 1, 2, p.leaf.body);
        break;
      case 'carrot': // three feathery fronds
        frond(px, 6, G - 4, G, p.leaf);
        frond(px, 8, G - 5, G, p.leaf);
        frond(px, 10, G - 3, G, p.leaf);
        break;
      case 'strawberry': // three tiny leaflets
        px(5, G - 3, 2, 2, p.leaf.line); px(6, G - 2, 1, 1, p.leaf.body);
        px(9, G - 3, 2, 2, p.leaf.line); px(10, G - 2, 1, 1, p.leaf.body);
        px(7, G - 4, 2, 2, p.leaf.line); px(8, G - 3, 1, 1, p.leaf.body); px(8, G - 4, 1, 1, p.leaf.light);
        break;
      case 'tomato': // curled shoot
        px(7, G - 3, 1, 3, p.stem.line); px(7, G - 3, 1, 2, p.stem.body);
        px(8, G - 4, 1, 1, p.leaf.body); px(9, G - 4, 1, 1, p.leaf.body);
        px(5, G - 2, 2, 1, p.leaf.line); px(5, G - 2, 1, 1, p.leaf.body);
        break;
      case 'corn': // single grass blade
        px(7, G - 6, 1, 6, p.leaf.line); px(7, G - 6, 1, 5, p.leaf.body);
        px(7, G - 6, 1, 1, p.leaf.light); px(8, G - 4, 1, 2, p.leaf.body);
        break;
      case 'pumpkin': // curly tendril + two leaves
        px(7, G - 2, 1, 2, p.stem.line); px(7, G - 2, 1, 1, p.stem.body);
        px(8, G - 3, 1, 1, p.stem.body); px(9, G - 4, 1, 1, p.leaf.body); px(9, G - 5, 1, 1, p.leaf.body);
        px(4, G - 2, 2, 1, p.leaf.line); px(4, G - 2, 1, 1, p.leaf.body);
        px(11, G - 2, 2, 1, p.leaf.line); px(12, G - 2, 1, 1, p.leaf.body);
        break;
      case 'blueberry': // tight cluster of three dots
        px(6, G - 3, 2, 2, p.leaf.line); px(7, G - 2, 1, 1, p.leaf.body);
        px(9, G - 4, 2, 2, p.leaf.line); px(10, G - 3, 1, 1, p.leaf.body); px(10, G - 4, 1, 1, p.leaf.light);
        px(9, G - 2, 1, 1, p.leaf.body);
        break;
      case 'emberPepper': // two pointed spikes
        px(5, G - 4, 1, 4, p.leaf.line); px(5, G - 4, 1, 3, p.leaf.body); px(5, G - 5, 1, 1, p.leaf.body);
        px(10, G - 3, 1, 3, p.leaf.line); px(10, G - 3, 1, 2, p.leaf.body); px(10, G - 4, 1, 1, p.leaf.body);
        break;
      case 'melon': // two heart leaves
        px(5, G - 3, 2, 2, p.leaf.line); px(5, G - 3, 1, 1, p.leaf.light); px(6, G - 2, 1, 1, p.leaf.body);
        px(9, G - 3, 2, 2, p.leaf.line); px(10, G - 3, 1, 1, p.leaf.light); px(10, G - 2, 1, 1, p.leaf.body);
        px(7, G - 2, 2, 1, p.stem.body);
        break;
      case 'starfruit': // woody stub + one leaf
        px(7, G - 3, 2, 3, p.wood.line); px(7, G - 3, 1, 3, p.wood.body);
        px(9, G - 4, 2, 1, p.leaf.line); px(9, G - 4, 1, 1, p.leaf.body);
        break;
      case 'moonbloom': // tiny star bud
        px(7, G - 4, 1, 1, p.white.body);
        px(6, G - 3, 1, 1, p.leaf.body); px(8, G - 3, 1, 1, p.leaf.body);
        px(7, G - 2, 1, 2, p.leaf.body); px(7, G - 1, 1, 1, p.leaf.body);
        break;
      case 'frostPea': // pale spike with side barbs
        px(7, G - 5, 1, 5, p.stem.line); px(7, G - 5, 1, 4, p.leaf.body);
        px(6, G - 3, 1, 1, p.leaf.body); px(9, G - 4, 1, 1, p.leaf.body);
        px(7, G - 5, 1, 1, p.leaf.light);
        break;
      default: // generic two-leaf sprout
        px(7, G - 2, 2, 2, p.stem.body);
        px(5, G - 4, 2, 2, p.leaf.body); px(9, G - 4, 2, 2, p.leaf.body);
    }
  }

  // ---- crops -----------------------------------------------------------------
  // Each builder receives the growth fraction g in [0,1] and the phase. The
  // plant body scales continuously with g; flowers mark `forming`; produce is
  // drawn only when `ripe`.

  function drawTurnip(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max;
    const h = Math.max(3, Math.round(lerp(3, 8, g)));
    stem(px, 7, G - h, G, 2, p.stem);
    leaf(px, 5, G - h - 2, 4, 3, p.leaf);
    leaf(px, 3, G - h + 1, 3, 2, p.leaf);
    leaf(px, 10, G - h + 1, 3, 2, p.leaf);
    if (h >= 6) leaf(px, 8, G - h - 4, 3, 2, p.leaf);
    if (ripe) {
      bulb(px, 8, G, 8, 5, p.fruit);
      px(7, G - 1, 2, 1, p.fruit.dark);
      px(8, G - 6, 1, 1, p.leaf.body);
    }
  }

  function drawPotato(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max;
    const h = Math.max(3, Math.round(lerp(3, 7, g)));
    for (const [x, hh] of [[5, h], [8, h + 1], [11, h - 1]]) {
      stem(px, x, G - hh, G, 1, p.stem);
      px(x - 1, G - hh - 1, 3, 2, p.leaf.line);
      px(x - 1, G - hh - 1, 2, 1, p.leaf.body);
      if (h >= 5) px(x - 2, G - hh + 1, 2, 1, p.leaf.body);
    }
    if (ripe) {
      bulb(px, 5, G, 5, 4, p.fruit);
      bulb(px, 11, G, 5, 4, p.fruit);
      bulb(px, 8, G - 1, 4, 3, p.fruit);
      px(4, G - 4, 1, 1, p.fruit.dark); px(12, G - 3, 1, 1, p.fruit.dark);
    }
  }

  function drawWinterRoot(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max;
    const h = Math.max(4, Math.round(lerp(4, 9, g)));
    stem(px, 6, G - h, G, 1, p.stem);
    stem(px, 9, G - h + 1, G, 1, p.stem);
    px(5, G - h - 1, 3, 2, p.leaf.body); px(8, G - h, 3, 2, p.leaf.body);
    px(5, G - h - 1, 1, 1, p.leaf.light); px(8, G - h, 1, 1, p.leaf.light);
    if (h >= 7) { px(4, G - h + 2, 2, 1, p.leaf.body); px(11, G - h + 2, 2, 1, p.leaf.body); }
    if (ripe) {
      const w = 5, hh = 7, x = 8 - Math.floor(w / 2), y = G - hh;
      px(x, y, w, hh, p.fruit.line);
      px(x + 1, y + 1, w - 2, hh - 2, p.fruit.body);
      px(x + 1, y + 1, 1, 2, p.frost.body);
      px(7, G - 1, 2, 1, p.fruit.body); px(8, G, 1, 1, p.fruit.dark);
    }
  }

  function drawCarrot(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max;
    const h = Math.max(4, Math.round(lerp(4, 10, g)));
    frond(px, 5, G - h, G - 2, p.leaf);
    frond(px, 8, G - h - 1, G - 2, p.leaf);
    frond(px, 11, G - h + 1, G - 2, p.leaf);
    if (ripe) {
      const w = 4, hh = 7, x = 8 - Math.floor(w / 2), y = G - hh;
      px(x, y, w, hh, p.fruit.line);
      px(x + 1, y + 1, w - 2, hh - 2, p.fruit.body);
      px(x + 1, y + 1, 1, 1, p.fruit.light);
      px(x + 1, G - 2, w - 2, 1, p.fruit.body); px(8, G - 1, 1, 1, p.fruit.body);
    }
  }

  function drawStrawberry(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(3, Math.round(lerp(3, 6, g)));
    stem(px, 8, G - h, G, 1, p.stem);
    leaf(px, 4, G - h, 5, 3, p.leaf);
    leaf(px, 9, G - h + 1, 5, 3, p.leaf);
    if (h >= 5) leaf(px, 6, G - h - 2, 5, 2, p.leaf);
    if (forming) { flower(px, 8, G - h - 3, p.white, p.gold.body); px(8, G - h - 1, 1, 1, p.leaf.body); }
    if (ripe) {
      flower(px, 8, G - h - 3, p.white, p.gold.body);
      px(4, G - 3, 3, 3, p.fruit.line); px(5, G - 2, 1, 1, p.fruit.body); px(5, G - 3, 1, 1, p.fruit.light);
      px(10, G - 2, 3, 3, p.fruit.line); px(11, G - 1, 1, 1, p.fruit.body); px(11, G - 2, 1, 1, p.fruit.light);
      px(7, G - 2, 2, 2, p.fruit.line); px(8, G - 2, 1, 1, p.fruit.body);
    }
  }

  function drawBlueberry(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(4, Math.round(lerp(4, 7, g)));
    stem(px, 8, G - h, G, 1, p.stem);
    leaf(px, 3, G - h, 6, 4, p.leaf);
    leaf(px, 9, G - h + 1, 6, 4, p.leaf);
    if (h >= 6) leaf(px, 6, G - h - 3, 5, 3, p.leaf);
    if (forming) { // small green buds, not ripe fruit
      px(5, G - 3, 2, 2, p.leaf.line); px(6, G - 2, 1, 1, p.leaf.body);
      px(10, G - 2, 2, 2, p.leaf.line); px(11, G - 1, 1, 1, p.leaf.body);
    }
    if (ripe) {
      px(4, G - 4, 3, 3, p.fruit.line); px(5, G - 3, 1, 1, p.fruit.body); px(5, G - 4, 1, 1, p.fruit.light);
      px(9, G - 3, 3, 3, p.fruit.line); px(10, G - 2, 1, 1, p.fruit.body); px(10, G - 3, 1, 1, p.fruit.light);
      px(7, G - 2, 3, 3, p.fruit.line); px(8, G - 1, 1, 1, p.fruit.body); px(8, G - 2, 1, 1, p.fruit.light);
    }
  }

  function drawEmberPepper(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(4, Math.round(lerp(4, 8, g)));
    stem(px, 8, G - h, G, 1, p.stem);
    leaf(px, 3, G - h, 6, 3, p.leaf);
    leaf(px, 9, G - h + 2, 6, 3, p.leaf);
    if (h >= 6) leaf(px, 5, G - h - 2, 5, 2, p.leaf);
    if (forming) { // upright green buds
      px(5, G - 3, 2, 3, p.leaf.line); px(5, G - 2, 1, 2, p.leaf.body);
      px(10, G - 2, 2, 3, p.leaf.line); px(10, G - 1, 1, 2, p.leaf.body);
    }
    if (ripe) {
      px(4, G - 4, 2, 5, p.fruit.line); px(4, G - 3, 1, 3, p.fruit.body); px(4, G - 4, 1, 1, p.fruit.light);
      px(10, G - 4, 2, 5, p.fruit.line); px(10, G - 3, 1, 3, p.fruit.body); px(10, G - 4, 1, 1, p.fruit.light);
      px(7, G - 4, 2, 4, p.fruit.line); px(7, G - 3, 1, 3, p.fruit.body);
    }
  }

  function drawMoonbloom(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(4, Math.round(lerp(4, 9, g)));
    stem(px, 8, G - h, G, 1, p.stem);
    leaf(px, 3, G - h, 6, 4, p.leaf);
    leaf(px, 9, G - h + 1, 6, 4, p.leaf);
    if (h >= 6) leaf(px, 6, G - h - 3, 5, 3, p.leaf);
    if (forming) { px(8, G - h - 3, 2, 2, p.leaf.line); px(8, G - h - 3, 1, 1, p.leaf.body); }
    if (ripe) {
      flower(px, 6, G - h - 2, p.white, p.gold.body);
      flower(px, 11, G - h - 3, p.white, p.gold.body);
      flower(px, 8, G - 2, p.white, p.gold.body);
    }
  }

  function drawPumpkin(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(3, Math.round(lerp(3, 6, g)));
    px(3, G - 1, 11, 1, p.stem.body);
    px(8, G - h, 1, h, p.stem.body);
    px(8, G - h - 2, 1, 2, p.stem.body);
    leaf(px, 3, G - 4, 4, 3, p.leaf);
    leaf(px, 11, G - 4, 4, 3, p.leaf);
    if (h >= 5) leaf(px, 6, G - h - 3, 4, 2, p.leaf);
    if (forming) { flower(px, 8, G - h - 3, p.gold, p.white.body); }
    if (ripe) {
      const x = 3, y = G - 7, w = 11, h = 7;
      px(x, y, w, h, p.fruit.line);
      px(x + 1, y + 1, w - 2, h - 2, p.fruit.body);
      for (const rx of [x + 3, x + 6, x + 9]) px(rx, y + 1, 1, h - 2, p.fruit.dark);
      px(x + 1, y + 1, 2, 1, p.fruit.light);
      px(x + 1, y + 2, 1, 2, p.fruit.light);
      px(7, y - 1, 2, 2, p.wood.body); px(7, y - 1, 1, 1, p.wood.light);
    }
  }

  function drawTomato(px, crop, s, max, G) {
    const p = parts(crop);
    const top = G - (spriteHeight(crop) - CROP_GROUND_MARGIN);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    // Trellis: two stakes and two crossbars, drawn from the first young stage.
    px(4, top, 1, G - top, p.wood.line); px(4, top, 1, G - top, p.wood.body);
    px(11, top, 1, G - top, p.wood.line); px(11, top, 1, G - top, p.wood.body);
    px(4, top, 8, 1, p.wood.body); px(4, top + 6, 8, 1, p.wood.body);
    const h = Math.max(4, Math.round(lerp(4, G - top - 4, g)));
    px(8, G - h, 1, h, p.stem.line); px(8, G - h, 1, h - 1, p.stem.body);
    leaf(px, 5, G - h + 2, 4, 3, p.leaf);
    leaf(px, 9, G - h + 4, 4, 3, p.leaf);
    if (h >= 8) leaf(px, 6, G - h - 1, 4, 2, p.leaf);
    if (forming) {
      flower(px, 8, G - h + 1, p.gold, p.white.body);
      px(6, G - 4, 2, 2, p.leaf.line); px(6, G - 4, 1, 1, p.leaf.body);
    }
    if (ripe) {
      flower(px, 8, G - h + 1, p.gold, p.white.body);
      px(5, G - 5, 3, 3, p.fruit.line); px(5, G - 5, 1, 1, p.fruit.light); px(6, G - 4, 1, 1, p.fruit.body);
      px(9, G - 3, 3, 3, p.fruit.line); px(9, G - 3, 1, 1, p.fruit.light); px(10, G - 2, 1, 1, p.fruit.body);
      px(7, G - 2, 2, 2, p.fruit.line); px(7, G - 2, 1, 1, p.fruit.body);
    }
  }

  function drawCorn(px, crop, s, max, G) {
    const p = parts(crop);
    const top = G - (spriteHeight(crop) - CROP_GROUND_MARGIN);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(4, Math.round(lerp(4, G - top, g)));
    px(8, G - h, 2, h, p.stem.line); px(8, G - h, 1, h, p.stem.body);
    // Long arching leaves.
    px(6, G - h + 2, 2, 1, p.leaf.body); px(4, G - h + 3, 2, 1, p.leaf.body);
    px(10, G - h + 4, 2, 1, p.leaf.body); px(12, G - h + 5, 2, 1, p.leaf.body);
    if (h >= 8) { px(5, G - 3, 3, 1, p.leaf.body); px(10, G - 2, 3, 1, p.leaf.body); }
    if (g > 0.5) { // tassel: hay, so the gold stays unique to the ripe ears
      px(7, G - h - 1, 1, 2, p.hay.body); px(9, G - h - 2, 1, 2, p.hay.body);
      px(8, G - h - 3, 1, 1, p.hay.light);
    }
    if (forming) { // small husked ear, still leaf-green
      px(6, G - 6, 3, 4, p.leaf.line); px(6, G - 6, 2, 3, p.leaf.body);
      px(7, G - 5, 1, 2, p.leaf.light);
    }
    if (ripe) {
      px(5, G - 8, 4, 6, p.leaf.line); px(5, G - 8, 3, 5, p.leaf.body);
      px(6, G - 7, 2, 4, p.fruit.body); px(6, G - 7, 1, 1, p.fruit.light);
      px(10, G - 5, 4, 6, p.leaf.line); px(10, G - 5, 3, 5, p.leaf.body);
      px(11, G - 4, 2, 4, p.fruit.body); px(11, G - 4, 1, 1, p.fruit.light);
    }
  }

  function drawMelon(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(3, Math.round(lerp(3, 5, g)));
    px(2, G - 1, 13, 1, p.stem.body);
    px(8, G - h, 1, h, p.stem.body);
    px(8, G - h - 2, 1, 2, p.stem.body);
    leaf(px, 3, G - 4, 4, 3, p.leaf);
    leaf(px, 11, G - 4, 4, 3, p.leaf);
    px(5, G - 2, 2, 1, p.leaf.body); px(10, G - 2, 2, 1, p.leaf.body);
    if (forming || (s >= 2 && !ripe)) flower(px, 8, G - h - 3, p.gold, p.white.body);
    if (ripe) {
      const x = 3, y = G - 7, w = 11, h = 7;
      px(x, y, w, h, p.fruit.line);
      px(x + 1, y + 1, w - 2, h - 2, p.fruit.body);
      for (const sx of [x + 3, x + 6, x + 9]) px(sx, y + 1, 1, h - 2, p.leaf.dark);
      px(x + 1, y + 1, 2, 1, p.fruit.light);
      px(x + 1, y + 2, 1, 2, p.fruit.light);
      px(7, y - 1, 2, 1, p.stem.body);
    }
  }

  function drawFrostPea(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const h = Math.max(4, Math.round(lerp(4, 9, g)));
    px(8, G - h, 1, h, p.stem.line); px(8, G - h, 1, h - 1, p.stem.body);
    px(7, G - h - 2, 1, 2, p.stem.body); px(9, G - h - 3, 1, 2, p.stem.body);
    leaf(px, 4, G - h + 1, 4, 3, p.leaf);
    leaf(px, 10, G - h + 2, 4, 3, p.leaf);
    if (h >= 6) leaf(px, 6, G - h - 2, 4, 2, p.leaf);
    if (forming || (s >= 2 && !ripe)) flower(px, 8, G - h - 3, p.white, p.leaf.body);
    if (ripe) {
      px(4, G - 6, 2, 5, p.fruit.line); px(4, G - 6, 1, 4, p.fruit.body);
      px(4, G - 5, 1, 1, p.frost.light); px(4, G - 3, 1, 1, p.frost.body);
      px(10, G - 5, 2, 5, p.fruit.line); px(10, G - 5, 1, 4, p.fruit.body);
      px(10, G - 4, 1, 1, p.frost.light); px(10, G - 2, 1, 1, p.frost.body);
      px(7, G - 4, 2, 4, p.fruit.line); px(7, G - 4, 1, 3, p.fruit.body);
    }
  }

  function drawStarfruit(px, crop, s, max, G) {
    const p = parts(crop);
    if (s <= 0) return drawSprout(px, crop, G);
    const g = s / max, ripe = s >= max, forming = s === max - 1;
    const trunkH = Math.max(4, Math.round(lerp(4, 10, g)));
    const cy = G - trunkH;
    px(7, cy, 3, trunkH, p.wood.line); px(8, cy, 1, trunkH, p.wood.body);
    const k = lerp(0.5, 1, g);
    leaf(px, 2, cy - 3, Math.round(7 * k), Math.round(5 * k), p.leaf);
    leaf(px, 8, cy - 4, Math.round(7 * k), Math.round(6 * k), p.leaf);
    leaf(px, 5, cy - 7, Math.round(7 * k), Math.round(4 * k), p.leaf);
    if (g > 0.4) leaf(px, 4, cy + 1, Math.round(8 * k), Math.round(4 * k), p.leaf);
    if (forming) { px(6, cy, 1, 1, p.leaf.body); px(10, cy - 2, 1, 1, p.leaf.body); px(8, cy + 2, 1, 1, p.leaf.light); }
    if (ripe) {
      starFruit(px, 5, cy, p.fruit);
      starFruit(px, 11, cy - 2, p.fruit);
      starFruit(px, 8, cy + 2, p.fruit);
    }
  }

  // ---- withered: a drooping, desaturated version of each crop --------------
  function drawWithered(px, crop, G = spriteHeight(crop) - CROP_GROUND_MARGIN) {
    const dry = T(R('stone', 2));
    const drier = T(R('stone', 1));
    const tall = spriteHeight(crop) > 20;
    const h = tall ? 10 : 6;
    px(7, G - 2, 1, 2, dry.line);
    px(8, G - h, 1, h, dry.line); px(8, G - h, 1, h - 1, dry.body);
    px(9, G - h + 1, 1, 1, dry.body); px(10, G - h + 2, 1, 1, dry.body);
    px(8, G - h - 1, 2, 1, dry.body); px(10, G - h, 1, 1, dry.body);
    px(6, G - 3, 2, 1, drier.body); px(5, G - 4, 1, 1, drier.body);
    px(11, G - 2, 2, 1, drier.body);
    px(7, G - 1, 1, 1, R('stone', 0));
    px(9, G - h + 2, 1, 1, R('stone', 4));
  }

  // ---- regrowing: a harvested plant's leafy regrowth ----------------------
  // Only fresh leaves and a short new shoot. No flowers and no produce, so the
  // plant reads as "growing again" without ever looking ripe before it is.
  function drawRegrowing(px, crop, s, max, G) {
    const p = parts(crop);
    const g = Math.max(0, Math.min(1, max > 0 ? s / max : 0));
    const h = 2 + Math.round(g * 2);
    if (crop.form === 'tree') {
      px(6, G - 4, 5, 4, p.wood.line);
      px(7, G - 4, 3, 3, p.wood.body);
      px(7, G - 4, 1, 1, p.wood.light);
      px(8, G - h - 3, 1, h + 3, p.stem.body);
      leaf(px, 3, G - h - 3, 5, 3, p.leaf);
      leaf(px, 9, G - h - 2, 5, 3, p.leaf);
    } else if (crop.form === 'vine') {
      px(2, G - 1, 12, 1, p.stem.body);
      px(8, G - h, 1, h, p.stem.body);
      px(7, G - h - 2, 2, 2, p.leaf.body);
      leaf(px, 3, G - h, 5, 3, p.leaf);
      leaf(px, 9, G - h + 1, 5, 3, p.leaf);
    } else if (crop.form === 'bush') {
      leaf(px, 2, G - h - 1, 6, 4, p.leaf);
      leaf(px, 8, G - h - 2, 6, 4, p.leaf);
      px(7, G - h - 3, 2, 3, p.stem.body);
      px(7, G - h - 4, 1, 1, p.leaf.light);
    } else {
      leaf(px, 2, G - h, 6, 3, p.leaf);
      leaf(px, 8, G - h, 6, 3, p.leaf);
      px(7, G - h - 2, 2, 3, p.stem.body);
      px(7, G - h - 3, 1, 1, p.leaf.light);
    }
  }

  function drawCrop(px, crop, s, max, G = spriteHeight(crop) - CROP_GROUND_MARGIN, regrowing = false) {
    if (regrowing) return drawRegrowing(px, crop, s, max, G);
    switch (crop.id) {
      case 'turnip': return drawTurnip(px, crop, s, max, G);
      case 'potato': return drawPotato(px, crop, s, max, G);
      case 'winterRoot': return drawWinterRoot(px, crop, s, max, G);
      case 'carrot': return drawCarrot(px, crop, s, max, G);
      case 'strawberry': return drawStrawberry(px, crop, s, max, G);
      case 'blueberry': return drawBlueberry(px, crop, s, max, G);
      case 'emberPepper': return drawEmberPepper(px, crop, s, max, G);
      case 'moonbloom': return drawMoonbloom(px, crop, s, max, G);
      case 'pumpkin': return drawPumpkin(px, crop, s, max, G);
      case 'tomato': return drawTomato(px, crop, s, max, G);
      case 'corn': return drawCorn(px, crop, s, max, G);
      case 'melon': return drawMelon(px, crop, s, max, G);
      case 'frostPea': return drawFrostPea(px, crop, s, max, G);
      case 'starfruit': return drawStarfruit(px, crop, s, max, G);
      default: return drawSprout(px, crop, G);
    }
  }

  // ---- tilled soil samples ---------------------------------------------------
  function soilRamp(wet, i) { return wet ? R('soilWet', i) : R('soil', i); }

  // Local deterministic unit random (same recipe as surface.js).
  function rand(key) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /**
   * Paint one 16x16 tilled tile through `px` at offset (ox, oy). `edges` says
   * which neighbours are also tilled; furrows and rims continue into them.
   * `fert` is null | 'basic' | 'quality'. `corner` colours the rounded plot
   * corners, or null to leave them transparent (the runtime clears the soil
   * cell first, so the underlying terrain shows through).
   */
  function paintSoil(px, wet, fert, edges, seedKey, corner, ox, oy) {
    const X = (x) => ox + x, Y = (y) => oy + y;
    const n = !!edges.n, e = !!edges.e, s = !!edges.s, w = !!edges.w;
    px(X(0), Y(0), 16, 16, soilRamp(wet, 2));
    if (corner) {
      if (!n && !w) px(X(0), Y(0), 2, 2, corner);
      if (!n && !e) px(X(14), Y(0), 2, 2, corner);
      if (!s && !e) px(X(14), Y(14), 2, 2, corner);
      if (!s && !w) px(X(0), Y(14), 2, 2, corner);
    }
    if (!n) px(X(2), Y(0), 12, 1, soilRamp(wet, 0));
    if (!s) px(X(2), Y(15), 12, 1, soilRamp(wet, 0));
    if (!w) px(X(0), Y(2), 1, 12, soilRamp(wet, 0));
    if (!e) px(X(15), Y(2), 1, 12, soilRamp(wet, 0));
    if (!n && !w) cornerArc(px, X(0), Y(0), soilRamp(wet, 0), 'nw');
    if (!n && !e) cornerArc(px, X(0), Y(0), soilRamp(wet, 0), 'ne');
    if (!s && !e) cornerArc(px, X(0), Y(0), soilRamp(wet, 0), 'se');
    if (!s && !w) cornerArc(px, X(0), Y(0), soilRamp(wet, 0), 'sw');

    // Soft furrows continue into tilled neighbours.
    const horizontal = w || e || (!n && !s);
    for (let i = 0; i < 3; i++) {
      if (horizontal) {
        const fy = 4 + i * 4;
        const x0 = w ? 0 : 2, x1 = e ? 16 : 14;
        px(X(x0), Y(fy), x1 - x0, 2, soilRamp(wet, 1));
        px(X(x0), Y(fy - 1), x1 - x0, 1, soilRamp(wet, 3));
        px(X(x0 + 1), Y(fy + 2), Math.max(1, x1 - x0 - 2), 1, soilRamp(wet, 4));
      } else {
        const fx = 4 + i * 4;
        const y0 = n ? 0 : 2, y1 = s ? 16 : 14;
        px(X(fx), Y(y0), 2, y1 - y0, soilRamp(wet, 1));
        px(X(fx - 1), Y(y0), 1, y1 - y0, soilRamp(wet, 3));
        px(X(fx + 2), Y(y0 + 1), 1, Math.max(1, y1 - y0 - 2), soilRamp(wet, 4));
      }
    }

    // Small pebbles, deterministic per tile.
    const r1 = rand(`${seedKey}|pebble|1`), r2 = rand(`${seedKey}|pebble|2`);
    if (r1 > 0.35) {
      const x = 1 + Math.floor(r1 * 13), y = 1 + Math.floor(r2 * 13);
      px(X(x), Y(y), 2, 1, soilRamp(wet, 4));
      px(X(x), Y(y), 1, 1, R('stone', 4));
    }
    if (r2 < 0.4) {
      const x = 1 + Math.floor(r2 * 40) % 13, y = 1 + Math.floor(r1 * 40) % 13;
      px(X(x), Y(y), 1, 1, R('stone', 3));
    }

    if (wet) {
      px(X(2), Y(1), 12, 1, R('water', 4));
      px(X(3 + Math.floor(r1 * 7)), Y(12), 4, 1, R('water', 3));
      px(X(9), Y(2 + Math.floor(r2 * 7)), 3, 1, R('water', 4));
      px(X(5), Y(7), 2, 1, R('water', 5));
      px(X(11), Y(9), 2, 1, R('water', 5));
    } else {
      px(X(2), Y(1), 12, 1, soilRamp(wet, 4));
    }

    if (fert === 'quality') {
      px(X(3), Y(3), 1, 1, C('--color-gold'));
      px(X(12), Y(12), 2, 1, C('--color-gold'));
      px(X(5), Y(13), 1, 1, C('--color-gold'));
      px(X(13), Y(4), 1, 1, C('--color-gold'));
    } else if (fert === 'basic') {
      px(X(3), Y(3), 1, 1, C('--color-hay'));
      px(X(12), Y(12), 2, 1, C('--color-hay'));
      px(X(5), Y(13), 1, 1, C('--color-hay'));
    }
  }

  /** Direct paint for the runtime terrain layer (no per-tile caching). */
  function drawSoilTile(px, wet, fert, edges, seedKey, corner = null, ox = 0, oy = 0) {
    paintSoil(px, wet, fert, edges, seedKey, corner, ox, oy);
  }

  /** Cached 16x16 tile for the sample previews. */
  function soilTile(wet, fert, edges = {}, seedKey = 'sample') {
    const corner = soilRamp(wet, 1);
    const code = `${wet ? 1 : 0}|${fert || '-'}|${edges.n ? 1 : 0}${edges.e ? 1 : 0}${edges.s ? 1 : 0}${edges.w ? 1 : 0}|${seedKey}`;
    return cache.get(`soil|${code}`, 16, 16, (px) => paintSoil(px, wet, fert, edges, seedKey, corner, 0, 0));
  }

  function cropSprite(crop, stage, withered = false) {
    const maxStage = Math.max(1, crop.stages - 1);
    const s = clamp(Math.round(stage), 0, maxStage);
    const h = spriteHeight(crop);
    const G = h - CROP_GROUND_MARGIN;
    const key = `crop|${crop.id}|${s}|${withered ? 1 : 0}`;
    return cache.get(key, 16, h, (px) => {
      if (withered) drawWithered(px, crop, G);
      else drawCrop(px, crop, s, maxStage, G);
    });
  }

  return {
    cropSprite, cropSpriteDraw: drawCrop, witheredSprite: drawWithered,
    soilTile, drawSoilTile, phaseForStage, spriteHeight,
    CROP_PHASES,
    get cacheSize() { return cache.size; }
  };
}
