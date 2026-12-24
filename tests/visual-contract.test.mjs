// Headless checks for the visual contract: one palette, mirrored tokens,
// 16px tiles, material ramps, no CSS gradients / emoji icons, reduced motion.
// Run automatically with `npm test`.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { THEME_TOKENS } from '../src/theme.js';
import { RAMPS } from '../src/art/palette.js';
import { createTerrainArt } from '../src/art/terrain.js';
import { createArtSprites } from '../src/art/sprites.js';
import { createBuildingArt } from '../src/art/buildings.js';
import { createSceneryLayer } from '../src/art/scenery.js';
import { createCharacterArt } from '../src/art/characters.js';
import { createEffectArt } from '../src/art/effects.js';
import * as Time from '../src/systems/time.js';
import { buildData } from '../src/config.js';
import { createNewState } from '../src/state.js';
import { Game } from '../src/game.js';
import { installFakeDOM } from '../tools/pixel-canvas.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const read = (f) => readFileSync(join(root, f), 'utf8');

function walk(dir) {
  const out = [];
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) out.push(...walk(path));
    else if (/\.(?:js|mjs|css|html|json)$/.test(name)) out.push(path);
  }
  return out;
}

function declarations(block) {
  const out = {};
  for (const m of block.matchAll(/(--color-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

console.log('--- visual contract -----------------------------------------------');
const css = read('styles/theme.css');
const atTheme = declarations(css.split('@theme {', 2)[1].split('\n}', 1)[0]);
const rootMatch = /:root\s*\{([\s\S]*?)\n\}/.exec(css);
ok(rootMatch, ':root mirror exists');
const rootTheme = declarations(rootMatch[1]);
eq(Object.keys(atTheme).sort(), Object.keys(rootTheme).sort(), '@theme and :root declare the same color tokens');
eq(rootTheme, atTheme, '@theme and :root values are identical');
eq([...THEME_TOKENS].sort(), Object.keys(atTheme).sort(), 'theme.js reads every palette token');

for (const [name, ramp] of Object.entries(RAMPS)) {
  ok(ramp.length >= 4 && ramp.length <= 5, `${name} has a 4-5 shade ramp`);
  for (const token of ramp) ok(token in atTheme, `${name} ramp token ${token} exists`);
}

function hueIsForbidden(hex) {
  let h = hex.replace('#', '');
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length !== 6) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 0.08 || l < 0.12 || l > 0.9) return false;
  let hue = 0;
  if (max === r) hue = ((g - b) / d) % 6;
  else if (max === g) hue = (b - r) / d + 2;
  else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  return hue > 250 && hue < 325;
}
for (const [token, value] of Object.entries(atTheme)) {
  ok(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/.test(value), `${token} is a hex token`);
  ok(!hueIsForbidden(value), `${token} avoids forbidden cool hues`);
}

const sourceFiles = [...walk('src'), ...walk('styles'), ...walk('data'), 'index.html'];
for (const file of sourceFiles) {
  const text = read(file);
  if (file !== 'styles/theme.css') {
    // <meta name="theme-color"> cannot use CSS var(); verify it matches a @theme
    // token exactly, then strip only that meta tag before checking literal hexes.
    let checkText = text;
    if (file === 'index.html') {
      const themeMetaRe = /<meta\s+name="theme-color"\s+content="(#[0-9a-fA-F]{6})"\s*\/?>/g;
      for (const m of text.matchAll(themeMetaRe)) {
        ok(Object.values(atTheme).includes(m[1].toLowerCase()),
          `index.html theme-color ${m[1]} matches a styles/theme.css @theme token`);
      }
      checkText = text.replace(themeMetaRe, '');
    }
    ok(!/#[0-9a-fA-F]{3,8}\b/.test(checkText), `${file} contains no literal hex color`);
    ok(!/\b(?:rgb|rgba|hsl|hsla)\s*\(\s*\d/.test(checkText), `${file} contains no literal numeric color`);
  }
  ok(!/(?:linear|radial|conic)-gradient\s*\(/.test(text), `${file} contains no CSS gradient`);
  ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text), `${file} contains no emoji icon`);
}

const config = JSON.parse(read('data/config.json'));
eq(config.world.tile, 16, 'world tiles remain 16px');
const renderer = read('src/renderer.js');
const homepage = read('src/homepage.js');
ok(renderer.includes('opts.reducedMotion'), 'renderer respects the reduced-motion setting');
ok(homepage.includes('settings.reducedMotion'), 'login scene respects the reduced-motion setting');
ok(read('styles/main.css').includes('body.reduced-motion'), 'CSS respects the reduced-motion setting');
const ui = read('src/ui.js');
const index = read('index.html');
const iconCss = read('styles/ui-icons.css');
ok(ui.includes('pixelIcon') && ui.includes('hotbarIconKind'), 'HUD and hotbar use procedural pixel icons');
ok(ui.includes('buy-energy-drink') && ui.includes('drink-energy') && ui.includes('energy-drink'),
  'energy drink is reachable from the market, inventory and HUD');
ok(!ui.includes('shortName('), 'hotbar labels are never truncated');
const input = read('src/input.js');
ok(input.includes("case 'KeyQ'") && input.includes("kind === 'drink'"),
  'keyboard Q and touch controls can drink energy');
ok(!read('src/renderer.js').includes('config.levelCap'), 'renderer does not read a static level cap');
ok(index.includes('auth-intro') && !index.includes('TODO:'), 'login and save screens hide placeholder copy');
ok(iconCss.includes('.icon-gold') && iconCss.includes('.icon-watering-can')
  && iconCss.includes('.icon-seed') && iconCss.includes('.icon-energy-drink'),
  'gold, tool, seed and energy drink icons have shaped CSS silhouettes');
ok(read('styles/main.css').includes('var(--color-parchment-edge)'), 'panels use wood and parchment framing');
ok(read('styles/main.css').includes('@media (max-width: 720px)'), 'mobile HUD and panel layout has a breakpoint');
ok(read('styles/main.css').includes('@media (max-width: 1000px)'), 'tablet HUD collapses into two compact rows');

// ---- HUD stays one row under 90px at desktop widths -----------------------
const mainCss = read('styles/main.css');
const ruleOf = (css, selector) => {
  const m = new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css);
  return m ? m[1] : '';
};
const mediaOf = (css, marker) => {
  const start = css.indexOf(marker);
  if (start < 0) return '';
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') { depth--; if (depth === 0) return css.slice(open + 1, i); }
  }
  return '';
};
const themeCss = read('styles/theme.css');
const textTokens = Object.fromEntries(
  [...themeCss.matchAll(/(--text-[a-z0-9]+)\s*:\s*calc\(\s*([\d.]+)px/g)].map((m) => [m[1], parseFloat(m[2])])
);
const px = (body, prop) => {
  const m = new RegExp(prop + '\\s*:\\s*([\\d.]+)px').exec(body);
  if (m) return parseFloat(m[1]);
  const vm = new RegExp(prop + '\\s*:\\s*var\\((--text-[a-z0-9]+)\\)').exec(body);
  return vm && textTokens[vm[1]] ? textTokens[vm[1]] : 0;
};
const hudRule = ruleOf(mainCss, '#hud');
const chipRule = ruleOf(mainCss, '.hud-chip');
const subRule = ruleOf(mainCss, '#hud-sub');
ok(/grid-template-columns:[^;]*minmax\(max-content,\s*auto\)\s+minmax\(0,\s*1fr\)\s+auto/.test(hudRule),
  'HUD keeps three columns with a flexible middle stats column');
ok(/\.hud-time-group\s*,\s*\.hud-stats-group\s*\{[^}]*flex-wrap:\s*nowrap/.test(mainCss),
  'the stats group does not wrap at desktop widths');
ok(/flex-wrap:\s*nowrap/.test(subRule), 'the goal line is a single flex row');
const wrapRules = mainCss.match(/\.hud-stats-group\s*\{[^}]*flex-wrap:\s*wrap[^}]*\}/g) || [];
ok(wrapRules.length >= 1, 'the stats group can wrap on narrow screens');
const narrowHud = mediaOf(mainCss, '@media (max-width: 1000px)')
  + mediaOf(mainCss, '@media (max-width: 720px)');
