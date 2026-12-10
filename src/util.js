// Small DOM-free helpers shared by every module (safe to import in Node tests).

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/** FNV-1a style string hash -> uint32. */
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic pseudo-random in [0,1) from a string or number seed (mulberry32). */
export function seededRandom(seed) {
  let h = typeof seed === 'string' ? hashString(seed) : (seed >>> 0);
  h = (h + 0x6d2b79f5) >>> 0;
  let t = h;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const randRange = (seed, a, b) => a + seededRandom(seed) * (b - a);
export const randInt = (seed, a, b) => Math.floor(randRange(seed, a, b + 1));

export function deepClone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function formatMoney(v) {
  return `${Math.round(v)}g`;
}

export function formatClock(minutes) {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function uid() {
  return Math.random().toString(36).slice(2, 10);
}

/** Escape untrusted text before inserting into innerHTML. */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
