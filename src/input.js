// Keyboard-first input, plus mouse clicking on nearby tiles and a basic
// touch D-pad (stretch goal). Movement is sampled by the fixed-timestep loop.

import { clamp } from './util.js';

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0]
};

export function createInput({ getGame, getUI, getRenderer, getSettings }) {
  const keys = new Set();
  const touch = { x: 0, y: 0 };
  let enabled = true;
  let cleanup = [];

  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanup.push(() => target.removeEventListener(type, fn, opts));
  };

  on(window, 'keydown', (e) => {
    const ui = getUI();
    const g = getGame();
    if (!ui || !g) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (e.code === 'Escape') {
      e.preventDefault();
      ui.handleEscape();
      return;
    }
    if (!enabled) return;

    if (e.code in MOVE_KEYS) {
      keys.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.repeat) return;

    if (/^Digit[1-9]$/.test(e.code)) {
      g.setTool(Number(e.code.slice(5)) - 1);
      e.preventDefault();
      return;
    }
    if (e.code === 'Digit0' || e.code === 'Backspace') {
      g.unequip();
      e.preventDefault();
      return;
    }
    switch (e.code) {
      case 'KeyE': case 'Space': g.requestInteract(); e.preventDefault(); break;
      case 'KeyI': ui.togglePanel('inventory'); e.preventDefault(); break;
      case 'KeyJ': ui.togglePanel('journal'); e.preventDefault(); break;
      case 'KeyR': ui.togglePanel('requests'); e.preventDefault(); break;
      case 'KeyG': ui.togglePanel('goals'); e.preventDefault(); break;
      case 'KeyC': ui.togglePanel('compost'); e.preventDefault(); break;
      case 'KeyM': ui.togglePanel('market'); e.preventDefault(); break;
      case 'KeyB': ui.togglePanel('rebirth'); e.preventDefault(); break;
      case 'KeyN': ui.togglePanel('sleep'); e.preventDefault(); break;
      case 'KeyQ': g.drinkEnergy(); e.preventDefault(); break;
      case 'KeyP': ui.openPanel('pause'); e.preventDefault(); break;
      default: break;
    }
  });

  on(window, 'keyup', (e) => { keys.delete(e.code); });
  on(window, 'blur', () => { keys.clear(); touch.x = 0; touch.y = 0; });

  function attachCanvas(canvas) {
    on(canvas, 'pointerdown', (e) => {
      if (!enabled) return;
      const g = getGame();
      const r = getRenderer();
      if (!g || !r) return;
      const rect = canvas.getBoundingClientRect();
      const tile = r.screenToTile(e.clientX - rect.left, e.clientY - rect.top);
      if (tile) g.requestInteractAt(tile.x, tile.y);
    });
    on(canvas, 'pointermove', (e) => {
      const r = getRenderer();
      if (!r || !r.setHoverTile) return;
      if (!enabled || e.pointerType === 'touch') { r.setHoverTile(null); return; }
      const rect = canvas.getBoundingClientRect();
      r.setHoverTile(r.screenToTile(e.clientX - rect.left, e.clientY - rect.top));
    });
    on(canvas, 'pointerleave', () => {
      getRenderer()?.setHoverTile?.(null);
    });
  }

  function attachTouch(container) {
    if (!container) return;
    on(container, 'pointerdown', (e) => {
      const btn = e.target.closest('[data-touch]');
      if (!btn || !enabled) return;
      e.preventDefault();
      const g = getGame();
      if (!g) return;
      const kind = btn.dataset.touch;
      if (kind === 'act') { g.requestInteract(); return; }
      if (kind === 'drink') { g.drinkEnergy(); return; }
      if (kind === 'hands') { g.unequip(); return; }
      if (kind === 'tool') { g.cycleHotbar(1); return; }
      const dirs = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
      const d = dirs[kind];
      if (d) { touch.x = d[0]; touch.y = d[1]; btn.setPointerCapture?.(e.pointerId); }
    });
    const release = () => { touch.x = 0; touch.y = 0; };
    on(container, 'pointerup', release);
    on(container, 'pointercancel', release);
    on(container, 'lostpointercapture', release);
    // Window-level fallbacks stop movement even if capture is lost or release
    // occurs outside the control container.
    on(window, 'pointerup', release);
    on(window, 'pointercancel', release);
  }

  function tick(dt) {
    if (!enabled) return;
    const g = getGame();
    if (!g) return;
    let dx = 0;
    let dy = 0;
    for (const code of keys) {
      const v = MOVE_KEYS[code];
      if (v) { dx += v[0]; dy += v[1]; }
    }
    dx += touch.x;
    dy += touch.y;
    dx = clamp(dx, -1, 1);
    dy = clamp(dy, -1, 1);
    if (dx || dy) g.move(dx, dy, dt);
  }

  function setEnabled(v) {
    enabled = !!v;
    if (!enabled) { keys.clear(); touch.x = 0; touch.y = 0; getRenderer()?.setHoverTile?.(null); }
  }

  function destroy() {
    cleanup.forEach((fn) => fn());
    cleanup = [];
    keys.clear();
  }

  // Reduced motion is a display preference, but keep it available here too.
  function reducedMotion() {
    return !!(getSettings?.().reducedMotion);
  }

  return { tick, setEnabled, attachCanvas, attachTouch, destroy, reducedMotion, isEnabled: () => enabled };
}