for (const rule of wrapRules) {
  ok(narrowHud.includes(rule), 'every stats wrap rule lives in a narrow-screen media query');
}
const desktopHud = mediaOf(mainCss, '@media (min-width: 1001px) and (max-width: 1400px)');
ok(desktopHud.includes('.hud-chip') && px(desktopHud, 'font-size') > 0,
  'desktop HUD compacts chips so one row fits at 1280px');
// Worst-case one-row height: chip line box + padding + border, HUD padding and
// border, then the 22px goal line. Must stay within the 90px budget.
const chipH = px(chipRule, 'font-size') * 1.5 + px(chipRule, 'padding-top') + px(chipRule, 'padding-bottom')
  + px(chipRule, 'border-top-width') + px(chipRule, 'border-bottom-width');
const hudH = chipH + px(hudRule, 'padding-top') + px(hudRule, 'padding-bottom')
  + px(hudRule, 'border-bottom-width');
const subH = px(subRule, 'max-height') || px(subRule, 'min-height');
ok(hudH + subH <= 90, `HUD bar plus goal line stays under 90px (about ${Math.round(hudH + subH)}px)`);
const phaseState = (minutes) => ({ time: { minutes } });
const dawn = Time.dayPhase(phaseState(7 * 60));
const dawnNearDay = Time.dayPhase(phaseState(7.9 * 60));
const dusk = Time.dayPhase(phaseState(18 * 60));
ok(dawn.alpha > dawnNearDay.alpha && dawnNearDay.alpha > 0, 'dawn light fades smoothly');
ok(dusk.alpha > 0 && dusk.alpha < 0.48, 'dusk light ramps smoothly');

