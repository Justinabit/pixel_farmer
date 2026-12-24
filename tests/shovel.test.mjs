// Phase 24B: the Shovel. Run with npm test, or node tests/shovel.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { prepareLoad, SAVE_VERSION } from '../src/migration.js';
import { DIG_ACTION } from '../src/systems/tool-action.js';
import { unlocksAt } from '../src/systems/leveling.js';
import { inventoryGroups } from '../src/item-ui.js';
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
const SLOT = 8;        // the hotbar slot the fixtures put the Shovel in
const base = data.items.shovel;
const [T1, T2] = data.items.toolUpgrades.shovel;
const DIG = data.config.stamina.costs.dig;

/** An empty patch of ground with the farmer one tile short of (AX, AY). */
function farm({ tier = 0, dir = 'down', owned = true, gameData = data } = {}) {
  const s = createNewState(gameData, { username: 'shovel-tests', slot: 0 });
  s.time.minutes = 600;
  s.level = 5; // no level-up (and so no energy refill) inside a test
  for (let y = 12; y < 21; y++) for (let x = 4; x < 14; x++) {
    Object.assign(s.tiles[y * s.cols + x], { object: null, crop: null, tilled: false, watered: false, fert: null });
  }
  const [dx, dy] = dirs[dir];
  s.player = { x: AX + 0.5 - dx, y: AY + 0.5 - dy, dir };
  if (owned) Object.assign(s, { shovelOwned: true, activeTool: SLOT });
  if (owned) { s.upgrades.shovel = tier; s.hotbar[SLOT] = 'shovel'; }
  return new Game(gameData, s);
}
function plant(g, x, y, id = 'turnip', progress = 0, extra = {}) {
  Object.assign(g.tile(x, y), { tilled: true, crop: { id, progress, unwatered: 0, withered: false, ...extra } });
}
const weed = (g, x, y) => { g.tile(x, y).object = { kind: 'weed', hp: 1, v: 0 }; };
function events(g) {
  const log = [];
  for (const name of ['sound', 'fx', 'toast', 'confirm', 'dirty']) g.on(name, (payload) => log.push({ name, payload }));
  return log;
}
const toasts = (log) => log.filter((e) => e.name === 'toast').map((e) => e.payload);
const confirms = (log) => log.filter((e) => e.name === 'confirm').map((e) => e.payload);
const offsets = (tiles) => tiles.map((t) => `${t.x - AX},${t.y - AY}`).sort();
const planted = (g) => {
  const out = [];
  for (let y = AY - 2; y <= AY + 2; y++) for (let x = AX - 2; x <= AX + 2; x++) if (g.tile(x, y).crop) out.push({ x, y });
  return out;
};
/** Press E and let any swing finish. */
function swing(g) {
  g.requestInteract();
  g.advanceToolAction(DIG_ACTION.duration);
}
/** Press E, answer the confirm with "Dig up", and let the swing finish. */
function swingYes(g, log) {
  swing(g);
  const ask = confirms(log).at(-1);
  g.confirmDig(ask);
  g.advanceToolAction(DIG_ACTION.duration);
}

console.log('--- Phase 24B shovel ------------------------------------------');

// ---- data -----------------------------------------------------------------
eq([base.name, base.cost, base.requiredLevel, base.materials], ['Shovel', 200, 2, {}], 'base shovel as approved');
eq(base.confirm, { moreThanDays: 1, seedPriceFrom: 200 }, 'confirm rule as approved');
eq([T1.name, T1.cost, T1.requiredLevel, T1.materials, T1.area],
  ['Sturdy Shovel', 800, 4, { wood: 10, stone: 5 }, { w: 3, h: 1 }], 'tier 1 as approved');
eq([T2.name, T2.cost, T2.requiredLevel, T2.materials, T2.area],
  ['Broad Shovel', 1800, 7, { wood: 18, stone: 12 }, { w: 3, h: 3 }], 'tier 2 as approved');
