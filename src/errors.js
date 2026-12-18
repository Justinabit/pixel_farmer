// =============================================================================
// Local, privacy-first error diagnostics (Phase 14).
//
// - Keeps the last MAX_ERRORS errors in localStorage (message, time, context;
//   never save contents, never personal data).
// - buildDebugInfo() assembles a copyable report: app version, browser, screen
//   size and the most recent errors. Nothing is ever sent anywhere; the player
//   copies it manually (crash screen) or it is prefilled into a GitHub issue
//   only when they click "Report a bug".
// =============================================================================

import { APP_VERSION } from './version.js';

const KEY = 'pixelfarmer.v1.errorLog';
export const MAX_ERRORS = 20;
export const MAX_REPORTED = 5;

function safeStorageGet() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

function clip(text, max = 300) {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function readLog() {
  const ls = safeStorageGet();
  if (!ls) return [];
  try {
    const parsed = JSON.parse(ls.getItem(KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e === 'object') : [];
  } catch {
    return [];
  }
}

function writeLog(list) {
  const ls = safeStorageGet();
  if (!ls) return;
  try {
    ls.setItem(KEY, JSON.stringify(list.slice(-MAX_ERRORS)));
  } catch {
    // Storage may be full or blocked: diagnostics must never break the game.
  }
}

/** Record an error. Safe to call from anywhere, any number of times. */
export function recordError(err, context = '') {
  const entry = {
    t: Date.now(),
    context: clip(context, 60),
    name: clip(err?.name || 'Error', 60),
    message: clip(err?.message || String(err ?? ''), 300),
    stack: clip(err?.stack || '', 400)
  };
  const list = readLog();
  // Collapse exact repeats so one hot loop cannot flood the log.
  const last = list[list.length - 1];
  if (last && last.message === entry.message && last.context === entry.context) {
    last.t = entry.t;
    last.count = Math.min(999, (last.count || 1) + 1);
    writeLog(list);
    return entry;
  }
  list.push(entry);
  writeLog(list);
  return entry;
}

export function getErrorLog() {
  return readLog();
}

export function clearErrorLog() {
  const ls = safeStorageGet();
  try { ls?.removeItem(KEY); } catch { /* ignore */ }
}

/** Most recent errors, newest first, capped for the debug report. */
export function recentErrors(limit = MAX_REPORTED) {
  return readLog().slice(-limit).reverse().map((e) => ({
    t: e.t, context: e.context, name: e.name, message: e.message, count: e.count || 1
  }));
}

function browserLabel() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (!ua) return 'unknown (no navigator)';
  return ua.replace(/\s+/g, ' ').trim();
}

function screenLabel() {
  if (typeof window === 'undefined') return 'unknown (no window)';
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  const sw = window.screen?.width;
  const sh = window.screen?.height;
  return `viewport ${w}x${h}, screen ${sw ?? '?'}x${sh ?? '?'}, dpr ${dpr}`;
}

function formatWhen(ts) {
  try { return new Date(ts).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; }
  catch { return String(ts); }
}

/**
 * Copyable debug report. Contains ONLY: app version, time, browser UA,
 * screen/viewport size and recent error messages. No save contents, no
 * username, no farm data, nothing personal.
 */
export function buildDebugInfo({ version = APP_VERSION, extra = '' } = {}) {
  const lines = [
    `Pixel Farmer v${version}`,
    `Report time: ${formatWhen(Date.now())}`,
    `Browser: ${browserLabel()}`,
    `Display: ${screenLabel()}`
  ];
  const errs = recentErrors();
  if (errs.length) {
    lines.push('Recent errors (newest first):');
    for (const e of errs) {
      const repeat = e.count > 1 ? ` (x${e.count})` : '';
      lines.push(`- [${formatWhen(e.t)}] ${e.name}: ${e.message}${repeat}${e.context ? ` (${e.context})` : ''}`);
    }
  } else {
    lines.push('Recent errors: none recorded');
  }
  if (extra) lines.push('', clip(extra, 600));
  lines.push('', 'This report contains no save data and no personal information.');
  return lines.join('\n');
}
