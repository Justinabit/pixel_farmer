// =============================================================================
// Save-format versioning + migration pipeline (Phase 14).
//
// Every save carries `saveVersion` (the *save schema* version). This is a
// different number from `state.version`, which is the data-config version from
// data/config.json and predates this pipeline.
//
//   - Saves written before saveVersion existed are treated as v1.
//   - `prepareLoad()` walks the migration chain (v1 -> v2 -> ... -> SAVE_VERSION)
//     and returns the upgraded state plus a `migrated` flag so the caller can
//     keep a one-slot "last good" rollback copy of the original first.
//   - Saves NEWER than SAVE_VERSION are refused with a SaveVersionError and a
//     clear player-facing message; nothing is ever written over them.
//
// Migrations must be pure (return a new object) and only touch fields they
// own. `sanitizeState()` in state.js always runs afterwards as the final,
// defensive normalization step, so a migration never has to be exhaustive.
// =============================================================================

export const SAVE_VERSION = 2;

export class SaveVersionError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'SaveVersionError';
    this.code = 'save-newer';
    this.found = details.found ?? null;
    this.supported = details.supported ?? SAVE_VERSION;
  }
}

/** Version of a raw save object. Pre-versioning (<=1.2.0) saves are v1. */
export function detectSaveVersion(raw) {
  const v = Number(raw?.saveVersion);
  return Number.isFinite(v) && v >= 1 ? Math.floor(v) : 1;
}

export function needsMigration(raw) {
  return detectSaveVersion(raw) < SAVE_VERSION;
}

const MIGRATIONS = Object.freeze([
  {
    from: 1,
    to: 2,
    label: 'v1->v2 (stamp saveVersion, keep config data version)',
    apply(data, raw) {
      const out = { ...raw };
      // v1 saves (Pixel Farmer <= 1.2.0) have no saveVersion at all. They may
      // carry `version` = data/config.json version; leave it untouched so the
      // sanitizer keeps reading it the way it always has.
      out.saveVersion = 2;
      if (!Number.isFinite(Number(out.version))) out.version = data?.config?.version ?? 1;
      // v1 always had these objects, but guard anyway: a migration must never
      // hand sanitizeState a hole it cannot fill (it still has its own defaults).
      if (!out.rebirth || typeof out.rebirth !== 'object') out.rebirth = { count: 0 };
      if (!out.flags || typeof out.flags !== 'object') out.flags = { tutorialDone: false };
      return out;
    }
  }
]);

/**
 * Check + migrate a raw save.
 * @returns {{state: object, migrated: boolean, from: number, to: number, applied: string[]}}
 * @throws {SaveVersionError} when the save is newer than this build understands.
 */
export function prepareLoad(data, raw) {
  const from = detectSaveVersion(raw);
  if (from > SAVE_VERSION) {
    throw new SaveVersionError(
      `This save was created by a newer version of Pixel Farmer (save v${from}, this game supports up to v${SAVE_VERSION}). Update Pixel Farmer to open it — your save has not been changed.`,
      { found: from, supported: SAVE_VERSION }
    );
  }
  if (from === SAVE_VERSION) {
    return { state: raw, migrated: false, from, to: SAVE_VERSION, applied: [] };
  }
  let current = raw;
  const applied = [];
  for (const step of MIGRATIONS) {
    if (step.from >= from && step.from < SAVE_VERSION) {
      current = step.apply(data, current);
      applied.push(step.label);
    }
  }
  // Guarantee the final stamp even if a future chain skips the last step.
  if (Number(current?.saveVersion) !== SAVE_VERSION) current = { ...current, saveVersion: SAVE_VERSION };
  return { state: current, migrated: true, from, to: SAVE_VERSION, applied };
}

/** True when a save/import would be refused by this build. */
export function isNewerVersion(raw) {
  try {
    detectSaveVersion(raw);
    return detectSaveVersion(raw) > SAVE_VERSION;
  } catch {
    return false;
  }
}

/** Player-facing refusal message (used by import validation and the slot menu). */
export function newerVersionMessage(raw) {
  const found = detectSaveVersion(raw);
  return `This save was created by a newer version of Pixel Farmer (save v${found}, this game supports up to v${SAVE_VERSION}). Update Pixel Farmer to open it — your save has not been changed.`;
}
