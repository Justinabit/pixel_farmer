// Phase 4: pure, capped, cosmetic physics; no renderer-driven rewards or saves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Game } from '../src/game.js';
import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { createWorldFx, FX_LIMITS, TREE_FALL, fallDirection, treeFallFrame } from '../src/systems/world-fx.js';
import { createArtSprites } from '../src/art/sprites.js';
import { createEffectArt } from '../src/art/effects.js';
import { createFallingTreeArt, fallMatrix } from '../src/art/falling-trees.js';
import { drawWorldScene } from '../src/renderer.js';
import { FakeCanvas, installFakeDOM } from '../tools/pixel-canvas.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map(name => [name, JSON.parse(read(`data/${name}.json`))])));
const clone = s => JSON.parse(JSON.stringify(s));
let checks = 0;
const ok = (v, msg) => { assert.ok(v, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const near = (a, b, msg, eps = 1e-8) => { ok(Math.abs(a - b) <= eps, `${msg}: ${a} versus ${b}`); };
const dirs = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
function fixture({ kind = null, hp = 1, dir = 'down', reduced = false, terrain = 'G', wire = false } = {}) {
  const s = createNewState(data, { username: 'world-fx-tests', slot: 0 });
  s.time.minutes = 600;
  const ground = [...s.terrain];
  for (let y = 12; y < 24; y++) for (let x = 4; x < 22; x++) {
    s.tiles[y * s.cols + x].object = null; ground[y * s.cols + x] = terrain;
  }
  s.terrain = ground.join('');
  const [dx, dy] = dirs[dir]; s.player = { x: 8.5 - dx, y: 16.5 - dy, dir };
  const g = new Game(data, s), sounds = [];
  if (kind) g.tile(8, 16).object = { kind, hp, v: 1 };
  const fx = createWorldFx({ data, getGame: () => g, random: () => 0.5,
    reducedMotion: reduced, onSound: name => sounds.push(name) });
  if (wire) g.on('fx', e => fx.add(e));
  return { g, fx, sounds };
}
function stepTo(fx, seconds, hz = 60) {
  const frames = Math.floor(seconds * hz + 1e-9);
  for (let i = 0; i < frames; i++) fx.update(1 / hz);
  const rest = seconds - frames / hz; if (rest > 1e-9) fx.update(rest);
}
console.log('--- cosmetic world physics, falling trees and drops ---------------');

for (const kind of ['chip', 'spark', 'till', 'water', 'leaf']) {
  const { g, fx } = fixture(), before = clone(g.s);
  const [f] = fx.add({ kind, x: 8, y: 16, count: 1 });
  const start = f.z; fx.update(0.05);
  ok(f.z > start, `${kind}: launches upward`);
  fx.update(0.2);
  ok(f.vz < (kind === 'leaf' ? 12 : 39), `${kind}: gravity reduces upward velocity`);
  stepTo(fx, 2);
  eq(f.bounces, kind === 'chip' || kind === 'spark' ? 1 : 0, `${kind}: exactly the intended bounce count`);
  eq(f.resting, true, `${kind}: falls back to ground`);
  eq(f.z, 0, `${kind}: never sinks under ground`);
  eq(fx.items.length, 0, `${kind}: fades and is removed`);
  eq(g.s, before, `${kind}: simulation cannot mutate the world`);
}
{
  const { fx } = fixture();
  const [chip] = fx.add({ kind: 'chip', x: 8, y: 16, count: 1 });
  const [leaf] = fx.add({ kind: 'leaf', x: 8, y: 16, count: 1 });
  fx.update(0.7);
  ok(chip.resting && !leaf.resting && leaf.z > 0, 'leaves flutter/fall more slowly than chips');
}
for (const hz of [60, 120, 144]) {
  for (const kind of ['chip', 'spark', 'leaf', 'water', 'till']) {
    const a = fixture(), b = fixture();
    const [fa] = a.fx.add({ kind, x: 8, y: 16, count: 1 });
    const [fb] = b.fx.add({ kind, x: 8, y: 16, count: 1 });
    stepTo(a.fx, 0.6, hz); b.fx.update(0.6);
    for (const field of ['x', 'y', 'z', 'vz', 'life', 'age']) near(fa[field], fb[field], `${kind}/${hz}Hz: analytic ${field}`);
    eq(fa.bounces, fb.bounces, `${kind}/${hz}Hz: same contact count regardless of refresh`);
  }
}

for (const [kind, resource, tool] of [['tree', 'wood', 'axe'], ['rock', 'stone', 'pickaxe'], ['weed', 'fiber', 'scythe']]) {
  const { g, fx } = fixture({ kind, wire: true });
  g.s.activeTool = data.config.hotbar.indexOf(tool);
  let creditedOnDrop = false;
  g.on('fx', e => { if (e.kind === 'drop') creditedOnDrop = g.s.resources[e.itemId] === e.quantity; });
  g.requestInteract(); g.advanceToolAction(0.219);
  eq(g.s.resources[resource], 0, `${kind}: no reward before strike`);
  eq(fx.items.length, 0, `${kind}: no effect before strike`);
  g.advanceToolAction(0.001);
  ok(creditedOnDrop, `${kind}: inventory is credited BEFORE visual drop event`);
  eq(g.tile(8, 16).object, null, `${kind}: gameplay removal is immediate`);
  ok(!g.blocked(8.5, 16.5), `${kind}: falling art and flying drops do not block collision`);
  ok(fx.items.some(f => f.kind === 'drop' && f.itemId === resource), `${kind}: original item visual pops out`);
  if (kind === 'tree') ok(fx.items.some(f => f.kind === 'fallingTree'), 'tree snapshots exist only after final hit');
  const saved = clone(g.toJSON()), before = clone(g.s);
  stepTo(fx, 4);
  eq(g.s, before, `${kind}: completing effects never gives additional rewards/XP`);
  const loaded = new Game(data, sanitizeState(data, saved));
  eq(loaded.s.resources[resource], before.resources[resource], `${kind}: save during flight retains ALL rewards`);
  ok(!('fx' in saved) && !('feedback' in saved) && !('fallingTree' in saved), `${kind}: no temporary state enters saves`);
}
{
  const { g, fx } = fixture({ wire: true });
  const crop = data.cropsById.turnip;
  g.tile(8,16).crop = { id:'turnip', progress:999, watered:true, withered:false };
  const qty = g.harvest(8,16);
  ok(qty > 0, 'mature crop fixture harvests');
  eq(g.s.inventory.crops.turnip, qty, 'harvest is credited immediately');
  ok(fx.items.some(f => f.kind === 'drop' && f.itemId === crop.id), 'crop harvest also emits cosmetic drops');
  stepTo(fx, 4);
  eq(g.s.inventory.crops.turnip, qty, 'harvest drop flight cannot duplicate crops');
}
{
  const { fx } = fixture(); fx.add({kind:'chip',x:8,y:16});
  const before = structuredClone(fx.items);
  for (const dt of [0,-1,NaN,Infinity]) fx.update(dt);
  eq(fx.items,before,'invalid or nonpositive delta cannot corrupt physics');
}
for (const [kind, item] of [['flower', 'wildFlower'], ['herb', 'herb'], ['berryBush', 'berries']]) {
  const { g, fx, sounds } = fixture({ kind, wire: true });
  g.pickForage(8, 16);
  eq(g.s.inventory.forage[item], 1, `${item}: awarded immediately`);
  const drops = fx.items.filter(f => f.kind === 'drop');
  eq(drops.map(f => f.itemId), [item], `${item}: correct visual item identity`);
  stepTo(fx, 2);
  eq(g.s.inventory.forage[item], 1, `${item}: pickup animation does not duplicate item`);
  eq(sounds.filter(s => s === 'pickup').length, 1, `${item}: small pickup sound once on visual arrival`);
}
{
  const { g, fx } = fixture({ kind: 'tree', hp: 3, wire: true });
  g.clearObject(8, 16, 'axe');
  ok(!fx.items.some(f => f.kind === 'fallingTree' || f.kind === 'drop'), 'non-final hits do not fell tree or invent drops');
}
for (const dir of Object.keys(dirs)) {
  const { g, fx, sounds } = fixture({ kind: 'tree', dir, wire: true });
  g.clearObject(8, 16, 'axe');
  const tree = fx.items.find(f => f.kind === 'fallingTree');
  eq(tree.direction, dir, `${dir}: tree tips away from player around its base`);
  eq(tree.variant, 1, `${dir}: original tree identity is retained`);
  eq(tree.season, g.seasonName(), `${dir}: current season is retained`);
  fx.update(TREE_FALL.tip - 0.001);
  eq(tree.landed, false, `${dir}: no early landing`);
  eq(sounds.filter(s => s === 'treeLand').length, 0, `${dir}: no early landing sound`);
  fx.update(0.001);
  eq(tree.landed, true, `${dir}: lands on elapsed-time threshold`);
  eq(fx.items.filter(f => f.kind === 'dust').length, 8, `${dir}: landing dust at contact`);
  eq(fx.items.filter(f => f.kind === 'leaf').length, 10, `${dir}: landing leaves at contact`);
  eq(sounds.filter(s => s === 'treeLand').length, 1, `${dir}: one soft landing sound`);
  fx.update(0.2);
  eq(sounds.filter(s => s === 'treeLand').length, 1, `${dir}: no repeated landing event`);
  fx.update(0.6);
  ok(!fx.items.includes(tree), `${dir}: landed tree fades away`);
}
{
  const { fx, sounds } = fixture();
  fx.add({ kind: 'fallingTree', x: 8, y: 16, season: 'Spring' });
  fx.update(3);
  eq(sounds.filter(s => s === 'treeLand').length, 1, 'large dt lands tree once');
  eq(fx.items.length, 0, 'large dt also advances and retires landing children');
}
eq(fallDirection(0, 0, { x: 0.5, y: 0.5, dir: 'bad' }), 'down', 'invalid facing has a safe fall direction');
near(treeFallFrame(TREE_FALL.tip), TREE_FALL.frames - 1, 'landed frame is last pose');
{
  const start = fallMatrix('right', 1), middle = fallMatrix('right', 8), end = fallMatrix('right', 16);
  ok(Math.atan2(end.b, end.a) - Math.atan2(middle.b, middle.a) > Math.atan2(middle.b, middle.a) - Math.atan2(start.b, start.a), 'tree angular travel accelerates');
}

for (const hz of [60, 120, 144]) {
  const a = fixture(), b = fixture();
  const [fa] = a.fx.add({ kind: 'drop', itemId: 'wood', quantity: 1, x: 8, y: 16 });
  const [fb] = b.fx.add({ kind: 'drop', itemId: 'wood', quantity: 1, x: 8, y: 16 });
  stepTo(a.fx, 1, hz); b.fx.update(1);
  eq(fa.stage, 'fly', `${hz}Hz: drop goes through pop, bounce and pause before flight`);
  eq(fa.bounces, 1, `${hz}Hz: item bounces exactly once`);
  for (const field of ['x', 'y', 'z', 'stageAge']) near(fa[field], fb[field], `${hz}Hz: frame-independent drop ${field}`);
  a.g.move(1, 0, 0.05); a.fx.update(0.05); a.fx.update(0.3);
  eq(a.fx.items.length, 0, `${hz}Hz: homing arrives and retires`);
  near(fa.x, a.g.s.player.x, `${hz}Hz: tracks CURRENT player x`);
  near(fa.y, a.g.s.player.y + 0.2, `${hz}Hz: tracks CURRENT player feet`);
  eq(a.sounds.filter(s => s === 'pickup').length, 1, `${hz}Hz: arrival sound once`);
}
{
  const { fx } = fixture();
  const [f] = fx.add({ kind: 'drop', itemId: 'stone', quantity: 1, x: 8, y: 16 });
  stepTo(fx, 0.7);
  eq(f.stage, 'pause', 'drop visibly rests after its bounce');
  const x = f.x, y = f.y; fx.update(0.05);
  eq([f.x, f.y, f.z], [x, y, 0], 'brief ground pause does not slide');
}
{
  const { fx, sounds } = fixture();
  fx.add({ kind: 'drop', itemId: 'fiber', quantity: 99, x: 8, y: 16 });
  eq(fx.items.length, 3, 'large reward uses at most three cosmetic icons');
  fx.update(3);
  eq(sounds.filter(s => s === 'pickup').length, 1, 'simultaneous pickups coalesce instead of making a loud chord');
  fx.update(3); eq(sounds.length, 1, 'expired drops cannot sound twice');
}
{
  const { fx, sounds } = fixture();
  for (const e of [{kind:'chip'}, {kind:'leaf'}, {kind:'drop',itemId:'stone',quantity:1}, {kind:'fallingTree'}, {kind:'text',text:'+1'}]) fx.add({ x:8,y:16,...e });
  fx.update(0.1); const before = structuredClone(fx.items);
  fx.update(10, { paused: true });
  eq(fx.items, before, 'a panel freezes age, life, arcs, fall, homing and text');
  eq(sounds, [], 'paused effects cannot land or collect off-screen');
  fx.update(0.1); ok(fx.items[0].age > before[0].age, 'resume continues rather than catches up');
}
{
  const { fx, sounds } = fixture({ reduced: true });
  eq(fx.add({ kind: 'fallingTree', x: 8, y: 16 }), [], 'reduced motion omits tipping trees');
  const [chip] = fx.add({ kind: 'chip', x: 8, y: 16, count: 1 });
  const [drop] = fx.add({ kind: 'drop', itemId: 'wood', quantity: 1, x: 8, y: 16 });
  fx.update(0.2);
  eq([chip.x, chip.y, chip.z, chip.bounces], [8.5, 16.5, 0, 0], 'reduced particles neither launch, flutter nor bounce');
  eq([drop.x, drop.y, drop.z, drop.stage], [8.5, 16.5, 0, 'static'], 'reduced drops are static, not flying icons');
  fx.update(0.3); eq(sounds, ['pickup'], 'static pickup can still give quiet audio feedback');
}
{
  const { fx, sounds } = fixture();
  fx.add({ kind: 'fallingTree', x:8,y:16 }); fx.add({ kind:'chip',x:8,y:16 });
  fx.add({ kind:'drop', itemId:'stone', quantity:1, x:8,y:16 }); fx.add({text:'+1',x:8,y:16});
  fx.update(0.1); fx.setReducedMotion(true);
  ok(fx.items.every(f => f.text), 'enabling reduced motion cancels in-flight decoration immediately');
  fx.update(10); eq(sounds, [], 'cancelled visual-only effects have no late landing/pickup callbacks');
  fx.setReducedMotion(false);
  eq(fx.add({kind:'drop',itemId:'wood',quantity:1,x:8,y:16})[0].stage, 'pop', 'new actions animate when reduced motion is disabled');
}

// Footsteps follow actual distance, not held keys, render count or wall time.
for (const terrain of ['D', 'P', 'G', 'tilled']) for (const hz of [60, 120, 144]) {
  const { g, fx } = fixture({ terrain: terrain === 'tilled' ? 'G' : terrain });
  g.s.player = { x: 7.5, y: 18.5, dir: 'right' };
  if (terrain === 'tilled') for (let x = 4; x < 22; x++) g.tile(x, 18).tilled = true;
  fx.clear(); const seen = new Set();
  for (let i = 0; i < hz; i++) {
    g.move(1, 0, 1 / hz); fx.update(1 / hz);
    for (const f of fx.items) if (f.kind === 'dust') seen.add(f);
  }
  eq(seen.size, terrain === 'G' ? 0 : 12, `${terrain}/${hz}Hz: two puffs per distance-matched footstep`);
  const atStop = new Set(fx.items);
  for (let i = 0; i < hz; i++) {
    fx.update(1 / hz);
    ok(fx.items.every(f => atStop.has(f)), `${terrain}/${hz}Hz: standing creates no new dust`);
  }
}
{
  const { g, fx } = fixture({ terrain: 'D' });
  g.s.player = { x: 7.5, y: 18.5, dir: 'right' }; g.tile(8, 18).object = { kind:'rock', hp:3, v:0 }; fx.clear();
  for (let i = 0; i < 120; i++) { g.move(1, 0, 1 / 60); fx.update(1 / 60); }
  eq(fx.items.length, 0, 'held movement against an obstruction creates no dust');
  g.tile(8, 18).object = null; fx.setReducedMotion(true);
  for (let i = 0; i < 60; i++) { g.move(1, 0, 1 / 60); fx.update(1 / 60); }
  eq(fx.items.length, 0, 'reduced motion omits footstep dust even on dirt');
  fx.setReducedMotion(false); g.s.player.x = 20.5; fx.update(1 / 60);
  eq(fx.items.length, 0, 'teleports do not create a trail of footstep dust');
}
{
  const { g, fx } = fixture(); const before = clone(g.s);
  for (let i = 0; i < 500; i++) fx.add({kind:'chip',x:8,y:16});
  eq(fx.items.length, FX_LIMITS.particles, 'particle count has a hard bound');
  for (let i = 0; i < 50; i++) fx.add({kind:'drop',itemId:'wood',quantity:3,x:8,y:16});
  eq(fx.items.filter(f => f.kind === 'drop').length, FX_LIMITS.drops, 'drop visuals have a hard bound');
  for (let i = 0; i < 20; i++) fx.add({kind:'fallingTree',x:8,y:16});
  eq(fx.items.filter(f => f.kind === 'fallingTree').length, FX_LIMITS.trees, 'simultaneous falling trees have a hard bound');
  for (let i = 0; i < 500; i++) fx.add({text:'+1',x:8,y:16});
  eq(fx.items.length, FX_LIMITS.total, 'total effects including text remain bounded');
  eq(g.s, before, 'discarding visuals at the cap cannot discard inventory or change gameplay');
  fx.clear(); eq(fx.items.length, 0, 'sleep/logout/rebirth can cancel all visual effects');
}

// Procedural art remains available with every external image missing.
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map(m => [m[1], m[2]]));
installFakeDOM(theme);
const C = t => theme[t] || theme['--color-ink'];
const sprites = createArtSprites(data, theme, C), trees = createFallingTreeArt(sprites), effects = createEffectArt(theme, C);
const hash = canvas => { let h = 2166136261; for (const byte of canvas.data) h = Math.imul(h ^ byte, 16777619) >>> 0; return h; };
const icons = ['wood','stone','fiber','wildFlower','herb','berries'].map(id => effects.drop(id));
eq(new Set(icons.map(hash)).size, 6, 'all resource/forage drops have distinct original silhouettes');
for (const kind of ['rockChip', 'dust']) ok(hash(effects.particle(kind,0)) !== hash(effects.particle(kind,1)), `${kind}: readable changing original frames`);
for (const direction of Object.keys(dirs)) {
  const frames = [0,8,12,17].map(i => trees.frame(1,'Spring',direction,i).canvas);
  eq(new Set(frames.map(hash)).size, 4, `${direction}: tree changes pose around its base`);
  ok(frames.every(c => c.data.some((v,i) => i % 4 === 3 && v)), `${direction}: all cached tree frames contain visible art`);
}
for (let v = 0; v < 3; v++) for (const season of ['Spring','Summer','Autumn','Winter']) trees.frame(v,season,'left',10);
ok(trees.cache.size <= 64, 'tree frame cache is bounded');
{
  const { g, fx } = fixture(); const before = clone(g.s);
  fx.add({kind:'fallingTree',x:8,y:16,season:'Spring'});
  fx.add({kind:'drop',itemId:'wood',quantity:1,x:8,y:16});
  fx.add({kind:'leaf',x:8,y:16,count:1}); fx.update(0.4);
  const canvas = new FakeCanvas(); canvas.width=160; canvas.height=144;
  const ctx = canvas.getContext('2d'), original = ctx.drawImage.bind(ctx), draws=[];
  ctx.drawImage = (image,...args) => { draws.push([image,...args]); original(image,...args); };
  drawWorldScene(ctx,g,data,theme,10,fx.items,{x:4*16,y:11*16,w:160,h:144});
  ok(canvas.data.some((v,i)=>i%4===3&&v), 'headless full scene draws falls, drops and arcs without images');
  ok(draws.some(d=>d[0].width===96&&d[0].height===96), 'falling snapshot is y-sorted into the world');
  for (const d of draws) {
    const dest = d.length >= 9 ? d.slice(5,9) : d.slice(1,5);
    ok(dest.every(Number.isInteger), 'all destination positions and sizes remain whole pixels');
  }
  eq(g.s,before,'rendering decorative effects never mutates game state');
  // Only the effect age controls leaf flutter/frame, so a paused render is
  // identical at different wall-clock timestamps even while scenery moves.
  const leaf = fx.items.find(f=>f.kind==='leaf'); draws.length=0;
  drawWorldScene(ctx,g,data,theme,11,[leaf],{x:4*16,y:11*16,w:160,h:144});
  const a=draws.at(-1); draws.length=0;
  drawWorldScene(ctx,g,data,theme,100,[leaf],{x:4*16,y:11*16,w:160,h:144});
  eq(draws.at(-1),a,'paused leaf frame and flutter do not use wall-clock time');
  draws.length=0;
  drawWorldScene(ctx,g,data,theme,100,fx.items,{x:4*16,y:11*16,w:160,h:144},{reducedMotion:true});
  ok(!draws.some(d=>d[0].width===96&&d[0].height===96),'reduced-motion draw never rotates tree snapshots');
}
// ---- Phase 24C: the dug plant is tossed clear ----------------------------------
for (const dir of ['down', 'up', 'left', 'right']) {
  const { g, fx } = fixture({ dir }), before = clone(g.s);
  const [plant] = fx.add({ kind: 'uproot', x: 8, y: 16, dir, crop: 'turnip', stage: 1 });
  const from = { x: plant.x, y: plant.y };
  fx.update(0.3);
  const dx = plant.x - from.x, dy = plant.y - from.y;
  ok(plant.z > 2, `uproot/${dir}: flies up`);
  if (dir === 'left' || dir === 'right') ok(Math.sign(dx) === dirs[dir][0], `uproot/${dir}: onward, away from the farmer`);
  else ok(Math.abs(dx) > Math.abs(dy), `uproot/${dir}: off to one side, so it shows`);
  stepTo(fx, 1);
  eq(fx.items.includes(plant), false, `uproot/${dir}: gone within a second`);
  eq(g.s, before, `uproot/${dir}: cosmetic only`);
}
{
  const { fx } = fixture({ reduced: true });
  eq(fx.add({ kind: 'uproot', x: 8, y: 16, dir: 'down', crop: 'turnip', stage: 0 }), [], 'reduced motion: no flying plant');
  const clods = fx.add({ kind: 'clod', x: 8, y: 16, count: 4 });
  eq([clods.length, clods.every(c => c.resting && c.z === 0)], [4, true], 'reduced motion: still clods, resting');
}
{
  const { fx } = fixture();
  fx.add({ kind: 'uproot', x: 8, y: 16, dir: 'down', crop: 'turnip', stage: 0 });
  fx.setReducedMotion(true);
  eq(fx.items.length, 0, 'turning reduced motion on removes a tossed plant');
  fx.setReducedMotion(false);
  fx.setQuality('low');
  for (let i = 0; i < 9; i++) {
    fx.add({ kind: 'uproot', x: 7 + (i % 3), y: 15 + Math.floor(i / 3), dir: 'down', crop: 'turnip', stage: 0 });
    fx.add({ kind: 'clod', x: 8, y: 16, count: 4 });
  }
  ok(fx.items.length <= 48 && fx.items.filter(f => f.kind === 'uproot').length === 9, 'a full 3x3 dig stays inside the low-quality cap');
}
{
  installFakeDOM(theme);
  const sprites = createArtSprites(data, theme, C);
  const crop = data.cropsById.turnip;
  const [up, side, flipped] = [0, 1, 2].map(turn => sprites.uprootedSprite(crop, 1, false, 'Spring', false, turn));
  eq([side.width, side.height], [up.height, up.width], 'a quarter turn swaps the size');
  const pixel = (c, x, y) => c.data.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 4).join();
  ok([...Array(up.height).keys()].every(y => [...Array(up.width).keys()].every(x =>
    pixel(up, x, y) === pixel(flipped, up.width - 1 - x, up.height - 1 - y))), 'a half turn keeps every pixel');
  ok([...up.data].some(v => v), 'the pulled plant has pixels');
}
{
  const { g, fx } = fixture();
  const view = { x: 4 * 16, y: 11 * 16, w: 160, h: 144 };
  const draw = (items) => {
    const canvas = new FakeCanvas(); canvas.width = 160; canvas.height = 144;
    drawWorldScene(canvas.getContext('2d'), g, data, theme, 10, items, view);
    return canvas.data.join();
  };
  const bare = draw([]);
  fx.add({ kind: 'uproot', x: 8, y: 16, dir: 'down', crop: 'turnip', stage: 1 });
  fx.add({ kind: 'clod', x: 8, y: 16, count: 3 });
  fx.update(0.25);
  ok(draw(fx.items) !== bare, 'the tossed plant and clods are drawn in the world');
}

console.log(`WORLD FX: ${checks} ASSERTIONS PASSED\n`);