eq(DIG, 2, 'a swing costs 2 energy');
eq(data.crops.filter((c) => c.seedCost >= base.confirm.seedPriceFrom).map((c) => c.id).sort(),
  ['blueberry', 'emberPepper', 'frostPea', 'moonbloom', 'starfruit'], 'the seeds the price rule covers');
ok(!data.config.hotbar.includes('shovel'), 'the shovel is not part of the starting kit');
{
  const fresh = createNewState(data, {});
  eq([fresh.shovelOwned, fresh.upgrades.shovel, fresh.hotbar.includes('shovel')], [false, 0, false],
    'new saves start without a shovel');
}

// ---- saves ----------------------------------------------------------------
{
  // Written by the v1.9.0 code (commit 50e72e4) after a short session.
  const raw = JSON.parse(read('tests/fixtures/save-v1.9.0.json'));
  eq([raw.shovelOwned, raw.upgrades], [undefined, { hoe: 1, wateringCan: 0, axe: 0, pickaxe: 0 }],
    'the 1.9.0 save knows nothing about the shovel');
  eq(raw.saveVersion, SAVE_VERSION, 'no SAVE_VERSION bump');
  const loaded = sanitizeState(data, prepareLoad(data, clone(raw)).state);
  eq([loaded.shovelOwned, loaded.upgrades], [false, { hoe: 1, wateringCan: 0, axe: 0, pickaxe: 0, scythe: 0, shovel: 0 }],
    'loading fills the new keys and keeps the bought hoe tier');
  eq(loaded.hotbar, raw.hotbar, 'the custom hotbar layout is unchanged');
  // The sanitiser has always written regrowth: 0 onto crops that never regrew.
  const crops = (tiles) => tiles.filter((t) => t.crop).map((t) => ({ ...t, crop: { regrowth: 0, ...t.crop } }));
  eq(crops(loaded.tiles), crops(raw.tiles), 'planted crops are unchanged');
  eq([loaded.cash, loaded.resources], [raw.cash, raw.resources], 'cash and materials are unchanged');

  const g = new Game(data, loaded);
  ok(g.buyShovel(), 'the old save can buy the shovel');
  eq([g.s.cash, g.s.hotbar], [raw.cash - base.cost, raw.hotbar], 'a full hotbar is left alone');
  ok(g.setHotbarSlot(SLOT, 'shovel') && g.setTool(SLOT, { toggle: false }), 'and can put it in a slot');
  Object.assign(g.s.player, { x: 7.5, y: 17.5, dir: 'up' });
  ok(g.tile(7, 16).crop, 'the fixture has a new seedling');
  swing(g);
  eq(g.tile(7, 16).crop, null, 'which the old save can dig up');
  const again = sanitizeState(data, prepareLoad(data, clone(g.toJSON())).state);
  eq([again.shovelOwned, again.hotbar[SLOT], again.tiles[16 * again.cols + 7].crop], [true, 'shovel', null],
    'ownership, the slot and the dug tile survive a reload');

  const old = sanitizeState(data, prepareLoad(data, JSON.parse(read('tests/fixtures/save-v1.2.0.json'))).state);
  eq([old.shovelOwned, old.upgrades.shovel], [false, 0], 'the 1.2.0 save loads without a shovel too');
}
{
  const edit = (patch) => sanitizeState(data, Object.assign(createNewState(data, {}), patch));
  const over = edit({ upgrades: { shovel: 99 }, shovelOwned: false });
  eq([over.upgrades.shovel, over.shovelOwned], [2, true], 'tiers are capped and a paid tier keeps ownership');
  for (const bad of [-3, 'abc', null]) {
    eq(edit({ upgrades: { shovel: bad } }).upgrades.shovel, 0, `tier ${JSON.stringify(bad)} becomes 0`);
  }
  eq(edit({ hotbar: ['shovel'] }).hotbar[0], null, 'an unowned shovel cannot sit in the hotbar');
}

