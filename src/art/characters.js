// Pre-rendered 4-direction character sprites, 4-frame walks, idle poses,
// held tools and per-tool swing poses. The player silhouette follows the
// supplied red-cap, white-and-blue shirt, brown-overall pixel reference.
// All details come from palette tokens.

import { WALK_POSES } from './farmer-motion.js';
import { clamp } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache, softShadow } from './surface.js';

const DIRS = ['down', 'left', 'right', 'up'];

// Tool-specific swing paths, in art pixels relative to the player's hands.
const SWINGS = {
  axe: [[-7, -8], [-3, -11], [4, -6], [9, 1]],
  pickaxe: [[-5, -10], [0, -12], [6, -7], [9, 0]],
  hoe: [[-8, -1], [-4, 3], [4, 6], [9, 2]],
  wateringCan: [[-6, -3], [-3, 0], [2, 3], [7, 4]],
  scythe: [[9, -7], [3, -5], [-5, 0], [-9, 5]],
  shovel: [[-5, -6], [-2, -2], [3, 6], [7, 0]],
  seed: [[-5, -5], [0, -7], [5, -3], [8, 1]],
  fertilizer: [[-5, -3], [0, -1], [5, 2], [8, 5]]
};

// Where an idle tool sits relative to the hand, per facing. Used when the
// player is drawn from the farmer sheet (the tools stay procedural). The tool
// is pushed outwards so it reads beside the body instead of over it.
const HOLDS = {
  down: { x: 3, y: 5 },
  left: { x: -5, y: 4 },
  right: { x: 5, y: 4 },
  up: { x: 3, y: 3 }
};

