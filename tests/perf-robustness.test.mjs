// Performance, DPR/canvas cap, render quality, crash screen & accessibility (Phase 12).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { effectiveDpr, isPhoneViewport } from '../src/art/view.js';
import { hexToRgb, alphaOf } from '../src/theme.js';
import { normalizeSettings, isValidRenderQuality, RENDER_QUALITIES } from '../src/save.js';
import { qualityControlsHTML } from '../src/ui.js';
import { buildData } from '../src/config.js';
import { createWorldFx } from '../src/systems/world-fx.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- performance, DPR cap, crash overlay & accessibility (Phase 12) -');

// 1. Phone viewport detection & DPR/canvas-size caps.
eq(isPhoneViewport(390, 560, true), true, '390x560 touch is detected as phone');
eq(isPhoneViewport(844, 390, true), true, '844x390 landscape touch is detected as phone');
eq(isPhoneViewport(1280, 720, false), false, '1280x720 desktop is not phone');
eq(isPhoneViewport(1024, 768, true), false, '1024x768 tablet is not capped as phone');

eq(effectiveDpr(1, 1200, 780), 1, 'desktop 1x stays 1');
eq(effectiveDpr(1.25, 1200, 780), 1.25, 'desktop 1.25x stays 1.25');
eq(effectiveDpr(2, 1200, 780), 2, 'desktop 2x at 1200x780 stays 2');
ok(effectiveDpr(4, 1920, 1080) < 2, 'desktop 4x at 1920x1080 is capped by pixel budget');

const dPhonePortrait = effectiveDpr(3, 390, 560, { phone: true });
eq(dPhonePortrait, 2, '3x phone portrait caps DPR at 2');
ok(390 * dPhonePortrait <= 1600 && 560 * dPhonePortrait <= 1600, 'phone portrait stays within 1600px edge');

const dPhoneLandscape = effectiveDpr(3, 844, 390, { phone: true });
ok(844 * dPhoneLandscape <= 1600 && 390 * dPhoneLandscape <= 1600, '3x phone landscape stays within 1600px edge');
ok(844 * dPhoneLandscape * 390 * dPhoneLandscape <= 1_500_000, '3x phone landscape stays within 1.5M pixels');

eq(effectiveDpr(3, 390, 560, { phone: true, quality: 'low' }), 1, 'low quality on phone caps DPR at 1');
ok(effectiveDpr(3, 1280, 720, { phone: false, quality: 'low' }) <= 1.5, 'low quality on desktop caps DPR <= 1.5');
eq(effectiveDpr(0.5, 320, 240, { phone: true }), 1, 'effectiveDpr never drops below 1');

// 2. Memoized color parsing & alpha formatting preserve exact values.
eq(hexToRgb('#e2b33c'), { r: 226, g: 179, b: 60 }, 'hexToRgb parses #rrggbb');
eq(hexToRgb('#fff'), { r: 255, g: 255, b: 255 }, 'hexToRgb parses #rgb');
eq(alphaOf('#e2b33c', 0.5), 'rgba(226,179,60,0.5)', 'alphaOf formats rgba');
eq(alphaOf('#e2b33c', 0.5), 'rgba(226,179,60,0.5)', 'alphaOf cache hit returns identical string');
eq(alphaOf('#000000', 2), 'rgba(0,0,0,1)', 'alphaOf clamps > 1');
eq(alphaOf('#000000', -1), 'rgba(0,0,0,0)', 'alphaOf clamps < 0');

// 3. Render quality setting & controls.
eq([...RENDER_QUALITIES], ['normal', 'low'], 'RENDER_QUALITIES offers normal and low');
eq(isValidRenderQuality('normal'), true, 'normal is valid quality');
eq(isValidRenderQuality('low'), true, 'low is valid quality');
eq(isValidRenderQuality('ultra'), false, 'ultra is rejected');
eq(normalizeSettings({}, 1280).renderQuality, 'normal', 'default renderQuality is normal');
eq(normalizeSettings({ renderQuality: 'low' }, 1280).renderQuality, 'low', 'saved low quality preserved');
eq(normalizeSettings({ renderQuality: 'bogus' }, 1280).renderQuality, 'normal', 'invalid quality falls back to normal');

const qHtml = qualityControlsHTML({ renderQuality: 'low' });
ok(qHtml.includes('data-action="set-quality" data-quality="low" aria-pressed="true"'), 'qualityControlsHTML marks low pressed');
ok(qHtml.includes('data-action="set-quality" data-quality="normal" aria-pressed="false"'), 'qualityControlsHTML marks normal unpressed');

// 4. Low quality world-fx trims particles & caps total below normal.
{
  const fakeGame = () => ({ s: { player: { x: 10, y: 10, dir: 'down' } } });
  const fxLow = createWorldFx({ data, getGame: fakeGame, quality: 'low', random: () => 0.5 });
  eq(fxLow.quality, 'low', 'worldFx starts in low quality');
  for (let i = 0; i < 40; i++) fxLow.add({ kind: 'chip', x: 10, y: 10, count: 6 });
  ok(fxLow.items.length <= 48, `low quality caps particles <= 48 (got ${fxLow.items.length})`);
  fxLow.setQuality('normal');
  eq(fxLow.quality, 'normal', 'worldFx switches back to normal quality');
}

// 5. Global crash overlay & accessibility contracts.
const html = read('index.html');
const css = read('styles/main.css');
const mainJs = read('src/main.js');
const uiJs = read('src/ui.js');
ok(html.includes('id="crash-screen"') && html.includes('role="alertdialog"'), 'index.html includes alertdialog crash screen');
ok(html.includes('Something went wrong - your save is safe'), 'crash screen uses required reassuring heading');
ok(html.includes('id="btn-crash-reload"'), 'crash screen includes reload button');
ok(mainJs.includes("window.addEventListener('error'") && mainJs.includes("window.addEventListener('unhandledrejection'"),
  'main.js attaches global error and unhandledrejection handlers');
ok(mainJs.includes('if (crashed || !game || !currentUser) return false;'),
  'saveNow refuses to overwrite last save after a fatal crash');
ok(mainJs.includes('prefers-reduced-motion: reduce'), 'main.js honors OS prefers-reduced-motion');
ok(css.includes('select:focus-visible') && css.includes('textarea:focus-visible') && css.includes('[tabindex]:focus-visible'),
  'visible focus styles cover selects, textareas, and focusable elements');
ok(css.includes('@media (prefers-reduced-motion: reduce)'), 'CSS respects prefers-reduced-motion');
ok(uiJs.includes('id="active-panel-title">LEVEL'), 'level-up dialog heading links to aria-labelledby');
ok(uiJs.includes("e.key !== 'Tab'"), 'modal dialogs trap keyboard Tab focus');

// Verify every <button> in index.html has accessible text or aria-label.
const btnRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/g;
let m;
let btnCount = 0;
while ((m = btnRe.exec(html)) !== null) {
  btnCount++;
  const attrs = m[1];
  const inner = m[2].replace(/<[^>]+>/g, '').trim();
  const hasAria = /\baria-label\s*=\s*"[^"]+"/.test(attrs) || /\btitle\s*=\s*"[^"]+"/.test(attrs) || /\bid\s*=\s*"hud-equipped"/.test(attrs);
  ok(inner.length > 0 || hasAria, `button has accessible name: ${attrs.trim().slice(0, 60)}`);
}
ok(btnCount >= 15, `checked ${btnCount} buttons in index.html`);

console.log(`PERF & ROBUSTNESS: ${checks} ASSERTIONS PASSED\n`);
