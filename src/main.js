// Bootstrap + fixed-timestep requestAnimationFrame loop.
// Wires the DOM-free Game core to renderer, UI, audio, input and persistence.

import { loadData } from './config.js';
import { Game } from './game.js';
import { createNewState, sanitizeState } from './state.js';
import { createRenderer } from './renderer.js';
import { createHomepage } from './homepage.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { createScreens } from './screens.js';
import { createPwa } from './pwa.js';
import { setItemAtlasStatus } from './item-ui.js';
import { loadFarmerSheet } from './art/sheets.js';
import { loadItemAtlas } from './art/item-atlas.js';
import { loadNpcSheets } from './art/npcs.js';
import { createWorldFx } from './systems/world-fx.js';
import { FARMER_TOOLS_SHEET } from './art/farmer-tools.js';
import { FISHING_SHEET } from './art/farmer-fishing.js';
import * as Save from './save.js';
import * as Auth from './auth.js';
import { prepareLoad, needsMigration, SaveVersionError, SAVE_VERSION } from './migration.js';
import { recordError, buildDebugInfo } from './errors.js';
import { unseenEntries, markSeen } from './whatsnew.js';

const STEP = 1 / 60;

let data = null;
let settings = null;
let audio = null;
let homepage = null;
let renderer = null;
let input = null;
let ui = null;
let pwa = null;
let screens = null;
let game = null;
let sheet = null;
let idleSheet = null;
let toolSheet = null;
let fishingSheet = null;
let npcSheets = null;
let itemAtlas = null;
let itemAtlasWarningShown = false;
let currentUser = null;
let currentSlot = 0;

let fx = [];
let feedback = null;
let raf = 0;
let lastTs = 0;
let acc = 0;
let hudTimer = 0;
let running = false;
let crashed = false;
let lastStorageWarnAt = 0;
let persistRequested = false;
const reducedMotionMq = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : null;

function isReducedMotion() {
  return !!settings?.reducedMotion || !!reducedMotionMq?.matches;
}

function showCrashScreen(err) {
  if (crashed) return;
  crashed = true;
  stopLoop();
  try { homepage?.setRunning?.(false); } catch {}
  try { audio?.suspend?.(); } catch {}
  try { input?.reset?.(); input?.setEnabled?.(false); } catch {}
  const msg = err instanceof Error ? err.message : String(err?.message || err || 'Unknown error');
  try { recordError(err instanceof Error ? err : new Error(msg), 'fatal'); } catch { /* keep crashing safe */ }
  console.error('[PixelFarmer] fatal error (last save preserved):', err);
  const screen = document.getElementById('crash-screen');
  const detail = document.getElementById('crash-detail');
  if (detail) detail.textContent = msg.slice(0, 320);
  if (screen) {
    screen.classList.remove('hidden');
    document.getElementById('btn-crash-reload')?.focus?.({ preventScroll: true });
  }
}

// ---- visual feedback -------------------------------------------------------
function addFx(e) { feedback?.add(e); }
function updateFx(dt) { feedback?.update(dt); }

function warnStorage(message, force = false) {
  if (!message) return;
  const now = Date.now();
  screens?.showStorageWarning?.(message);
  if (force || now - lastStorageWarnAt >= 30000) {
    lastStorageWarnAt = now;
    ui?.toast?.(message, 'warn');
  }
}

function ensurePersistentStorage() {
  if (persistRequested) return;
  persistRequested = true;
  Save.requestPersistentStorage().catch(() => {});
}

// ---- persistence -----------------------------------------------------------
function saveNow(silent = true, message = '') {
  if (crashed || !game || !currentUser) return false;
  const res = Save.writeSlotResult(currentUser, currentSlot, game.toJSON());
  if (!res.ok) {
    warnStorage(res.message, !silent);
    return false;
  }
  screens?.showStorageWarning?.('');
  ensurePersistentStorage();
  if (!silent) ui.toast('Game saved.');
  if (message) ui.toast(message);
  return true;
}

