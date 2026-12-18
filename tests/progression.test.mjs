// Energy drinks, dynamic energy capacity, rebirth caps and the post-level-10
// XP rule. Values are read from data files so gameplay tuning stays data-driven.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import { maxEnergy, levelCap } from '../src/systems/progression.js';
import * as Leveling from '../src/systems/leveling.js';
import * as Rebirth from '../src/systems/rebirth.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
});

let checks = 0;
const ok = (condition, message) => { assert.ok(condition, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const drink = data.items.energyDrink;

console.log('--- progression and energy drink features -----------------------');
eq(drink.cost, 160, 'Energy Drink costs 160g from data');
eq(drink.energy, 40, 'Energy Drink restores 40 energy from data');
eq(drink.maxPerDay, 3, 'Energy Drink purchase limit is three from data');

for (const level of [1, 2, 6, 10]) {
  const milestoneBonus = data.config.progression.energyMilestones
    .filter((milestone) => milestone.level <= level)
    .reduce((sum, milestone) => sum + milestone.bonus, 0);
  const expected = data.config.stamina.max
    + data.config.stamina.perLevel * (level - data.config.stamina.levelBase)
    + milestoneBonus;
  eq(maxEnergy(data, { level }), expected, `maxEnergy uses the data formula at level ${level}`);
}
for (const [level, expected] of [[1, 120], [9, 160], [10, 175], [20, 245], [30, 315]]) {
  eq(maxEnergy(data, level), expected, `milestone max energy at level ${level}`);
}

const state = createNewState(data, { username: 'energy-test', slot: 0 });
const game = new Game(data, state);
const sounds = [];
const effects = [];
game.on('sound', (name) => sounds.push(name));
game.on('fx', (effect) => effects.push(effect));
game.s.cash = drink.cost * drink.maxPerDay + 10;
const cashBefore = game.s.cash;
ok(game.buyEnergyDrink(), 'one Energy Drink can be bought');
eq(game.s.cash, cashBefore - drink.cost, 'buying a drink subtracts its configured price');
eq(game.s.inventory.energyDrinks, 1, 'bought drink is stored in inventory');
eq(game.s.energyDrinkPurchases, 1, 'daily purchase counter increments');
ok(game.buyEnergyDrink(drink.maxPerDay), 'buying a batch fills only the remaining daily allowance');
eq(game.s.inventory.energyDrinks, drink.maxPerDay, 'daily allowance prevents over-purchasing');
eq(game.s.energyDrinkPurchases, drink.maxPerDay, 'purchase counter stops at the configured limit');
ok(!game.buyEnergyDrink(), 'fourth purchase of the day is rejected');
eq(game.s.inventory.energyDrinks, drink.maxPerDay, 'rejected purchase does not add a drink');

const tiredMessages = [];
game.on('toast', (message) => tiredMessages.push(message));
game.s.stamina = 0;
ok(!game.spend('till'), 'actions still reject a zero-energy farmer');
ok(tiredMessages.some((message) => message.includes('Energy Drink')), 'Too tired message mentions Energy Drinks');
const maximum = game.maxEnergy();
game.s.stamina = maximum - 10;
eq(game.drinkEnergy(), 10, 'drink restores only the missing energy near full');
eq(game.s.stamina, maximum, 'drinking never exceeds max energy');
eq(game.s.inventory.energyDrinks, drink.maxPerDay - 1, 'drinking removes exactly one inventory item');
ok(sounds.includes('drink'), 'drinking emits a dedicated sound event');
ok(effects.some((effect) => effect.kind === 'energy' && effect.text === '+10 energy'),
  'drinking emits a floating energy effect');
const drinksBeforeFullAttempt = game.s.inventory.energyDrinks;
eq(game.drinkEnergy(), 0, 'drinking at full energy is rejected');
eq(game.s.inventory.energyDrinks, drinksBeforeFullAttempt, 'full-energy attempt does not consume a drink');

game.s.energyDrinkPurchases = drink.maxPerDay;
game.sleep();
eq(game.s.energyDrinkPurchases, 0, 'sleep resets the daily drink purchase allowance');
eq(game.s.stamina, game.maxEnergy(), 'sleep restores the dynamic max energy');

const oldRaw = {
  username: 'old-save', slot: 1, level: 4, xp: 12,
  inventory: { seeds: { turnip: 2 }, fertilizer: { basic: 1 } }
};
const oldLoaded = sanitizeState(data, oldRaw);
eq(oldLoaded.inventory.energyDrinks, 0, 'old saves gain a safe empty drink inventory');
eq(oldLoaded.energyDrinkPurchases, 0, 'old saves gain a safe daily purchase counter');
eq(oldLoaded.stamina, maxEnergy(data, oldLoaded), 'old saves receive a safe level-based energy maximum');
const oldLoadedTwice = sanitizeState(data, oldLoaded);
eq(oldLoadedTwice.stamina, oldLoaded.stamina, 'loading an old save twice does not apply energy milestones twice');
eq(maxEnergy(data, oldLoadedTwice), maxEnergy(data, oldLoaded), 'repeated old-save loads keep the same max energy');

const levelState = createNewState(data, { username: 'level-test', slot: 0 });
const levelGame = new Game(data, levelState);
const levelEvents = [];
levelGame.on('levelup', (info) => levelEvents.push(info));
const firstLevelXp = Leveling.xpToNext(data, levelState.level);
levelGame.addXp(firstLevelXp);
eq(levelGame.s.level, data.config.stamina.levelBase + 1, 'gaining one level increments level normally');
eq(levelGame.maxEnergy(), maxEnergy(data, levelGame.s), 'Game.maxEnergy delegates to the shared helper');
eq(levelGame.s.stamina, levelGame.maxEnergy(), 'current energy rises with the level-up from a full bar');
eq(levelEvents[0].energyIncrease, data.config.stamina.perLevel, 'level-up popup data reports the energy increase');
eq(levelEvents[0].maxEnergy, levelGame.maxEnergy(), 'level-up popup data reports the new maximum');
const multiStartLevel = levelGame.s.level;
const multiStartMax = levelGame.maxEnergy();
const twoLevelsXp = Leveling.xpToNext(data, multiStartLevel)
  + Leveling.xpToNext(data, multiStartLevel + 1);
levelGame.addXp(twoLevelsXp);
eq(levelGame.s.level, multiStartLevel + 2, 'a single XP award can gain multiple levels');
eq(levelEvents.at(-1).energyIncrease, levelGame.maxEnergy() - multiStartMax,
  'multi-level popup reports the total milestone-inclusive energy increase');

for (const count of [0, 1, 2]) {
  const expected = data.config.progression.rebirthLevelStep
    * (count + data.config.progression.rebirthTierOffset);
  eq(levelCap(data, { rebirth: { count } }), expected, `rebirth ${count} cap uses the shared level helper`);
}
const capState = createNewState(data, { username: 'cap-test', slot: 0 });
capState.rebirth.count = 1;
capState.level = levelCap(data, capState);
ok(!Rebirth.canRebirth(data, { ...capState, level: capState.level - 1 }), 'rebirth stays locked below the dynamic cap');
ok(Rebirth.canRebirth(data, capState), 'second rebirth unlocks at the dynamic level 20 cap');
const reborn = Rebirth.performRebirth(data, capState);
eq(reborn.level, data.config.stamina.levelBase, 'rebirth still resets level to the configured base level');
eq(reborn.stamina, maxEnergy(data, data.config.stamina.levelBase), 'rebirth restores level-one energy without retained milestone bonuses');
eq(reborn.rebirth.count, 2, 'rebirth increments the count after a second-tier reset');
eq(levelCap(data, reborn), data.config.progression.rebirthLevelStep
  * (2 + data.config.progression.rebirthTierOffset), 'third rebirth target is level 30');

const anchor = data.config.progression.xpLinearStart;
const anchorXp = Math.round(data.levels.curve.base * Math.pow(data.levels.curve.growth, anchor - 1));
const preAnchorLevel = anchor - data.config.stamina.levelBase;
eq(Leveling.xpToNext(data, preAnchorLevel), Math.round(data.levels.curve.base
  * Math.pow(data.levels.curve.growth, preAnchorLevel - 1)), 'XP below level 10 keeps the original curve');
eq(Leveling.xpToNext(data, anchor), anchorXp, 'XP at the linear anchor keeps the original curve');
eq(Leveling.xpToNext(data, anchor + 1), anchorXp + data.config.progression.xpLinearStep,
  'XP above level 10 uses the configured linear increase');
eq(Leveling.xpToNext(data, anchor + 4), anchorXp + data.config.progression.xpLinearStep * 4,
  'XP linear increase scales by levels above the anchor');

console.log(`PROGRESSION: ${checks} ASSERTIONS PASSED\n`);
