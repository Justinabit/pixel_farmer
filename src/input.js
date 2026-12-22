// Keyboard-first input, plus mouse/touch clicking on nearby tiles, an 8-way
// diagonal touch D-pad, and an optional floating thumb joystick. Movement is
// sampled by the fixed-timestep loop. Multi-touch pointer IDs stay isolated so
// tapping action buttons never drops thumb movement.

import { clamp } from './util.js';

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0]
};

const DIRS = Object.freeze({
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0]
});

const TAP_MAX_DRIFT = 12;
const JOYSTICK_DRAG_THRESHOLD = 10;
const JOYSTICK_MAX_RADIUS = 42;

/** Convert a pointer offset from the D-pad center into an 8-way vector. */
export function dpadVector(dx, dy, radius) {
  const r = Math.max(12, Number(radius) || 48);
  const dist = Math.hypot(dx, dy);
  if (dist < r * 0.2) return { x: 0, y: 0 };
  const angle = Math.atan2(dy, dx);
  // 8 equal 45-degree sectors so diagonals trigger reliably on thumb slides.
  const sector = Math.round(angle / (Math.PI / 4));
  const rad = sector * (Math.PI / 4);
  const vx = Math.round(Math.cos(rad));
  const vy = Math.round(Math.sin(rad));
  return { x: vx, y: vy };
}

/** Convert a floating-joystick offset into a clamped vector in [-1, 1]. */
export function joystickVector(dx, dy, maxRadius = JOYSTICK_MAX_RADIUS) {
  const r = Math.max(10, Number(maxRadius) || JOYSTICK_MAX_RADIUS);
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return { x: 0, y: 0, px: 0, py: 0 };
  const clamped = Math.min(dist, r);
  const nx = dx / dist;
  const ny = dy / dist;
  const mag = clamped / r;
  return { x: nx * mag, y: ny * mag, px: nx * clamped, py: ny * clamped };
}

