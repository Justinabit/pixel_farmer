// Mobile layout, touch controls, safe areas, compact hotbar labels, minimap
// auto-visibility, and settings migration (Phase 9).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { createNewState } from '../src/state.js';
import { describeHotbarSlot } from '../src/systems/hotbar.js';
import {
  normalizeSettings,
  isValidTouchMode,
  isValidMinimapMode,
  resolveMinimapVisible,
  TOUCH_MODES,
  MINIMAP_MODES
} from '../src/save.js';
import { dpadVector, joystickVector, createInput } from '../src/input.js';
import { touchModeControlsHTML, minimapControlsHTML } from '../src/ui.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));

const mainCss = read('styles/main.css');
const iconsCss = read('styles/ui-icons.css');
const indexHtml = read('index.html');
const mainJs = read('src/main.js');
const rendererJs = read('src/renderer.js');

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- mobile layout & touch controls (Phase 9) ----------------------');

// 1. Settings validation & defaults (touchMode, leftHanded, minimap).
eq(TOUCH_MODES, ['dpad', 'joystick'], 'two touch modes supported');
eq(MINIMAP_MODES, ['auto', 'on', 'off'], 'three minimap modes supported');
ok(isValidTouchMode('dpad') && isValidTouchMode('joystick') && !isValidTouchMode('tilt'), 'touch mode validation');
ok(isValidMinimapMode('auto') && isValidMinimapMode('on') && isValidMinimapMode('off') && !isValidMinimapMode('mini'), 'minimap mode validation');
const migrated = normalizeSettings({ volume: 0.4 }, 390);
eq(migrated.touchMode, 'dpad', 'legacy settings default to dpad');
eq(migrated.leftHanded, false, 'legacy settings default to right-handed');
eq(migrated.minimap, 'auto', 'legacy settings default to auto minimap');
const custom = normalizeSettings({ touchMode: 'joystick', leftHanded: 1, minimap: 'on' }, 390);
eq(custom.touchMode, 'joystick', 'valid joystick mode preserved');
eq(custom.leftHanded, true, 'leftHanded coerced to boolean');
eq(custom.minimap, 'on', 'valid minimap mode preserved');
const bogus = normalizeSettings({ touchMode: 'bogus', minimap: 'bogus' }, 1280);
eq(bogus.touchMode, 'dpad', 'invalid touch mode falls back to dpad');
eq(bogus.minimap, 'auto', 'invalid minimap mode falls back to auto');

// 2. Minimap auto-visibility hides on phones and shows on tablet/desktop.
eq(resolveMinimapVisible('auto', 390, 844), false, 'minimap hidden by default on portrait phone (390x844)');
eq(resolveMinimapVisible('auto', 360, 640), false, 'minimap hidden by default on compact phone (360x640)');
eq(resolveMinimapVisible('auto', 844, 390), false, 'minimap hidden by default on landscape phone (844x390)');
eq(resolveMinimapVisible('auto', 810, 1080), true, 'minimap visible by default on portrait tablet (810x1080)');
eq(resolveMinimapVisible('auto', 1280, 720), true, 'minimap visible by default on desktop (1280x720)');
eq(resolveMinimapVisible('on', 360, 640), true, 'minimap "on" overrides small screen');
eq(resolveMinimapVisible('off', 1280, 720), false, 'minimap "off" overrides desktop');

// 3. Settings HTML helpers.
const tmHtml = touchModeControlsHTML({ touchMode: 'joystick' });
ok(tmHtml.includes('D-pad') && tmHtml.includes('Floating joystick'), 'touch mode controls render both labels');
ok(/data-mode="joystick" aria-pressed="true"/.test(tmHtml), 'active touch mode sets aria-pressed=true');
const mmHtml = minimapControlsHTML({ minimap: 'off' });
ok(mmHtml.includes('Auto') && mmHtml.includes('Show') && mmHtml.includes('Hide'), 'minimap controls render all labels');
ok(/data-mode="off" aria-pressed="true"/.test(mmHtml), 'active minimap mode sets aria-pressed=true');