export function createCharacterArt(data, theme, C) {
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(256);

  function paletteOf(profile) {
    const p = profile.palette || {};
    const shirt = C(p.shirt || '--color-sky-day');
    const hat = C(p.hat || '--color-red');
    return {
      shirt,
      shirtLight: C(p.shirtLight || '--color-white'),
      shirtShadow: alphaOf(shirt, 0.72),
      overalls: C(p.overalls || '--color-wood-2'),
      overallsLight: C(p.overallsLight || '--color-wood-4'),
      overallsDark: C(p.overallsDark || '--color-wood-1'),
      hair: C(p.hair || '--color-water-1'),
      hairLight: C(p.hairLight || '--color-water-2'),
      hat,
      hatShadow: alphaOf(hat, 0.72),
      hatLight: alphaOf(C('--color-white'), 0.38),
      skin: C(p.skin || '--color-cream'),
      dark: ink
    };
  }

  function drawHeldTool(px, tool, x, y, dir) {
    if (!tool) return;
    const handle = R('wood', 1);
    const lit = R('wood', 4);
    const metal = R('stone', 3);
    const bright = R('stone', 5);
    const hx = dir === 'left' ? x - 2 : dir === 'right' ? x + 2 : x;
    if (tool === 'axe') {
      px(hx, y - 4, 1, 7, handle); px(hx, y - 4, 1, 5, lit);
      px(hx - 2, y - 5, 5, 3, ink); px(hx - 1, y - 4, 3, 2, metal); px(hx - 1, y - 4, 1, 1, bright);
    } else if (tool === 'pickaxe') {
      px(hx, y - 4, 1, 7, handle); px(hx, y - 4, 1, 5, lit);
      px(hx - 3, y - 5, 7, 2, ink); px(hx - 2, y - 4, 5, 1, metal);
      px(hx + 3, y - 3, 1, 2, metal);
    } else if (tool === 'hoe') {
      px(hx, y - 5, 1, 8, handle); px(hx, y - 5, 1, 6, lit);
      px(hx - 2, y + 2, 5, 2, ink); px(hx - 1, y + 2, 3, 1, metal);
    } else if (tool === 'wateringCan') {
      px(hx - 2, y, 5, 4, ink); px(hx - 1, y + 1, 3, 2, C('--color-sky-day'));
      px(hx - 3, y - 1, 2, 2, metal); px(hx + 3, y, 2, 2, handle);
      px(hx - 1, y + 1, 1, 1, R('water', 5));
    } else if (tool === 'scythe') {
      px(hx, y - 5, 1, 9, handle); px(hx, y - 5, 1, 7, lit);
      px(hx + 1, y - 5, 6, 1, metal); px(hx + 5, y - 4, 2, 2, bright);
    } else if (tool === 'shovel') {
      px(hx, y - 5, 1, 8, handle); px(hx, y - 5, 1, 6, lit);
      px(hx - 1, y - 6, 3, 1, ink); px(hx - 2, y + 2, 5, 4, ink);
      px(hx - 1, y + 3, 3, 2, metal); px(hx - 1, y + 3, 1, 1, bright);
    } else if (tool === 'seed') {
      px(hx - 2, y - 1, 5, 5, ink); px(hx - 1, y, 3, 3, C('--color-hay'));
      px(hx, y - 2, 2, 2, R('foliage', 2));
      px(hx - 1, y, 1, 1, C('--color-white'));
    } else if (tool === 'fertilizer') {
      px(hx - 2, y - 1, 5, 5, ink); px(hx - 1, y, 3, 3, R('soil', 3));
      px(hx, y - 2, 2, 1, C('--color-gold'));
      px(hx - 1, y + 4, 1, 1, C('--color-hay'));
    }
  }

  function drawLegs(px, x, y, frame, moving, col) {
    const f = moving ? frame % 4 : 0;
    const left = [-2, 0, 2, 1][f];
    const right = [2, 0, -2, -1][f];
    // Brown bib-overall trousers and sturdy dark work boots.
    px(x + 2 + left, y + 14, 4, 5, ink);
    px(x + 8 + right, y + 14, 4, 5, ink);
    px(x + 3 + left, y + 14, 2, 4, col.overalls);
    px(x + 9 + right, y + 14, 2, 4, col.overallsLight);
    px(x + 2 + left, y + 18, 5, 2, R('wood', 0));
    px(x + 8 + right, y + 18, 5, 2, R('wood', 0));
  }

  function drawBody(px, x, y, dir, frame, moving, col, profile) {
    const swingArm = moving ? [1, 0, -1, -1][frame % 4] : 0;
    px(x + 3, y + 7, 12, 9, ink);
    // Light work shirt, with a cool shadow under the collar and sleeves.
    px(x + 4, y + 8, 10, 7, col.shirtShadow);
    px(x + 4, y + 8, 10, 5, col.shirt);
    px(x + 5, y + 8, 8, 2, col.shirtLight);
    // Leave a bright shirt panel below the face; the overalls bib starts on
    // the next row, echoing the white-and-blue front in the reference sheet.
    px(x + 7, y + 10, 4, 1, col.shirtLight);
    px(x + 5, y + 8, 2, 1, alphaOf(C('--color-white'), 0.55));
    // Overall straps and bib read over the shirt from the front and back.
    px(x + 5, y + 8, 2, 7, col.overallsDark);
    px(x + 11, y + 8, 2, 7, col.overallsDark);
    px(x + 6, y + 11, 6, 5, col.overallsDark);
    px(x + 7, y + 11, 4, 4, col.overalls);
    px(x + 7, y + 11, 4, 1, col.overallsLight);
    px(x + 6, y + 11, 1, 1, C('--color-gold'));
    px(x + 11, y + 11, 1, 1, C('--color-gold'));
    px(x + 12, y + 14, 2, 2, alphaOf(ink, 0.3));
    // Sleeves and hands follow the four-frame walk cycle.
    px(x + 1, y + 8 + swingArm, 3, 6, ink);
    px(x + 14, y + 8 - swingArm, 3, 6, ink);
    px(x + 2, y + 9 + swingArm, 1, 4, col.shirt);
    px(x + 15, y + 9 - swingArm, 1, 4, col.shirt);
    px(x + 1, y + 13 + swingArm, 3, 2, col.skin);
    px(x + 14, y + 13 - swingArm, 3, 2, col.skin);

    if (profile.id === 'mara') {
      // Baker's apron and a small bread roll in the left hand.
      px(x + 6, y + 9, 6, 6, C('--color-white'));
      px(x + 6, y + 9, 6, 1, R('wood', 3));
      px(x + 1, y + 12 + swingArm, 3, 2, C('--color-hay'));
    } else if (profile.id === 'fen') {
      // Gardener's cross-body satchel and a pale scarf.
      px(x + 4, y + 7, 10, 2, C('--color-white'));
      px(x + 12, y + 10, 4, 5, R('wood', 0));
      px(x + 13, y + 11, 2, 3, R('wood', 3));
      px(x + 9, y + 8, 1, 7, R('wood', 1));
    } else if (profile.id === 'pip') {
      // Smaller kid with a red shoulder bag.
      px(x + 11, y + 10, 4, 4, R('roof', 2));
      px(x + 12, y + 10, 2, 1, C('--color-white'));
      px(x + 6, y + 8, 1, 6, R('wood', 1));
    } else if (profile.isPlayer) {
      // Player's blue neckerchief and pale shirt panel.
      px(x + 5, y + 9, 1, 5, R('water', 2));
      px(x + 6, y + 13, 6, 1, col.overallsLight);
    }
  }

  function drawHead(px, x, y, dir, idleFrame, col, profile, reduced) {
    px(x + 4, y + 2, 10, 8, ink);
    px(x + 5, y + 3, 8, 6, col.skin);
    // Dark hair peeks out beneath the cap, especially in the back view.
    if (dir === 'up') {
      px(x + 4, y + 2, 10, 7, col.hair);
      px(x + 5, y + 3, 7, 2, col.hairLight);
    } else {
      px(x + 4, y + 2, 10, 3, col.hair);
      px(x + 4, y + 4, 2, 4, col.hair);
      px(x + 12, y + 4, 2, 4, col.hair);
      px(x + 5, y + 3, 3, 1, alphaOf(col.hairLight, 0.35));
    }

    // The reference cap silhouette: a red rounded crown, dark underside and
    // a clear side/front bill, all outlined in the game's colored ink.
    if (dir === 'up') {
      px(x + 4, y + 1, 10, 6, ink);
      px(x + 5, y, 8, 5, col.hat);
      px(x + 6, y, 5, 1, col.hatLight);
      px(x + 5, y + 4, 8, 2, col.hatShadow);
    } else if (dir === 'left' || dir === 'right') {
      px(x + 4, y, 10, 5, ink);
      px(x + 5, y, 8, 4, col.hat);
      px(x + 6, y, 5, 1, col.hatLight);
      const billX = dir === 'left' ? x + 1 : x + 11;
      px(billX, y + 3, 6, 3, ink);
      px(dir === 'left' ? billX + 1 : billX, y + 3, 5, 1, col.hatShadow);
    } else {
      px(x + 4, y, 10, 5, ink);
      px(x + 5, y, 8, 4, col.hat);
      px(x + 6, y, 5, 1, col.hatLight);
      px(x + 2, y + 3, 14, 3, ink);
      px(x + 3, y + 3, 12, 1, col.hatShadow);
    }

    // Faces: bright eyes, side profile noses and a tiny farmer moustache.
    if (dir === 'down') {
      const blink = !reduced && idleFrame === 1;
      if (blink) {
        px(x + 6, y + 6, 2, 1, ink); px(x + 10, y + 6, 2, 1, ink);
      } else {
        px(x + 6, y + 6, 1, 1, ink); px(x + 11, y + 6, 1, 1, ink);
        px(x + 6, y + 6, 1, 1, alphaOf(C('--color-white'), 0.4));
      }
      px(x + 7, y + 8, 6, 1, col.hair);
      px(x + 8, y + 9, 4, 1, col.skin);
      if (profile.id === 'fen') {
        px(x + 6, y + 8, 6, 3, C('--color-white'));
        px(x + 7, y + 9, 4, 1, R('stone', 2));
        px(x + 5, y + 5, 3, 1, R('stone', 1)); px(x + 10, y + 5, 3, 1, R('stone', 1));
      }
      if (profile.id === 'pip') px(x + 6, y + 8, 1, 1, R('roof', 2));
    } else if (dir === 'left' || dir === 'right') {
      const eyeX = dir === 'left' ? x + 5 : x + 12;
      const noseX = dir === 'left' ? x + 3 : x + 14;
      px(eyeX, y + 6, profile.isPlayer && !reduced && idleFrame === 1 ? 2 : 1, 1, ink);
      px(noseX, y + 7, 1, 2, ink);
      px(dir === 'left' ? noseX + 1 : noseX - 1, y + 7, 1, 1, col.skin);
      px(dir === 'left' ? x + 4 : x + 11, y + 8, 3, 1, col.hair);
    }
  }

  function sprite(profile, dirName = 'down', frame = 0, idleFrame = 0, heldTool = null, reduced = false) {
    const dir = DIRS.includes(dirName) ? dirName : 'down';
    const moving = !!profile.moving && !reduced;
    const f = clamp(Math.floor(frame), 0, 3);
    const idle = reduced ? 0 : idleFrame % 2;
    const key = `char|${profile.id || 'player'}|${dir}|${moving ? 1 : 0}|${f}|${idle}|${heldTool || ''}|${reduced ? 1 : 0}|${profile.blink ? 1 : 0}`;
    return cache.get(key, 20, 22, (px, outline, ctx) => {
      const col = paletteOf(profile);
      const y = profile.isPlayer
        ? (moving ? WALK_POSES[f].bounce : idle ? -1 : 0)
        : (idle && !moving ? 1 : 0);
      softShadow(px, 3, 19, 14, alphaOf(ink, 0.18));
      drawLegs(px, 1, profile.isPlayer ? 0 : y, f, moving, col);
      drawBody(px, 1, y, dir, f, moving, col, profile);
      drawHead(px, 1, y, dir, profile.isPlayer ? (profile.blink ? 1 : 0) : idle, col, profile, reduced);
      // The held tool sits in the forward hand; up-facing characters keep it
      // slightly behind the shoulder so the silhouette stays readable.
      const tx = dir === 'left' ? 2 : dir === 'right' ? 14 : 13;
      const ty = dir === 'up' ? y + 8 : y + 9;
      drawHeldTool(px, heldTool, tx, ty, dir);
    });
  }

  function toolSprite(tool, frame = 0) {
    const name = SWINGS[tool] ? tool : 'hoe';
    const f = clamp(Math.floor(frame), 0, 3);
    return cache.get(`tool-swing|${name}|${f}`, 14, 14, (px) => {
      const handle = R('wood', 1);
      const lit = R('wood', 4);
      const metal = R('stone', 3);
      const bright = R('stone', 5);
      const tilt = [0, 1, 2, 1][f];
      if (name === 'axe' || name === 'pickaxe') {
        px(6, 3 + tilt, 2, 9, handle); px(6, 3 + tilt, 1, 7, lit);
        if (name === 'axe') {
          px(3 - tilt, 2, 7, 4, ink); px(4 - tilt, 3, 5, 2, metal);
          px(4 - tilt, 3, 2, 1, bright);
        } else {
          px(2 - tilt, 2, 10, 2, ink); px(3 - tilt, 2, 8, 1, metal);
          px(11 - tilt, 3, 2, 2, metal);
        }
      } else if (name === 'hoe') {
        px(6, 2 + tilt, 2, 10, handle); px(6, 2 + tilt, 1, 8, lit);
        px(3 + tilt, 11, 7, 2, ink); px(4 + tilt, 11, 5, 1, metal);
      } else if (name === 'wateringCan') {
        px(3, 5, 7, 6, ink); px(4, 6, 5, 4, C('--color-sky-day'));
        px(4, 6, 2, 1, R('water', 5));
        px(1, 4, 3, 2, metal); px(9, 6, 4, 2, handle);
        px(2 + f, 11, 1, 2, R('water', 4)); px(4 + f, 12, 1, 1, R('water', 5));
      } else if (name === 'scythe') {
        px(5, 2 + tilt, 2, 10, handle); px(5, 2 + tilt, 1, 8, lit);
        px(7, 2, 6 - f, 1, metal); px(11 - f, 3, 2, 2, bright);
      } else if (name === 'shovel') {
        px(6, 2 + tilt, 2, 9, handle); px(6, 2 + tilt, 1, 7, lit);
        px(4, 1 + tilt, 6, 1, ink); px(4, 9, 6, 5, ink); px(5, 10, 4, 3, metal);
        px(5, 10, 1, 2, bright);
      } else if (name === 'seed') {
        px(4, 4, 6, 7, ink); px(5, 5, 4, 5, C('--color-hay'));
        px(5, 3, 4, 2, R('foliage', 2));
        px(2 + f, 11, 1, 1, C('--color-gold')); px(10 - f, 12, 1, 1, R('foliage', 3));
      } else {
        px(4, 4, 6, 7, ink); px(5, 5, 4, 5, R('soil', 3));
        px(5, 3, 4, 2, C('--color-hay'));
        px(2 + f, 11, 1, 1, C('--color-gold')); px(10 - f, 12, 1, 1, C('--color-hay'));
      }
    });
  }

  function swingOffset(tool, frame = 0, dir = 'down') {
    const name = SWINGS[tool] ? tool : 'hoe';
    const f = clamp(Math.floor(frame), 0, 3);
    const [x, y] = SWINGS[name][f];
    const dx = dir === 'left' ? -3 : dir === 'right' ? 3 : 0;
    const dy = dir === 'up' ? -2 : dir === 'left' || dir === 'right' ? 0 : 1;
    return { x: x + dx, y: y + dy };
  }

  // Neutral "carrying" offset for the sheet-drawn farmer's hand.
  function holdOffset(tool, dir = 'down') {
    if (!SWINGS[tool]) return { x: 0, y: 0 };
    const hold = HOLDS[dir] || HOLDS.down;
    return { x: hold.x, y: hold.y };
  }

  return { sprite, toolSprite, swingOffset, holdOffset, cache };
}