// ---- deterministic, non-blocking, incrementally refreshed decoration ------
installFakeDOM(atTheme);
const loadData = () => buildData({
  config: JSON.parse(read('data/config.json')),
  crops: JSON.parse(read('data/crops.json')),
  items: JSON.parse(read('data/items.json')),
  levels: JSON.parse(read('data/levels.json')),
  rebirth: JSON.parse(read('data/rebirth.json')),
  npcs: JSON.parse(read('data/npcs.json'))
});
const artData = loadData();
const artGame = new Game(artData, createNewState(artData, { username: 'visual-test', slot: 0 }));
const C = (token) => atTheme[token] || atTheme['--color-ink'];
const bounds = { x0: 0, y0: 0, x1: 18, y1: 14 };
const stateBefore = JSON.stringify(artGame.s);
const blockedBefore = [[3, 3], [10, 16], [13.5, 13.5], [20, 20]].map(([x, y]) => artGame.blocked(x, y));
const artA = createTerrainArt(artData, atTheme, C);
artA.sync(artGame, 'Spring', bounds);
const afterFirst = artA.stats.dirtyStatic;
artA.sync(artGame, 'Spring', bounds);
eq(artA.stats.dirtyStatic, afterFirst, 'unchanged visible tiles are not repainted');
eq(JSON.stringify(artGame.s), stateBefore, 'terrain art never mutates game state');
eq([[3, 3], [10, 16], [13.5, 13.5], [20, 20]].map(([x, y]) => artGame.blocked(x, y)),
  blockedBefore, 'decoration never changes collision');

const hashCanvas = (canvas) => {
  let h = 2166136261 >>> 0;
  for (const byte of canvas.data) h = Math.imul(h ^ byte, 16777619) >>> 0;
  return h >>> 0;
};
const artB = createTerrainArt(artData, atTheme, C);
artB.sync(artGame, 'Spring', bounds);
eq(hashCanvas(artA.canvases.terrain), hashCanvas(artB.canvases.terrain), 'seeded terrain decoration is deterministic');
eq(hashCanvas(artA.canvases.soil), hashCanvas(artB.canvases.soil), 'seeded soil decoration is deterministic');

const otherGame = new Game(artData, createNewState(artData, { username: 'visual-test', slot: 1 }));
const artC = createTerrainArt(artData, atTheme, C);
artC.sync(otherGame, 'Spring', bounds);
ok(hashCanvas(artA.canvases.terrain) !== hashCanvas(artC.canvases.terrain),
  'a different world seed produces different decoration');

artA.invalidateTile(6, 6);
const dirtied = artA.stats.dirtyStatic;
artA.sync(artGame, 'Spring', bounds);
ok(artA.stats.dirtyStatic < dirtied, 'changed tiles are refreshed from the dirty set');

