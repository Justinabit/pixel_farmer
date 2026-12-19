// Original 16x32 art for the hired farmhand (Phase 16). Same procedural
// authoring rules as the village NPCs: generated from palette tokens, no
// imported/reference art, image-free by default.
import { createSpriteCache } from './surface.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { frameRect } from './sheets.js';

export const HELPER_LAYOUT = Object.freeze({ width: 64, height: 128, frameW: 16, frameH: 32, cols: 4, rows: 4 });

export function helperFrame(helper, reduced = false) {
  const seconds = Number.isFinite(helper.walk) ? Math.max(0, helper.walk) : 0;
  const col = reduced || !helper.moving ? 0 : Math.floor(seconds * 8) % 4;
  return frameRect(helper.dir, col, HELPER_LAYOUT);
}

export function createHelperArt(data, theme, C) {
  const cache = createSpriteCache(128), ink = C(OUTLINE_TOKEN);
  const R = (m, i) => ramp(C, m, i);
  const profile = data.helper?.palette || { hair: '--color-wood-dark', shirt: '--color-water-4', hat: '--color-hay' };
  function sprite(dir = 'down', column = 0, idle = 0, reduced = false) {
    const f = reduced ? 0 : Math.max(0, Math.min(3, Math.floor(column)));
    const breath = !reduced && idle ? -1 : 0;
    return cache.get(`helper|${dir}|${f}|${breath}`, 16, 32, px => {
      const side = dir === 'left' || dir === 'right', back = dir === 'up', left = dir === 'left';
      const bounce = [0, -1, 0, -1][f] + breath, top = 4 + bounce;
      const skin = C('--color-cream'), skinShadow = R('wood', 3), white = C('--color-white');
      const hair = C(profile.hair), shirt = C(profile.shirt), hat = C(profile.hat);
      const denim = R('water', 0), denimLight = R('water', 2);
      // Opposing leg/boot poses; the grounded boot finishes on baseline y=30.
      const liftL = [0, 2, 1, 0][f], liftR = [0, 0, 0, 2][f];
      const spread = [0, 1, 0, -1][f];
      const leg = (x, lift, light) => {
        px(x, 25 - lift, 3, 5, ink); px(x + 1, 25 - lift, 1, 4, R('wood', 2));
        px(x - 1, 29 - lift, 4, 2, ink); px(x, 29 - lift, 2, 1, R('wood', light ? 3 : 1));
      };
      leg((side ? 6 : 4) + spread, liftL, true); leg((side ? 8 : 9) - spread, liftR, false);
      // Arms swing behind the work shirt; the far sleeve stays shaded.
      const arm = [0, 1, 0, -1][f], bodyY = top + 11, bodyH = 26 - bodyY;
      const sleeve = (x, offset, light) => {
        px(x, bodyY + offset + 1, 3, 7, ink); px(x + 1, bodyY + offset + 1, 1, 4, light ? shirt : denim);
        px(x + 1, bodyY + offset + 5, 1, 2, skin);
      };
      sleeve(side ? 4 : 2, arm, true); sleeve(side ? 10 : 11, -arm, false);
      // Torso: shirt with denim overalls bib and straps.
      px(side ? 5 : 3, bodyY, side ? 7 : 10, bodyH, ink);
      px(side ? 6 : 4, bodyY + 1, side ? 5 : 8, bodyH - 2, shirt);
      px(side ? 6 : 4, bodyY + 1, 2, bodyH - 3, denimLight);
      px(side ? 10 : 11, bodyY + 2, 1, bodyH - 3, denim);
      if (!back) {
        // Front bib with a chest pocket; straps read over the shoulders.
        const bx = side ? 6 : 5, bw = side ? 4 : 6;
        px(bx, bodyY + 4, bw, Math.max(3, bodyH - 8), denim);
        px(bx + 1, bodyY + 5, Math.max(1, bw - 2), 2, denimLight);
        if (!side) { px(side ? 5 : 4, bodyY + 1, 1, 4, denim); px(side ? 9 : 10, bodyY + 1, 1, 4, denim); }
      } else {
        px(4, bodyY + 2, 8, Math.max(3, bodyH - 5), denim);
        px(5, bodyY + 4, 2, 3, denimLight);
      }
      // Head: lit left cheek, dark hair mass, single visible eye in profile.
      const hx = side ? (left ? 4 : 5) : 4;
      px(hx, top + 4, 8, 8, ink); px(hx + 1, top + 4, 6, 7, hair);
      if (!back) {
        px(hx + (left ? 0 : 1), top + 6, side ? 6 : 6, 5, skin);
        px(hx + (left ? 4 : 6), top + 8, 1, 3, skinShadow);
        if (side) {
          const eye = left ? hx + 1 : hx + 5, nose = left ? hx - 1 : hx + 7;
          px(eye, top + 7, 1, 1, ink); px(nose, top + 8, 1, 2, skin);
          px(left ? hx + 5 : hx, top + 5, 2, 5, hair);
        } else {
          px(hx + 2, top + 7, 1, 1, ink); px(hx + 5, top + 7, 1, 1, ink);
          px(hx + 3, top + 10, 2, 1, R('roof', 1));
        }
      } else {
        px(hx + 1, top + 6, 2, 4, hair); px(hx + 5, top + 6, 1, 4, hair);
      }
      // Wide-brim straw work hat with a denim band — the farmhand's mark.
      px(3, top, 10, 5, ink);
      px(4, top, 8, 4, hat);
      px(5, top + 3, 6, 1, denim);
      px(4, top + 4, 8, 1, R('wood', 3));
      px(1, top + 4, 14, 2, ink);
      px(2, top + 4, 12, 1, hat);
      px(3, top + 5, 10, 1, R('wood', 3));
      px(4, top - 1, 3, 1, ink); px(9, top - 1, 3, 1, ink);
      px(5, top - 1, 2, 1, hat); px(9, top - 1, 1, 1, hat);
      if (!back && !side) px(hx + 1, top + 5, 2, 1, hair);
    });
  }
  return { sprite, cache };
}
