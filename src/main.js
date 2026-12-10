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
import { loadFarmerSheet } from './art/sheets.js';
import { FARMER_TOOLS_SHEET } from './art/farmer-tools.js';
import * as Save from './save.js';
import * as Auth from './auth.js';

const STEP = 1 / 60;

let data = null;
let settings = null;
let audio = null;
let homepage = null;
let renderer = null;
let input = null;
let ui = null;
let screens = null;
let game = null;
let sheet = null;
let idleSheet = null;
let toolSheet = null;
let currentUser = null;
let currentSlot = 0;

let fx = [];
let raf = 0;
let lastTs = 0;
let acc = 0;
let hudTimer = 0;
let running = false;

// ---- visual feedback -------------------------------------------------------
function addFx(e) {
  const g = game;
  if (!g) return;
  const x = e.x ?? g.s.player.x;
  const y = e.y ?? g.s.player.y;
  const cfg = data.config.fx;
  if (e.kind === 'cursor') {
    fx.push({ x, y, kind: 'cursor', life: 0.85, maxLife: 0.85 });
    return;
  }
  if (e.kind === 'swing') {
    fx.push({ kind: 'swing', tool: e.tool, life: 0.3, maxLife: 0.3 });
    return;
  }
  if (e.text) {
    fx.push({ x: x + 0.5, y: y - 0.15, text: e.text, kind: e.kind || 'text', life: cfg.floatLife, maxLife: cfg.floatLife, vy: -0.75 });
    return;
  }
  const n = e.kind === 'water' ? 8 : e.kind === 'harvest' ? 10
    : e.kind === 'chip' ? 7 : e.kind === 'spark' ? 7 : e.kind === 'leaf' ? 6 : 5;
  for (let i = 0; i < n; i++) {
    fx.push({
      x: x + 0.5, y: y + 0.5, kind: e.kind,
      ox: (Math.random() - 0.5) * 11,
      oy: (Math.random() - 0.5) * 9,
      vx: (Math.random() - 0.5) * 0.35,
      vy: e.kind === 'water' ? 0.5 + Math.random() * 0.5 : -0.5 - Math.random() * 0.7,
      life: cfg.particleLife, maxLife: cfg.particleLife
    });
  }
}

function updateFx(dt) {
  for (const f of fx) {
    f.life -= dt;
    if (!settings.reducedMotion) {
      f.x += (f.vx || 0) * dt;
      f.y += (f.vy || 0) * dt;
    }
  }
  fx = fx.filter((f) => f.life > 0);
}

// ---- persistence -----------------------------------------------------------
function saveNow(silent = true, message = '') {
  if (!game || !currentUser) return false;
  const ok = Save.writeSlot(currentUser, currentSlot, game.toJSON());
  if (ok && !silent) ui.toast('Game saved.');
  if (ok && message) ui.toast(message);
  return ok;
}

function onSettingsChange() {
  Save.saveSettings(settings);
  document.body.classList.toggle('reduced-motion', !!settings.reducedMotion);
  renderer?.setReducedMotion?.(settings.reducedMotion);
  // Zoom applies immediately: the renderer re-measures and re-scales in place.
  renderer?.setZoom?.(settings.zoom);
  homepage?.refresh();
}

function onLogout() {
  saveNow(true);
  while (ui.isPanelOpen()) ui.closePanel();
  audio?.stopAmbient();
  Auth.logout();
  stopLoop();
  game = null;
  fx = [];
  input.setEnabled(true);
  screens.showAuth();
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
  g.on('levelup', (info) => ui.showLevelUp(info));
  g.on('day', (d) => ui.showDay({ ...d.info, weather: d.weather }));
  g.on('rebirth', () => ui.refresh());
}

async function startGame(username, slot, rawState) {
  // The sheet load starts at boot; wait for it before the first game frame so
  // the farmer never pops in from the fallback. It always resolves.
  const loadedSheet = sheet ? await sheet.catch(() => null) : null;
  const loadedIdle = idleSheet ? await idleSheet.catch(() => null) : null;
  const loadedTools = toolSheet ? await toolSheet.catch(() => null) : null;
  currentUser = username;
  currentSlot = slot;
  const state = rawState
    ? sanitizeState(data, rawState)
    : createNewState(data, { username, slot });
  if (!rawState) Save.writeSlot(username, slot, state);

  game = new Game(data, state);
  wireGame(game);
  fx = [];

  if (!renderer) {
    const minimap = document.getElementById('minimap');
    renderer = createRenderer(document.getElementById('game-canvas'), data, {
      minimap,
      reducedMotion: !!settings.reducedMotion,
      playerSheet: loadedSheet,
      playerIdleSheet: loadedIdle,
      playerToolSheet: loadedTools,
      zoom: settings.zoom
    });
    input.attachCanvas(document.getElementById('game-canvas'));
  }
  screens.showGame();
  input.setEnabled(true);
  renderer.setZoom?.(settings.zoom);
  renderer.resize(true);
  ui.refresh();
  ui.showDay({ day: state.time.day, season: game.seasonName(), weather: state.weather });
  ui.toast(rawState
    ? `Welcome back to your farm. Today's weather: ${game.weatherLabel()}.`
    : 'Your farm is overgrown! Phase 1: clear space with your tools (1-7), then till and plant. Press G for Farm Goals.');
  startLoop();
}

// ---- fixed-timestep loop ---------------------------------------------------
function frame(ts) {
  if (!running || !game) return;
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
  raf = requestAnimationFrame(frame);
}

function startLoop() {
  if (running) return;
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
  document.body.classList.toggle('reduced-motion', !!settings.reducedMotion);

  audio = createAudio(settings);
  homepage = createHomepage(document.getElementById('home-canvas'), settings);

  ui = createUI({
    getGame: () => game,
    settings,
    audio,
    onSave: (silent) => saveNow(silent),
    onLogout,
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

  screens = createScreens({
    onStartGame: startGame,
    onLeaveGame: stopLoop,
    setHomepageRunning: (v) => homepage.setRunning(v),
    seasons: data.config.time.seasons
  });

  screens.showAuth();

  window.addEventListener('resize', () => {
    homepage.resize();
    renderer?.resize();
  });
  if (window.ResizeObserver) {
    const ro = new window.ResizeObserver(() => renderer?.resize());
    ro.observe(document.getElementById('stage'));
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(true); });
  window.addEventListener('beforeunload', () => saveNow(true));
}

boot().catch((err) => {
  console.error('[PixelFarmer] startup failed', err);
  const card = document.querySelector('.auth-card');
  if (card) {
    const p = document.createElement('p');
    p.className = 'field-error visible';
    p.textContent = `Could not start: ${err.message}`;
    card.appendChild(p);
  }
});
