// Text readability, local font hosting, type scale, textSize setting,
// contrast audit, and crisp canvas text overlay (Part D).
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState } from '../src/state.js';
import { normalizeSettings, isValidTextSize, TEXT_SIZES } from '../src/save.js';
import { textSizeControlsHTML } from '../src/ui.js';
import { drawWorldScene } from '../src/renderer.js';
import { runAudit } from '../tools/contrast-audit.mjs';
import { installFakeDOM, FakeCanvas } from '../tools/pixel-canvas.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));
const themeCss = read('styles/theme.css');
const mainCss = read('styles/main.css');
const uiIconsCss = read('styles/ui-icons.css');
const indexHtml = read('index.html');
const serverJs = read('server.js');
const rendererJs = read('src/renderer.js');
const theme = Object.fromEntries([...themeCss.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
installFakeDOM(theme);

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- text readability, fonts & contrast (Part D) -------------------');

// 1. Locally hosted Pixelify Sans + metric-matched fallback + zero external font links.
ok(!indexHtml.includes('fonts.googleapis.com') && !indexHtml.includes('fonts.gstatic.com'),
  'index.html loads no external Google Fonts');
ok(themeCss.includes('font-family: "Pixelify Sans"'), 'theme.css declares Pixelify Sans @font-face');
ok(themeCss.includes('font-family: "Pixelify Sans Fallback"'), 'theme.css declares metric-matched fallback @font-face');
ok(themeCss.includes('size-adjust:') && themeCss.includes('ascent-override:') && themeCss.includes('descent-override:'),
  'fallback @font-face includes metric overrides to avoid layout shift');
const fontUrls = [...themeCss.matchAll(/url\("\.\.\/(assets\/fonts\/[^"]+)"\)/g)].map((m) => m[1]);
ok(fontUrls.length >= 8, `theme.css references local font files (${fontUrls.length})`);
for (const rel of fontUrls) {
  ok(existsSync(resolve(ROOT, rel)), `local font asset exists: ${rel}`);
}
for (const [name, src] of [['theme.css', themeCss], ['main.css', mainCss], ['ui-icons.css', uiIconsCss], ['index.html', indexHtml], ['renderer.js', rendererJs]]) {
  ok(!/Courier/i.test(src), `${name} does not use Courier fallback`);
}
ok(serverJs.includes("'.woff2'") && serverJs.includes('font/woff2'), 'server.js serves .woff2 with font/woff2');
ok(serverJs.includes("'.woff'") && serverJs.includes('font/woff'), 'server.js serves .woff with font/woff');

// 2. Type scale tokens & zero ad-hoc 8-11px font sizes in main.css.
for (const tok of ['--text-scale', '--text-xs', '--text-sm', '--text-md', '--text-lg', '--text-xl', '--text-2xl', '--leading-body', '--measure']) {
  ok(themeCss.includes(`${tok}:`), `theme.css defines ${tok}`);
}
for (const size of ['normal', 'large', 'xlarge']) {
  ok(themeCss.includes(`[data-text-size="${size}"]`), `theme.css scales for data-text-size="${size}"`);
}
const literalFontSizes = [...mainCss.matchAll(/font-size\s*:\s*([\d.]+)px/g)].map((m) => parseFloat(m[1]));
eq(literalFontSizes.filter((n) => n < 12), [], 'main.css has zero literal font-size values under 12px');
eq(literalFontSizes, [], 'main.css uses type-scale tokens instead of ad-hoc px font-sizes');
ok(!/text-transform\s*:\s*uppercase/.test(mainCss), 'main.css avoids all-caps text-transform on headings/paragraphs');

// 3. Saved Text size setting + pause menu/settings controls.
eq(TEXT_SIZES, ['normal', 'large', 'xlarge'], 'three text size presets');
ok(isValidTextSize('normal') && isValidTextSize('large') && isValidTextSize('xlarge') && !isValidTextSize('huge'),
  'isValidTextSize validates strictly');
eq(normalizeSettings({}).textSize, 'normal', 'legacy settings default to normal text size');
eq(normalizeSettings({ textSize: 'large' }).textSize, 'large', 'valid large text size preserved');
eq(normalizeSettings({ textSize: 'bogus' }).textSize, 'normal', 'unknown text size falls back to normal');
const ctrlHtml = textSizeControlsHTML({ textSize: 'large' });
ok(ctrlHtml.includes('Normal') && ctrlHtml.includes('Large') && ctrlHtml.includes('Extra large'),
  'textSizeControlsHTML renders all 3 labels');
ok(ctrlHtml.includes('data-size="large" aria-pressed="true"'), 'active text size sets aria-pressed=true');

// 4. WCAG AA contrast audit across all UI token pairs.
const audit = runAudit();
ok(audit.length >= 40, `contrast audit checks ${audit.length} UI token pairs`);
for (const r of audit) {
  ok(r.pass, `WCAG AA ${r.label}: ${r.ratio.toFixed(2)}:1 (min ${r.min.toFixed(1)}:1)`);
}

// 5. Longer floating text duration & crisp screen-space text queue in renderer.
ok(data.config.fx.floatLife >= 2.0, `fx.floatLife (${data.config.fx.floatLife}s) is at least 2.0s`);
{
  const s = createNewState(data, { username: 'read', slot: 0 });
  const g = new Game(data, s);
  const c = new FakeCanvas(); c.width = 160; c.height = 160;
  const fx = [{ x: s.player.x, y: s.player.y, text: '+3 Wood', kind: 'harvest', life: 1.5, maxLife: 2.2 }];
  const textQueue = [];
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, fx,
    { x: Math.max(0, s.player.x * 16 - 80), y: Math.max(0, s.player.y * 16 - 80), w: 160, h: 160 },
    { textQueue });
  ok(textQueue.some((item) => item.text === '+3 Wood' && item.kind === 'float'),
    'drawWorldScene queues floating text for crisp post-blit rendering');
  // Fallback (no textQueue) also renders without error.
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, fx,
    { x: Math.max(0, s.player.x * 16 - 80), y: Math.max(0, s.player.y * 16 - 80), w: 160, h: 160 });
  ok(true, 'drawWorldScene fallback renders floating text without textQueue');
}

console.log(`READABILITY: ${checks} ASSERTIONS PASSED\n`);
