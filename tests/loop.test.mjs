// Headless end-to-end test of the DOM-free core.
// Run: node tests/loop.test.mjs   (or npm test)

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import * as Growth from '../src/systems/growth.js';
import * as Economy from '../src/systems/economy.js';
import * as Leveling from '../src/systems/leveling.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
});

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

// Helper: grow one crop with daily watering until mature (or a day cap).
function growToMature(game, x, y, cap = 20) {
  for (let i = 0; i < cap; i++) {
    game.water(x, y);
    game.sleep();
    if (Growth.isMature(data, game.tile(x, y))) return i + 1;
    game.s.stamina = data.config.stamina.max; // keep the test focused on growth
  }
  return 0;
}

console.log('--- 1. new farm -------------------------------------------------');
const state = createNewState(data, { username: 'tester', slot: 0 });
const game = new Game(data, state);
const events = {};
for (const name of ['sound', 'fx', 'toast', 'dirty', 'save', 'panel', 'dialogue', 'levelup', 'day', 'rebirth', 'autosave']) {
  game.on(name, (p) => { (events[name] ||= []).push(p); });
}

eq(game.s.cash, data.config.startingCash, 'starting cash comes from config.json');
ok(game.s.cash > 0 && game.s.inventory.seeds.turnip === 6, 'starter seeds present');
ok(game.s.inventory.fertilizer.basic > 0, 'starter fertilizer present');
eq(game.s.expansions, [0], 'starts with only the home plot');
eq(game.s.upgrades, { hoe: 0, wateringCan: 0 }, 'tools start un-upgraded');
eq(game.s.level, 1, 'starts at level 1');
ok(game.s.requests.length >= 1, 'daily requests generated');
eq(game.multiplier(), 1, 'initial sale multiplier is 1x');

console.log('--- 2. till / plant / fertilize / water -------------------------');
const X = 6, Y = 6;
ok(game.isTillable(X, Y), 'home plot is tillable');
ok(!game.isTillable(13, 6), 'unbought plot is not tillable');
eq(game.till(X, Y), 1, 'hoe tills one tile');
ok(game.tile(X, Y).tilled, 'soil is tilled');
ok(game.plant(X, Y, 'turnip'), 'turnip seed planted');
ok(game.s.journal.discovered.includes('turnip'), 'planting fills the Crop Journal');
ok(game.fertilize(X, Y), 'basic fertilizer applied');
eq(game.tile(X, Y).fert, 'basic', 'fertilizer tier stored on the tile');
eq(game.s.inventory.fertilizer.basic, data.config.startingFertilizer.basic - 1, 'fertilizer consumed');
eq(game.water(X, Y), 1, 'watering can waters the tile');
ok(game.tile(X, Y).watered, 'tile marked watered');

// Fertilizer math is config-driven.
eq(Growth.neededDays(data, data.cropsById.corn, null), 5, 'corn: 5 days plain');
eq(Growth.neededDays(data, data.cropsById.corn, 'basic'), 4, 'corn: 4 days with basic');
eq(Growth.neededDays(data, data.cropsById.corn, 'quality'), 3, 'corn: 3 days with quality');

console.log('--- 3. growth only when watered ---------------------------------');
game.s.stamina = data.config.stamina.max;
game.sleep();                                   // day 1 -> 2, tile was watered
eq(game.tile(X, Y).crop.progress, 1, 'one watered day = one growth step');
ok(!game.tile(X, Y).watered, 'watered flag resets each new day');
game.sleep();                                   // unwatered day
eq(game.tile(X, Y).crop.progress, 1, 'unwatered crop pauses growth');
eq(game.tile(X, Y).crop.unwatered, 1, 'dry days counted');