export function createInput({ getGame, getUI, getRenderer, getSettings, getCutscene }) {
  const keys = new Set();
  const touch = { x: 0, y: 0 };
  let dpadEl = null;
  let dpadPointerId = null;
  let joyZone = null;
  let joyBase = null;
  let joyKnob = null;
  let joyPointerId = null;
  let joyOrigin = null;
  let joyActive = false;
  let joyCanvas = null;
  let canvasTap = null;
  let enabled = true;
  let cleanup = [];

  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    cleanup.push(() => target.removeEventListener(type, fn, opts));
  };

  function setDpadPressed(vx, vy) {
    if (!dpadEl?.querySelectorAll) return;
    for (const btn of dpadEl.querySelectorAll('.dpad-btn')) {
      const k = btn.dataset.touch;
      const active = (k === 'up' && vy < 0) || (k === 'down' && vy > 0)
        || (k === 'left' && vx < 0) || (k === 'right' && vx > 0);
      btn.classList?.toggle('pressed', active);
    }
  }

  function clearDpad() {
    dpadPointerId = null;
    if (joyPointerId === null) { touch.x = 0; touch.y = 0; }
    setDpadPressed(0, 0);
  }

  function clearJoystick() {
    joyPointerId = null;
    joyOrigin = null;
    joyActive = false;
    if (dpadPointerId === null) { touch.x = 0; touch.y = 0; }
    if (joyBase) joyBase.classList?.remove('visible');
    if (joyKnob) joyKnob.style.transform = 'translate(-50%, -50%)';
  }

  function interactClientPoint(canvas, clientX, clientY) {
    if (!enabled || !canvas) return;
    const g = getGame();
    const r = getRenderer();
    if (!g || !r) return;
    const rect = canvas.getBoundingClientRect();
    const tile = r.screenToTile(clientX - rect.left, clientY - rect.top);
    if (tile) g.requestInteractAt(tile.x, tile.y);
  }

  const SKIP_KEYS = new Set(['Escape', 'Space', 'Enter', 'NumpadEnter']);
  on(window, 'keydown', (e) => {
    const dir = getCutscene?.();
    if (dir?.active) {
      // Phase 22: Skip keys are handled BEFORE the panel/input guards.
      if (SKIP_KEYS.has(e.code)) {
        e.preventDefault();
        if (!e.repeat) dir.pressSkip();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) { e.preventDefault(); dir.skip(); return; }
      e.preventDefault();
      return;
    }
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

  on(window, 'keyup', (e) => {
    keys.delete(e.code);
    if (SKIP_KEYS.has(e.code)) getCutscene?.()?.releaseSkip?.();
  });
  on(window, 'blur', () => { keys.clear(); canvasTap = null; clearDpad(); clearJoystick(); });

  function attachCanvas(canvas) {
    if (!canvas) return;
    joyCanvas = canvas;
    on(canvas, 'pointerdown', (e) => {
      if (!enabled) return;
      if (e.pointerType === 'touch') {
        if (e.isPrimary === false) { canvasTap = null; return; }
        e.preventDefault();
        canvasTap = { id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      if (e.button && e.button > 0) return;
      interactClientPoint(canvas, e.clientX, e.clientY);
    });
    on(canvas, 'pointermove', (e) => {
      if (canvasTap && e.pointerId === canvasTap.id) {
        if (Math.hypot(e.clientX - canvasTap.x, e.clientY - canvasTap.y) > TAP_MAX_DRIFT) {
          canvasTap = null;
        }
      }
      const r = getRenderer();
      if (!r || !r.setHoverTile) return;
      if (!enabled || e.pointerType === 'touch') { r.setHoverTile(null); return; }
      const rect = canvas.getBoundingClientRect();
      r.setHoverTile(r.screenToTile(e.clientX - rect.left, e.clientY - rect.top));
    });
    on(canvas, 'pointerup', (e) => {
      if (!canvasTap || e.pointerId !== canvasTap.id) return;
      const start = canvasTap;
      canvasTap = null;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) <= TAP_MAX_DRIFT) {
        interactClientPoint(canvas, e.clientX, e.clientY);
      }
    });
    on(canvas, 'pointercancel', (e) => {
      if (canvasTap && e.pointerId === canvasTap.id) canvasTap = null;
    });
    on(canvas, 'pointerleave', () => {
      getRenderer()?.setHoverTile?.(null);
    });
  }

  function updateDpadFromPointer(e, fallbackKind = null) {
    if (!dpadEl || !dpadEl.getBoundingClientRect) {
      const d = fallbackKind ? DIRS[fallbackKind] : null;
      if (d) { touch.x = d[0]; touch.y = d[1]; setDpadPressed(d[0], d[1]); }
      return;
    }
    const rect = dpadEl.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      const d = fallbackKind ? DIRS[fallbackKind] : null;
      if (d) { touch.x = d[0]; touch.y = d[1]; setDpadPressed(d[0], d[1]); }
      return;
    }
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const v = dpadVector(e.clientX - cx, e.clientY - cy, Math.min(rect.width, rect.height) / 2);
    touch.x = v.x;
    touch.y = v.y;
    setDpadPressed(v.x, v.y);
  }

  function attachTouch(container) {
    if (!container) return;
    dpadEl = container.querySelector?.('.dpad') || null;
    on(container, 'pointerdown', (e) => {
      if (!enabled) return;
      const btn = e.target.closest?.('[data-touch]');
      const kind = btn?.dataset?.touch;
      if (kind === 'act' || kind === 'drink' || kind === 'hands' || kind === 'tool') {
        e.preventDefault();
        const g = getGame();
        if (!g) return;
        if (kind === 'act') g.requestInteract();
        else if (kind === 'drink') g.drinkEnergy();
        else if (kind === 'hands') g.unequip();
        else if (kind === 'tool') g.cycleHotbar(1);
        return;
      }
      const inDpad = dpadEl ? (dpadEl === e.target || dpadEl.contains?.(e.target)) : !!DIRS[kind];
      if (!inDpad) return;
      e.preventDefault();
      dpadPointerId = e.pointerId ?? 0;
      try { (dpadEl || btn)?.setPointerCapture?.(e.pointerId); } catch {}
      updateDpadFromPointer(e, kind);
    });
    on(container, 'pointermove', (e) => {
      if (dpadPointerId === null || (e.pointerId ?? 0) !== dpadPointerId) return;
      if (!enabled) { clearDpad(); return; }
      e.preventDefault();
      updateDpadFromPointer(e);
    });
    const releaseDpad = (e) => {
      if (dpadPointerId === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== dpadPointerId) return;
      clearDpad();
    };
    on(container, 'pointerup', releaseDpad);
    on(container, 'pointercancel', releaseDpad);
    on(container, 'lostpointercapture', releaseDpad);
    on(window, 'pointerup', releaseDpad);
    on(window, 'pointercancel', releaseDpad);
  }

  /** Floating thumb joystick: appears where the thumb drags; quick taps pass through to map interaction. */
  function attachJoystick(zone, canvas) {
    if (!zone) return;
    joyZone = zone;
    joyBase = zone.querySelector?.('#joystick-base') || null;
    joyKnob = zone.querySelector?.('#joystick-knob') || null;
    if (canvas) joyCanvas = canvas;

    on(zone, 'pointerdown', (e) => {
      if (!enabled || joyPointerId !== null) return;
      if (e.pointerType === 'mouse' && e.button > 0) return;
      if (getSettings?.().touchMode !== 'joystick') return;
      e.preventDefault();
      joyPointerId = e.pointerId ?? 0;
      joyOrigin = { x: e.clientX, y: e.clientY };
      joyActive = false;
      try { zone.setPointerCapture?.(e.pointerId); } catch {}
    });
    on(zone, 'pointermove', (e) => {
      if (joyPointerId === null || (e.pointerId ?? 0) !== joyPointerId || !joyOrigin) return;
      if (!enabled) { clearJoystick(); return; }
      const dx = e.clientX - joyOrigin.x;
      const dy = e.clientY - joyOrigin.y;
      if (!joyActive && Math.hypot(dx, dy) >= JOYSTICK_DRAG_THRESHOLD) {
        joyActive = true;
        if (joyBase) {
          const rect = zone.getBoundingClientRect();
          joyBase.style.left = `${joyOrigin.x - rect.left}px`;
          joyBase.style.top = `${joyOrigin.y - rect.top}px`;
          joyBase.classList?.add('visible');
        }
      }
      if (!joyActive) return;
      e.preventDefault();
      const v = joystickVector(dx, dy, JOYSTICK_MAX_RADIUS);
      touch.x = v.x;
      touch.y = v.y;
      if (joyKnob) {
        joyKnob.style.transform = `translate(calc(-50% + ${v.px.toFixed(1)}px), calc(-50% + ${v.py.toFixed(1)}px))`;
      }
    });
    const releaseJoy = (e) => {
      if (joyPointerId === null) return;
      if (e && e.pointerId !== undefined && e.pointerId !== joyPointerId) return;
      const wasActive = joyActive;
      const origin = joyOrigin;
      const cx = e?.clientX ?? origin?.x;
      const cy = e?.clientY ?? origin?.y;
      const isCancel = e?.type === 'pointercancel';
      clearJoystick();
      if (!wasActive && !isCancel && origin && Math.hypot(cx - origin.x, cy - origin.y) <= TAP_MAX_DRIFT) {
        interactClientPoint(joyCanvas, cx, cy);
      }
    };
    on(zone, 'pointerup', releaseJoy);
    on(zone, 'pointercancel', releaseJoy);
    on(zone, 'lostpointercapture', releaseJoy);
    on(window, 'pointerup', releaseJoy);
    on(window, 'pointercancel', releaseJoy);
  }

  /** Suppress long-press context menu & Safari pinch gesture inside the active game container. */
  function attachGameGuards(root) {
    if (!root) return;
    on(root, 'contextmenu', (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
    });
    on(root, 'gesturestart', (e) => e.preventDefault(), { passive: false });
    on(root, 'gesturechange', (e) => e.preventDefault(), { passive: false });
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

  function reset() {
    keys.clear();
    canvasTap = null;
    clearDpad();
    clearJoystick();
    getRenderer()?.setHoverTile?.(null);
  }

  function setEnabled(v) {
    enabled = !!v;
    if (!enabled) reset();
  }

  function destroy() {
    cleanup.forEach((fn) => fn());
    cleanup = [];
    keys.clear();
    canvasTap = null;
    clearDpad();
    clearJoystick();
  }

  // Reduced motion is a display preference, but keep it available here too.
  function reducedMotion() {
    return !!(getSettings?.().reducedMotion);
  }

  return {
    tick, reset, setEnabled, attachCanvas, attachTouch, attachJoystick, attachGameGuards,
    destroy, reducedMotion, isEnabled: () => enabled
  };
}