// ---- buying ---------------------------------------------------------------
{
  const g = farm({ owned: false }), log = events(g);
  Object.assign(g.s, { level: 1, cash: 1000 });
  eq(g.buyShovel(), false, 'not below level 2');
  g.s.level = 2; g.s.cash = 199;
  eq(g.buyShovel(), false, 'not without the gold');
  eq([g.s.cash, g.s.shovelOwned], [199, false], 'a refused purchase changes nothing');
  eq(toasts(log), ['The Shovel needs Level 2.', 'Need 1g more gold (have 199g).'], 'with the reason');
  eq(g.equipHotbarItem('shovel'), false, 'an unowned shovel cannot be equipped');
  eq(g.setHotbarSlot(0, 'shovel'), false, 'or put in a slot');
  eq(g.assignToNextFreeHotbarSlot('shovel'), false, 'or assigned to a free slot');
  eq(g.s.hotbar[0], 'axe', 'the hotbar is untouched');
  const hotbar = clone(g.s.hotbar);
  g.s.cash = 200; log.length = 0;
  ok(g.buyShovel(), 'buys at exactly 200g');
  eq([g.s.cash, g.s.shovelOwned, g.s.hotbar], [0, true, hotbar], 'a full hotbar is never rearranged');
  ok(toasts(log)[0].includes('Inventory'), 'the toast says where to find it');
  g.s.cash = 500;
  eq([g.buyShovel(), g.s.cash], [false, 500], 'only one is ever sold');
}
{
  const g = farm({ owned: false }), log = events(g);
  g.s.hotbar[SLOT] = null;
  Object.assign(g.s, { level: 2, cash: 200 });
  ok(g.buyShovel(), 'buys with a free slot');
  eq(g.s.hotbar[SLOT], 'shovel', 'the empty slot receives it');
  ok(toasts(log)[0].includes('slot 9'), 'and the toast names the slot');
}
{
  const g = farm({ owned: false }), log = events(g);
  Object.assign(g.s, { level: 7, cash: 9000, resources: { ...g.s.resources, wood: 50, stone: 30 } });
  eq(g.buyUpgrade('shovel'), false, 'no tiers before the base shovel');
  eq([g.s.upgrades.shovel, g.s.cash, toasts(log).at(-1)], [0, 9000, 'Buy a Shovel first.'], 'nothing spent');
  g.s.shovelOwned = true; g.s.level = 3;
  eq(g.buyUpgrade('shovel'), false, 'the Sturdy Shovel needs level 4');
  g.s.level = 4; g.s.resources.stone = 4;
  eq(g.buyUpgrade('shovel'), false, 'and its materials');
  g.s.resources.stone = 30;
  ok(g.buyUpgrade('shovel'), 'tier 1 bought');
  eq([g.s.upgrades.shovel, g.s.cash, g.s.resources.wood, g.s.resources.stone], [1, 8200, 40, 25], 'and paid for');
  eq(g.buyUpgrade('shovel'), false, 'the Broad Shovel needs level 7');
  g.s.level = 7;
  ok(g.buyUpgrade('shovel'), 'tier 2 bought');
  eq([g.s.upgrades.shovel, g.s.cash, g.s.resources.wood, g.s.resources.stone], [2, 6400, 22, 13], 'and paid for');
  eq(g.buyUpgrade('shovel'), false, 'nothing above tier 2');
}
for (const [level, name, type] of [[2, 'Shovel', 'Tool'], [4, 'Sturdy Shovel', 'Upgrade'], [7, 'Broad Shovel', 'Upgrade']]) {
  ok(unlocksAt(data, level, 0).some((u) => u.name === name && u.type === type), `level ${level} announces the ${name}`);
}
{
  const g = farm({ tier: 2 });
  g.s.level = g.levelCap();
  ok(g.doRebirth(), 'rebirth');
  eq([g.s.shovelOwned, g.s.upgrades.shovel, g.s.hotbar.includes('shovel')], [false, 0, false],
    'rebirth resets the shovel with the other purchases');
}