// 4. Compact hotbar labels prevent overflow on portrait phones without dropping full names.
const st = createNewState(data, { username: 'mob', slot: 0 });
const can = describeHotbarSlot(data, st, 'wateringCan', 3);
eq(can.label, 'Watering Can', 'desktop label remains Watering Can');
eq(can.compactLabel, 'Can', 'compact label shortens Watering Can to Can');
eq(describeHotbarSlot(data, st, 'energyDrink', 8).compactLabel, 'Drink', 'Energy Drink -> Drink');
eq(describeHotbarSlot(data, st, 'sprinkler:improved', 7).compactLabel, 'Impr.', 'Improved Sprinkler -> Impr.');
eq(describeHotbarSlot(data, st, 'sprinkler:advanced', 7).compactLabel, 'Adv.', 'Advanced Sprinkler -> Adv.');
eq(describeHotbarSlot(data, st, 'seed', 5).compactLabel, 'Seeds', 'Seed Bag -> Seeds');
eq(describeHotbarSlot(data, st, 'fertilizer', 6).compactLabel, 'Fert.', 'Fertilizer -> Fert.');
eq(describeHotbarSlot(data, st, null, 0).compactLabel, '—', 'Empty slot -> dash');
for (const crop of data.crops) {
  const slot = describeHotbarSlot(data, st, `seed:${crop.id}`, 0);
  ok(slot.compactLabel.length <= 6, `crop ${crop.id} compactLabel "${slot.compactLabel}" fits in <= 6 chars`);
}

// 5. 8-way D-pad math (cardinals, diagonals, deadzone).
eq(dpadVector(0, 0, 72), { x: 0, y: 0 }, 'D-pad center is deadzone');
eq(dpadVector(5, -5, 72), { x: 0, y: 0 }, 'D-pad small jitter stays in deadzone');
eq(dpadVector(40, 0, 72), { x: 1, y: 0 }, 'D-pad right');
eq(dpadVector(-40, 0, 72), { x: -1, y: 0 }, 'D-pad left');
eq(dpadVector(0, -40, 72), { x: 0, y: -1 }, 'D-pad up');
eq(dpadVector(0, 40, 72), { x: 0, y: 1 }, 'D-pad down');
eq(dpadVector(35, -35, 72), { x: 1, y: -1 }, 'D-pad diagonal up-right');
eq(dpadVector(-35, 35, 72), { x: -1, y: 1 }, 'D-pad diagonal down-left');

// 6. Floating joystick vector math.
eq(joystickVector(1, 1, 42), { x: 0, y: 0, px: 0, py: 0 }, 'joystick deadzone');
const jDiag = joystickVector(42, 42, 42);
ok(Math.abs(Math.hypot(jDiag.x, jDiag.y) - 1) < 1e-6, 'joystick clamps magnitude to 1 on diagonal drag');
ok(jDiag.x > 0 && jDiag.y > 0, 'joystick preserves diagonal direction');
ok(Math.abs(Math.hypot(jDiag.px, jDiag.py) - 42) < 1e-6, 'joystick knob pixel offset clamped to maxRadius');

// 7. Multi-touch pointer isolation & floating joystick tap-through.
{
  const makeEmitter = () => {
    const map = new Map();
    return {
      addEventListener: (t, fn) => { if (!map.has(t)) map.set(t, []); map.get(t).push(fn); },
      removeEventListener: (t, fn) => { map.set(t, (map.get(t) || []).filter((f) => f !== fn)); },
      emit: (t, e) => { for (const fn of [...(map.get(t) || [])]) fn(e); }
    };
  };
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const win = makeEmitter();
  globalThis.window = win;
  globalThis.document = { activeElement: null };

  const moves = [];
  const interacts = [];
  let acts = 0;
  const settings = { touchMode: 'dpad' };
  const input = createInput({
    getGame: () => ({
      move: (dx, dy) => moves.push([dx, dy]),
      requestInteract: () => { acts++; },
      requestInteractAt: (x, y) => interacts.push([x, y]),
      drinkEnergy: () => {},
      unequip: () => {},
      cycleHotbar: () => {}
    }),
    getUI: () => ({}),
    getRenderer: () => ({
      screenToTile: (sx, sy) => ({ x: Math.floor(sx / 32), y: Math.floor(sy / 32) }),
      setHoverTile: () => {}
    }),
    getSettings: () => settings
  });

  const dpad = {
    ...makeEmitter(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 144, height: 144 }),
    contains: (el) => el === dpadBtn,
    querySelectorAll: () => [],
    setPointerCapture: () => {}
  };
  const dpadBtn = { dataset: { touch: 'right' }, closest: () => dpadBtn };
  const actBtn = { dataset: { touch: 'act' }, closest: () => actBtn };
  const container = { ...makeEmitter(), querySelector: (sel) => (sel === '.dpad' ? dpad : null) };
  input.attachTouch(container);

  // Press D-pad diagonal NE with pointer 1, then tap ACT with pointer 2 and release pointer 2.
  container.emit('pointerdown', { pointerId: 1, clientX: 112, clientY: 32, target: dpadBtn, preventDefault() {} });
  container.emit('pointerdown', { pointerId: 2, clientX: 300, clientY: 300, target: actBtn, preventDefault() {} });
  win.emit('pointerup', { pointerId: 2, type: 'pointerup' });
  input.tick(1 / 60);
  eq(acts, 1, 'ACT button fired once');
  eq(moves.at(-1), [1, -1], 'releasing ACT finger does not drop diagonal D-pad movement');
  win.emit('pointerup', { pointerId: 1, type: 'pointerup' });
  const before = moves.length;
  input.tick(1 / 60);
  eq(moves.length, before, 'releasing D-pad finger stops movement');

  // Floating joystick: drag moves, quick tap interacts with map tile.
  settings.touchMode = 'joystick';
  const joyBase = { style: {}, classList: { toggle() {}, add() {}, remove() {} } };
  const joyKnob = { style: {} };
  const zone = {
    ...makeEmitter(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 400 }),
    querySelector: (s) => (s === '#joystick-base' ? joyBase : s === '#joystick-knob' ? joyKnob : null),
    setPointerCapture: () => {}
  };
  const canvas = { ...makeEmitter(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }) };
  input.attachJoystick(zone, canvas);
  // Quick tap (< 10px drift) -> passes through to tile (3, 4).
  zone.emit('pointerdown', { pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 132, preventDefault() {} });
  zone.emit('pointerup', { pointerId: 10, pointerType: 'touch', type: 'pointerup', clientX: 103, clientY: 134 });
  eq(interacts.at(-1), [3, 4], 'quick tap inside joystick zone interacts with map tile');
  // Drag (>= 10px) -> moves player and does NOT trigger tile interaction.
  const interactCount = interacts.length;
  zone.emit('pointerdown', { pointerId: 11, pointerType: 'touch', clientX: 100, clientY: 200, preventDefault() {} });
  zone.emit('pointermove', { pointerId: 11, pointerType: 'touch', clientX: 142, clientY: 200, preventDefault() {} });
  input.tick(1 / 60);
  ok(moves.at(-1)[0] > 0.9 && Math.abs(moves.at(-1)[1]) < 0.01, 'dragging joystick moves player right');
  zone.emit('pointerup', { pointerId: 11, pointerType: 'touch', type: 'pointerup', clientX: 142, clientY: 200 });
  eq(interacts.length, interactCount, 'releasing dragged joystick does not fire accidental tap interaction');

  input.destroy();
  globalThis.window = prevWin;
  globalThis.document = prevDoc;
}

