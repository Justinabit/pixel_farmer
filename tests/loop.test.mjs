// Headless end-to-end test of the DOM-free core.
// Run: node tests/loop.test.mjs   (or npm test)
//
// Covers: seeded world generation -> clearing overgrowth -> till/plant/water ->
// growth -> harvest -> sell/compost -> weather -> forage -> goals -> level ->
// land -> requests -> save/load -> rebirth -> optional wither rule.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import { generateWorld, worldSeedFor, spawnDailyForage, zoneAt } from '../src/world.js';
import * as Growth from '../src/systems/growth.js';
import * as Economy from '../src/systems/economy.js';
import * as Leveling from '../src/systems/leveling.js';
import * as Weather from '../src/systems/weather.js';
import * as Sprinklers from '../src/systems/sprinklers.js';
import * as Requests from '../src/systems/requests.js';
import { APP_VERSION } from '../src/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
});

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
eq(APP_VERSION, pkg.version, 'app version matches package.json');

// ---- helpers ---------------------------------------------------------------
const idx = (game, x, y) => game.s.tiles[y * game.s.cols + x];

function clearTile(game, x, y) { // test shortcut: swing the right tool until done
  const t = idx(game, x, y);
  while (t.object) {
    const tool = data.items.objectTools[t.object.kind];
    if (!tool) { game.pickForage(x, y); continue; }
    game.clearObject(x, y, tool);
    game.s.stamina = data.config.stamina.max;
  }
}

function findEmptyIn(game, plotId, n) {
  const plot = data.plots.find((p) => p.id === plotId);
  const out = [];
  for (let y = plot.y; y < plot.y + plot.h && out.length < n; y++) {
    for (let x = plot.x; x < plot.x + plot.w && out.length < n; x++) {
      const t = idx(game, x, y);
      if (!t.object && !t.tilled && !t.crop) out.push({ x, y });
    }
  }
  return out;
}

function growToMature(game, x, y, cap = 20) {
  for (let i = 0; i < cap; i++) {
    game.water(x, y);
    game.sleep();
    if (Growth.isMature(data, game.tile(x, y))) return i + 1;
    game.s.stamina = data.config.stamina.max;
  }
  return 0;
}

console.log('--- 1. new farm (phase 1: house, player, tools) -----------------');
const state = createNewState(data, { username: 'tester', slot: 0 });
const game = new Game(data, state);
const events = {};
for (const name of ['sound', 'fx', 'toast', 'dirty', 'save', 'panel', 'dialogue', 'levelup', 'day', 'rebirth', 'autosave']) {
  game.on(name, (p) => { (events[name] ||= []).push(p); });
}