// ---- inventory --------------------------------------------------------------
{
  const tools = (g) => inventoryGroups(g)[0].items;
  const none = farm({ owned: false });
  ok(!tools(none).some((i) => i.key === 'tool:shovel'), 'not listed before it is bought');
  const g = farm();
  const item = tools(g).find((i) => i.key === 'tool:shovel');
  eq([item.name, item.icon, item.hotbarId, item.description], ['Shovel', 'shovel', 'shovel', base.note], 'listed once owned');
  eq(item.actions.map((a) => a.label), ['Unequip'], 'with the usual equip action');
  g.s.upgrades.shovel = 1;
  const sturdy = tools(g).find((i) => i.key === 'tool:shovel');
  eq([sturdy.name, sturdy.icon], ['Sturdy Shovel', 'upgrade:shovel:1'], 'named and drawn by tier');
  eq(g.getHotbar()[SLOT].tool, 'shovel', 'the hotbar slot resolves to the shovel');
}

// ---- one tile -----------------------------------------------------------------
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'turnip', 0);
  Object.assign(g.tile(AX, AY), { watered: true, fert: 'basic' });
  const before = clone(g.s);
  ok(g.requestInteract(), 'E starts a swing');
  eq([g.toolAction.tool, confirms(log).length], ['shovel', 0], 'a new seedling is not asked about');
  g.advanceToolAction(DIG_ACTION.strike - 0.001);
  eq(g.s, before, 'nothing happens during the wind-up');
  g.advanceToolAction(DIG_ACTION.duration);
  const t = g.tile(AX, AY);
  eq([t.crop, t.fert, t.tilled, t.watered], [null, null, true, true], 'the soil stays tilled and watered');
  eq(g.s.stamina, before.stamina - DIG, 'the swing costs dig energy');
  eq([g.s.xp, g.s.stats, g.s.goals, g.s.requests, g.s.cash], [before.xp, before.stats, before.goals, before.requests, before.cash],
    'digging earns no XP, stats, goal or request credit');
  eq(g.s.inventory, before.inventory, 'and returns nothing, not even the fertilizer');
  eq(toasts(log), ['Dug up the Turnip. The fertilizer is lost.'], 'it says what was lost');
  ok(log.some((e) => e.name === 'sound' && e.payload === 'dig'), 'with its own sound');
  ok(log.some((e) => e.name === 'fx' && e.payload.kind === 'leaf' && e.payload.x === AX), 'and leaves');
}
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'turnip', 1);
  swing(g);
  eq([g.tile(AX, AY).crop, confirms(log).length], [null, 0], 'one watered day of a cheap seed is dug at once');
}

