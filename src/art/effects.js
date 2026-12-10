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
    const name = ['chip', 'spark', 'leaf', 'water', 'harvest', 'till'].includes(kind) ? kind : 'leaf';
    const f = clamp(Math.floor(frame), 0, 1);
    return cache.get(`fx|${name}|${f}`, 8, 8, (px) => {
      if (name === 'chip') {
        const x = f ? 2 : 1;
        px(x, 2, 4, 2, R('wood', 0)); px(x + 1, 2, 2, 1, R('wood', 4));
        px(5 - x, 5, 3, 2, R('wood', 0)); px(6 - x, 5, 1, 1, R('wood', 3));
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

  return { particle, cache };
}