function applyTextSize(size) {
  const key = Save.isValidTextSize(size) ? size : 'normal';
  document.documentElement.dataset.textSize = key;
  renderer?.setTextScale?.(Save.TEXT_SIZE_SCALE[key] || 1);
}

function applyMobileSettings() {
  document.body.classList.toggle('touch-joystick', settings.touchMode === 'joystick');
  document.body.classList.toggle('left-handed', !!settings.leftHanded);
  ui?.syncLayoutUI?.();
}

function handleViewportChange(force = false) {
  homepage?.resize();
  renderer?.resize?.(force);
  ui?.syncLayoutUI?.();
}

function onSettingsChange() {
  Save.saveSettings(settings);
  const reduced = isReducedMotion();
  document.body.classList.toggle('reduced-motion', reduced);
  applyTextSize(settings.textSize);
  applyMobileSettings();
  renderer?.setReducedMotion?.(reduced);
  renderer?.setQuality?.(settings.renderQuality);
  feedback?.setReducedMotion(reduced);
  feedback?.setQuality?.(settings.renderQuality);
  game?.setReducedMotion(reduced);
  // Zoom applies immediately: the renderer re-measures and re-scales in place.
  renderer?.setZoom?.(settings.zoom);
  renderer?.resize?.(true);
  homepage?.refresh();
}

function leaveActiveGame() {
  saveNow(true);
  ui?.showSaveReminderIfNeeded?.(false);
  while (ui.isPanelOpen()) ui.closePanel();
  audio?.stopAmbient();
  stopLoop();
  feedback?.clear();
  feedback = null;
  game = null;
  fx = [];
  input.reset?.();
  input.setEnabled(true);
}

function onOpenSlots() {
  leaveActiveGame();
  screens.showMenu();
}

function onLogout() {
  leaveActiveGame();
  Auth.logout();
  screens.showAuth();
}

function onPlayGuest(username) {
  const recent = Save.mostRecentSlot(username);
  const slot = recent >= 0 ? recent : 0;
  const raw = recent >= 0 ? Save.readSlot(username, slot) : null;
  startGame(username, slot, raw);
}

async function onImportSave(importedState) {
  if (!currentUser) return;
  let clean;
  try {
    clean = sanitizeState(data, { ...importedState, username: currentUser, slot: currentSlot, updatedAt: Date.now() });
  } catch (err) {
    if (err instanceof SaveVersionError) { ui?.toast?.(err.message, 'warn'); return; }
    throw err;
  }
  // Keep a one-slot "last good" copy of whatever is in the slot first.
  Save.backupSlotBeforeOverwrite(currentUser, currentSlot);
  const res = Save.writeSlotResult(currentUser, currentSlot, clean);
  if (!res.ok) warnStorage(res.message, true);
  else screens?.showStorageWarning?.('');
  await startGame(currentUser, currentSlot, clean, { imported: true });
}

// ---- game lifecycle --------------------------------------------------------
function wireGame(g) {
  g.on('sound', (name) => audio.play(name));
  g.on('fx', addFx);
  g.on('toast', (text) => ui.toast(text));
  g.on('dirty', () => ui.refresh());
  g.on('save', () => saveNow(true));
  g.on('autosave', () => saveNow(true, 'Autosaved.'));
  g.on('panel', (name) => ui.openPanel(name));
  g.on('dialogue', (d) => ui.showDialogue(d.npc));
  g.on('confirm', (d) => ui.showConfirm(d));
  g.on('sprinklerPrompt', (d) => ui.showSprinklerPrompt(d));
  g.on('levelup', (info) => ui.showLevelUp(info));
  g.on('day', (d) => { feedback?.clear(); ui.showDay({ ...d.info, weather: d.weather }); });
  g.on('rebirth', () => { feedback?.clear(); ui.refresh(); });
}

