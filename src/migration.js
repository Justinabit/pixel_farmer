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

export const SAVE_VERSION = 4;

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
  },
  {
    // v3 — Phase 17: the world grows 72x44 -> 96x64 (config-driven). The
    // saved farm keeps every cell it had; new land comes from generateWorld
    // with the save's own seed, then config.paths are overlaid so roads match
    // a fresh save (per-cell generation keeps both worlds byte-identical).
    from: 2, to: 3,
    label: 'v2->v3 (expand world to 96x64, keep saved farm)',
    apply(data, raw) {
      const out = { ...raw, saveVersion: 3 };
      const cfg = data?.config;
      const nc = Number(cfg?.world?.cols) || 0;
      const nr = Number(cfg?.world?.rows) || 0;
      const oc = Number(raw.cols) || 72;
      const or = Number(raw.rows) || 44;
      if (!nc || !nr || (oc === nc && or === nr)) return out;
      const seed = Number.isFinite(raw.worldSeed) ? raw.worldSeed : 0;
      const fresh = generateWorld(seed, cfg);
      const oldT = typeof raw.terrain === 'string' ? raw.terrain : '';
      const oldTiles = Array.isArray(raw.tiles) ? raw.tiles : [];
      const oldTOk = oldT.length === oc * or;
      const oldTilesOk = oldTiles.length === oc * or;
      const terrain = new Array(nc * nr);
      const tiles = new Array(nc * nr);
      for (let y = 0; y < nr; y++) {
        for (let x = 0; x < nc; x++) {
          const ni = y * nc + x;
          const keep = x < oc && y < or;
          terrain[ni] = keep && oldTOk ? oldT[y * oc + x] : fresh.terrain[ni];
          if (keep && oldTilesOk) {
            tiles[ni] = oldTiles[y * oc + x];
          } else {
            // New land: same shape createNewState builds — object layer comes
            // straight from generateWorld (trees/rocks of the new forest).
            const obj = fresh.objects[ni];
            tiles[ni] = {
              tilled: false, watered: false, fert: null, crop: null,
              object: obj ? { ...obj, hp: data?.items?.objectHp?.[obj.kind] || 1 } : null
            };
          }
        }
      }
      // Roads (config.paths) exist on a fresh map: overlay them on the saved
      // one too, and clear any object standing where the road now runs.
      for (const p of cfg.paths || []) {
        for (let y = p.y; y < p.y + p.h; y++) {
          for (let x = p.x; x < p.x + p.w; x++) {
            if (x < 0 || y < 0 || x >= nc || y >= nr) continue;
            const i = y * nc + x;
            terrain[i] = 'P';
            if (tiles[i] && tiles[i].object) tiles[i] = { ...tiles[i], object: null };
          }
        }
      }
      out.terrain = terrain.join('');
      out.tiles = tiles;
      out.cols = nc;
      out.rows = nr;
      return out;
    }
  },
  {
    // v3 -> v4 (Phase 18): the coop and barn stand on land that may still
    // hold wild objects in old saves. Fresh generation already keeps that
    // ground clear (keepOut = structure + 1 tile), so the migration mirrors
    // it exactly: objects / tilled / crops cleared inside those rectangles.
    from: 3, to: 4,
    label: 'v3->v4 (animal buildings stand on clear ground)',
    apply(data, raw) {
      const out = { ...raw, saveVersion: 4 };
      const cfg = data?.config;
      const nc = Number(cfg?.world?.cols) || 0;
      const nr = Number(cfg?.world?.rows) || 0;
      const tiles = Array.isArray(raw.tiles) ? raw.tiles.map((t) => (t ? { ...t } : t)) : null;
      if (!nc || !nr || !tiles || tiles.length !== nc * nr) return out;
      for (const st of cfg.structures || []) {
        for (let y = st.y - 1; y < st.y + st.h + 1; y++) {
          for (let x = st.x - 1; x < st.x + st.w + 1; x++) {
            if (x < 0 || y < 0 || x >= nc || y >= nr) continue;
            const t = tiles[y * nc + x];
            if (!t) continue;
            if (t.object || t.tilled || t.watered || t.crop) {
              tiles[y * nc + x] = { ...t, object: null, tilled: false, watered: false, crop: null };
            }
          }
        }
      }
      out.tiles = tiles;
      return out;
    }
  }
]);

import { generateWorld } from './world.js';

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