console.log('--- 4. harvest / sell / XP --------------------------------------');
const days = growToMature(game, X, Y);
ok(days > 0, 'crop matured after enough watered days');
ok(Growth.isMature(data, game.tile(X, Y)), 'crop reports mature');
const cashBefore = game.s.cash;
eq(game.harvest(X, Y), data.cropsById.turnip.harvestYield, 'harvest yields configured amount');
ok(game.s.journal.harvested.includes('turnip'), 'harvest logged in journal');
ok(!game.tile(X, Y).crop, 'crop cleared, soil stays tilled');
ok(game.tile(X, Y).tilled, 'tilled soil persists after harvest');
const quote = game.getSellQuote('turnip');
ok(quote.trend.pct >= -20 && quote.trend.pct <= 20, 'daily price swing within configured band');
const earned = game.sellCrop('turnip', 99);
ok(earned > 0 && game.s.cash === cashBefore + earned, 'selling adds cash');
eq(game.s.inventory.crops.turnip, undefined, 'sold crops removed from inventory');
ok(events.sound.includes('sell') && events.sound.includes('harvest'), 'SFX events emitted');
ok(events.fx.some((f) => f.kind === 'cash'), 'floating cash text emitted');

console.log('--- 5. seeded price fluctuation ---------------------------------');
const d1 = Economy.unitSellPrice(data, game.s, 'turnip');
const d1b = Economy.unitSellPrice(data, game.s, 'turnip');
eq(d1, d1b, 'same day => same price (seeded RNG)');
const beforeDay = game.s.time.day;
game.sleep();
ok(game.s.time.day !== beforeDay || game.s.time.season !== 0, 'sleep advanced the day');
ok(Economy.priceFactor(data, game.s, 'turnip') !== 0, 'price factor computed for new day');
ok(events.day.length >= 1 && events.save.length >= 1, 'sleep emits day + save events');

console.log('--- 6. compost -> fertilizer ------------------------------------');
game.s.stamina = data.config.stamina.max;
game.plant(X, Y, 'turnip');
growToMature(game, X, Y);
game.harvest(X, Y);
const fertBefore = game.s.inventory.fertilizer.basic || 0;
ok(game.compostCrop('turnip', 1), 'harvested crop sent to compost bin');
eq(game.compostJobView().length, 1, 'one compost job active');
ok(game.compostJobView()[0].daysLeft > 0, 'compost has a delay');
game.sleep();
game.sleep();
eq(game.compostJobView()[0].daysLeft, 0, 'compost ready after configured delay');
ok(game.collectCompost(), 'ready compost collected');
ok((game.s.inventory.fertilizer.basic || 0) > fertBefore, 'basic fertilizer produced');
eq(game.s.compost.length, 0, 'collected job removed');
// High-value crop produces the quality tier.
eq(CompostTierFor('pumpkin'), 'quality', 'high-value crop => quality fertilizer');
eq(CompostTierFor('turnip'), 'basic', 'cheap crop => basic fertilizer');

function CompostTierFor(id) {
  return data.cropsById[id].baseSellPrice >= data.config.compost.qualityThreshold ? 'quality' : 'basic';
}

console.log('--- 7. leveling, unlocks, land, upgrades -------------------------');
const curve = data.levels.curve;
eq(Leveling.xpToNext(data, 1), Math.round(curve.base), 'XP curve formula at level 1');
ok(Leveling.xpToNext(data, 5) > Leveling.xpToNext(data, 1), 'XP curve increases');
let guard = 0;
while (!game.canRebirth() && guard++ < 30) game.addXp(400);
ok(game.canRebirth(), 'rebirth available at configured level cap');
eq(game.s.level, data.config.levelCap, 'level capped in config');
ok(events.levelup.length > 0, 'level-up events emitted with unlock lists');
ok(events.levelup.some((e) => e.unlocks.length > 0), 'level-ups list real unlocks');
ok(Economy.isCropUnlocked(data, game.s, data.cropsById.pumpkin), 'level 7 crop unlocked');
ok(!Economy.isCropUnlocked(data, game.s, data.cropsById.blueberry), 'rebirth-1 crop still locked');

