// Material ramps and season identities. This module names tokens only: every
// actual color value lives in styles/theme.css, mirrored in :root.
//
// Ramp index: 0 = colored outline / deepest shade, 1 = shadow, 2 = body,
// 3 = top-left lit face, 4 = warm highlight. All light comes from the top-left.

import { clamp } from '../util.js';

export const RAMPS = {
  grass: ['--color-grass-1', '--color-grass-2', '--color-grass-3', '--color-grass-4', '--color-grass-5'],
  foliage: ['--color-foliage-1', '--color-foliage-2', '--color-foliage-3', '--color-foliage-4', '--color-foliage-5'],
  wood: ['--color-wood-1', '--color-wood-2', '--color-wood-3', '--color-wood-4', '--color-wood-5'],
  stone: ['--color-stone-1', '--color-stone-2', '--color-stone-3', '--color-stone-4', '--color-stone-5'],
  soil: ['--color-soil-1', '--color-soil-2', '--color-soil-3', '--color-soil-4', '--color-soil-5'],
  soilWet: ['--color-soil-wet-1', '--color-soil-wet-2', '--color-soil-wet-3', '--color-soil-wet-4', '--color-soil-wet-5'],
  water: ['--color-water-1', '--color-water-2', '--color-water-3', '--color-water-4', '--color-water-5'],
  roof: ['--color-roof-1', '--color-roof-2', '--color-roof-3', '--color-roof-4', '--color-roof-5']
};

export const MATERIAL_TOKENS = Object.values(RAMPS).flat();

const SEASON_TOKENS = {
  Spring: {
    grass: '--color-spring-grass', shade: '--color-spring-shade',
    leaf: '--color-spring-leaf', bloom: '--color-spring-bloom',
    accent: '--color-spring-accent', dormant: '--color-grass-2',
    detail: 'clover'
  },
  Summer: {
    grass: '--color-summer-grass', shade: '--color-summer-shade',
    leaf: '--color-summer-leaf', bloom: '--color-summer-bloom',
    accent: '--color-summer-accent', dormant: '--color-grass-2',
    detail: 'daisy'
  },
  Autumn: {
    grass: '--color-autumn-grass', shade: '--color-autumn-shade',
    leaf: '--color-autumn-leaf', bloom: '--color-autumn-bloom',
    accent: '--color-autumn-accent', dormant: '--color-wood-2',
    detail: 'leaves'
  },
  Winter: {
    grass: '--color-winter-grass', shade: '--color-winter-shade',
    leaf: '--color-winter-leaf', bloom: '--color-winter-bloom',
    accent: '--color-winter-accent', dormant: '--color-stone-4',
    detail: 'frost'
  }
};

export function rampToken(material, index) {
  const ramp = RAMPS[material] || RAMPS.grass;
  return ramp[clamp(Math.round(index), 0, ramp.length - 1)];
}

/** Resolve a material shade through the theme lookup used by a renderer. */
export function ramp(C, material, index) {
  return C(rampToken(material, index));
}

/** Resolve one season into a compact set of already-themed colors. */
export function seasonPalette(name, C) {
  const tokens = SEASON_TOKENS[name] || SEASON_TOKENS.Spring;
  return {
    name: name in SEASON_TOKENS ? name : 'Spring',
    grass: C(tokens.grass),
    shade: C(tokens.shade),
    leaf: C(tokens.leaf),
    bloom: C(tokens.bloom),
    accent: C(tokens.accent),
    dormant: C(tokens.dormant),
    detail: tokens.detail,
    tokens
  };
}

export const OUTLINE_TOKEN = '--color-outline';
export const INK_TOKEN = '--color-ink';
export const SHADOW_ALPHA = 0.18;

/** Soft, slightly warm ground shadow made only from the palette ink token. */
export function groundShadow(C, alpha = SHADOW_ALPHA) {
  return { token: INK_TOKEN, alpha };
}
