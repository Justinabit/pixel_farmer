// Phase 23A: area scythe upgrades. Run with npm test, or node tests/scythe.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { prepareLoad } from '../src/migration.js';
import { xpFor } from '../src/systems/leveling.js';
import { swingGridHTML } from '../src/item-ui.js';
import { drawWorldScene } from '../src/renderer.js';
import { FakeCanvas, installFakeDOM } from '../tools/pixel-canvas.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((name) => [name, JSON.parse(read(`data/${name}.json`))])));
let checks = 0;
const ok = (v, msg) => { assert.ok(v, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const clone = (v) => JSON.parse(JSON.stringify(v));

const dirs = { down: [0, 1], left: [-1, 0], right: [1, 0], up: [0, -1] };
const AX = 8, AY = 16; // the tile ahead of the farmer in every fixture
const [T1, T2] = data.items.toolUpgrades.scythe;
const HARVEST = data.config.stamina.costs.harvest, CLEAR = data.config.stamina.costs.clear;

/** An empty patch of ground with the farmer one tile short of (AX, AY). */
function farm({ tier = 1, dir = 'down' } = {}) {
  const s = createNewState(data, { username: 'scythe-tests', slot: 0 });
  s.time.minutes = 600;
  s.level = 5; // no level-up (and so no energy refill) inside a test
  for (let y = 12; y < 21; y++) for (let x = 4; x < 14; x++) {
    Object.assign(s.tiles[y * s.cols + x], { object: null, crop: null, tilled: false, watered: false, fert: null });
  }
  const [dx, dy] = dirs[dir];
  s.player = { x: AX + 0.5 - dx, y: AY + 0.5 - dy, dir };
  s.activeTool = data.config.hotbar.indexOf('scythe');
  s.upgrades.scythe = tier;
  return new Game(data, s);
}
const ripe = (g, x, y, id = 'turnip') => Object.assign(g.tile(x, y),
  { tilled: true, crop: { id, progress: 99, unwatered: 0, withered: false } });
const green = (g, x, y, id = 'turnip') => Object.assign(g.tile(x, y),
  { tilled: true, crop: { id, progress: 0, unwatered: 0, withered: false } });
const weed = (g, x, y) => { g.tile(x, y).object = { kind: 'weed', hp: 1, v: 0 }; };
function events(g) {
  const log = [];
  for (const name of ['sound', 'fx', 'toast', 'confirm', 'dirty']) g.on(name, (payload) => log.push({ name, payload }));
  return log;
}
const texts = (log) => log.filter((e) => e.name === 'fx' && e.payload.text).map((e) => e.payload.text);
const sounds = (log) => log.filter((e) => e.name === 'sound').map((e) => e.payload);
const toasts = (log) => log.filter((e) => e.name === 'toast').map((e) => e.payload);
const keys = (tiles) => tiles.map((t) => `${t.x - AX},${t.y - AY}`).sort();

console.log('--- Phase 23A scythe upgrades -----------------------------------');

// ---- data and saves ------------------------------------------------------
eq([T1.name, T1.cost, T1.requiredLevel, T1.materials, T1.area],
  ['Sturdy Scythe', 1200, 4, { wood: 10, fiber: 15 }, { w: 3, h: 1 }], 'tier 1 as approved');
eq([T2.name, T2.cost, T2.requiredLevel, T2.materials, T2.area],
  ['Broad Scythe', 2800, 7, { stone: 8, fiber: 30 }, { w: 3, h: 3 }], 'tier 2 as approved');
eq(createNewState(data, {}).upgrades.scythe, 0, 'new saves start with the plain scythe');
{
  const legacy = JSON.parse(read('tests/fixtures/save-v1.2.0.json'));
  eq(legacy.upgrades?.scythe, undefined, 'the old fixture predates the scythe upgrade');
  // main.js loads a save as sanitizeState(prepareLoad(raw)).
  const loaded = sanitizeState(data, prepareLoad(data, legacy).state);
  eq(loaded.upgrades.scythe, 0, 'loading an old save fills tier 0');
  const g = new Game(data, loaded);
  Object.assign(g.s, { level: 4, cash: 5000 });
  Object.assign(g.s.resources, { wood: 10, fiber: 15 });
  ok(g.buyUpgrade('scythe') && g.s.upgrades.scythe === 1, 'an old save can buy the first tier');
  const stripped = createNewState(data, {});
  delete stripped.upgrades.scythe;
  eq(sanitizeState(data, stripped).upgrades.scythe, 0, 'sanitising a state without the key fills tier 0');
}

// ---- buying --------------------------------------------------------------
{
  const g = farm({ tier: 0 });
  g.s.level = 3; g.s.cash = 10000;
  Object.assign(g.s.resources, { wood: 10, stone: 8, fiber: 45 });
  eq(g.buyUpgrade('scythe'), false, 'level gate');
  g.s.level = 4; g.s.resources.fiber = 14;
  eq(g.buyUpgrade('scythe'), false, 'material gate');
  g.s.resources.fiber = 45;
  eq(g.buyUpgrade('scythe'), true, 'tier 1 bought');
  eq([g.s.upgrades.scythe, g.s.cash, g.s.resources.wood, g.s.resources.fiber], [1, 8800, 0, 30], 'tier 1 price paid');
  g.s.level = 7;
  eq(g.buyUpgrade('scythe'), true, 'tier 2 bought');
  eq([g.s.upgrades.scythe, g.s.cash, g.s.resources.stone, g.s.resources.fiber], [2, 6000, 0, 0], 'tier 2 price paid');
  ok(g.upgradeInfo('scythe').maxed && !g.buyUpgrade('scythe'), 'no third tier');
  g.s.level = g.levelCap(); ok(g.doRebirth(), 'rebirth runs');
  eq(g.s.upgrades.scythe, 0, 'rebirth resets the scythe like the other tools');
}

// ---- swing shape ---------------------------------------------------------
eq(keys(farm({ tier: 0 }).scytheTiles(AX, AY)), ['0,0'], 'the plain scythe covers the tile ahead');
for (const dir of Object.keys(dirs)) {
  const line = dir === 'up' || dir === 'down' ? ['-1,0', '0,0', '1,0'] : ['0,-1', '0,0', '0,1'];
  eq(keys(farm({ tier: 1, dir }).scytheTiles(AX, AY)), line.sort(), `${dir}: tier 1 lies across the facing`);
  eq(farm({ tier: 2, dir }).scytheTiles(AX, AY).length, 9, `${dir}: tier 2 covers nine tiles`);
  eq(new Set(keys(farm({ tier: 2, dir }).scytheTiles(AX, AY))).size, 9, `${dir}: tier 2 tiles are distinct`);
}

// ---- the plain scythe is unchanged ---------------------------------------
{
  const g = farm({ tier: 0 });
  ripe(g, AX - 1, AY); ripe(g, AX, AY); ripe(g, AX + 1, AY);
  eq(g.scytheSweepPlan(AX, AY), null, 'no sweep at tier 0');
  g.useTool(AX, AY);
  eq([g.s.inventory.crops.turnip, !!g.tile(AX - 1, AY).crop, !!g.tile(AX + 1, AY).crop], [1, true, true], 'one tile only');
}

// ---- harvesting ----------------------------------------------------------
for (const dir of Object.keys(dirs)) {
  const g = farm({ tier: 1, dir }), log = events(g);
  const side = dir === 'up' || dir === 'down' ? [1, 0] : [0, 1];
  for (const k of [-1, 0, 1]) ripe(g, AX + side[0] * k, AY + side[1] * k);
  const outside = [AX + 2 * side[0], AY + 2 * side[1]];
  ripe(g, ...outside);
  const before = { stamina: g.s.stamina, xp: g.s.xp, total: g.s.stats.totalHarvested };
  g.useTool(AX, AY);
  eq(g.s.inventory.crops.turnip, 3, `${dir}: three crops in one swing`);
  eq(g.s.stats.totalHarvested - before.total, 3, `${dir}: every crop counts`);
  eq(before.stamina - g.s.stamina, HARVEST, `${dir}: energy once per swing`);
  eq(g.s.xp - before.xp, 3 * xpFor(data, 'harvest'), `${dir}: XP per tile`);
  ok(g.tile(...outside).crop, `${dir}: nothing outside the area`);
  eq(texts(log), ['+3 Turnip', `+${3 * xpFor(data, 'harvest')} XP`], `${dir}: one summed line per item`);
  eq(sounds(log), ['harvest'], `${dir}: one sound`);
}
{
  const g = farm({ tier: 2 }), log = events(g);
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) ripe(g, AX + x, AY + y);
  eq([Math.floor(g.s.player.x), Math.floor(g.s.player.y)], [AX, AY - 1], 'the farmer stands inside the 3x3');
  const stamina = g.s.stamina;
  g.useTool(AX, AY);
  eq(g.s.inventory.crops.turnip, 9, 'nine crops, including the farmer’s own tile');
  eq(stamina - g.s.stamina, HARVEST, 'nine crops cost one swing');
  eq(sounds(log), ['harvest'], 'still one sound');
}
{
  const g = farm({ tier: 1 });
  ripe(g, AX - 1, AY); green(g, AX, AY); ripe(g, AX + 1, AY);
  g.useTool(AX, AY);
  eq([g.s.inventory.crops.turnip, g.tile(AX, AY).crop?.progress], [2, 0], 'unripe crops are left alone');
}
{
  const g = farm({ tier: 1 });
  ripe(g, AX + 1, AY);
  g.useTool(AX, AY);
  eq(g.s.inventory.crops.turnip, 1, 'an empty tile ahead still sweeps');
}

// ---- weeds and withered crops --------------------------------------------
{
  const g = farm({ tier: 1 }), log = events(g);
  weed(g, AX - 1, AY); weed(g, AX, AY); weed(g, AX + 1, AY);
  const before = { stamina: g.s.stamina, xp: g.s.xp, fiber: g.s.resources.fiber, cleared: g.s.stats.cleared };
  g.interact(); // a weed ahead takes the direct route, not useTool
  eq([AX - 1, AX, AX + 1].map((x) => g.tile(x, AY).object), [null, null, null], 'every weed cut');
  eq(before.stamina - g.s.stamina, CLEAR, 'weeds only: clearing energy, once');
  eq(g.s.xp - before.xp, 3 * xpFor(data, 'clear'), 'XP per weed');
  eq(g.s.stats.cleared - before.cleared, 3, 'every weed counts');
  const gain = g.s.resources.fiber - before.fiber;
  ok(gain >= 3 && gain <= 6, 'each weed drops fiber');
  eq(texts(log).filter((t) => t.endsWith('Fiber')), [`+${gain} Fiber`], 'fiber is summed into one line');
  eq(sounds(log), ['scythe'], 'one swish');
}
{
  const g = farm({ tier: 1 }), log = events(g);
  weed(g, AX - 1, AY); ripe(g, AX, AY);
  const stamina = g.s.stamina;
  g.useTool(AX, AY);
  eq(stamina - g.s.stamina, HARVEST, 'crops and weeds together cost one harvest');
  eq(sounds(log), ['harvest'], 'one sound for a mixed swing');
}
{
  const g = farm({ tier: 1 }), log = events(g);
  for (const x of [AX - 1, AX]) { green(g, x, AY); g.tile(x, AY).crop.withered = true; }
  const stamina = g.s.stamina;
  g.useTool(AX, AY);
  eq([g.tile(AX - 1, AY).crop, g.tile(AX, AY).crop], [null, null], 'withered crops cleared');
  eq(stamina - g.s.stamina, 0, 'clearing withered crops is free');
  eq(toasts(log), ['Cleared 2 withered crops.'], 'said once');
}

// ---- obstacles keep their own behaviour ----------------------------------
{
  const g = farm({ tier: 2 }), log = events(g);
  g.tile(AX, AY).object = { kind: 'rock', hp: 3, v: 0 };
  ripe(g, AX - 1, AY);
  const stamina = g.s.stamina;
  g.interact();
  ok(toasts(log).some((t) => t.includes('Pickaxe')), 'a rock ahead still asks for the pickaxe');
  eq([g.s.stamina, !!g.tile(AX - 1, AY).crop], [stamina, true], 'and nothing is swept');
}
{
  const g = farm({ tier: 1 });
  ripe(g, AX, AY); g.tile(AX + 1, AY).object = { kind: 'rock', hp: 3, v: 0 };
  g.useTool(AX, AY);
  eq(g.tile(AX + 1, AY).object.hp, 3, 'a rock inside the area is untouched');
}

// ---- regrowing plants ----------------------------------------------------
{
  const g = farm({ tier: 1 }), log = events(g);
  for (const x of [AX - 1, AX, AX + 1]) ripe(g, x, AY, 'tomato');
  g.useTool(AX, AY);
  eq([AX - 1, AX, AX + 1].map((x) => g.tile(x, AY).crop?.progress), [0, 0, 0], 'plants stay and regrow');
  const n = 3 * data.cropsById.tomato.harvestYield;
  eq(toasts(log), [`Tomato ×${n} harvested. Regrows in ${data.cropsById.tomato.regrow} watered days.`], 'one toast per crop type');
}
for (const tier of [1, 2]) {
  const g = farm({ tier }), log = events(g);
  green(g, AX, AY, 'tomato');
  const stamina = g.s.stamina;
  g.useTool(AX, AY);
  const asked = log.filter((e) => e.name === 'confirm').map((e) => e.payload);
  eq(asked.map((c) => [c.kind, c.x, c.y]), [['remove-crop', AX, AY]], `tier ${tier}: an idle swing asks before removing`);
  ok(g.tile(AX, AY).crop && g.s.stamina === stamina, 'nothing happens until confirmed');
  ok(g.removeCrop(AX, AY) && !g.tile(AX, AY).crop, 'confirming removes that plant');
}
{
  const g = farm({ tier: 1 }), log = events(g);
  green(g, AX, AY, 'tomato'); ripe(g, AX + 1, AY);
  g.useTool(AX, AY);
  eq(log.filter((e) => e.name === 'confirm'), [], 'a productive swing never asks');
  eq([!!g.tile(AX, AY).crop, g.s.inventory.crops.turnip], [true, 1], 'and never removes');
}

// ---- energy and helper ---------------------------------------------------
{
  const g = farm({ tier: 1 }), log = events(g);
  for (const x of [AX - 1, AX, AX + 1]) ripe(g, x, AY);
  g.s.stamina = HARVEST - 1;
  g.useTool(AX, AY);
  eq([g.s.inventory.crops.turnip || 0, g.s.stamina], [0, HARVEST - 1], 'too tired: nothing is harvested');
  ok(toasts(log)[0].startsWith('Too tired'), 'and the player is told');
}
{
  const g = farm({ tier: 2 });
  ripe(g, AX, AY); ripe(g, AX + 1, AY);
  g.harvest(AX, AY, { helper: true });
  eq([g.s.inventory.crops.turnip, !!g.tile(AX + 1, AY).crop], [1, true], 'the helper still works one tile at a time');
}

// ---- animated action, hint and preview -----------------------------------
{
  const g = farm({ tier: 2 });
  ripe(g, AX, AY); ripe(g, AX + 1, AY + 1); weed(g, AX - 1, AY);
  const sync = new Game(data, clone(g.s));
  eq(g.hint(), 'E  Scythe: harvest 2, cut 1 weed', 'the hint says what the swing will do');
  const preview = g.scythePreview();
  eq([preview.tiles.length, keys(preview.ripe), keys(preview.weeds)], [9, ['0,0', '1,1'], ['-1,0']], 'preview matches the swing');
  const before = clone(g.s);
  ok(g.requestInteract(), 'swing starts');
  eq(g.s, before, 'nothing changes during the wind-up');
  g.advanceToolAction(0.22);
  sync.useTool(AX, AY);
  eq(g.s, sync.s, 'the animated swing lands the same result');
  eq(g.s.inventory.crops.turnip, 2, 'and harvests the area');
}
{
  eq(farm({ tier: 0 }).scythePreview(), null, 'no area preview for the plain scythe');
  const g = farm({ tier: 2 });
  g.s.activeTool = data.config.hotbar.indexOf('hoe');
  eq(g.scythePreview(), null, 'no preview with another tool equipped');
}
{
  const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
  installFakeDOM(theme);
  const corners = (tier) => {
    const g = farm({ tier });
    ripe(g, AX + 1, AY);
    const canvas = new FakeCanvas(); canvas.width = 112; canvas.height = 112;
    const ctx = canvas.getContext('2d'), found = [];
    const fillRect = ctx.fillRect.bind(ctx);
    ctx.fillRect = (x, y, w, h) => {
      if (ctx.fillStyle === theme["--color-gold"] && w === 5 && h === 1) found.push(`${x},${y}`);
      fillRect(x, y, w, h);
    };
    drawWorldScene(ctx, g, data, theme, 100, [], { x: (AX - 3) * 16, y: (AY - 3) * 16, w: 112, h: 112 }, {});
    return found;
  };
  ok(corners(1).includes(`${(AX + 1) * 16},${AY * 16}`), 'the world marks the crop the swing will take');
  ok(!corners(0).includes(`${(AX + 1) * 16},${AY * 16}`), 'and marks nothing for the plain scythe');
}

// ---- Market diagram ------------------------------------------------------
for (const [up, cut] of [[T1, 3], [T2, 9]]) {
  const html = swingGridHTML(up);
  eq((html.match(/class="sw-cell/g) || []).length, 9, 'a 3x3 diagram');
  eq((html.match(/sw-cut/g) || []).length, cut, `${up.name} shades ${cut} tiles`);
  eq(html.split('<span class="sw-cell').slice(1).findIndex((c) => c.includes('sw-farmer')), 1, 'farmer at top centre');
}

console.log(`SCYTHE: ${checks} CHECKS PASSED`);