async function startGame(username, slot, rawState, opts = {}) {
  // The sheet load starts at boot; wait for it before the first game frame so
  // the farmer never pops in from the fallback. It always resolves.
  const loadedSheet = sheet ? await sheet.catch(() => null) : null;
  const loadedIdle = idleSheet ? await idleSheet.catch(() => null) : null;
  const loadedTools = toolSheet ? await toolSheet.catch(() => null) : null;
  const loadedFishing = fishingSheet ? await fishingSheet.catch(() => null) : null;
  const loadedItems = itemAtlas ? await itemAtlas : null;
  const loadedNpcs = npcSheets ? await npcSheets.catch(() => ({})) : {};
  stopLoop();

  // Decide the "What's new" notice BEFORE any slot write: hadPriorData() must
  // not see the farm this very call is about to create.
  let pendingWhatsNew = [];
  try { pendingWhatsNew = unseenEntries(data); } catch { /* never block the game */ }

  // ---- save-version pipeline (Phase 14) -----------------------------------
  // 1. Newer-version saves are refused here, before anything is written.
  // 2. A "last good" rollback copy of the original slot is kept BEFORE any
  //    migration runs, so the pre-upgrade save is always recoverable.
  let state;
  let migratedFrom = 0;
  let rollbackFailed = false;
  try {
    if (rawState) {
      if (needsMigration(rawState)) {
        const rb = Save.writeRollbackResult(username, slot, rawState);
        rollbackFailed = !rb.ok;
      }
      const prep = prepareLoad(data, rawState);
      migratedFrom = prep.migrated ? prep.from : 0;
      state = sanitizeState(data, prep.state);
    } else {
      state = createNewState(data, { username, slot });
    }
  } catch (err) {
    if (err instanceof SaveVersionError || err?.code === 'save-newer') {
      try { recordError(err, 'load-save'); } catch { /* ignore */ }
      console.warn('[PixelFarmer] refused newer-version save:', err.message);
      screens?.showLoadError?.(err.message || 'This save is from a newer version of Pixel Farmer.');
      return;
    }
    throw err;
  }
  currentUser = username;
  currentSlot = slot;
  // Persist new farms immediately, and also right after a migration so the
  // upgraded saveVersion sticks without waiting for the next autosave.
  if (!rawState || migratedFrom) {
    const res = Save.writeSlotResult(username, slot, state);
    if (!res.ok) warnStorage(res.message, true);
  }
  ensurePersistentStorage();

  const reduced = isReducedMotion();
  game = new Game(data, state);
  game.setReducedMotion(reduced);
  feedback = createWorldFx({ data, getGame: () => game,
    onSound: (name) => audio.play(name), reducedMotion: reduced, quality: settings.renderQuality });
  fx = feedback.items;
  wireGame(game);

  if (!renderer) {
    const minimap = document.getElementById('minimap');
    renderer = createRenderer(document.getElementById('game-canvas'), data, {
      minimap,
      reducedMotion: reduced,
      quality: settings.renderQuality,
      playerSheet: loadedSheet,
      playerIdleSheet: loadedIdle,
      playerToolSheet: loadedTools,
      playerFishingSheet: loadedFishing,
      npcSheets: loadedNpcs,
      itemAtlas: loadedItems,
      zoom: settings.zoom,
      textScale: Save.TEXT_SIZE_SCALE[settings.textSize] || 1
    });
    input.attachCanvas(document.getElementById('game-canvas'));
  }
  screens.showGame();
  input.setEnabled(true);
  renderer.setZoom?.(settings.zoom);
  renderer.resize(true);
  ui.refresh();
  ui.showSaveReminderIfNeeded(!document.hidden);
  ui.showDay({ day: state.time.day, season: game.seasonName(), weather: state.weather });
  if (migratedFrom) {
    ui.toast(`Save upgraded to v${SAVE_VERSION} (was v${migratedFrom}). A rollback copy of the old save was kept.`, 'warn');
    if (rollbackFailed) ui.toast('Warning: the rollback copy could not be stored (browser storage may be full). Export a backup from Menu → Backup / Import.', 'warn');
  }
  ui.toast(opts.imported
    ? `Save imported into Slot ${slot + 1}.`
    : rawState
      ? `Welcome back to your farm. Today's weather: ${game.weatherLabel()}.`
      : 'Your farm is overgrown! Phase 1: clear space with your tools (1-9), then till and plant. Press G for Farm Goals.');
  // "What's new" notice: shown once after an update (Phase 14).
  if (pendingWhatsNew.length) {
    try {
      ui.showWhatsNew(pendingWhatsNew);
      markSeen();
    } catch { /* never block the game on the notice */ }
  }
  if (loadedItems?.warning && !itemAtlasWarningShown) {
    itemAtlasWarningShown = true;
    ui.toast(`Item atlas fallback — broken IDs: ${loadedItems.brokenIds.join(', ')}`, 'warn');
  }
  if (!document.hidden) startLoop();
}