/** Each of these asks first; "no" (closing the panel) must leave everything as it was. */
const asks = [
  ['two watered days', (g) => plant(g, AX, AY, 'potato', 2), 'Dig up the Potato? The seed is not returned.'],
  ['ripe', (g) => plant(g, AX, AY, 'turnip', 99), 'Dig up the ripe Turnip? The seed is not returned. The Scythe would harvest it instead.'],
  ['regrowing', (g) => plant(g, AX, AY, 'strawberry', 0, { regrowth: 1 }), 'Dig up the regrowing Strawberry plant? The seed is not returned.'],
  ['expensive seed', (g) => plant(g, AX, AY, 'starfruit', 0), 'Dig up the Star Fruit? The seed is not returned.'],
  ['fertilized', (g) => { plant(g, AX, AY, 'potato', 2); g.tile(AX, AY).fert = 'basic'; },
    'Dig up the Potato? The seed and fertilizer are not returned.']
];
for (const [label, setup, message] of asks) {
  const g = farm(), log = events(g);
  setup(g);
  const before = clone(g.s);
  ok(g.requestInteract(), `${label}: E is handled`);
  eq(g.toolAction, null, `${label}: no swing yet`);
  const [ask, ...more] = confirms(log);
  eq(more.length, 0, `${label}: asked once`);
  eq([ask.kind, ask.title, ask.message, ask.yes, ask.no],
    ['dig', 'Dig up this crop?', message, 'Dig up', 'Keep it'], `${label}: the question`);
  g.advanceToolAction(DIG_ACTION.duration);
  eq(g.s, before, `${label}: unanswered or cancelled, nothing changes and no energy is spent`);
  ok(g.confirmDig(ask), `${label}: "Dig up" swings`);
  eq(g.tile(AX, AY).crop?.id, before.tiles[AY * g.s.cols + AX].crop.id, `${label}: still there during the wind-up`);
  g.advanceToolAction(DIG_ACTION.duration);
  eq([g.tile(AX, AY).crop, g.s.stamina], [null, before.stamina - DIG], `${label}: dug on the strike`);
  eq(confirms(log).length, 1, `${label}: the strike does not ask again`);
}
{
  const gameData = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
    .map((name) => [name, JSON.parse(read(`data/${name}.json`))])));
  gameData.items.shovel.confirm.seedPriceFrom = null;
  const g = farm({ gameData }), log = events(g);
  plant(g, AX, AY, 'frostPea', 0);
  swing(g);
  eq([g.tile(AX, AY).crop, confirms(log).length], [null, 0], 'seedPriceFrom: null switches the price rule off');
}
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'starfruit', 99, { withered: true });
  swing(g);
  eq([g.tile(AX, AY).crop, confirms(log).length], [null, 0], 'a withered crop is never asked about');
}
{
  const g = farm(), log = events(g);
  g.tile(AX, AY).tilled = true;
  const stamina = g.s.stamina;
  swing(g);
  eq([toasts(log), g.s.stamina, g.tile(AX, AY).tilled], [['Nothing to dig up.'], stamina, true],
    'empty soil: a message, no energy, soil untouched');
}
{
  const g = farm(), log = events(g);
  weed(g, AX, AY);
  const stamina = g.s.stamina;
  swing(g);
  const other = farm(), otherLog = events(other);
  weed(other, AX, AY);
  other.setTool(data.config.hotbar.indexOf('hoe'), { toggle: false });
  swing(other);
  eq(toasts(log), toasts(otherLog), 'an object ahead answers as it does for any wrong tool');
  eq([g.tile(AX, AY).object.kind, g.s.stamina], ['weed', stamina], 'and is left alone');
}
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'turnip', 99);
  g.s.stamina = DIG - 1;
  swing(g);
  eq([confirms(log).length, g.toolAction, g.tile(AX, AY).crop?.id], [0, null, 'turnip'], 'too tired: no question, no swing');
  ok(toasts(log)[0].toLowerCase().includes('tired') || toasts(log)[0].toLowerCase().includes('energy'), 'and says why');
  plant(g, AX, AY, 'turnip', 0);
  swing(g);
  eq(g.tile(AX, AY).crop?.id, 'turnip', 'a tired swing at a seedling digs nothing either');
}
{
  // The answer applies to what was asked about, not to whatever is there later.
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'turnip', 99);
  swing(g);
  plant(g, AX, AY, 'potato', 99);
  const stamina = g.s.stamina;
  g.confirmDig(confirms(log)[0]);
  g.advanceToolAction(DIG_ACTION.duration);
  eq([g.tile(AX, AY).crop?.id, g.s.stamina, toasts(log).at(-1)], ['potato', stamina, 'Nothing to dig up.'],
    'a crop that changed since the question survives');
}
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'turnip', 99);
  swing(g);
  const ask = confirms(log)[0];
  g.setTool(data.config.hotbar.indexOf('hoe'), { toggle: false });
  eq([g.confirmDig(ask), g.toolAction], [false, null], '"Dig up" does nothing without the shovel in hand');
}

