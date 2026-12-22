// =============================================================================
// Local "account" system + per-account save slots, export/import, and storage
// health reporting, all in localStorage.
//
// SECURITY NOTE / TODO: SHA-256 with a per-user salt is NOT production-grade
// authentication. It is a one-way hash so plaintext passwords are never stored,
// but a client-only app cannot verify identity securely. A real backend with
// server-side password hashing (Argon2id/bcrypt), rate limiting and sessions
// is required for true accounts. Anyone with access to this browser can edit
// localStorage directly. TODO: replace with a real backend.
// =============================================================================

import { defaultZoom, isValidZoom } from './art/view.js';
import { SAVE_VERSION as CURRENT_SAVE_VERSION } from './migration.js';

const PREFIX = 'pixelfarmer.v1';
const K = {
  accounts: `${PREFIX}.accounts`,
  last: `${PREFIX}.lastUser`,
  settings: `${PREFIX}.settings`,
  reminderSeen: `${PREFIX}.localSaveReminderSeen`,
  probe: `${PREFIX}.__probe__`
};

export const SLOT_COUNT = 3;
export const SAVE_EXPORT_FORMAT = 'pixel-farmer-save';
export const SAVE_EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

let lastStorageError = null;
let reminderSeenMemory = false;

export function classifyStorageError(err) {
  const name = String(err?.name || '');
  const msg = String(err?.message || '');
  const code = Number(err?.code || 0);
  if (
    name === 'QuotaExceededError'
    || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || code === 22
    || code === 1014
    || /quota/i.test(msg)
  ) {
    return {
      code: 'quota',
      message: 'Browser storage is full. Export a backup or delete an old save slot to keep saving.'
    };
  }
  if (
    name === 'SecurityError'
    || name === 'InvalidStateError'
    || /access is denied|storage is disabled|not allowed|private|insecure/i.test(msg)
    || typeof localStorage === 'undefined'
  ) {
    return {
      code: 'unavailable',
      message: 'Browser storage is unavailable (private mode or blocked site data). Export a backup before closing.'
    };
  }
  return {
    code: 'unknown',
    message: 'Could not save to browser storage. Export a backup before closing.'
  };
}

export function getLastStorageError() { return lastStorageError; }
export function clearLastStorageError() { lastStorageError = null; }

export function isStorageAvailable() {
  try {
    localStorage.setItem(K.probe, '1');
    localStorage.removeItem(K.probe);
    if (lastStorageError?.code === 'unavailable') lastStorageError = null;
    return { ok: true, code: null, message: '' };
  } catch (err) {
    const info = classifyStorageError(err);
    lastStorageError = info;
    return { ok: false, ...info };
  }
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function writeResult(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    lastStorageError = null;
    return { ok: true, code: null, message: '' };
  } catch (err) {
    const info = classifyStorageError(err);
    lastStorageError = info;
    console.warn('[PixelFarmer] localStorage write failed', err);
    return { ok: false, ...info };
  }
}