// ---- fixed-timestep loop ---------------------------------------------------
function frame(ts) {
  if (!running || !game || crashed) return;
  try {
    const dt = Math.min(0.25, (ts - lastTs) / 1000 || 0);
    lastTs = ts;
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 8) {
      // Re-read each step: the impact itself may open a level-up panel.
      if (!ui.isPanelOpen()) {
        game.tick(STEP); // includes the tool timeline; no wall-clock timers
        if (!ui.isPanelOpen()) input.tick(STEP);
        if (!ui.isPanelOpen()) updateFx(STEP);
      }
      acc -= STEP;
      steps++;
    }
    hudTimer += dt;
    if (hudTimer >= 0.2) { hudTimer = 0; ui.refreshClock(); }
    renderer.render(game, ts / 1000, fx);
    ui.syncFishing?.(game, ts / 1000);
    raf = requestAnimationFrame(frame);
  } catch (err) {
    showCrashScreen(err);
  }
}

function startLoop() {
  if (running || crashed) return;
  running = true;
  lastTs = performance.now();
  acc = 0;
  raf = requestAnimationFrame(frame);
}
function stopLoop() {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

// ---- boot ------------------------------------------------------------------
async function boot() {
  data = await loadData();
  settings = Save.loadSettings();
  // Relative URL, started here and resolved before the first game frame.
  sheet = loadFarmerSheet();
  idleSheet = loadFarmerSheet({ src: './assets/sprites/farmer_idle.png' });
  toolSheet = loadFarmerSheet({ layout: FARMER_TOOLS_SHEET });
  fishingSheet = loadFarmerSheet({ layout: FISHING_SHEET });
  npcSheets = loadNpcSheets();
  itemAtlas = loadItemAtlas(data).then(atlas=>{
    setItemAtlasStatus(atlas);
    document.body.classList.toggle('item-atlas-ready',!!atlas.ready);
    return atlas;
  });
  document.body.classList.toggle('reduced-motion', isReducedMotion());
  reducedMotionMq?.addEventListener?.('change', () => {
    const reduced = isReducedMotion();
    document.body.classList.toggle('reduced-motion', reduced);
    renderer?.setReducedMotion?.(reduced);
    feedback?.setReducedMotion?.(reduced);
    game?.setReducedMotion?.(reduced);
    homepage?.refresh?.();
  });
  applyTextSize(settings.textSize);
  applyMobileSettings();

  audio = createAudio(settings);
  homepage = createHomepage(document.getElementById('home-canvas'), settings);

  pwa = createPwa({
    onBeforeReload: () => saveNow(true),
    onToast: (msg) => ui?.toast?.(msg)
  });

  const storageCheck = Save.isStorageAvailable();
  if (storageCheck.ok) ensurePersistentStorage();

  ui = createUI({
    getGame: () => game,
    settings,
    audio,
    pwa,
    onSave: (silent) => saveNow(silent),
    onLogout,
    onOpenSlots,
    onImportSave,
    getSlotInfo: () => ({ username: currentUser || Auth.GUEST_USER, slot: currentSlot }),
    isGuest: () => Auth.isGuest(),
    onSettingsChange,
    setInputEnabled: (v) => input?.setEnabled(v)
  });

  input = createInput({
    getGame: () => game,
    getUI: () => ui,
    getRenderer: () => renderer,
    getSettings: () => settings
  });
  input.attachTouch(document.getElementById('touch-controls'));
  input.attachJoystick(document.getElementById('touch-joystick-zone'), document.getElementById('game-canvas'));
  input.attachGameGuards(document.getElementById('screen-game'));

  screens = createScreens({
    onStartGame: startGame,
    onPlayGuest,
    onLeaveGame: stopLoop,
    setHomepageRunning: (v) => homepage.setRunning(v),
    seasons: data.config.time.seasons,
    getData: () => data
  });

  screens.showAuth();
  if (!storageCheck.ok) screens.showStorageWarning(storageCheck.message);
  ui.syncLayoutUI();
  pwa.syncDOM();
  pwa.registerServiceWorker();

  // Unlock Web Audio on the first user gesture (required on iOS Safari & Android Chrome)
  // and re-unlock after OS interruptions when returning from background.
  const unlockAudio = () => {
    if (!document.hidden) audio?.unlock?.();
  };
  document.addEventListener('pointerdown', unlockAudio, { passive: true, capture: true });
  document.addEventListener('touchstart', unlockAudio, { passive: true, capture: true });
  document.addEventListener('keydown', unlockAudio, { passive: true, capture: true });

  window.addEventListener('resize', () => handleViewportChange(false));
  window.addEventListener('orientationchange', () => {
    handleViewportChange(true);
    requestAnimationFrame(() => handleViewportChange(true));
    setTimeout(() => handleViewportChange(true), 180);
  });
  window.visualViewport?.addEventListener('resize', () => handleViewportChange(true));
  document.addEventListener('fullscreenchange', () => handleViewportChange(true));
  document.addEventListener('webkitfullscreenchange', () => handleViewportChange(true));
  if (window.ResizeObserver) {
    const ro = new window.ResizeObserver(() => handleViewportChange(false));
    ro.observe(document.getElementById('stage'));
  }

  function pauseForBackground() {
    saveNow(true);
    input?.reset?.();
    stopLoop();
    audio?.suspend?.();
    homepage?.setRunning(false);
  }
  function resumeFromBackground() {
    if (document.hidden || crashed) return;
    if (game) {
      audio?.resume?.();
      startLoop();
      renderer?.resize?.(false);
    } else {
      homepage?.setRunning(true);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseForBackground();
    else resumeFromBackground();
  });
  window.addEventListener('pagehide', pauseForBackground);
  window.addEventListener('beforeunload', () => saveNow(true));
  window.addEventListener('blur', () => input?.reset?.());
}

function installGlobalErrorHandlers() {
  document.getElementById('btn-crash-reload')?.addEventListener('click', () => window.location.reload());
  document.getElementById('btn-crash-copy')?.addEventListener('click', () => {
    const detail = document.getElementById('crash-detail')?.textContent || 'Unknown error';
    Save.copyTextToClipboard(`Pixel Farmer error: ${detail}`).then((ok) => {
      const btn = document.getElementById('btn-crash-copy');
      if (btn) btn.textContent = ok ? 'Copied details' : 'Copy unavailable';
    });
  });
  // Privacy-first debug report: version, browser, screen size and the local
  // error log only. No save contents, no personal data, nothing is sent.
  document.getElementById('btn-crash-debug')?.addEventListener('click', () => {
    const detail = document.getElementById('crash-detail')?.textContent || '';
    const info = buildDebugInfo({ extra: detail ? `Crash: ${detail}` : '' });
    Save.copyTextToClipboard(info).then((ok) => {
      const btn = document.getElementById('btn-crash-debug');
      if (btn) btn.textContent = ok ? 'Copied debug info' : 'Copy unavailable';
    });
  });
  window.addEventListener('error', (event) => {
    const msg = String(event?.message || '');
    if (msg.includes('ResizeObserver loop')) return;
    if (event?.error || msg) showCrashScreen(event.error || msg);
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (event?.reason) showCrashScreen(event.reason);
  });
}

installGlobalErrorHandlers();
boot().catch(showCrashScreen);