// ---- areas ----------------------------------------------------------------
const footprint = {
  1: { down: ['-1,0', '0,0', '1,0'], up: ['-1,0', '0,0', '1,0'], left: ['0,-1', '0,0', '0,1'], right: ['0,-1', '0,0', '0,1'] }
};
const square = ['-1,-1', '-1,0', '-1,1', '0,-1', '0,0', '0,1', '1,-1', '1,0', '1,1'];
footprint[2] = { down: square, up: square, left: square, right: square };
for (const tier of [1, 2]) for (const dir of Object.keys(dirs)) {
  const g = farm({ tier, dir }), log = events(g);
  for (let y = AY - 2; y <= AY + 2; y++) for (let x = AX - 2; x <= AX + 2; x++) plant(g, x, y);
  const stamina = g.s.stamina;
  swing(g);
  const left = new Set(offsets(planted(g)));
  const dug = [];
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (!left.has(`${x},${y}`)) dug.push(`${x},${y}`);
  eq(dug.sort(), footprint[tier][dir], `tier ${tier} facing ${dir}: the footprint`);
  eq([g.s.stamina, confirms(log).length], [stamina - DIG, 0], `tier ${tier} facing ${dir}: one charge, seedlings unasked`);
  ok(toasts(log)[0] === `Dug up ${footprint[tier][dir].length} plants.`, `tier ${tier} facing ${dir}: one summary`);
}
{
  const g = farm({ tier: 2 }), log = events(g);
  plant(g, AX - 1, AY, 'potato');
  plant(g, AX + 1, AY, 'potato');
  plant(g, AX, AY, 'turnip', 99);
  plant(g, AX, AY + 1, 'turnip');
  const before = clone(g.s);
  swing(g);
  const [ask, ...more] = confirms(log);
  eq([more.length, ask.title, ask.yes, ask.no], [0, 'Dig up 4 crops?', 'Dig up', 'Keep them'], 'one question for the swing');
  eq(ask.message, 'Dig up 4 crops: 2 Potato, 2 Turnip (1 ripe)? Seeds are not returned. The Scythe harvests ripe crops.',
    'listing what will be lost');
  eq(g.s, before, 'nothing changes while it is open');
  plant(g, AX - 1, AY + 1, 'starfruit', 99); // appears after the question
  g.tile(AX + 1, AY).crop = null;            // gone before the answer
  g.confirmDig(ask);
  g.advanceToolAction(DIG_ACTION.duration);
  eq(offsets(planted(g)), ['-1,1'], 'only what was asked about is dug');
  eq(g.s.stamina, before.stamina - DIG, 'for one charge');
  eq(toasts(log).at(-1), 'Dug up 3 plants.', 'and the summary counts what was dug');
}
{
  const g = farm({ tier: 2 }), log = events(g);
  plant(g, AX, AY - 1, 'potato', 2); // the farmer's own tile is inside the 3x3
  g.tile(AX, AY - 1).fert = 'basic'; // quality would make it ripe
  plant(g, AX + 1, AY + 1);
  swingYes(g, log);
  eq(confirms(log)[0].message, 'Dig up 2 crops: 1 Potato, 1 Turnip? Seeds and fertilizer are not returned.',
    'fertilizer is mentioned when any tile has some');
  eq(planted(g), [], 'including the tile the farmer stands on');
  eq(toasts(log).at(-1), 'Dug up 2 plants. The fertilizer is lost.', 'and said again afterwards');
}
{
  const g = farm({ tier: 1 }), log = events(g);
  weed(g, AX - 1, AY);
  plant(g, AX, AY);
  plant(g, AX + 1, AY);
  swing(g);
  eq([g.tile(AX - 1, AY).object?.kind, planted(g)], ['weed', []], 'objects beside the target are skipped');
  plant(g, AX - 1, AY + 1);
  weed(g, AX, AY);
  plant(g, AX + 1, AY);
  const stamina = g.s.stamina;
  log.length = 0;
  swing(g);
  eq([offsets(planted(g)), g.s.stamina], [['-1,1', '1,0'], stamina], 'an object ahead stops the whole swing');
  ok(toasts(log)[0].includes('Scythe'), 'naming the tool it needs');
}
{
  const g = farm({ tier: 1 }), log = events(g);
  weed(g, AX, AY);
  plant(g, AX + 1, AY, 'turnip', 99);
  swing(g);
  eq([confirms(log).length, g.tile(AX + 1, AY).crop?.id], [0, 'turnip'],
    'no question about a side crop when the swing is blocked');
}
{
  const g = farm({ tier: 2 }), log = events(g);
  const stamina = g.s.stamina;
  swing(g);
  eq([toasts(log), g.s.stamina], [['Nothing to dig up.'], stamina], 'an empty area costs nothing');
}

