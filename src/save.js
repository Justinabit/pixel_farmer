// =============================================================================
// Local "account" system + per-account save slots, all in localStorage.
//
// SECURITY NOTE / TODO: SHA-256 with a per-user salt is NOT production-grade
// authentication. It is a one-way hash so plaintext passwords are never stored,
// but a client-only app cannot verify identity securely. A real backend with
// server-side password hashing (Argon2id/bcrypt), rate limiting and sessions
// is required for true accounts. Anyone with access to this browser can edit
// localStorage directly. TODO: replace with a real backend.
// =============================================================================

import { defaultZoom, isValidZoom } from './art/view.js';

const PREFIX = 'pixelfarmer.v1';
const K = {
  accounts: `${PREFIX}.accounts`,
  last: `${PREFIX}.lastUser`,
  settings: `${PREFIX}.settings`
};

export const SLOT_COUNT = 3;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch (err) { console.warn('[PixelFarmer] localStorage write failed', err); return false; }
}

export function getAccounts() { return read(K.accounts, {}); }
export function saveAccounts(accounts) { return write(K.accounts, accounts); }
export function getLastUser() {
  try { return localStorage.getItem(K.last) || ''; } catch { return ''; }
}
export function setLastUser(username) {
  try { localStorage.setItem(K.last, username); } catch { /* ignore */ }
}
export function clearLastUser() {
  try { localStorage.removeItem(K.last); } catch { /* ignore */ }
}

/** SHA-256(salt + ':' + password) as a hex string. */
export async function hashPassword(password, salt) {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto is unavailable. Open the game over http://localhost or https:// (see README).');
  }
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newSalt() {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- save slots -------------------------------------------------------------
export function slotKey(username, slot) {
  return `${PREFIX}.save.${encodeURIComponent(username)}.${slot}`;
}

export function readSlot(username, slot) {
  try {
    const raw = localStorage.getItem(slotKey(username, slot));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function writeSlot(username, slot, state) {
  return write(slotKey(username, slot), state);
}

export function deleteSlot(username, slot) {
  try { localStorage.removeItem(slotKey(username, slot)); return true; }
  catch { return false; }
}

export function getSlots(username) {
  const out = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const s = readSlot(username, i);
    out.push({
      slot: i,
      empty: !s,
      summary: s ? {
        day: s.time?.day ?? 1,
        season: s.time?.season ?? 0,
        level: s.level ?? 1,
        cash: s.cash ?? 0,
        rebirth: s.rebirth?.count ?? 0,
        updatedAt: s.updatedAt || 0
      } : null
    });
  }
  return out;
}

export function mostRecentSlot(username) {
  const filled = getSlots(username).filter((s) => !s.empty);
  if (!filled.length) return -1;
  filled.sort((a, b) => b.summary.updatedAt - a.summary.updatedAt);
  return filled[0].slot;
}

// ---- global (per-browser) settings -----------------------------------------
// Zoom is stored with the other settings. It is not part of DEFAULT_SETTINGS
// because its default depends on the viewport (3x desktop, 2x below 640px);
// settings saved before Zoom existed are repaired by normalizeSettings().
export const TEXT_SIZES = Object.freeze(['normal', 'large', 'xlarge']);
export const TEXT_SIZE_SCALE = Object.freeze({ normal: 1, large: 1.125, xlarge: 1.25 });
export function isValidTextSize(v) { return TEXT_SIZES.includes(v); }

export const TOUCH_MODES = Object.freeze(['dpad', 'joystick']);
export function isValidTouchMode(v) { return TOUCH_MODES.includes(v); }

export const MINIMAP_MODES = Object.freeze(['auto', 'on', 'off']);
export function isValidMinimapMode(v) { return MINIMAP_MODES.includes(v); }

/** Minimap is hidden by default on small phone-sized screens (< 768px wide or < 520px tall). */
export function resolveMinimapVisible(mode, width = viewportWidth(), height = viewportHeight()) {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return width >= 768 && height >= 520;
}

const DEFAULT_SETTINGS = {
  volume: 0.5,
  muted: false,
  ambient: true,
  reducedMotion: false,
  textSize: 'normal',
  touchMode: 'dpad',
  leftHanded: false,
  minimap: 'auto'
};

function viewportWidth() {
  return typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 0;
}
function viewportHeight() {
  return typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 0;
}

/** Complete settings object; missing/unknown fields fall back to safe defaults. */
export function normalizeSettings(raw, width = viewportWidth()) {
  const out = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  out.zoom = isValidZoom(out.zoom) ? Number(out.zoom) : defaultZoom(width);
  out.textSize = isValidTextSize(out.textSize) ? out.textSize : 'normal';
  out.touchMode = isValidTouchMode(out.touchMode) ? out.touchMode : 'dpad';
  out.leftHanded = Boolean(out.leftHanded);
  out.minimap = isValidMinimapMode(out.minimap) ? out.minimap : 'auto';
  return out;
}

export function loadSettings() {
  return normalizeSettings(read(K.settings, {}));
}
export function saveSettings(settings) {
  write(K.settings, settings);
  return settings;
}