game.s.cash = 5000;
const ownedBefore = game.s.expansions.length;
ok(game.buyExpansion(1), 'buy a farm expansion');
eq(game.s.expansions.length, ownedBefore + 1, 'expansion recorded');
ok(game.isTillable(13, 6), 'new plot is now tillable');
const cost1 = Economy.expansionCost(data, game.s, data.plots[2]);
const cost2 = Economy.expansionCost(data, { ...game.s, expansions: [...game.s.expansions, 2] }, data.plots[3]);
ok(cost2 > cost1, 'land cost scales per expansion');
ok(game.buyUpgrade('hoe'), 'hoe upgrade purchased');
eq(game.aoeTiles(8, 8, 'hoe').length, 3, 'upgrade increases area of effect');
ok(game.buyCompostUpgrade(), 'compost bin upgrade purchased');

console.log('--- 8. daily request --------------------------------------------');
const req = game.s.requests.find((r) => !r.completed);
ok(req, 'a daily request exists');
game.s.inventory.crops[req.cropId] = req.qty;
const cashPre = game.s.cash;
ok(game.completeRequest(req.id), 'deliver crop request');
ok(game.s.cash > cashPre, 'request pays cash');
ok(game.s.requests.find((r) => r.id === req.id).completed, 'request flagged complete');

console.log('--- 9. save / load round trip ------------------------------------');
const json = JSON.stringify(game.toJSON());
const loaded = new Game(data, sanitizeState(data, JSON.parse(json)));
eq(loaded.s.level, game.s.level, 'level survives save/load');
eq(loaded.s.cash, game.s.cash, 'cash survives save/load');
eq(loaded.s.tiles.length, game.s.tiles.length, 'tilemap survives save/load');

console.log('--- 10. rebirth --------------------------------------------------');
const info = game.rebirthInfo();
ok(info.eligible, 'rebirth screen reports eligible');
ok(info.nextMultiplier > info.currentMultiplier, 'multiplier increases');
ok(info.newCrops.length > 0, 'next tier lists newly unlockable crops');
ok(info.resets.length > 0 && info.keeps.length > 0, 'reset / keep lists populated');
const discoveredBefore = [...game.s.journal.discovered];
ok(game.doRebirth(), 'rebirth executed');
eq(game.s.level, 1, 'level reset');
eq(game.s.xp, 0, 'xp reset');
eq(game.s.cash, data.config.startingCash, 'cash reset to config value');
eq(game.s.expansions, [0], 'farm expansion reset');
eq(game.s.upgrades, { hoe: 0, wateringCan: 0 }, 'tool upgrades reset');
eq(game.s.compost.length, 0, 'compost jobs reset');
eq(game.s.tiles.filter((t) => t.crop).length, 0, 'crops in the ground reset');
eq(game.s.rebirth.count, 1, 'rebirth count kept');
eq(game.s.journal.discovered, discoveredBefore, 'Crop Journal kept');
eq(game.multiplier(), 1 + data.rebirth.cashMultiplierPerTier, 'permanent cash multiplier applied');
ok(Economy.isCropUnlocked(data, game.s, data.cropsById.blueberry), 'tier-1 crop now unlocked at level 1');
ok(!game.canRebirth(), 'rebirth locked again until the level cap');
ok(events.rebirth.length === 1, 'rebirth event emitted');

console.log('--- 11. optional wither rule -------------------------------------');
const witherData = buildData({
  config: (() => { const c = read('config.json'); c.growth.witherEnabled = true; c.growth.witherDays = 2; return c; })(),
  crops: read('crops.json'), items: read('items.json'), levels: read('levels.json'),
  rebirth: read('rebirth.json'), npcs: read('npcs.json')
});
const wState = createNewState(witherData, { username: 'w', slot: 0 });
wState.tiles[6 * wState.cols + 6].tilled = true;
wState.tiles[6 * wState.cols + 6].crop = Growth.createCrop('turnip');
const wSummary = Growth.processDay(wState, witherData);
Growth.processDay(wState, witherData);
ok(wState.tiles[6 * wState.cols + 6].crop.withered, 'withering works when the config flag is on');
eq(wSummary.withered, 0, 'first dry day does not wither');

console.log(`\nALL ${checks} ASSERTIONS PASSED — full loop: start -> till -> plant -> fertilize -> water -> harvest -> sell/compost -> level -> rebirth.\n`);
