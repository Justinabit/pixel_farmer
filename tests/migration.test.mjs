// Save-version pipeline, migration, rollback copy, error log, debug info and
// the "What's new" notice (Phase 14).
// The fixture is a real save written by Pixel Farmer 1.2.0 (v1 format: no
// `saveVersion` field), generated from the game's own state factory.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import * as Save from '../src/save.js';
import {
  SAVE_VERSION, SaveVersionError, detectSaveVersion, needsMigration,
  prepareLoad, isNewerVersion, newerVersionMessage
} from '../src/migration.js';
import * as Errors from '../src/errors.js';
import * as WhatsNew from '../src/whatsnew.js';
import { APP_VERSION } from '../src/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json'),
  whatsnew: JSON.parse(readFileSync(join(root, 'data', 'whatsnew.json'), 'utf8'))
});
const fixture = JSON.parse(readFileSync(join(root, 'tests', 'fixtures', 'save-v1.2.0.json'), 'utf8'));

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

// In-memory localStorage shared by save / error-log / whats-new modules.
function makeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    _dump: () => Object.fromEntries(m)
  };
}
const prevStorage = globalThis.localStorage;
globalThis.localStorage = makeStorage();

console.log('--- save migration, rollback, error log & what\'s new (Phase 14) ---');

try {
  // ---- 1. The fixture really is the v1.2.0 (v1) format --------------------
  eq(detectSaveVersion(fixture), 1, 'fixture (no saveVersion) is detected as save v1');
  eq(needsMigration(fixture), true, 'v1 save needs migration');
  eq(fixture.version, data.config.version, 'fixture keeps the old config data version field');
  ok(!('saveVersion' in fixture), 'fixture has no saveVersion key (written by 1.2.0)');
  eq(fixture.time.day, 10, 'fixture progressed to day 10');
  eq(fixture.tiles.length, 72 * 44, 'fixture has the full 72x44 grid of its era');

  // ---- 2. Migration pipeline v1 -> v2 -------------------------------------
  eq(SAVE_VERSION, 4, 'current save format is v4 (animal buildings)');
  const prep = prepareLoad(data, fixture);
  eq(prep.migrated, true, 'prepareLoad reports a migration');
  eq(prep.from, 1, 'migration started from v1');
  eq(prep.to, SAVE_VERSION, 'migration targets the current version');
  eq(prep.applied.length, 3, 'all three migration steps ran (v1->v2, v2->v3, v3->v4)');
  eq(prep.state.saveVersion, SAVE_VERSION, 'migrated save is stamped with the current saveVersion');
  eq(prep.state.cash, fixture.cash, 'cash survives migration');
  eq(prep.state.time.day, fixture.time.day, 'day survives migration');
  eq(prep.state.tiles.length, data.config.world.cols * data.config.world.rows,
    'tile grid expands to the full new world');
  eq(prep.state.terrain.length, data.config.world.cols * data.config.world.rows,
    'terrain expands to the full new world');
  eq(prep.state.version, fixture.version, 'config data version field is untouched');
  eq(detectSaveVersion(fixture), 1, 'prepareLoad does not mutate the original raw save');

  // ---- 2b. v2 -> v3 world expansion (Phase 17) ----------------------------
  // The migrated grid is the old farm, kept cell-for-cell, plus new generated
  // land (96x64) with config.paths overlaid so roads match a fresh save.
  const { generateWorld } = await import('../src/world.js');
  const freshWorld = generateWorld(fixture.worldSeed, data.config);
  const NC = data.config.world.cols, NR = data.config.world.rows;
  eq(prep.state.cols, NC, 'migrated save carries the new column count');
  eq(prep.state.rows, NR, 'migrated save carries the new row count');
  const onPathCell = (x, y) => data.config.paths.some(
    (p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
  let oldKept = true;
  for (let y = 0; y < 44 && oldKept; y++) {
    for (let x = 0; x < 72; x++) {
      // New roads may cross old land — those cells are allowed to differ.
      if (onPathCell(x, y)) continue;
      if (prep.state.terrain[y * NC + x] !== fixture.terrain[y * 72 + x]) { oldKept = false; break; }
    }
  }
  ok(oldKept, 'every old terrain cell survives the expansion (off the new roads)');
  let offPathDiffs = 0;
  for (let y = 0; y < NR; y++) {
    for (let x = 0; x < NC; x++) {
      const i = y * NC + x;
      if (prep.state.terrain[i] === freshWorld.terrain[i]) continue;
      const onPath = data.config.paths.some((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h);
      if (!onPath) offPathDiffs++;
    }
  }
  eq(offPathDiffs, 0, 'new land matches a fresh generation everywhere off the new roads');
  const roadCell = data.config.paths[data.config.paths.length - 1];
  const ri = roadCell.y * NC + roadCell.x;
  eq(prep.state.terrain[ri], 'P', 'new roads are overlaid on the migrated map');
  ok(prep.state.tiles.length === NC * NR, 'migrated tile grid covers the new world');
  // ---- 2c. v3 -> v4 (Phase 18): animal buildings stand on clear ground ----
  {
    // A real v3 save has the full 96x64 grid: migrate the fixture that far,
    // then rewind the stamp to v3 and re-run only the v4 step.
    const seeded = JSON.parse(JSON.stringify(prepareLoad(data, { ...fixture, saveVersion: 2 }).state));
    seeded.saveVersion = 3;
    // Simulate an old save with a tree still standing where the coop goes.
    const coopIdx = 15 * NC + 37; // inside coop (36,14,4x3) + margin
    seeded.tiles[coopIdx] = { ...(seeded.tiles[coopIdx] || {}), object: { kind: 'tree', hp: 2, v: 1 } };
    const v4 = prepareLoad(data, seeded);
    eq(v4.applied, ['v3->v4 (animal buildings stand on clear ground)'], 'a v3 save runs only the v4 step');
    eq(v4.state.saveVersion, 4, 'v4 stamp applied');
    eq(v4.state.tiles[coopIdx].object, null, 'objects under the new buildings are cleared');
    ok(v4.state.tiles[coopIdx].tilled === false, 'ground under buildings is untilled');
    // A tree just OUTSIDE the keepOut margin survives.
    const outsideIdx = 12 * NC + 37; // one row ABOVE the keepOut margin (y12 < y13)
    seeded.tiles[outsideIdx] = { ...(seeded.tiles[outsideIdx] || {}), object: { kind: 'tree', hp: 2, v: 1 } };
    const v4b = prepareLoad(data, seeded);
    ok(v4b.state.tiles[outsideIdx].object, 'objects outside the margin are untouched');
  }

  // v2 saves enter at the second step only.
  const fromV2 = prepareLoad(data, { ...fixture, saveVersion: 2 });
  eq(fromV2.applied.length, 2, 'a v2 save runs v2->v3 and v3->v4');
  eq(fromV2.state.terrain.length, NC * NR, 'v2 save terrain expands too');
  eq(needsMigration(prep.state), false, 'the migrated save is current');

  // ---- 3. Loading & playing a migrated save -------------------------------
  const loaded = sanitizeState(data, prep.state);
  eq(loaded.saveVersion, SAVE_VERSION, 'sanitizeState stamps the current saveVersion');
  eq(loaded.cash, fixture.cash, 'migrated load keeps cash');
  eq(loaded.upgrades.hoe, 1, 'migrated load keeps tool upgrades');
  eq(loaded.journal.discovered, fixture.journal.discovered, 'migrated load keeps journal discoveries');
  const game = new Game(data, loaded);
  eq(typeof game.tick, 'function', 'migrated save boots into a Game');
  game.tick(1 / 60);
  ok(Number.isFinite(game.s.time.minutes), 'clock ticks after migration');
  const day = game.sleep();
  ok(day.day >= 1, 'sleep works on a migrated save');

  // A migrated save written back to a slot carries saveVersion.
  Save.writeSlotResult('mig-test', 0, loaded);
  eq(Save.readSlot('mig-test', 0).saveVersion, SAVE_VERSION, 'saved state carries saveVersion');
  Save.deleteSlot('mig-test', 0);

  // ---- 4. Newer saves are refused, never modified -------------------------
  const newer = { ...fixture, saveVersion: SAVE_VERSION + 1 };
  let threw = null;
  try { prepareLoad(data, newer); } catch (err) { threw = err; }
  ok(threw instanceof SaveVersionError, 'prepareLoad throws SaveVersionError for a newer save');
  eq(threw.code, 'save-newer', 'error carries the save-newer code');
  ok(/newer version/i.test(threw.message), 'refusal message mentions a newer version');
  ok(threw.message.includes(`v${SAVE_VERSION + 1}`), 'refusal message names the save version');
  ok(/has not been changed/i.test(threw.message), 'refusal promises the save was not changed');
  eq(detectSaveVersion(newer), SAVE_VERSION + 1, 'newer save version is detected');

  threw = null;
  try { sanitizeState(data, newer); } catch (err) { threw = err; }
  ok(threw instanceof SaveVersionError, 'sanitizeState refuses a newer save too');
  eq(newer.saveVersion, SAVE_VERSION + 1, 'refused save keeps its original saveVersion (not overwritten)');
  eq(isNewerVersion(newer), true, 'isNewerVersion flags the save');
  ok(newerVersionMessage(newer).includes(`v${SAVE_VERSION + 1}`), 'newerVersionMessage includes the found version');

  // Import validation refuses newer saves with the same clear message.
  const newerEnvelope = JSON.stringify({ format: Save.SAVE_EXPORT_FORMAT, schemaVersion: 1, state: newer });
  const badImport = Save.validateSaveText(newerEnvelope, data, sanitizeState);
  eq(badImport.ok, false, 'import of a newer save is refused');
  ok(/newer version/i.test(badImport.error), 'import refusal explains the version problem');
  ok(/nothing has been imported/i.test(badImport.error), 'import refusal promises nothing was written');

  // v1 fixture still imports fine (validation path used by Backup / Import).
  const okImport = Save.validateSaveText(Save.serializeSave(fixture), data, sanitizeState);
  eq(okImport.ok, true, 'v1 fixture passes import validation');
  eq(okImport.state.saveVersion, SAVE_VERSION, 'validated import is migrated to the current version');

  // ---- 5. One-slot "last good" rollback copy ------------------------------
  eq(Save.hasRollback('rb-test', 1), false, 'no rollback exists initially');
  // Simulate the load path: keep the original BEFORE migrating, then write the
  // upgraded save over the slot (exactly what startGame does).
  Save.writeSlotResult('rb-test', 1, fixture);
  const original = Save.readSlot('rb-test', 1);
  ok(needsMigration(original), 'slot holds a v1 save');
  const rb = Save.writeRollbackResult('rb-test', 1, original);
  eq(rb.ok, true, 'rollback copy is written before migration');
  eq(Save.hasRollback('rb-test', 1), true, 'rollback copy exists');
  const rolledBack = Save.readRollback('rb-test', 1);
  eq(detectSaveVersion(rolledBack), 1, 'rollback holds the ORIGINAL v1 save');
  eq(rolledBack.cash, fixture.cash, 'rollback keeps the original cash');
  Save.writeSlotResult('rb-test', 1, sanitizeState(data, prepareLoad(data, original).state));
  eq(Save.readSlot('rb-test', 1).saveVersion, SAVE_VERSION, 'slot now holds the migrated save');
  eq(detectSaveVersion(Save.readRollback('rb-test', 1)), 1, 'rollback still holds the pre-migration save');

  // Overwriting an existing slot (import) refreshes the rollback to whatever
  // is in the slot right before the replacement (the "last good" copy).
  const overwrite = Save.backupSlotBeforeOverwrite('rb-test', 1);
  eq(overwrite.backedUp, true, 'import path backs up the slot being replaced');
  eq(detectSaveVersion(Save.readRollback('rb-test', 1)), SAVE_VERSION,
    'import rollback holds the pre-import save (the last good copy)');
  const emptyBack = Save.backupSlotBeforeOverwrite('rb-empty', 2);
  eq(emptyBack.backedUp, false, 'empty slot needs no rollback');

  // ---- 6. Error log (last 20) & debug info --------------------------------
  Errors.clearErrorLog();
  eq(Errors.getErrorLog().length, 0, 'error log starts empty');
  for (let i = 0; i < 25; i++) Errors.recordError(new Error(`boom ${i}`), 'test');
  eq(Errors.getErrorLog().length, Errors.MAX_ERRORS, `error log keeps only ${Errors.MAX_ERRORS} entries`);
  eq(Errors.getErrorLog()[0].message, 'boom 5', 'oldest entries were evicted first');
  Errors.recordError(new Error('boom 24'), 'test'); // exact repeat of the last entry
  eq(Errors.getErrorLog().length, Errors.MAX_ERRORS, 'a repeat does not grow the log');
  eq(Errors.getErrorLog()[Errors.MAX_ERRORS - 1].count, 2,
    'exact repeats increment a counter instead of growing the log');
  Errors.clearErrorLog();
  Errors.recordError(new Error('only one'), 'ctx');
  const prevWindow = globalThis.window;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2, screen: { width: 1920, height: 1080 } };
  const info = Errors.buildDebugInfo({ version: APP_VERSION, extra: 'Crash: test detail' });
  globalThis.window = prevWindow;
  delete globalThis.window;
  ok(info.includes(`Pixel Farmer v${APP_VERSION}`), 'debug info includes the app version');
  ok(/Browser:/.test(info), 'debug info includes the browser line');
  ok(info.includes('Display: viewport 1280x720, screen 1920x1080, dpr 2'),
    'debug info includes the screen size');
  ok(info.includes('only one'), 'debug info includes recent error messages');
  ok(info.includes('test detail'), 'debug info includes the crash detail');
  ok(/no save data and no personal information/i.test(info), 'debug info states what it excludes');
  ok(!info.includes('@fixture') && !info.includes(String(fixture.cash)),
    'debug info never contains save contents');
  // A broken storage backend must never break recording.
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  let recErr = null;
  try { Errors.recordError(new Error('while blocked'), 'test'); } catch (err) { recErr = err; }
  eq(recErr, null, 'recordError survives blocked storage');
  globalThis.localStorage = makeStorage();

  // ---- 7. What's new ------------------------------------------------------
  eq(WhatsNew.compareVersions('1.3.0', '1.10.0'), -1, 'semver-ish compare: 1.3.0 < 1.10.0');
  eq(WhatsNew.compareVersions('1.3.0', '1.3.0'), 0, 'equal versions compare 0');
  eq(WhatsNew.compareVersions('2.0.0', '1.9.9'), 1, 'major bump compares higher');

  const entries = data.whatsnew;
  ok(entries.some((e) => e.version === APP_VERSION), `data/whatsnew.json has an entry for v${APP_VERSION}`);
  // Brand-new device: first run remembers the version and shows nothing.
  localStorage.clear();
  eq(WhatsNew.unseenEntries(data, { seen: null }).length, 0, 'first run on a fresh device shows no notice');
  eq(localStorage.getItem('pixelfarmer.v1.whatsNewSeen'), APP_VERSION, 'first run records the current version');
  eq(WhatsNew.unseenEntries(data, { seen: APP_VERSION }).length, 0, 'nothing new once seen');
  // Existing player (saves already in storage) with no marker yet = update:
  // they see every entry up to the current version, oldest first.
  localStorage.clear();
  localStorage.setItem('pixelfarmer.v1.save.%40guest.0', '{"time":{"day":5}}');
  const firstUpdate = WhatsNew.unseenEntries(data, { seen: null });
  eq(firstUpdate.map((e) => e.version), ['1.2.0', '1.3.0', '1.3.1', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.7.1', '1.9.0', '1.10.0'],
    'existing player updating sees all entries up to the current version');
  WhatsNew.markSeen();
  // A player updating from 1.2.0 only sees the 1.3.0 highlights.
  const from120 = WhatsNew.unseenEntries(data, { seen: '1.2.0', version: '1.3.0' });
  eq(from120.length, 1, 'update from 1.2.0 shows exactly one entry');
  eq(from120[0].version, '1.3.0', 'the new entry is shown');
  // A player skipping versions sees every entry in order.
  const from110 = WhatsNew.unseenEntries(data, { seen: '1.1.0', version: '1.3.0' });
  eq(from110.map((e) => e.version), ['1.2.0', '1.3.0'], 'skipped versions are listed oldest first');
  // Entries are plain text for the UI to escape.
  for (const e of entries) {
    ok(typeof e.title === 'string' && Array.isArray(e.highlights) && e.highlights.every((h) => typeof h === 'string'),
      `entry v${e.version} has a title and string highlights`);
  }
  WhatsNew.markSeen();
  eq(localStorage.getItem('pixelfarmer.v1.whatsNewSeen'), APP_VERSION, 'markSeen records the version');

  // ---- 8. New states are current from birth -------------------------------
  const fresh = createNewState(data, { username: 'fresh', slot: 0 });
  eq(fresh.saveVersion, SAVE_VERSION, 'createNewState stamps saveVersion');
  eq(detectSaveVersion(fresh), SAVE_VERSION, 'fresh save is detected as current');
  eq(needsMigration(fresh), false, 'fresh save needs no migration');
  const freshPrep = prepareLoad(data, fresh);
  eq(freshPrep.migrated, false, 'prepareLoad is a no-op for a current save');

  console.log(`MIGRATION & DIAGNOSTICS: ${checks} ASSERTIONS PASSED\n`);
} finally {
  if (prevStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = prevStorage;
}
