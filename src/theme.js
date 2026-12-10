// Reads the one @theme palette with getComputedStyle so Canvas code uses the
// exact same colors as the CSS. No literal color values live in this file.

export const THEME_TOKENS = [
  '--color-soil-dark', '--color-soil', '--color-soil-wet',
  '--color-grass', '--color-grass-dark', '--color-leaf',
  '--color-sky-day', '--color-sky-dusk', '--color-sky-night',
  '--color-cream', '--color-wood', '--color-wood-dark',
  '--color-gold', '--color-red', '--color-ink', '--color-white',
  '--color-sprout', '--color-teal', '--color-orange', '--color-berry',
  '--color-hay', '--color-stone', '--color-frost',
  '--color-water', '--color-water-dark', '--color-sand',
  '--color-overlay', '--color-shade', '--color-highlight'
];

export function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  for (const token of THEME_TOKENS) out[token] = cs.getPropertyValue(token).trim();
  return out;
}

/** Parse #rgb / #rrggbb / #rrggbbaa. */
export function hexToRgb(hex) {
  let h = String(hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16)
  };
}

/**
 * Minimal, documented deviation from "only @theme colors": day/night tinting
 * needs a variable-opacity version of a palette color. This is the SAME color
 * with an alpha channel, never a new hue.
 */
export function alphaOf(themeColor, a) {
  const { r, g, b } = hexToRgb(themeColor);
  return `rgba(${r},${g},${b},${clamp01(a)})`;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Linear blend of two palette colors, returned as an rgb() string. */
export function mixColors(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const k = clamp01(t);
  return `rgb(${Math.round(x.r + (y.r - x.r) * k)},${Math.round(x.g + (y.g - x.g) * k)},${Math.round(x.b + (y.b - x.b) * k)})`;
}