// 8. HTML/CSS contracts for Phase 9.
for (const icon of ['.icon-arrow-up', '.icon-arrow-down', '.icon-arrow-left', '.icon-arrow-right', '.icon-chev-left', '.icon-chev-right', '.icon-map', '.icon-fullscreen']) {
  ok(iconsCss.includes(icon), `ui-icons.css defines pixel icon ${icon}`);
}
for (const dir of ['up', 'left', 'right', 'down']) {
  ok(indexHtml.includes(`icon-arrow-${dir}`) && indexHtml.includes(`aria-label="Move ${dir}"`),
    `D-pad ${dir} uses pixel arrow icon and aria-label`);
}
ok(!/>UP<\/button>|>LT<\/button>|>RT<\/button>|>DN<\/button>/.test(indexHtml), 'D-pad no longer uses text UP/LT/RT/DN labels');
ok(indexHtml.includes('id="hotbar-prev"') && indexHtml.includes('id="hotbar-next"'), 'hotbar paging arrows exist in index.html');
ok(indexHtml.includes('id="hud-map-btn"') && indexHtml.includes('id="hud-fs-btn"'), 'minimap & fullscreen buttons exist in index.html');
ok(indexHtml.includes('id="touch-joystick-zone"') && indexHtml.includes('id="rotate-hint"'), 'joystick zone & rotate hint exist in index.html');
ok(indexHtml.includes('viewport-fit=cover'), 'viewport enables safe-area insets');
for (const inset of ['safe-area-inset-top', 'safe-area-inset-bottom', 'safe-area-inset-left', 'safe-area-inset-right']) {
  ok(mainCss.includes(`env(${inset})`), `main.css respects env(${inset})`);
}
ok(mainCss.includes('100dvh'), 'main.css uses 100dvh');
ok(mainCss.includes('touch-action: none') && mainCss.includes('-webkit-touch-callout: none') && mainCss.includes('overscroll-behavior: none'),
  'main.css suppresses browser zoom/scroll/callout inside game');
ok(mainCss.includes('body.left-handed') && mainCss.includes('body.touch-joystick'), 'main.css supports left-handed and floating joystick modes');
ok(mainCss.includes('max-height: 299px'), 'rotate hint only triggers on truly cramped viewports');
ok(mainJs.includes("'orientationchange'") && mainJs.includes('visualViewport'), 'main.js listens for orientation & visualViewport changes');
ok(rendererJs.includes("classList?.contains('hidden')"), 'renderer skips repainting hidden minimap');

console.log(`MOBILE LAYOUT: ${checks} ASSERTIONS PASSED\n`);