// ---- hint and taps ---------------------------------------------------------
{
  const g = farm({ tier: 1 });
  eq(g.hint(), 'E  Shovel', 'hint with nothing to dig');
  plant(g, AX, AY);
  eq(g.hint(), 'E  Shovel: dig up Turnip', 'names the one crop');
  plant(g, AX - 1, AY);
  plant(g, AX + 1, AY);
  eq(g.hint(), 'E  Shovel: dig up 3 plants', 'or counts them');
  weed(g, AX, AY);
  ok(g.hint().includes('Scythe'), 'an object ahead keeps its own hint');
}
{
  const g = farm();
  plant(g, AX - 1, AY - 1); // left of the farmer
  g.requestInteractAt(AX - 1, AY - 1);
  g.advanceToolAction(DIG_ACTION.duration);
  eq([g.s.player.dir, g.tile(AX - 1, AY - 1).crop], ['left', null], 'a tap turns to the tile and digs it');
}

// ---- the scythe's plant removal -----------------------------------------------
for (const owned of [false, true]) {
  const g = farm({ owned }), log = events(g);
  g.s.activeTool = data.config.hotbar.indexOf('scythe');
  plant(g, AX, AY, 'strawberry', 1);
  swing(g);
  eq(confirms(log)[0].message.includes('Your Shovel can dig it up too.'), owned,
    `the scythe confirm mentions the shovel only when owned (${owned})`);
}
{
  // main.js stops ticking while the confirm is open, so the swing is still in
  // its follow-through when "yes" arrives. It used to be refused.
  const g = farm({ owned: false }), log = events(g);
  g.s.activeTool = data.config.hotbar.indexOf('scythe');
  plant(g, AX, AY, 'strawberry', 1);
  g.requestInteract();
  g.advanceToolAction(0.05);
  eq(g.removeCrop(AX, AY), false, 'still refused during the wind-up');
  g.advanceToolAction(DIG_ACTION.strike);
  eq([confirms(log)[0].kind, g.toolAction?.struck], ['remove-crop', true], 'the question arrives mid-swing');
  // A payload `name` used to replace the panel's own: "Unknown panel", with no Yes.
  ok(!('name' in confirms(log)[0]), 'the question carries no name field');
  ok(g.removeCrop(AX, AY), '"yes" removes the plant');
  eq(g.tile(AX, AY).crop, null, 'the plant is gone');
}