// ---- cached sprites, unique crops and readable growth stages --------------
const spriteArt = createArtSprites(artData, atTheme, C);
const matureHashes = artData.crops.map((crop) => hashCanvas(spriteArt.cropSprite(crop, crop.stages - 1, false, 'Spring')));
eq(new Set(matureHashes).size, artData.crops.length, 'every crop has a unique mature silhouette');
// Unique from the first sprout too: no two crops share a seedling silhouette.
const sproutHashes = artData.crops.map((crop) => hashCanvas(spriteArt.cropSprite(crop, 0, false, 'Spring')));
eq(new Set(sproutHashes).size, artData.crops.length, 'every crop has a unique sprout silhouette');
const stages = artData.cropsById.starfruit.stages;
const stageHashes = Array.from({ length: stages }, (_, i) => hashCanvas(spriteArt.cropSprite(artData.cropsById.starfruit, i, false, 'Spring')));
ok(new Set(stageHashes).size >= 4, 'crop growth stages are visually distinct');
for (const crop of artData.crops) {
  const hashes = Array.from({ length: crop.stages }, (_, i) =>
    hashCanvas(spriteArt.cropSprite(crop, i, false, 'Spring')));
  eq(new Set(hashes).size, crop.stages, `${crop.id} reads differently at every one of its ${crop.stages} stages`);
  const witheredHash = hashCanvas(spriteArt.cropSprite(crop, crop.stages - 1, true, 'Spring'));
  ok(witheredHash !== hashes[hashes.length - 1], `${crop.id} has a distinct withered sprite`);
}

// Produce is drawn only on the final (ripe) stage. Earlier stages may show
// leaves, flowers and buds, but never the crop's fruit colour, and the ripe
// sprite must contain it. This is the pixel-level form of isMature().
const rgbOf = (token) => {
  const m = /^#([0-9a-f]{6})$/i.exec(C(token));
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
};
const countColor = (canvas, rgb) => {
  let n = 0;
  for (let i = 0; i < canvas.data.length; i += 4) {
    if (canvas.data[i + 3] === 0) continue;
    if (canvas.data[i] === rgb[0] && canvas.data[i + 1] === rgb[1] && canvas.data[i + 2] === rgb[2]) n++;
  }
  return n;
};
for (const crop of artData.crops) {
  const rgb = rgbOf(crop.palette.fruit);
  ok(rgb, `${crop.id} fruit palette token resolves to a hex colour`);
  const max = crop.stages - 1;
  const before = countColor(spriteArt.cropSprite(crop, max - 1, false, 'Spring'), rgb);
  const ripe = countColor(spriteArt.cropSprite(crop, max, false, 'Spring'), rgb);
  eq(before, 0, `${crop.id} shows no produce before it is ripe`);
  ok(ripe > 0, `${crop.id} shows its produce when ripe`);
}
// A harvested regrowing plant has its own leafy look: distinct from a fresh
// sprout, and never showing fruit before it is actually ripe again.
for (const crop of artData.crops) {
  const regrow = spriteArt.cropSprite(crop, 1, false, 'Spring', true);
  const sprout = spriteArt.cropSprite(crop, 0, false, 'Spring');
  ok(hashCanvas(regrow) !== hashCanvas(sprout), `${crop.id} regrowth reads differently from a new sprout`);
  eq(countColor(regrow, rgbOf(crop.palette.fruit)), 0, `${crop.id} regrowth shows no produce`);
}
const treeA = spriteArt.objectParts('tree', 0, false, 'Spring');
const spriteArtB = createArtSprites(artData, atTheme, C);
const treeB = spriteArtB.objectParts('tree', 0, false, 'Spring');
eq(hashCanvas(treeA.base), hashCanvas(treeB.base), 'tree bark/roots are deterministic');
eq(hashCanvas(treeA.canopy), hashCanvas(treeB.canopy), 'tree canopy texture is deterministic');
for (const kind of ['rock', 'bush', 'weed', 'stump', 'branch']) {
  const hashes = [0, 1, 2].map((v) => hashCanvas(spriteArt.objectParts(kind, v, false, 'Spring').base));
  eq(new Set(hashes).size, 3, `${kind} has three distinct variants`);
}
const cacheBefore = spriteArt.cache.size;
spriteArt.objectParts('rock', 1, false, 'Spring');
eq(spriteArt.cache.size, cacheBefore, 'unchanged sprites are reused from the cache');

// ---- characters, tool poses and feedback particles ------------------------
const characterArt = createCharacterArt(artData, atTheme, C);
const characterSource = read('src/art/characters.js');
const rendererPlayer = read('src/renderer.js');
const profile = { id: 'visual-farmer', isPlayer: true, moving: true,
  palette: {
    shirt: '--color-sky-day', shirtLight: '--color-white',
    overalls: '--color-wood-2', overallsLight: '--color-wood-4',
    overallsDark: '--color-wood-1', hair: '--color-water-1', hat: '--color-red'
  } };