function write(key, value) {
  return writeResult(key, value).ok;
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

export function hasSeenLocalSaveReminder() {
  if (reminderSeenMemory) return true;
  try {
    if (localStorage.getItem(K.reminderSeen) === '1') {
      reminderSeenMemory = true;
      return true;
    }
  } catch { /* use in-memory fallback */ }
  return false;
}

export function markLocalSaveReminderSeen() {
  reminderSeenMemory = true;
  try { localStorage.setItem(K.reminderSeen, '1'); } catch { /* ignore */ }
}

/** Ask the browser to avoid evicting local saves when supported. */
export async function requestPersistentStorage(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const storage = nav?.storage;
  if (!storage || typeof storage.persist !== 'function') {
    return { supported: false, persisted: false };
  }
  try {
    if (typeof storage.persisted === 'function') {
      const already = await storage.persisted();
      if (already) return { supported: true, persisted: true };
    }
    const granted = await storage.persist();
    return { supported: true, persisted: !!granted };
  } catch {
    return { supported: true, persisted: false };
  }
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

// ---- one-slot "last good" rollback copy (Phase 14) --------------------------
// Kept per slot. Written before a migration runs on load and before an import
// overwrites a slot, so a bad upgrade or a wrong paste is always recoverable.
export function rollbackKey(username, slot) {
  return `${PREFIX}.rollback.${encodeURIComponent(username)}.${slot}`;
}

export function writeRollbackResult(username, slot, state) {
  if (!state || typeof state !== 'object') return { ok: false, code: 'empty', message: 'Nothing to roll back.' };
  const payload = { ...state, rollbackAt: Date.now(), rollbackSlot: Number(slot) };
  return writeResult(rollbackKey(username, slot), payload);
}

/** Back up whatever is currently in the slot before it is replaced. */
export function backupSlotBeforeOverwrite(username, slot) {
  const current = readSlot(username, slot);
  if (!current) return { ok: true, code: null, message: '', backedUp: false };
  const res = writeRollbackResult(username, slot, current);
  return { ...res, backedUp: res.ok };
}

export function readRollback(username, slot) {
  try {
    const raw = localStorage.getItem(rollbackKey(username, slot));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function hasRollback(username, slot) {
  return !!readRollback(username, slot);
}

export function readSlot(username, slot) {
  try {
    const raw = localStorage.getItem(slotKey(username, slot));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function writeSlotResult(username, slot, state) {
  const payload = state && typeof state === 'object' ? { ...state, updatedAt: Date.now() } : state;
  return writeResult(slotKey(username, slot), payload);
}

export function writeSlot(username, slot, state) {
  return writeSlotResult(username, slot, state).ok;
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

// ---- export / import with validation ----------------------------------------
export function serializeSave(state) {
  return JSON.stringify({
    format: SAVE_EXPORT_FORMAT,
    schemaVersion: SAVE_EXPORT_VERSION,
    exportedAt: Date.now(),
    state: { ...state, updatedAt: state?.updatedAt || Date.now() }
  });
}

export function saveExportFilename(username, slot, state) {
  const label = String(username || 'guest').replace(/^@/, '').replace(/[^a-z0-9_-]/gi, '').slice(0, 16) || 'guest';
  const day = Math.max(1, Math.floor(Number(state?.time?.day) || 1));
  return `pixel-farmer-${label}-slot${Number(slot) + 1}-day${day}.json`;
}

export function downloadTextFile(filename, text) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch { return false; }
}

export async function copyTextToClipboard(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* fall through to execCommand */ }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch { return false; }
}

export function validateSaveText(rawText, data, sanitizeFn) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Paste save text or choose a .json save file first.' };
  }
  if (rawText.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'That file is too large to be a Pixel Farmer save (max 2 MB).' };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Not valid JSON. Make sure you copied the entire save text.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Save data must be a JSON object.' };
  }
  let candidate = parsed;
  if ('format' in parsed) {
    if (parsed.format !== SAVE_EXPORT_FORMAT) {
      return { ok: false, error: 'This file is not a Pixel Farmer save backup.' };
    }
    if (!parsed.state || typeof parsed.state !== 'object' || Array.isArray(parsed.state)) {
      return { ok: false, error: 'Save backup is missing its farm state.' };
    }
    candidate = parsed.state;
  }

  // Refuse saves from a newer build BEFORE anything can touch them (Phase 14).
  const incomingVersion = Number(candidate.saveVersion);
  if (Number.isFinite(incomingVersion) && incomingVersion > CURRENT_SAVE_VERSION) {
    return {
      ok: false,
      error: `This save was created by a newer version of Pixel Farmer (save v${Math.floor(incomingVersion)}, this game supports up to v${CURRENT_SAVE_VERSION}). Update Pixel Farmer to open it — nothing has been imported.`
    };
  }

  const day = Number(candidate.time?.day);
  const cash = Number(candidate.cash);
  const level = Number(candidate.level);
  if (!candidate.time || typeof candidate.time !== 'object' || !Number.isFinite(day) || day < 1) {
    return { ok: false, error: 'Save is missing a valid farm day/time.' };
  }
  if (!Number.isFinite(cash) || cash < 0) {
    return { ok: false, error: 'Save is missing a valid cash amount.' };
  }
  if (!Number.isFinite(level) || level < 1) {
    return { ok: false, error: 'Save is missing a valid player level.' };
  }
  if (!candidate.inventory || typeof candidate.inventory !== 'object' || Array.isArray(candidate.inventory)) {
    return { ok: false, error: 'Save is missing inventory data.' };
  }
  const hasTerrain = typeof candidate.terrain === 'string' && candidate.terrain.length > 0;
  const hasTiles = Array.isArray(candidate.tiles) && candidate.tiles.length > 0;
  if (!hasTerrain && !hasTiles) {
    return { ok: false, error: 'Save is missing farm map data.' };
  }
  const expected = data?.config?.world
    ? data.config.world.cols * data.config.world.rows : 0;
  if (hasTiles && expected) {
    // Older saves carry the smaller map of their era — the migration pipeline
    // expands them. Only refuse a wrong size when no migration will run.
    const incoming = Number(candidate.saveVersion);
    const migrates = !Number.isFinite(incoming) || incoming < CURRENT_SAVE_VERSION;
    if (candidate.tiles.length !== expected && !migrates) {
      return { ok: false, error: 'Save map size does not match this version of Pixel Farmer.' };
    }
  }

  let clean = candidate;
  if (typeof sanitizeFn === 'function') {
    try {
      clean = sanitizeFn(data, candidate);
    } catch {
      return { ok: false, error: 'Save could not be migrated safely.' };
    }
  }
  if (expected && Array.isArray(clean?.tiles) && clean.tiles.length !== expected) {
    return { ok: false, error: 'Save could not be migrated safely.' };
  }
  return {
    ok: true,
    state: clean,
    summary: {
      day: clean.time?.day ?? Math.floor(day),
      season: clean.time?.season ?? 0,
      level: clean.level ?? Math.floor(level),
      cash: clean.cash ?? Math.floor(cash)
    }
  };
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

export const RENDER_QUALITIES = Object.freeze(['normal', 'low']);
export function isValidRenderQuality(v) { return RENDER_QUALITIES.includes(v); }

// Phase 22: sleep cutscene length. Full = every shot, Short = trimmed timings,
// Off = a quick fade that still sleeps and wakes in front of the door.
export const CUTSCENE_MODES = Object.freeze(['full', 'short', 'off']);
export function isValidCutsceneMode(v) { return CUTSCENE_MODES.includes(v); }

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
  minimap: 'auto',
  renderQuality: 'normal',
  cutsceneMode: 'full'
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
  out.renderQuality = isValidRenderQuality(out.renderQuality) ? out.renderQuality : 'normal';
  out.cutsceneMode = isValidCutsceneMode(out.cutsceneMode) ? out.cutsceneMode : 'full';
  return out;
}

export function loadSettings() {
  return normalizeSettings(read(K.settings, {}));
}
export function saveSettings(settings) {
  write(K.settings, settings);
  return settings;
}
