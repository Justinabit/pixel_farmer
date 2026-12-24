// Tool timelines drive the existing synchronous core; rendering never applies
// gameplay mutations. Run with npm test, or node tests/tool-actions.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { TOOL_ACTION, DIG_ACTION, ANIMATED_TOOLS, actionTiming, toolPose } from '../src/systems/tool-action.js';
import { FARMER_TOOLS_SHEET, toolBodyFrame, toolBodyPose, toolOverlayFrame, carryHand, ACTION_TOOL_GRIP } from '../src/art/farmer-tools.js';
import {ITEM_TOOL_GRIP} from '../src/art/item-tools.js';
import { loadFarmerSheet } from '../src/art/sheets.js';
import { createToolActionArt } from '../src/art/tool-actions.js';
import { drawWorldScene } from '../src/renderer.js';
import { FakeCanvas, installFakeDOM, decodePNG } from '../tools/pixel-canvas.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((name) => [name, JSON.parse(read(`data/${name}.json`))])));
let checks = 0;
const ok = (v, msg) => { assert.ok(v, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const clone = (s) => JSON.parse(JSON.stringify(s));
const dirs = { down: [0, 1], left: [-1, 0], right: [1, 0], up: [0, -1] };
function fixture(tool = 'axe', dir = 'down') {
  const s = createNewState(data, { username: 'action-tests', slot: 0 });
  s.time.minutes = 600;
  for (let y = 12; y < 21; y++) for (let x = 5; x < 14; x++) s.tiles[y * s.cols + x].object = null;
  const terrain = [...s.terrain]; terrain[16 * s.cols + 8] = 'G'; s.terrain = terrain.join('');
  const [dx, dy] = dirs[dir];
  s.player = { x: 8.5 - dx, y: 16.5 - dy, dir };
  s.activeTool = data.config.hotbar.indexOf(tool);
  // The Shovel is bought, so it is not in the default layout.
  if (tool === 'shovel') { s.shovelOwned = true; s.hotbar[8] = 'shovel'; s.activeTool = 8; }
  const g = new Game(data, s), tile = g.tile(8, 16);
  if (tool === 'axe' || tool === 'pickaxe') tile.object = { kind: tool === 'axe' ? 'tree' : 'rock', hp: 3, v: 0 };
  if (['wateringCan', 'seed', 'fertilizer', 'scythe'].includes(tool)) tile.tilled = true;
  if (tool === 'scythe') tile.crop = { id: 'turnip', progress: 99, unwatered: 0, withered: false };
  // A brand-new seedling digs without a question, like any other one-press action.
  if (tool === 'shovel') Object.assign(tile, { tilled: true, crop: { id: 'turnip', progress: 0, unwatered: 0, withered: false } });
  return g;
}
function events(g) {
  const log = [];
  for (const name of ['sound', 'fx', 'dirty', 'toast', 'panel', 'dialogue']) g.on(name, (payload) => log.push({ name, payload }));
  return log;
}

console.log('--- tool action timeline and original poses ----------------------');
eq(TOOL_ACTION.duration, 0.4, 'action stays short');
eq([DIG_ACTION.duration, DIG_ACTION.strike], [0.45, TOOL_ACTION.strike], 'the shovel press takes 0.45s, with the usual impact');
for (const tool of ANIMATED_TOOLS) eq(actionTiming(tool), tool === 'shovel' ? DIG_ACTION : TOOL_ACTION, `${tool}: timing`);
for (const [t, phase] of [[0.22, 2], [0.319, 2], [0.32, 3], [0.449, 3]]) eq(toolPose(t, false, 'shovel'), phase, `shovel pose timing at ${t}s`);
eq(toolPose(0.3, false, 'hoe'), 3, 'other tools still recover at 0.27s');
ok(TOOL_ACTION.strike > TOOL_ACTION.recover - TOOL_ACTION.strike, 'wind-up is longer than strike');
ok(TOOL_ACTION.duration - TOOL_ACTION.recover < TOOL_ACTION.strike, 'recovery is shorter than wind-up');
for (const [t, phase] of [[0, 0], [0.07, 1], [0.219, 1], [0.22, 2], [0.269, 2], [0.27, 3], [0.399, 3]]) {
  eq(toolPose(t), phase, `uneven pose timing at ${t}s`);
  eq(toolPose(t, true), 0, 'reduced motion holds one tool pose');
}

for (const tool of ANIMATED_TOOLS) for (const dir of Object.keys(dirs)) {
  const label = `${tool}/${dir}`, g = fixture(tool, dir), log = events(g);
  const sync = new Game(data, clone(g.s));
  const before = clone(g.s);
  ok(g.requestInteract(), `${label}: request accepted`);
  eq(g.s, before, `${label}: no state mutation on key press`);
  eq(log, [], `${label}: no sound, particles, shake or dirty event before impact`);
  const a = g.toolAction;
  eq(g.requestInteract(), false, `${label}: no re-entrant action`);
  g.move(1, 1, 1); g.setTool(6); g.setSelectedSeed('potato'); g.setSelectedFertilizer('quality');
  g.interactAt(9, 16); g.interact(); g.useTool(8, 16); g.drinkEnergy();
  eq(g.s, before, `${label}: move/facing/tool/seed/fertilizer/drink/actions remain locked`);
  g.advanceToolAction(0.219);
  eq(g.s, before, `${label}: world unchanged throughout wind-up`);
  eq(log, [], `${label}: wind-up is silent`);
  g.advanceToolAction(10, true);
  eq(a.elapsed, 0.219, `${label}: a panel pauses the timeline with no catch-up`);
  g.advanceToolAction(0.001);
  sync.useTool(8, 16);
  eq(g.s, sync.s, `${label}: impact matches the exact synchronous core result/cost/reward`);
  ok(log.some(e => e.name === 'sound'), `${label}: sound at impact`);
  ok(log.some(e => e.name === 'fx' && !e.payload.text), `${label}: particles at impact`);
  ok(!log.some(e => e.name === 'fx' && e.payload.kind === 'swing'), `${label}: no duplicate legacy swing`);
  const impactCount = log.length;
  g.advanceToolAction(0.05);
  eq(log.length, impactCount, `${label}: impact happens once, not once per render/step`);
  eq(g.toolAction, a, `${label}: locked through recovery`);
  const { duration } = actionTiming(tool);
  g.advanceToolAction(duration - 0.27 - 0.001);
  eq(g.toolAction, a, `${label}: still locked just before release`);
  g.advanceToolAction(0.001);
  eq(g.toolAction, null, `${label}: release at ${duration * 1000}ms`);
  g.move(1, 0, 0.01);
  ok(g.s.player.x > before.player.x, `${label}: can move again`);
}

// Final-hit drops are awarded by the same impact, not by recovery or drawing.
for (const [tool, kind] of [['axe', 'tree'], ['pickaxe', 'rock'], ['scythe', 'weed']]) {
  const g = fixture(tool); g.tile(8, 16).object = { kind, hp: 1, v: 0 };
  const sync = new Game(data, clone(g.s)), before = clone(g.s);
  g.requestInteract(); g.advanceToolAction(0.219);
  eq(g.s, before, `${kind}: final-hit drops do not arrive on key press`);
  g.advanceToolAction(0.001); sync.useTool(8, 16);
  eq(g.s, sync.s, `${kind}: final-hit resources, bonus seeds and XP match synchronous rewards`);
  eq(g.tile(8, 16).object, null, `${kind}: visible removal happens at strike`);
  const awarded = clone(g.s); g.advanceToolAction(0.18);
  eq(g.s, awarded, `${kind}: recovery cannot award drops twice`);
}
for (const tool of ['hoe', 'wateringCan']) {
  const g = fixture(tool); g.s.upgrades[tool] = 2;
  const terrain = [...g.s.terrain];
  for (let y = 15; y <= 17; y++) for (let x = 7; x <= 9; x++) {
    terrain[y * g.s.cols + x] = 'G'; g.tile(x, y).tilled = tool === 'wateringCan';
  }
  g.s.terrain = terrain.join('');
  const sync = new Game(data, clone(g.s)), stamina = g.s.stamina;
  g.requestInteract(); g.advanceToolAction(0.22); sync.useTool(8, 16);
  eq(g.s, sync.s, `${tool}: upgraded AoE still matches the synchronous core`);
  const affected = g.aoeTiles(8, 16, tool).filter(({ x, y }) => tool === 'hoe' ? g.tile(x, y).tilled : g.tile(x, y).watered);
  eq(affected.length, 9, `${tool}: whole upgraded area updates together at strike`);
  eq(stamina - g.s.stamina, data.config.stamina.costs[tool === 'hoe' ? 'till' : 'water'], `${tool}: AoE charges energy once`);
}
{
  const g = fixture('scythe'); g.tile(8, 16).crop.withered = true;
  g.requestInteract(); g.advanceToolAction(0.219);
  ok(g.tile(8, 16).crop, 'withered crop remains during wind-up');
  g.advanceToolAction(0.001);
  eq(g.tile(8, 16).crop, null, 'zero-yield withered-crop cleanup still happens at strike');
  g.advanceToolAction(0.18); eq(g.toolAction, null, 'zero-yield cleanup releases lock');
}

for (const hz of [60, 120, 144]) {
  const g = fixture(), log = events(g); g.requestInteract();
  let impact = 0;
  for (let frame = 1; frame <= Math.ceil(hz * 0.4); frame++) {
    g.advanceToolAction(1 / hz);
    if (!impact && g.tile(8, 16).object.hp < 3) impact = frame / hz;
  }
  ok(impact >= TOOL_ACTION.strike - 1e-9 && impact < TOOL_ACTION.strike + 1 / hz,
    `${hz}Hz: impact follows elapsed time within one step`);
  eq(g.toolAction, null, `${hz}Hz: action finishes on time`);
  eq(log.filter(e => e.name === 'sound' && e.payload === 'chop').length, 1, `${hz}Hz: one chop sound`);
}
{
  const g = fixture(), log = events(g); g.requestInteract(); g.advanceToolAction(5);
  eq(g.tile(8, 16).object.hp, 2, 'large dt cannot apply multiple hits');
  eq(g.toolAction, null, 'large dt still releases lock');
  eq(log.filter(e => e.name === 'sound' && e.payload === 'chop').length, 1, 'large dt gives one sound');
}
for (const failure of ['wrong tool', 'no energy', 'no seeds', 'no fertilizer', 'invalid soil', 'empty target']) {
  const g = fixture(failure === 'no seeds' ? 'seed' : failure === 'no fertilizer' ? 'fertilizer' : failure === 'invalid soil' ? 'hoe' : 'axe');
  if (failure === 'wrong tool') g.tile(8, 16).object.kind = 'rock';
  if (failure === 'no energy') g.s.stamina = 0;
  if (failure === 'no seeds') g.s.inventory.seeds = {};
  if (failure === 'no fertilizer') g.s.inventory.fertilizer = {};
  if (failure === 'invalid soil') g.tile(8, 16).tilled = true;
  if (failure === 'empty target') g.tile(8, 16).object = null;
  const before = clone(g.s), log = events(g);
  g.requestInteract(); g.advanceToolAction(0.4);
  eq(g.s, before, `${failure}: no costs/rewards/world changes`);
  eq(g.toolAction, null, `${failure}: never leaves farmer stuck`);
  ok(log.some(e => e.name === 'toast'), `${failure}: retains useful error feedback`);
  ok(!log.some(e => e.name === 'fx' && !e.payload.text), `${failure}: no fake hit particles`);
  g.move(1, 0, 0.01);
  ok(g.s.player.x > before.player.x, `${failure}: movement resumes`);
}
{
  const g = fixture(); g.requestInteract();
  const original = g.useTool; g.useTool = () => { throw new Error('test failure'); };
  const originalError = console.error, errors = [];
  console.error = (...args) => errors.push(args);
  try { g.advanceToolAction(0.22); } finally { console.error = originalError; }
  eq(errors.length, 1, 'unexpected core error is reported without killing the frame loop');
  eq(g.toolAction, null, 'unexpected core failure releases action lock');
  eq(g._applyingToolAction, false, 'unexpected core failure releases execution guard');
  g.useTool = original; ok(g.requestInteract(), 'can act again after failure');
}
{
  const g = fixture(); g.requestInteract(); g.advanceToolAction(0.1);
  const raw = clone(g.toJSON());
  ok(!('toolAction' in raw) && !('_applyingToolAction' in raw), 'save contains no animation state');
  const restored = new Game(data, sanitizeState(data, raw));
  eq(restored.toolAction, null, 'load during wind-up has no dangling action');
  eq(restored.tile(8, 16).object.hp, 3, 'pre-impact save loses no stamina or items');
  g.advanceToolAction(0.12);
  const after = new Game(data, sanitizeState(data, clone(g.toJSON())));
  eq(after.tile(8, 16).object.hp, 2, 'post-impact save includes the result');
  eq(after.toolAction, null, 'post-impact save does not persist recovery lock');
}
{
  const g = fixture(); g.requestInteract(); g.sleep(); g.advanceToolAction(1);
  eq(g.toolAction, null, 'sleep cancels pending action');
  eq(g.tile(8, 16).object.hp, 3, 'sleep never causes a deferred hit next morning');
}
{
  const g = fixture(), log = events(g);
  const [x, y] = data.stations[0].tiles[0];
  g.s.player = { x: x + 0.5, y: y - 0.5, dir: 'down' };
  g.requestInteract(); eq(g.toolAction, null, 'stations do not swing a tool');
  ok(log.some(e => e.name === 'panel'), 'station opens immediately');
}
{
  const g = fixture(), log = events(g), npc = data.npcs[0];
  g.s.player = { x: npc.x + 0.5, y: npc.y - 0.5, dir: 'down' };
  g.requestInteract(); eq(g.toolAction, null, 'talking does not swing a tool');
  ok(log.some(e => e.name === 'dialogue'), 'dialogue opens immediately');
}
{
  const g = fixture(); g.tile(8, 16).object = { kind: 'flower', hp: 1, v: 0 };
  g.requestInteract(); eq(g.toolAction, null, 'hand-forage stays synchronous');
  eq(g.tile(8, 16).object, null, 'hand-forage still collects immediately');
}
{
  const g = fixture('pickaxe');
  g.requestInteractAt(7, 16);
  eq(g.toolAction, null, 'distant click does not queue action');
  g.requestInteractAt(9, 17);
  eq(g.toolAction, null, 'another distant click does not queue action');
  g.requestInteractAt(8, 16);
  eq([g.toolAction.x, g.toolAction.y, g.toolAction.dir], [8, 16, 'down'], 'adjacent click routes to same timeline');
}

// Actual sheet geometry, hand grips and headless renderer fallback.
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m => [m[1], m[2]]));
installFakeDOM(theme);
const image = decodePNG(readFileSync(new URL('../assets/sprites/farmer_tools.png', import.meta.url)));
eq([image.width, image.height], [FARMER_TOOLS_SHEET.width, FARMER_TOOLS_SHEET.height], 'tool sheet matches its declared layout');
const C = (token) => theme[token] || theme['--color-ink'];
const art = createToolActionArt(C);
const alpha = (im, x, y) => im.data[(y * im.width + x) * 4 + 3];
for (const tool of ANIMATED_TOOLS) for (const dir of Object.keys(dirs)) {
  const unique = new Set();
  for (let phase = 0; phase < 4; phase++) {
    const f = toolBodyFrame(tool, dir, phase), p = toolBodyPose(tool, dir, phase);
    const pixels = [];
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) pixels.push(...image.data.slice(((f.sy + y) * 64 + f.sx + x) * 4, ((f.sy + y) * 64 + f.sx + x) * 4 + 4));
    unique.add(pixels.join());
    const neutral = toolBodyFrame(tool, dir, 0);
    const soles = (frame, x0, x1, y) => [...image.data.slice(((frame.sy + y) * 64 + frame.sx + x0) * 4, ((frame.sy + y) * 64 + frame.sx + x1) * 4)];
    for (let y = 30; y < 32; y++) {
      // The Shovel lifts one boot onto the blade; the other one stays put.
      // Side views check the part of the planted leg behind the raised boot.
      const [x0, x1] = !p.boot ? [0, 16] : p.boot.side === 'L' ? [8, 16] : p.boot.side === 'R' ? [0, 8]
        : dir === 'left' ? [p.boot.x + 6, 16] : [0, p.boot.x];
      eq(soles(f, x0, x1, y), soles(neutral, x0, x1, y), `${tool}/${dir}/${phase}: planted soles do not move at y=${y}`);
    }
    if (p.boot) {
      ok(alpha(image, f.sx + p.boot.x + 2, f.sy + p.boot.y) > 0, `${tool}/${dir}/${phase}: raised boot is drawn`);
      const o = toolOverlayFrame(tool, dir, phase);
      eq(alpha(image, o.sx + p.boot.x + 2, o.sy + p.boot.y) > 0, dir !== 'up',
        `${tool}/${dir}/${phase}: raised boot goes in front of the shaft (except facing away)`);
    }
    ok(alpha(image, f.sx + p.hand.x, f.sy + p.hand.y) > 0, `${tool}/${dir}/${phase}: body hand actually contains pixels at grip`);
    const spr = art.tool(tool, dir, phase);
    ok(alpha(spr, ACTION_TOOL_GRIP.x, ACTION_TOOL_GRIP.y) > 0, `${tool}/${dir}/${phase}: tool contains pixels at grip`);
    ok(art.body(tool, dir, phase).data.some(v => v), `${tool}/${dir}/${phase}: image-free body draws`);
    const g = fixture(tool, dir); g.requestInteract();
    g.toolAction.elapsed = [0, 0.1, 0.23, tool === 'shovel' ? 0.35 : 0.3][phase];
    const before = clone(g.s), canvas = new FakeCanvas(); canvas.width = 80; canvas.height = 80;
    const ctx = canvas.getContext('2d'), draws = [];
    ctx.drawImage = (...args) => draws.push(args);
    const view = { x: 6 * 16, y: 13 * 16, w: 80, h: 80 };
    drawWorldScene(ctx, g, data, theme, 10, [], view, { playerToolSheet: { ...FARMER_TOOLS_SHEET, ready: true, image } });
    const bodyIndex = draws.findIndex(d => d[0] === image), toolIndex = dir === 'up' ? bodyIndex - 1 : bodyIndex + 1;
    const bodyDraw = draws[bodyIndex], toolDraw = draws[toolIndex];
    eq([bodyDraw[1], bodyDraw[2]], [f.sx, f.sy], `${tool}/${dir}/${phase}: correct action source frame`);
    eq([toolDraw[1] + ITEM_TOOL_GRIP.x, toolDraw[2] + ITEM_TOOL_GRIP.y], [bodyDraw[5] + p.hand.x, bodyDraw[6] + p.hand.y], `${tool}/${dir}/${phase}: rendered grip stays exactly in hand`);
    const front = draws.slice(Math.max(toolIndex, bodyIndex) + 1).find(d => d[0] === image);
    const over = tool === 'shovel' && dir !== 'up' ? toolOverlayFrame(tool, dir, phase) : null;
    eq(front ? [front[1], front[2]] : null, over ? [over.sx, over.sy] : null,
      `${tool}/${dir}/${phase}: hands and boot drawn over the tool only for the Shovel`);
    eq(g.s, before, 'drawing never applies an impact');
    drawWorldScene(ctx, g, data, theme, 10, [], view, { playerToolSheet: { ready: false, image: null } });
    eq(g.s, before, 'missing images keep headless drawing safe and mutation-free');
    draws.length = 0;
    drawWorldScene(ctx, g, data, theme, 100, [], view, { reducedMotion: true, playerToolSheet: { ...FARMER_TOOLS_SHEET, ready: true, image } });
    eq(draws.find(d => d[0] === image)[1], 0, 'reduced motion pins body pose regardless of timeline phase');
  }
  eq(unique.size, 4, `${tool}/${dir}: all four original tool poses are distinct`);
}
for (const dir of Object.keys(dirs)) {
  eq(carryHand(dir), toolBodyPose('hoe', dir, 0).hand, `${dir}: a tool is carried where it always was`);
  eq(carryHand(dir), toolBodyPose('scythe', dir, 0).hand, `${dir}: the scythe too`);
  const lifted = [1, 2].map((phase) => !!toolBodyPose('shovel', dir, phase).boot);
  eq(lifted, [true, true], `${dir}: the shovel lifts a boot for the press`);
  ok(!toolBodyPose('shovel', dir, 0).boot && !toolBodyPose('shovel', dir, 3).boot, `${dir}: and plants it again after`);
  eq(art.overlay('shovel', dir, 1).data.some(v => v), dir !== 'up', `${dir}: image-free overlay matches the sheet`);
}
{
  let warnings = 0;
  const { width, height } = FARMER_TOOLS_SHEET;
  const img = { width, height, naturalWidth: width, naturalHeight: height };
  Object.defineProperty(img, 'src', { set() { queueMicrotask(() => img.onload()); } });
  const sheet = await loadFarmerSheet({ layout: FARMER_TOOLS_SHEET, createImage: () => img, warn: () => warnings++ });
  ok(sheet.ready, 'shared fail-soft loader accepts tall tool sheet');
  eq(warnings, 0, 'valid tool sheet loads without warnings');
}
{
  const warnings = [];
  const img = { width: 64, height: 128 };
  Object.defineProperty(img, 'src', { set() { queueMicrotask(() => img.onload()); } });
  const sheet = await loadFarmerSheet({ layout: FARMER_TOOLS_SHEET, createImage: () => img, warn: m => warnings.push(m) });
  eq(sheet.ready, false, 'incorrect tool sheet dimensions fall back');
  eq(warnings.length, 1, 'tool sheet failure warns once');
  ok(warnings[0].includes('farmer_tools.png') && warnings[0].includes('built-in tool poses'), 'failure warning names the right asset and fallback');
}
console.log(`TOOL ACTIONS: ${checks} ASSERTIONS PASSED\n`);