const directions = ['down', 'left', 'right', 'up'];
ok(characterSource.includes('reference cap silhouette') && characterSource.includes('Brown bib-overall'),
  'character renderer documents the reference cap and overall silhouette');
ok(rendererPlayer.includes("hat: '--color-red'") && rendererPlayer.includes("shirtLight: '--color-white'"),
  'the player profile uses the reference red cap and white shirt palette');
ok(characterSource.includes('heldTool') && characterSource.includes('swingOffset'),
  'reference character keeps held-tool and swing pose hooks');
const referencePixels = characterArt.sprite(profile, 'down', 0, 0, null, false).data;
const referenceColors = new Set();
for (let i = 0; i < referencePixels.length; i += 4) {
  if (referencePixels[i + 3] === 255) {
    referenceColors.add(`#${[0, 1, 2].map((offset) => referencePixels[i + offset].toString(16).padStart(2, '0')).join('')}`);
  }
}
ok(referenceColors.has(atTheme['--color-red']) && referenceColors.has(atTheme['--color-white'])
  && referenceColors.has(atTheme['--color-wood-2']),
  'player sprite renders red cap, white shirt and brown overalls');
eq(new Set(directions.map((dir) => hashCanvas(characterArt.sprite(profile, dir, 0, 0, null, false)))).size,
  4, 'characters have four readable directions');
eq(new Set([0, 1, 2, 3].map((frame) => hashCanvas(characterArt.sprite(profile, 'down', frame, 0, null, false)))).size,
  4, 'walking uses four distinct frames');
for (const tool of ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer', 'shovel']) {
  const hashes = [0, 1, 2, 3].map((frame) => hashCanvas(characterArt.toolSprite(tool, frame)));
  ok(new Set(hashes).size >= 2, `${tool} has an animated swing pose`);
}
eq(characterArt.swingOffset('axe', 2, 'left'), { x: 1, y: -6 }, 'tool swing offsets are deterministic');
const effectArt = createEffectArt(atTheme, C);
for (const kind of ['chip', 'spark', 'leaf', 'water', 'harvest', 'till', 'clod']) {
  ok(hashCanvas(effectArt.particle(kind, 0)) !== hashCanvas(effectArt.particle(kind, 1)),
    `${kind} feedback has two readable frames`);
}

// ---- buildings, aligned windows and non-blocking deterministic props ------
const buildingArt = createBuildingArt(artData, atTheme, C);
const house = artData.structures.find((st) => st.id === 'house');
const house2 = artData.structures.find((st) => st.id === 'house2');
const house3 = artData.structures.find((st) => st.id === 'house3');
ok(hashCanvas(buildingArt.structure(house2, 'Spring', false).canvas) !==
  hashCanvas(buildingArt.structure(house3, 'Spring', false).canvas),
  'village cottages have different designs');
for (const st of [house, house2, house3]) {
  const rects = buildingArt.windowRects(st);
  ok(rects.length >= 2, `${st.id} exposes real window rectangles for lighting`);
  for (const r of rects) {
    ok(r.x >= st.x * 16 && r.x + r.w <= (st.x + st.w) * 16 + 16,
      `${st.id} window light is horizontally aligned to its building`);
  }
}
const sceneryA = createSceneryLayer(artData, atTheme, C, buildingArt);
const sceneryB = createSceneryLayer(artData, atTheme, C, buildingArt);
sceneryA.sync(artGame, 'Spring');
sceneryB.sync(artGame, 'Spring');
eq(hashCanvas(sceneryA.canvases.scenery), hashCanvas(sceneryB.canvases.scenery), 'field props are deterministic');
eq(sceneryA.lights, sceneryB.lights, 'lantern light positions are deterministic');
ok(sceneryA.stats.propCount > 10, 'fences, barrels, lanterns and signs are placed');
ok(sceneryA.lights.length > 0, 'lanterns expose aligned light sources');
eq(JSON.stringify(artGame.s), stateBefore, 'building and prop art never mutates game state');
eq([[3, 3], [10, 16], [13.5, 13.5], [20, 20]].map(([x, y]) => artGame.blocked(x, y)),
  blockedBefore, 'props never change collision');

console.log(`VISUAL CONTRACT: ${checks} ASSERTIONS PASSED\n`);
