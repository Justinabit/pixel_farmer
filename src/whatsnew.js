// "What's new" notice (Phase 14): shown once after an update, using curated
// highlights from data/whatsnew.json. The last-seen version lives in
// localStorage; a first run (no key) records the current version silently so
// brand-new players are never shown an "update" they did not have.

import { APP_VERSION } from './version.js';

const KEY = 'pixelfarmer.v1.whatsNewSeen';

function readSeen() {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function writeSeen(version) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, version);
  } catch { /* diagnostics must never break the game */ }
}

/**
 * True when this browser already had Pixel Farmer data before this build
 * (saves, settings, accounts). Used to tell an existing player who is
 * updating apart from a brand-new player: the former should see the update
 * notice on first boot, the latter should not.
 */
function hadPriorData() {
  try {
    if (typeof localStorage === 'undefined') return false;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (typeof k === 'string' && k.startsWith('pixelfarmer.v1.')) {
        if (k === KEY) continue;
        // Only keys that prove a farm has actually been played count here.
        // NOT lastUser / accounts / settings: those are written by the start
        // gesture itself (guest tap, registration) or can be injected before
        // the first game, which would flag every brand-new player. Every
        // player who ever started a farm has an immediate save-slot write.
        if (k.startsWith('pixelfarmer.v1.save.') || k.startsWith('pixelfarmer.v1.rollback.')) return true;
        if (k === 'pixelfarmer.v1.localSaveReminderSeen') return true;
      }
    }
  } catch { /* storage blocked: treat as a fresh device */ }
  return false;
}

/** Compare dotted versions (e.g. "1.3.0" < "1.10.0"). */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Entries newer than the last-seen version, oldest first (so a player who
 * skipped versions sees them in order). Empty for first runs and after the
 * notice has been acknowledged for the current version.
 */
export function unseenEntries(data, { version = APP_VERSION, seen = readSeen() } = {}) {
  const entries = Array.isArray(data?.whatsnew) ? data.whatsnew : [];
  const eligible = entries
    .filter((e) => e && typeof e.version === 'string' && compareVersions(e.version, version) <= 0)
    .sort((a, b) => compareVersions(a.version, b.version));
  if (seen === null || seen === undefined || seen === '') {
    if (!hadPriorData()) {
      // Brand-new player: remember the version, show nothing.
      writeSeen(version);
      return [];
    }
    // Existing player seeing this build for the first time (no marker yet):
    // show everything up to the current version, oldest first.
    return eligible;
  }
  if (seen === version) return [];
  return eligible.filter((e) => compareVersions(e.version, seen) > 0);
}

/** Remember that the current version's notice has been shown. */
export function markSeen(version = APP_VERSION) {
  writeSeen(version);
}

/** Test hook: forget the seen marker (returns true when one existed). */
export function resetSeen() {
  try {
    if (typeof localStorage === 'undefined') return false;
    const had = localStorage.getItem(KEY) !== null;
    localStorage.removeItem(KEY);
    return had;
  } catch {
    return false;
  }
}
