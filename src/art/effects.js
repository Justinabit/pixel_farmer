// Small cached particle sprites for tool feedback. Each kind has a distinct
// silhouette; frames are deterministic and reduced motion pins frame zero.

import { clamp } from '../util.js';
import { alphaOf } from '../theme.js';
import { ramp, OUTLINE_TOKEN } from './palette.js';
import { createSpriteCache } from './surface.js';

export function createEffectArt(theme, C) {
  const R = (material, index) => ramp(C, material, index);
  const ink = C(OUTLINE_TOKEN);
  const cache = createSpriteCache(48);

  function particle(kind, frame = 0) {
    const name = ['chip', 'spark', 'leaf', 'water', 'harvest', 'till', 'rockChip', 'dust', 'clod'].includes(kind) ? kind : 'leaf';
    const f = clamp(Math.floor(frame), 0, 1);
    return cache.get(`fx|${name}|${f}`, 8, 8, (px) => {
      if (name === 'chip') {
        const x = f ? 2 : 1;
        px(x, 2, 4, 2, R('wood', 0)); px(x + 1, 2, 2, 1, R('wood', 4));
        px(5 - x, 5, 3, 2, R('wood', 0)); px(6 - x, 5, 1, 1, R('wood', 3));
      } else if (name === 'rockChip') {
        px(2 - f, 2, 4, 4, ink); px(1 - f, 3, 6, 2, ink);
        px(2 - f, 2, 3, 3, R('stone', 2)); px(2 - f, 2, 2, 1, R('stone', 5));
        px(4 - f, 4, 2, 1, R('stone', 1));
      } else if (name === 'clod') {
        // A tumbling lump of soil, lit from the top-left.
        if (f) {
          px(1, 3, 6, 3, ink); px(2, 2, 3, 5, ink);
          px(2, 3, 4, 3, R('soil', 2)); px(2, 3, 3, 2, R('soil', 3)); px(2, 3, 2, 1, R('soil', 4));
        } else {
          px(2, 2, 4, 5, ink); px(1, 3, 6, 3, ink);
          px(2, 3, 4, 3, R('soil', 2)); px(3, 2, 2, 2, R('soil', 3)); px(3, 2, 2, 1, R('soil', 4));
        }
      } else if (name === 'dust') {
        px(f ? 0 : 2, 5, f ? 7 : 4, 2, R('soil', 3));
        px(f ? 1 : 3, 3, f ? 5 : 2, 3, R('soil', 4));
        px(f ? 0 : 2, 4, 2, 1, C('--color-hay'));
        if (f) { px(7, 3, 1, 1, R('soil', 3)); px(0, 2, 1, 1, R('soil', 4)); }
      } else if (name === 'spark') {
        px(3, 0, 2, 8, ink); px(0, 3, 8, 2, ink);
        px(3, 1, 2, 6, R('stone', 5)); px(1, 3, 6, 2, R('stone', 4));
        px(3, 3, 2, 2, C('--color-white'));
        if (f) { px(1, 1, 1, 1, C('--color-gold')); px(6, 6, 1, 1, C('--color-gold')); }
      } else if (name === 'leaf') {
        px(1, 3 + f, 6, 3, R('foliage', 0));
        px(2, 3 + f, 4, 2, R('foliage', 3));
        px(2, 3 + f, 2, 1, R('foliage', 5));
        px(3, 5 + f, 2, 1, R('foliage', 1));
        px(6, 2 + f, 1, 2, R('wood', 1));
      } else if (name === 'water') {
        px(3, 0 + f, 2, 5, R('water', 2));
        px(3, 1 + f, 1, 3, R('water', 5));
        px(1, 5, 2, 1, alphaOf(R('water', 4), 0.85));
        px(5, 5, 2, 1, alphaOf(R('water', 4), 0.85));
        px(0, 6, 1, 1, R('water', 5)); px(7, 6, 1, 1, R('water', 5));
      } else if (name === 'harvest') {
        px(3, 0, 2, 8, C('--color-gold')); px(0, 3, 8, 2, C('--color-gold'));
        px(2, 2, 4, 4, ink); px(3, 3, 2, 2, C('--color-white'));
        px(1, 1, 1, 1, C('--color-white')); px(6, 6, 1, 1, C('--color-white'));
        if (f) { px(0, 0, 2, 2, C('--color-hay')); px(6, 0, 2, 2, C('--color-hay')); }
      } else {
        px(1, 4, 3, 3, R('soil', 0)); px(2, 4, 2, 1, R('soil', 4));
        px(5, 2 + f, 2, 3, R('soil', 0)); px(5, 2 + f, 1, 1, R('soil', 3));
      }
    });
  }

  // Original world-sized silhouettes. Phase 7 can replace these through the
  // same item IDs once the inventory icon atlas has been approved.
  function drop(itemId) {
    return cache.get(`drop|${itemId}`, 16, 16, (px) => {
      if (itemId === 'wood') {
        px(2, 5, 11, 7, ink); px(3, 5, 9, 6, R('wood', 2));
        px(4, 5, 8, 1, R('wood', 4)); px(4, 8, 7, 1, R('wood', 0));
        px(2, 6, 4, 5, R('wood', 4)); px(3, 7, 2, 3, R('wood', 1));
        px(4, 8, 1, 1, R('wood', 5)); px(9, 10, 3, 1, R('wood', 1));
      } else if (itemId === 'stone') {
        px(4, 3, 7, 2, ink); px(2, 5, 11, 7, ink); px(4, 12, 7, 1, ink);
        px(4, 4, 6, 3, R('stone', 4)); px(3, 7, 9, 4, R('stone', 2));
        px(4, 5, 3, 1, R('stone', 5)); px(8, 7, 4, 4, R('stone', 1));
      } else if (itemId === 'fiber') {
        px(4, 4, 2, 8, ink); px(7, 2, 2, 11, ink); px(10, 4, 2, 8, ink);
        px(4, 4, 1, 7, R('foliage', 4)); px(7, 3, 1, 9, R('foliage', 2));
        px(10, 5, 1, 6, R('foliage', 3)); px(3, 9, 10, 3, R('wood', 1));
        px(4, 10, 8, 1, C('--color-hay'));
      } else if (itemId === 'wildFlower') {
        px(7, 6, 2, 8, R('foliage', 0)); px(8, 8, 4, 2, R('foliage', 3));
        px(5, 3, 6, 6, ink); px(4, 4, 8, 4, ink);
        px(6, 3, 4, 2, C('--color-cream')); px(5, 5, 6, 2, C('--color-berry'));
        px(7, 5, 2, 2, C('--color-gold'));
      } else if (itemId === 'herb') {
        px(7, 3, 2, 11, R('wood', 0));
        for (const [x, y] of [[3, 4], [8, 2], [2, 8], [8, 7]]) {
          px(x, y, 5, 4, R('foliage', 0)); px(x + 1, y, 3, 2, C('--color-teal'));
          px(x + 1, y, 1, 1, R('foliage', 4));
        }
      } else if (itemId === 'berries') {
        px(4, 3, 8, 3, R('foliage', 0)); px(5, 3, 5, 1, R('foliage', 4));
        for (const [x, y] of [[3, 6], [8, 5], [6, 10]]) {
          px(x, y, 5, 4, ink); px(x + 1, y, 3, 3, C('--color-red'));
          px(x + 1, y, 1, 1, C('--color-cream'));
        }
      } else {
        px(4, 4, 8, 8, ink); px(5, 5, 6, 6, C('--color-hay'));
        px(6, 5, 2, 2, C('--color-cream'));
      }
    });
  }

  return { particle, drop, cache };
}
