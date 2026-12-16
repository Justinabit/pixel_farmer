// Reads the one @theme palette with getComputedStyle so Canvas code uses the
// exact same colors as the CSS. No literal color values live in this file.

export const THEME_TOKENS = [
  '--color-soil-dark', '--color-soil', '--color-soil-wet', '--color-grass',
  '--color-grass-dark', '--color-leaf', '--color-sky-day', '--color-sky-dusk',
  '--color-sky-night', '--color-cream', '--color-wood', '--color-wood-dark',
  '--color-gold', '--color-red', '--color-ink', '--color-white',
  '--color-sprout', '--color-teal', '--color-orange', '--color-berry',
  '--color-hay', '--color-stone', '--color-frost', '--color-water',
  '--color-water-dark', '--color-sand', '--color-outline', '--color-grass-1',
  '--color-grass-2', '--color-grass-3', '--color-grass-4', '--color-grass-5',
  '--color-foliage-1', '--color-foliage-2', '--color-foliage-3', '--color-foliage-4',
  '--color-foliage-5', '--color-wood-1', '--color-wood-2', '--color-wood-3',
  '--color-wood-4', '--color-wood-5', '--color-stone-1', '--color-stone-2',
  '--color-stone-3', '--color-stone-4', '--color-stone-5', '--color-soil-1',
  '--color-soil-2', '--color-soil-3', '--color-soil-4', '--color-soil-5',
  '--color-soil-wet-1', '--color-soil-wet-2', '--color-soil-wet-3', '--color-soil-wet-4',
  '--color-soil-wet-5', '--color-water-1', '--color-water-2', '--color-water-3',
  '--color-water-4', '--color-water-5', '--color-roof-1', '--color-roof-2',
  '--color-roof-3', '--color-roof-4', '--color-roof-5', '--color-spring-grass',
  '--color-spring-shade', '--color-spring-leaf', '--color-spring-bloom', '--color-spring-accent',
  '--color-summer-grass', '--color-summer-shade', '--color-summer-leaf', '--color-summer-bloom',
  '--color-summer-accent', '--color-autumn-grass', '--color-autumn-shade', '--color-autumn-leaf',
  '--color-autumn-bloom', '--color-autumn-accent', '--color-winter-grass', '--color-winter-shade',
  '--color-winter-leaf', '--color-winter-bloom', '--color-winter-accent', '--color-parchment',
  '--color-parchment-shade', '--color-parchment-edge', '--color-overlay', '--color-shade',
  '--color-highlight'
];

export function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const out = {};
  // The plain-browser :root mirror is the authoritative, build-free source.
  // Reading its CSSOM also picks up any future token without a JS edit.
  try {
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules || []) {
        if (rule.selectorText === ':root') {
          for (const name of rule.style) {
            if (name.startsWith('--color-')) out[name] = rule.style.getPropertyValue(name).trim();
          }
        }
      }
    }
  } catch { /* older browsers fall back to the explicit list below */ }
  for (const token of THEME_TOKENS) {
    if (!out[token]) out[token] = cs.getPropertyValue(token).trim();
  }
  return out;
}

const RGB_CACHE = new Map();
const ALPHA_CACHE = new Map();

/** Parse #rgb / #rrggbb / #rrggbbaa (memoized). */
export function hexToRgb(hex) {
  const key = String(hex || '').trim();
  const hit = RGB_CACHE.get(key);
  if (hit) return hit;
  let h = key.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  const rgb = /^[0-9a-fA-F]{6}$/.test(h)
    ? { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }
    : { r: 0, g: 0, b: 0 };
  if (RGB_CACHE.size >= 256) RGB_CACHE.clear();
  RGB_CACHE.set(key, rgb);
  return rgb;
}

/**
 * Minimal, documented deviation from "only @theme colors": day/night tinting
 * needs a variable-opacity version of a palette color. This is the SAME color
 * with an alpha channel, never a new hue.
 */
export function alphaOf(themeColor, a) {
  const q = Math.round(clamp01(a) * 1000) / 1000;
  const key = `${themeColor}|${q}`;
  const hit = ALPHA_CACHE.get(key);
  if (hit) return hit;
  const { r, g, b } = hexToRgb(themeColor);
  const out = `rgba(${r},${g},${b},${q})`;
  if (ALPHA_CACHE.size >= 1024) ALPHA_CACHE.clear();
  ALPHA_CACHE.set(key, out);
  return out;
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Linear blend of two palette colors, returned as an rgb() string. */
export function mixColors(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const k = clamp01(t);
  return `rgb(${Math.round(x.r + (y.r - x.r) * k)},${Math.round(x.g + (y.g - x.g) * k)},${Math.round(x.b + (y.b - x.b) * k)})`;
}