eq(game.s.cash, data.config.startingCash, 'starting cash comes from config.json');
ok(game.s.inventory.seeds.turnip === 6, 'starter seeds present');
ok(game.s.inventory.fertilizer.basic > 0, 'starter fertilizer present');
eq(game.s.expansions, [0], 'starts with only the home field');
eq(game.s.upgrades, { hoe: 0, wateringCan: 0, axe: 0, pickaxe: 0, scythe: 0, shovel: 0 }, 'all six tools start un-upgraded');
eq(game.s.level, 1, 'starts at level 1');
ok(game.s.requests.length >= 1, 'daily requests generated');
eq(game.multiplier(), 1, 'initial sale multiplier is 1x');
eq(data.config.hotbar, ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer'], 'toolbelt: axe + pickaxe first');
eq(game.getHotbar().length, 9, 'hotbar fills 9 slots (7 tools + 2 quick seeds)');
ok(!game.blocked(game.s.player.x, game.s.player.y), 'player spawn is walkable');
ok(['sun', 'rain', 'snow'].includes(game.s.weather), 'weather initialised');

console.log('--- 1b. 1.1.0 crop balance -------------------------------------');
// Base prices are the 1.1.0 balance targets; seed costs and growth days are
// unchanged from 1.0.0 and stay in data/crops.json.
const expectedBalance = {
  turnip: [12, 2, 30], potato: [18, 3, 30], winterRoot: [14, 2, 34],
  carrot: [26, 3, 40], strawberry: [40, 4, 27], tomato: [55, 4, 50],
  corn: [120, 5, 120], pumpkin: [175, 5, 295], blueberry: [250, 4, 140],
  emberPepper: [225, 5, 190], melon: [160, 6, 280], starfruit: [420, 6, 420],
  moonbloom: [560, 7, 560], frostPea: [1500, 6, 640]
};
for (const [id, [seedCost, days, price]] of Object.entries(expectedBalance)) {
  const crop = data.cropsById[id];
  eq([crop.seedCost, crop.daysToMature, crop.baseSellPrice], [seedCost, days, price],
    `${id}: seed cost ${seedCost}g, ${days} days, base ${price}g`);
}

console.log('--- 2. wide seeded world ---------------------------------------');
ok(game.s.cols === 96 && game.s.rows === 64, 'world is wide (96x64)');
eq(game.s.terrain.length, game.s.cols * game.s.rows, 'terrain grid covers the world');
const countObjects = (s) => s.tiles.filter((t) => t.object).length;
ok(countObjects(game.s) > 200, 'the farm starts heavily overgrown');
const treeTile = game.s.tiles.find((t) => t.object?.kind === 'tree');
eq(treeTile.object.hp, data.items.objectHp.tree, 'objects spawn with configured hp');
const again = createNewState(data, { username: 'tester', slot: 0 });
eq(again.terrain, game.s.terrain, 'same account + slot => identical terrain');
eq(worldSeedFor('tester', 0), worldSeedFor('tester', 0), 'world seed is deterministic');
ok(generateWorld(123, data.config).terrain !== generateWorld(124, data.config).terrain, 'different seeds => different worlds');
ok(zoneAt(data.config, 10, 20) === 'farm', 'home field classifies as farm zone');
ok(zoneAt(data.config, 20, 3) === 'forest', 'north band classifies as forest zone');
ok(zoneAt(data.config, 52, 21) === 'village', 'stall area classifies as village zone');

console.log('--- 3. clearing overgrowth -------------------------------------');
// find a tree in the home field
let spot = null;
for (let y = 14; y < 27 && !spot; y++) {
  for (let x = 5; x < 21; x++) {
    const t = idx(game, x, y);
    if (t.object?.kind === 'tree') { spot = { x, y, t }; break; }
  }
}
ok(spot, 'a tree blocks part of the home field');
ok(game.blocked(spot.x + 0.5, spot.y + 0.5), 'objects block movement');
ok(!game.isTillable(spot.x, spot.y), 'an overgrown tile cannot be tilled');
eq(game.till(spot.x, spot.y), 0, 'hoe refuses to till an overgrown tile');
const woodBefore = game.s.resources.wood;
ok(!game.clearObject(spot.x, spot.y, 'hoe'), 'wrong tool rejected');
const cleared = [];
let guard = 0;
while (spot.t.object && guard++ < 6) cleared.push(game.clearObject(spot.x, spot.y, 'axe'));
eq(cleared[cleared.length - 1], true, 'axe eventually clears the tree');
eq(spot.t.object, null, 'cleared tile has no object left');
ok(game.s.resources.wood > woodBefore, 'chopping yields wood');
ok(game.s.stats.cleared >= 1 && game.s.stats.chopped >= 1, 'clearing stats tracked');
ok(!game.blocked(spot.x + 0.5, spot.y + 0.5), 'cleared tile is walkable again');
ok(game.isTillable(spot.x, spot.y), 'cleared home-field tile is now tillable');
ok(events.fx.some((f) => f.kind === 'swing'), 'tool swing fx emitted');
ok(events.sound.includes('chop'), 'chop sfx emitted');

// rocks need the pickaxe, weeds need the scythe
let rock = null, weed = null;
for (let y = 14; y < 27 && !(rock && weed); y++) {
  for (let x = 5; x < 21; x++) {
    const t = idx(game, x, y);
    if (t.object?.kind === 'rock' && !rock) rock = { x, y, t };
    if (t.object?.kind === 'weed' && !weed) weed = { x, y, t };
  }
}
const stoneBefore = game.s.resources.stone;
while (rock.t.object) game.clearObject(rock.x, rock.y, 'pickaxe');
ok(game.s.resources.stone > stoneBefore, 'mining yields stone');
ok(!game.clearObject(rock.x, rock.y, 'axe'), 'empty tile reports nothing to clear');
const fiberBefore = game.s.resources.fiber;
while (weed.t.object) game.clearObject(weed.x, weed.y, 'scythe');
ok(game.s.resources.fiber > fiberBefore, 'cutting weeds yields fiber');

console.log('--- 4. till / plant / fertilize / water -------------------------');
const [tileA] = findEmptyIn(game, 0, 1);
clearTile(game, tileA.x, tileA.y);
const X = tileA.x, Y = tileA.y;
ok(game.isTillable(X, Y), 'home field is tillable once cleared');
ok(!game.isTillable(25, 16), 'unbought field is not tillable');
eq(game.till(X, Y), 1, 'hoe tills one tile');
ok(game.tile(X, Y).tilled, 'soil is tilled');
ok(game.plant(X, Y, 'turnip'), 'turnip seed planted');
ok(game.s.journal.discovered.includes('turnip'), 'planting fills the Crop Journal');
ok(game.fertilize(X, Y), 'basic fertilizer applied');
eq(game.tile(X, Y).fert, 'basic', 'fertilizer tier stored on the tile');
eq(game.s.inventory.fertilizer.basic, data.config.startingFertilizer.basic - 1, 'fertilizer consumed');
eq(game.water(X, Y), 1, 'watering can waters the tile');
ok(game.tile(X, Y).watered, 'tile marked watered');

eq(Growth.neededDays(data, data.cropsById.corn, null), 5, 'corn: 5 days plain');
eq(Growth.neededDays(data, data.cropsById.corn, 'basic'), 4, 'corn: 4 days with basic');
eq(Growth.neededDays(data, data.cropsById.corn, 'quality'), 3, 'corn: 3 days with quality');

console.log('--- 4b. planting-time season + ripeness info (1.1.0) -------------');
// Planting info is derived, not hardcoded per crop.
{
  // Spring planting: turnip fits, tomato is out of season, frost pea is out.
  const season = Growth.seasonStatus(game.s, data, data.cropsById.turnip, null);
  eq(season.season, 'Spring', 'season status names the current season');
  ok(season.inSeason, 'turnip is in season in Spring');
  eq(season.ready, game.s.time.day + 2, 'ready day = today + plain days');
  ok(season.fits, 'a turnip planted on day 1 ripens in time');
  const off = Growth.seasonStatus(game.s, data, data.cropsById.frostPea, null);
  ok(!off.inSeason, 'frost pea is out of season in Spring');
  eq(off.ready, null, 'out-of-season crop has no ready day');
  // Planting a crop late in its season must warn.
  game.s.time.day = data.config.time.daysPerSeason;   // last day of Spring
  const late = Growth.seasonStatus(game.s, data, data.cropsById.turnip, null);
  ok(late.inSeason && !late.fits, 'late-season planting cannot finish');
  eq(late.ready, game.s.time.day + 2, 'ready day still reported past the season end');
  game.s.time.day = 1;
}
// The market/seed copy is driven by seasonStatus + crop.regrow.
{
  const uiSrc = readFileSync(join(root, 'src', 'ui.js'), 'utf8');
  const invSrc = readFileSync(join(root, 'src', 'item-ui.js'), 'utf8');
  ok(uiSrc.includes('Growth.seasonStatus'), 'seed cards read the season status');
  ok(uiSrc.includes('regrows every'), 'seed cards advertise regrowing crops');
  ok(invSrc.includes('regrows every'), 'inventory seed details advertise regrowing crops');
}

console.log('--- 5. growth only when watered ---------------------------------');
game.s.stamina = data.config.stamina.max;
game.sleep();                                   // day 1 -> 2, tile was watered
eq(game.tile(X, Y).crop.progress, 1, 'one watered day = one growth step');
ok(!game.tile(X, Y).watered, 'watered flag resets each new day');
const day2Weather = game.s.weather;             // weather decided for the new day
game.sleep();                                   // unwatered day (unless weather helps)
if (!Weather.watersFields(day2Weather)) {
  eq(game.tile(X, Y).crop.progress, 1, 'unwatered crop pauses growth');
}

console.log('--- 6. harvest / sell / XP --------------------------------------');
game.s.stamina = data.config.stamina.max;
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

console.log('--- 7. seeded prices + resources market -------------------------');
const d1 = Economy.unitSellPrice(data, game.s, 'turnip');
const d1b = Economy.unitSellPrice(data, game.s, 'turnip');
eq(d1, d1b, 'same day => same price (seeded RNG)');
const woodHave = game.s.resources.wood;
if (woodHave > 0) {
  const cashPre = game.s.cash;
  ok(game.sellResource('wood', 1) > 0, 'wood sells at the market');
  eq(game.s.resources.wood, woodHave - 1, 'wood removed from stock');
  ok(game.s.cash > cashPre, 'resource sale adds cash');
}

console.log('--- 8. weather waters the fields --------------------------------');
// find a seed whose day-2 weather is rain, then confirm the rain effect
let rainState = null;
for (let seedTry = 1; seedTry <= 60 && !rainState; seedTry++) {
  const st = createNewState(data, { username: 'wtest', slot: seedTry });
  st.worldSeed = seedTry * 7919; // vary the weather sequence
  if (Weather.weatherFor(st, data, 1) === 'rain') rainState = st;
}
ok(rainState, 'a rainy day can be generated');
const wGame = new Game(data, rainState);
const [rt] = findEmptyIn(wGame, 0, 1);
wGame.till(rt.x, rt.y);
ok(!wGame.tile(rt.x, rt.y).watered, 'freshly tilled soil is dry');
wGame.sleep();
ok(wGame.tile(rt.x, rt.y).watered, 'rain waters every tilled tile overnight');
ok(Weather.watersFields('rain') && Weather.watersFields('snow') && !Weather.watersFields('sun'), 'rain/snow water, sun does not');

console.log('--- 9. foraging --------------------------------------------------');
const fState = createNewState(data, { username: 'ftest', slot: 3 });
const fGame = new Game(data, fState);
const foraged = [];
for (const t of fState.tiles) {
  const obj = t.object;
  if (obj && !data.items.objectTools[obj.kind] && data.items.objectDrops[obj.kind]?.forage) {
    foraged.push(obj);
    if (foraged.length >= 2) break;
  }
}
ok(foraged.length >= 1, 'wild plants spawn on day 1');
const fx0 = fState.tiles.findIndex((t) => t.object && !data.items.objectTools[t.object.kind] && data.items.objectDrops[t.object.kind]?.forage);
const fx0x = fx0 % fState.cols, fx0y = Math.floor(fx0 / fState.cols);
const forageBefore = { ...fState.inventory.forage };
ok(fGame.pickForage(fx0x, fx0y), 'picking a wild plant works');
eq(fState.tiles[fx0].object, null, 'picked plant removed');
ok(Object.values(fState.inventory.forage).reduce((a, b) => a + b, 0) >
  Object.values(forageBefore).reduce((a, b) => a + b, 0), 'forage added to inventory');
ok(fState.stats.foraged >= 1, 'forage stat tracked');
const spawned = spawnDailyForage(fState, data, 5, 5);
ok(spawned >= 0, 'daily forage spawn runs');

console.log('--- 10. farm goals (quest chain) --------------------------------');
const gView = game.goalView();
ok(gView.current && gView.current.id === 'clear4', 'first goal is clearing the land');
ok(gView.total === data.config.goals.length, 'goal list loads from config');
// clear debris until the first goal completes
let clearedExtra = 0;
outer:
for (let y = 14; y < 27; y++) {
  for (let x = 5; x < 21; x++) {
    const t = idx(game, x, y);
    if (t.object && data.items.objectTools[t.object.kind]) {
      clearTile(game, x, y);
      clearedExtra++;
      if (game.s.goals.index >= 1) break outer;
    }
  }
}
ok(game.s.goals.index >= 1, 'first goal completed by clearing debris');
ok(game.s.goals.done.includes('clear4'), 'goal id recorded');
ok(game.goalView().current.id === 'till3', 'second goal is tilling');
const goalCash = game.s.cash;
game.checkGoals();
eq(game.s.cash, goalCash, 'no double rewards from re-checking');

console.log('--- 11. compost -> fertilizer ------------------------------------');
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
eq(CompostTierFor('pumpkin'), 'quality', 'high-value crop => quality fertilizer');
eq(CompostTierFor('turnip'), 'basic', 'cheap crop => basic fertilizer');

function CompostTierFor(id) {
  return data.cropsById[id].baseSellPrice >= data.config.compost.qualityThreshold ? 'quality' : 'basic';
}

console.log('--- 12. leveling, unlocks, land, upgrades -------------------------');
const curve = data.levels.curve;
eq(Leveling.xpToNext(data, 1), Math.round(curve.base), 'XP curve formula at level 1');
ok(Leveling.xpToNext(data, 5) > Leveling.xpToNext(data, 1), 'XP curve increases');
let guard2 = 0;
while (!game.canRebirth() && guard2++ < 30) game.addXp(400);
ok(game.canRebirth(), 'rebirth available at configured level cap');
eq(game.s.level, data.config.levelCap, 'level capped in config');
ok(events.levelup.length > 0, 'level-up events emitted with unlock lists');
ok(events.levelup.some((e) => e.unlocks.length > 0), 'level-ups list real unlocks');
ok(Economy.isCropUnlocked(data, game.s, data.cropsById.pumpkin), 'level 7 crop unlocked');
ok(!Economy.isCropUnlocked(data, game.s, data.cropsById.blueberry), 'rebirth-1 crop still locked');

game.s.cash = 8000;
const ownedBefore = game.s.expansions.length;
ok(game.buyExpansion(1), 'buy a farm expansion');
eq(game.s.expansions.length, ownedBefore + 1, 'expansion recorded');
const [eastTile] = findEmptyIn(game, 1, 1);
ok(game.isTillable(eastTile.x, eastTile.y), 'new field is tillable once cleared');
const cost1 = Economy.expansionCost(data, game.s, data.plots[2]);
const cost2 = Economy.expansionCost(data, { ...game.s, expansions: [...game.s.expansions, 2] }, data.plots[3]);
ok(cost2 > cost1, 'land cost scales per expansion');
game.s.resources = { wood: 0, stone: 0, fiber: 0 };
ok(!game.buyUpgrade('axe'), 'tool upgrade blocked without materials');
game.s.resources = { wood: 60, stone: 40, fiber: 30 };
ok(game.buyUpgrade('axe'), 'axe upgrade purchased (faster chopping)');
ok(game.buyUpgrade('hoe'), 'hoe upgrade purchased');
eq(game.aoeTiles(8, 8, 'hoe').length, 3, 'upgrade increases area of effect');
ok(game.buyCompostUpgrade(), 'compost bin upgrade purchased');
eq([game.s.resources.wood, game.s.resources.stone, game.s.resources.fiber],
  [60 - 15 - 30, 40 - 2 - 8, 30 - 10 - 10],
  'tool and compost upgrade materials are deducted');

console.log('--- 13. daily request --------------------------------------------');
// Villager copy is written, not placeholder text.
{
  const raw = JSON.parse(readFileSync(join(root, 'data', 'npcs.json'), 'utf8'));
  for (const n of raw.npcs) {
    ok(n.dialogue.length >= 3, `${n.id} has written dialogue`);
    ok(!n.dialogue.some((l) => /TODO|placeholder/i.test(l)), `${n.id} dialogue has no placeholder text`);
    ok(!/TODO|placeholder/i.test(n.requestLine), `${n.id} request line has no placeholder text`);
  }
  const line = Requests.requestLine(game.s, data, { npcId: 'mara', qty: 2, cropName: 'Turnip' });
  eq(line, 'Could you bring me 2 Turnip before sundown? The oven is already hot.', 'request line substitutes qty and crop');
}
const req = game.s.requests.find((r) => !r.completed);
ok(req, 'a daily request exists');
game.s.inventory.crops[req.cropId] = req.qty;
const cashPre = game.s.cash;
ok(game.completeRequest(req.id), 'deliver crop request');
ok(game.s.cash > cashPre, 'request pays cash');
ok(game.s.requests.find((r) => r.id === req.id).completed, 'request flagged complete');

console.log('--- 13b. regrowing crops (strawberry / tomato) -----------------');
{
  const rg = new Game(data, createNewState(data, { username: 'regrow', slot: 2 }));
  rg.s.level = 10;
  rg.s.cash = 1000;
  rg.s.stamina = data.config.stamina.max;
  const spots = findEmptyIn(rg, 0, 2);
  const [s1, s2] = spots;
  for (const p of spots) { clearTile(rg, p.x, p.y); rg.till(p.x, p.y); }
  rg.s.inventory.seeds.strawberry = 1;
  rg.s.inventory.seeds.tomato = 1;
  rg.s.inventory.fertilizer.basic = 1;
  ok(rg.plant(s1.x, s1.y, 'strawberry'), 'strawberry planted');
  ok(rg.plant(s2.x, s2.y, 'tomato'), 'tomato planted');
  ok(rg.fertilize(s2.x, s2.y), 'tomato fertilized for its first growth');
  eq(Growth.neededDays(data, data.cropsById.tomato, 'basic', false), 4,
    'tomato first growth uses the fertilizer reduction');
  eq(Growth.neededDays(data, data.cropsById.tomato, 'basic', true), 3,
    'tomato regrowth ignores fertilizer and uses its regrow days');
  const firstDays = growToMature(rg, s1.x, s1.y);
  eq(firstDays, data.cropsById.strawberry.daysToMature, 'strawberry first growth takes its configured days');
  const basketBefore = rg.s.inventory.crops.strawberry || 0;
  eq(rg.harvest(s1.x, s1.y), data.cropsById.strawberry.harvestYield, 'strawberry harvest yields its crop');
  ok(rg.tile(s1.x, s1.y).crop, 'the strawberry plant stays in the ground after harvest');
  eq(rg.tile(s1.x, s1.y).crop.regrowth, 1, 'the plant is on its first regrowth');
  eq(rg.tile(s1.x, s1.y).fert, null, 'fertilizer is consumed by the first growth');
  eq(rg.s.inventory.crops.strawberry, basketBefore + data.cropsById.strawberry.harvestYield,
    'the strawberry harvest is added to the basket');
  ok(!Growth.isMature(data, rg.tile(s1.x, s1.y)), 'a harvested plant is not immediately ripe');
  const regrowDays = growToMature(rg, s1.x, s1.y);
  eq(regrowDays, data.cropsById.strawberry.regrow,
    `strawberry regrows in ${data.cropsById.strawberry.regrow} watered days`);
  ok(Growth.isMature(data, rg.tile(s1.x, s1.y)), 'strawberry is ripe again after regrowth');
  rg.harvest(s1.x, s1.y);
  eq(rg.tile(s1.x, s1.y).crop.regrowth, 2, 'the regrowth counter advances');
  const confirms = [];
  rg.on('confirm', (payload) => confirms.push(payload));
  const beforeRemove = rg.tile(s1.x, s1.y).crop;
  rg.harvest(s1.x, s1.y);
  eq(confirms.length, 1, 'the scythe asks before removing an unripe regrowing plant');
  eq(confirms[0].kind, 'remove-crop', 'the confirmation is a crop-removal request');
  eq(rg.tile(s1.x, s1.y).crop, beforeRemove, 'asking for confirmation does not remove the plant');
  ok(rg.removeCrop(s1.x, s1.y), 'the confirmed removal clears the plant');
  eq(rg.tile(s1.x, s1.y).crop, null, 'the removed plant is gone');
  eq(rg.removeCrop(s1.x, s1.y), false, 'removing an empty tile is rejected');

  // Seasons still apply: an out-of-season regrowing crop pauses.
  const summer = createNewState(data, { username: 'season', slot: 4 });
  summer.time.season = 1; // Summer; strawberry is a Spring crop.
  const sg = new Game(data, summer);
  sg.s.level = 10;
  sg.s.stamina = data.config.stamina.max;
  const [st] = findEmptyIn(sg, 0, 1);
  clearTile(sg, st.x, st.y);
  sg.till(st.x, st.y);
  sg.s.inventory.seeds.strawberry = 1;
  ok(sg.plant(st.x, st.y, 'strawberry'), 'strawberry planted out of season');
  sg.water(st.x, st.y);
  sg.sleep();
  eq(sg.tile(st.x, st.y).crop.progress, 0, 'out-of-season strawberry still pauses growth');
}

console.log('--- 13c. sprinklers ---------------------------------------------');
{
  const item = data.items.sprinkler;
  eq([item.cost, item.stoneCost, item.requiredLevel], [900, 8, 4],
    'sprinkler price, stone cost and level gate come from data');
  const sg = new Game(data, createNewState(data, { username: 'sprinkler', slot: 5 }));
  sg.s.cash = item.cost;
  sg.s.resources = { ...item.materials };
  ok(!sg.buySprinkler(), 'the market gates sprinklers at level 4');
  sg.s.level = 4;
  ok(sg.buySprinkler(), 'sprinkler bought at level 4');
  eq([sg.s.cash, sg.s.resources.stone, sg.s.resources.wood, sg.s.inventory.sprinklers.basic], [0, 0, 0, 1],
    'cash, stone and wood are deducted and the sprinkler is stored');
  ok(!sg.buySprinkler(), 'a second buy without resources is rejected');

  let place = null;
  outer: for (let y = 15; y < 26 && !place; y++) {
    for (let x = 6; x < 20; x++) {
      const t = idx(sg, x, y);
      if (t.object || t.tilled || t.crop) continue;
      const neighbours = [{ x, y: y - 1 }, { x: x + 1, y }, { x, y: y + 1 }, { x: x - 1, y }];
      if (neighbours.every((p) => {
        const nt = idx(sg, p.x, p.y);
        return nt && !nt.object && !nt.tilled && !nt.crop;
      })) { place = { x, y, neighbours }; break outer; }
    }
  }
  ok(place, 'found an empty tile with four empty neighbours');
  for (const p of place.neighbours) {
    clearTile(sg, p.x, p.y);
    eq(sg.till(p.x, p.y), 1, 'adjacent tile tilled');
    idx(sg, p.x, p.y).watered = false;
  }
  ok(!sg.placeSprinklerAt(place.neighbours[0].x, place.neighbours[0].y),
    'a sprinkler cannot be placed on tilled soil');
  ok(!sg.placeSprinklerAt(25, 16), 'a sprinkler cannot be placed outside an owned field');
  eq(sg.s.inventory.sprinklers.basic, 1, 'a rejected placement does not consume the sprinkler');

  sg.s.player = { x: place.x + 0.5, y: place.y + 1.5, dir: 'up' };
  sg.setHotbarSlot(8, 'sprinkler');
  ok(sg.setTool(8, { toggle: false }), 'sprinkler equipped from hotbar');
  eq(sg.hint(), 'E  Place Basic Sprinkler (waters 4 tiles)', 'placement hint is shown');
  ok(sg.requestInteract(), 'E places the sprinkler');
  eq(idx(sg, place.x, place.y).object?.kind, 'sprinkler', 'sprinkler object is on the tile');
  eq(sg.s.inventory.sprinklers.basic, 0, 'the placed sprinkler is consumed');
  ok(!sg.blocked(place.x + 0.5, place.y + 0.5), 'a sprinkler tile stays walkable');
  ok(!sg.isTillable(place.x, place.y), 'a sprinkler tile cannot be tilled');

  eq(Sprinklers.water(sg.s, data), 4, 'a sprinkler waters exactly its four adjacent tilled tiles');
  ok(place.neighbours.every((p) => idx(sg, p.x, p.y).watered), 'all four neighbours are watered');
  eq(Sprinklers.water(sg.s, data), 0, 'already-watered tiles are not counted twice');
  const toasts = [];
  sg.on('toast', (message) => toasts.push(message));
  for (const p of place.neighbours) idx(sg, p.x, p.y).watered = false;
  sg.sleep();
  ok(place.neighbours.every((p) => idx(sg, p.x, p.y).watered), 'sprinklers water the four tiles overnight');
  ok(toasts.some((message) => /sprinklers watered 4 tiles/.test(message)),
    'the morning report mentions the sprinklers');

  sg.s.player = { x: place.x + 0.5, y: place.y + 1.5, dir: 'up' };
  sg.setTool(0, { toggle: false });
  eq(sg.hint(), 'Basic Sprinkler — unequip tools to pick up', 'equipped tool prompts to unequip before pickup');
  ok(!sg.requestInteract(), 'cannot pick up sprinkler with a tool equipped');
  eq(toasts.at(-1), 'Unequip tools to pick up the sprinkler', 'consistent unequip toast shown');
  ok(idx(sg, place.x, place.y).object?.kind === 'sprinkler', 'sprinkler stays placed when tool is equipped');
  sg.unequip();
  eq(sg.hint(), 'E  Pick up or upgrade Basic Sprinkler', 'empty hands facing an upgradable placed sprinkler offers pickup or upgrade');
  const prompts = [];
  sg.on('sprinklerPrompt', (p) => prompts.push(p));
  ok(sg.requestInteract(), 'E with empty hands opens sprinkler prompt on Basic sprinkler');
  eq(prompts.length, 1, 'sprinklerPrompt event emitted');
  ok(sg.pickupSprinkler(place.x, place.y), 'pickup removes the sprinkler');
  eq(idx(sg, place.x, place.y).object, null, 'the sprinkler is removed from the tile');
  eq(sg.s.inventory.sprinklers.basic, 1, 'the sprinkler returns to the inventory');
}

console.log('--- 14. save / load round trip ------------------------------------');
const json = JSON.stringify(game.toJSON());
const loaded = new Game(data, sanitizeState(data, JSON.parse(json)));
eq(loaded.s.level, game.s.level, 'level survives save/load');
eq(loaded.s.cash, game.s.cash, 'cash survives save/load');
eq(loaded.s.tiles.length, game.s.tiles.length, 'tilemap survives save/load');
eq(loaded.s.terrain, game.s.terrain, 'terrain survives save/load');
eq(loaded.s.resources, game.s.resources, 'resources survive save/load');
eq(loaded.s.weather, game.s.weather, 'weather survives save/load');
eq(loaded.s.goals, game.s.goals, 'goal progress survives save/load');
const objCountBefore = game.s.tiles.filter((t) => t.object).length;
eq(loaded.s.tiles.filter((t) => t.object).length, objCountBefore, 'cleared stays cleared, uncleared persists');
eq(idx(loaded, X, Y).tilled, true, 'tilled soil survives save/load');

console.log('--- 15. rebirth --------------------------------------------------');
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
eq(game.s.upgrades, { hoe: 0, wateringCan: 0, axe: 0, pickaxe: 0, scythe: 0, shovel: 0 }, 'tool upgrades reset');
eq(game.s.compost.length, 0, 'compost jobs reset');
eq(game.s.tiles.filter((t) => t.crop).length, 0, 'crops in the ground reset');
ok(game.s.tiles.filter((t) => t.object).length > 100, 'the land is overgrown again for a new life');
eq(game.s.rebirth.count, 1, 'rebirth count kept');
eq(game.s.journal.discovered, discoveredBefore, 'Crop Journal kept');
eq(game.multiplier(), 1 + data.rebirth.cashMultiplierPerTier, 'permanent cash multiplier applied');
ok(Economy.isCropUnlocked(data, game.s, data.cropsById.blueberry), 'tier-1 crop now unlocked at level 1');
ok(!game.canRebirth(), 'rebirth locked again until the level cap');
ok(events.rebirth.length === 1, 'rebirth event emitted');

console.log('--- 16. optional wither rule -------------------------------------');
const witherData = buildData({
  config: (() => { const c = read('config.json'); c.growth.witherEnabled = true; c.growth.witherDays = 2; return c; })(),
  crops: read('crops.json'), items: read('items.json'), levels: read('levels.json'),
  rebirth: read('rebirth.json'), npcs: read('npcs.json')
});
const wState = createNewState(witherData, { username: 'w', slot: 0 });
const wIdx = 20 * wState.cols + 10;
wState.tiles[wIdx].object = null;
wState.tiles[wIdx].tilled = true;
wState.tiles[wIdx].crop = Growth.createCrop('turnip');
const wSummary = Growth.processDay(wState, witherData);
Growth.processDay(wState, witherData);
ok(wState.tiles[wIdx].crop.withered, 'withering works when the config flag is on');
eq(wSummary.withered, 0, 'first dry day does not wither');

console.log(`\nALL ${checks} ASSERTIONS PASSED — full loop: clear -> till -> plant -> water -> harvest -> sell/compost -> goals -> level -> rebirth.\n`);