// ---- Phase 24C: what the dig shows ---------------------------------------------
{
  const g = farm({ tier: 1 }), log = events(g);
  plant(g, AX, AY, 'potato', 2);
  plant(g, AX - 1, AY, 'turnip', 0);
  g.tile(AX + 1, AY).object = { kind: 'weed', hp: 1, v: 0 };
  swingYes(g, log);
  const fx = log.filter((e) => e.name === 'fx').map((e) => e.payload);
  const tossed = fx.filter((e) => e.kind === 'uproot');
  eq(tossed.map((e) => [e.x, e.crop, e.dir, e.regrowing]).sort(),
    [[AX - 1, 'turnip', 'down', false], [AX, 'potato', 'down', false]].sort(), 'each dug plant is tossed, nothing else');
  ok(tossed.every((e) => Number.isInteger(e.stage)), 'with the growth stage it had in the ground');
  for (const kind of ['clod', 'dust', 'leaf']) {
    eq(fx.filter((e) => e.kind === kind).map((e) => e.x).sort(), [AX - 1, AX].sort(), `${kind}: from each dug tile`);
  }
}
{
  // A full patch sprays less from each tile, so the dig stays readable.
  const bits = (n) => {
    const g = farm({ tier: 2 }), log = events(g);
    for (let i = 0; i < n; i++) plant(g, AX - 1 + (i % 3), AY - 1 + Math.floor(i / 3));
    swing(g); // seedlings: nothing to ask about
    return log.filter((e) => e.name === 'fx' && e.payload.kind !== 'uproot' && e.payload.x === AX - 1 && e.payload.y === AY - 1)
      .reduce((sum, e) => sum + e.payload.count, 0);
  };
  ok(bits(1) > bits(9), 'fewer clods, dust and leaves per tile on a wide dig');
  ok(bits(9) > 0, 'but never none');
}
{
  const g = farm(), log = events(g);
  plant(g, AX, AY, 'strawberry', 0, { regrowth: 1 });
  swingYes(g, log);
  eq(log.find((e) => e.name === 'fx' && e.payload.kind === 'uproot').payload.regrowing, true, 'a regrowing plant keeps its leafy look');
}
{
  const g = farm({ tier: 2 });
  plant(g, AX, AY, 'turnip', 99);
  plant(g, AX + 1, AY, 'potato', 0);
  const before = clone(g.s);
  const preview = g.shovelPreview();
  eq([preview.tiles.length, preview.crops.map((c) => c.stage)], [9, ['ripe', 'seedling']], 'the preview is the area and its plants');
  eq(g.s, before, 'previewing changes nothing');
  weed(g, AX, AY);
  g.tile(AX, AY).crop = null;
  eq(g.shovelPreview(), null, 'no dig preview with an object ahead');
  g.s.activeTool = data.config.hotbar.indexOf('scythe');
  eq(g.shovelPreview(), null, 'no dig preview with another tool in hand');
  eq(farm({ owned: false }).shovelPreview(), null, 'no dig preview without the Shovel');
}
{
  const g = farm();
  const [x, y] = data.stations[0].tiles[0];
  g.s.player = { x: x + 0.5, y: y - 0.5, dir: 'down' };
  eq(g.shovelPreview(), null, 'no dig preview over a station');
}
{
  // The "!" badge is drawn over ripe plants only, and only for the Shovel.
  const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
  installFakeDOM(theme);
  const view = { x: (AX - 2) * 16, y: (AY - 3) * 16, w: 80, h: 80 };
  const badge = (g) => {
    const canvas = new FakeCanvas(); canvas.width = 80; canvas.height = 80;
    const ctx = canvas.getContext('2d'), fills = [], fillRect = ctx.fillRect.bind(ctx);
    ctx.fillRect = (x, y, w, h) => { fills.push([x, y, w, h, ctx.fillStyle]); fillRect(x, y, w, h); };
    drawWorldScene(ctx, g, data, theme, 10, [], view, {});
    const at = [AX * 16 + 6, AY * 16 + 9]; // world space; the camera translates
    return fills.some(([x, y, w, h, c]) => x === at[0] && y === at[1] && w === 4 && h === 6 && c === theme['--color-red']);
  };
  const g = farm();
  plant(g, AX, AY, 'turnip', 99);
  ok(badge(g), 'a ripe plant gets the badge');
  plant(g, AX, AY, 'turnip', 0);
  ok(!badge(g), 'a seedling does not');
  plant(g, AX, AY, 'turnip', 99);
  g.s.activeTool = data.config.hotbar.indexOf('scythe');
  ok(!badge(g), 'nor does the scythe preview');
}

console.log(`SHOVEL: ${checks} ASSERTIONS PASSED\n`);
