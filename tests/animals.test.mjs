// Phase 18 — animals: buy gates, potato feed, sleep production, goods sales
// and the approved price table (all numbers from data/animals.json).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import * as Animals from '../src/systems/animals.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json'),
  fishing: read('fishing.json'), helper: read('helper.json'),
  festivals: read('festivals.json'), animals: read('animals.json'),
  whatsnew: read('whatsnew.json')
});

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

function makeState(overrides = {}) {
  const s = createNewState(data, { username: 'animal-test', slot: 0 });
  s.time = { day: 5, season: 0, minutes: 8 * 60 };
  return { ...s, ...overrides };
}

console.log('--- animals: coop, barn & daily care (Phase 18) ---');

try {
  // ---- 1. Approved price table lives in data/animals.json ----------------
  eq(data.animals.feedCrop, 'potato', 'feed is potatoes only (approved)');
  eq(data.animals.goodsCap, 99, 'goods stack cap');
  eq(data.animals.animals.length, 2, 'roster is chicken + cow (approved)');
  const chicken = Animals.def(data, 'chicken');
  const cow = Animals.def(data, 'cow');
  eq([chicken.cost, chicken.requiredLevel, chicken.maxOwned, chicken.feedQty, chicken.product.sell],
    [450, 4, 4, 1, 40], 'chicken: 450g / LV4 / cap4 / 1 potato / egg 40g');
  eq([cow.cost, cow.requiredLevel, cow.maxOwned, cow.feedQty, cow.product.sell],
    [1500, 7, 2, 2, 95], 'cow: 1500g / LV7 / cap2 / 2 potatoes / milk 95g');
  eq(data.config.structures.find((s) => s.id === 'coop'), { id: 'coop', x: 36, y: 14, w: 4, h: 3 }, 'coop placement');
  eq(data.config.structures.find((s) => s.id === 'barn'), { id: 'barn', x: 36, y: 19, w: 5, h: 4 }, 'barn placement');
  const pens = data.stations.find((s) => s.id === 'animals');
  ok(pens && pens.panel === 'animals' && pens.tiles.length === 4, 'pens station at both doors');

  // ---- 2. Sanitize: counts, fed, goods -----------------------------------
  const dirty = sanitizeState(data, {
    ...createNewState(data, { username: 'a-dirty', slot: 1 }),
    animals: { chicken: { count: 9, fed: 12 }, cow: { count: -3, fed: 1 }, junk: true },
    inventory: { ...(createNewState(data, { username: 'a-dirty', slot: 1 }).inventory),
      goods: { egg: 500, milk: -4, bomb: 7 } }
  });
  eq(dirty.animals.chicken, { count: 4, fed: 4 }, 'count clamped to cap, fed clamped to count');
  eq(dirty.animals.cow, { count: 0, fed: 0 }, 'negative count becomes 0');
  ok(!dirty.animals.junk, 'unknown animal keys dropped');
  eq(dirty.inventory.goods, { egg: 99, milk: 0 }, 'goods clamped to cap, junk dropped');
  const fresh = createNewState(data, { username: 'a-fresh', slot: 2 });
  eq(fresh.animals.chicken, { count: 0, fed: 0 }, 'fresh save starts with empty pens');
  eq(fresh.inventory.goods, { egg: 0, milk: 0 }, 'fresh save goods default to 0');

  // ---- 3. Buy gates ------------------------------------------------------
  const lv3 = makeState({ level: 3, cash: 5000 });
  eq(Animals.buyGate(data, lv3, 'chicken').ok, false, 'LV3 cannot buy a chicken');
  ok(/Level 4/.test(Animals.buyGate(data, lv3, 'chicken').reason), 'gate reason names the level');
  const maxed = makeState({ level: 10, cash: 99999 });
  maxed.animals.chicken.count = 4;
  eq(Animals.buyGate(data, maxed, 'chicken').ok, false, 'coop cap enforced');

  const buyer = new Game(data, makeState({ level: 4, cash: 400 }));
  const buyToasts = [];
  buyer.on('toast', (t) => buyToasts.push(t));
  eq(buyer.buyAnimal('chicken'), false, '400g < 450g refuses');
  ok(/450|more gold/.test(buyToasts.join(' ')), 'shortfall toast names the cost');
  buyer.s.cash = 450;
  const xpBefore = buyer.s.xp;
  eq(buyer.buyAnimal('chicken'), true, '450g buys a chicken');
  eq(buyer.s.cash, 0, 'cash deducted');
  eq(buyer.s.animals.chicken.count, 1, 'count incremented');
  eq(buyer.s.xp, xpBefore, 'buying grants no XP');
  eq(buyer.buyAnimal('cow'), false, 'LV4 cannot buy a cow (LV7)');

  // ---- 4. Feed: potatoes only, partial floor -----------------------------
  const feeder = new Game(data, makeState({ level: 7, cash: 0 }));
  feeder.s.animals.chicken = { count: 4, fed: 0 };
  feeder.s.inventory.crops = { potato: 3 };
  const feedToasts = [];
  feeder.on('toast', (t) => feedToasts.push(t));
  eq(feeder.feedAnimals('chicken'), true, '3 potatoes feed 3 chickens');
  eq(feeder.s.animals.chicken.fed, 3, 'partial floor: 3 of 4 fed');
  eq(feeder.s.inventory.crops.potato || 0, 0, 'potatoes consumed (3 x 1)');
  ok(/Fed 3 of 4/.test(feedToasts.join(' ')), 'partial feed reported honestly');
  eq(feeder.feedAnimals('chicken'), false, 'no potatoes left refuses');
  ok(/Need 1 Potato/.test(feedToasts.join(' ')), 'shortage names the exact need');
  feeder.s.inventory.crops = { potato: 8 };
  eq(feeder.feedAnimals('chicken'), true, 'top-up feeds the last chicken');
  eq(feeder.s.animals.chicken.fed, 4, 'all 4 now fed');
  eq(feeder.feedAnimals('chicken'), false, 'fully fed refuses');
  ok(/Every chicken is fed/.test(feedToasts.join(' ')), 'already-fed message');
  const hungryCow = new Game(data, makeState({ level: 7, cash: 0 }));
  hungryCow.s.animals.cow = { count: 2, fed: 0 };
  hungryCow.s.inventory.crops = { potato: 8 };
  eq(hungryCow.feedAnimals('cow'), true, 'cows accept potatoes');
  eq(hungryCow.s.inventory.crops.potato, 4, '2 cows x 2 potatoes consumed');
  eq(hungryCow.feedAnimals('cow'), false, 'cows already fed refuse a second feed');
  eq(hungryCow.s.animals.cow.fed, 2, 'cows fully fed at 2/2');

  // ---- 5. Sleep production ------------------------------------------------
  const sleeper = new Game(data, makeState({ level: 7, cash: 100 }));
  sleeper.s.animals.chicken = { count: 2, fed: 2 };
  sleeper.s.animals.cow = { count: 1, fed: 0 }; // unfed cow
  sleeper.s.inventory.crops = { potato: 4 };
  const sleepToasts = [];
  sleeper.on('toast', (t) => sleepToasts.push(t));
  sleeper.sleep();
  eq(sleeper.s.inventory.goods, { egg: 2, milk: 0 }, 'fed chickens laid 2 eggs, cow produced nothing');
  eq(sleeper.s.animals.chicken.fed, 0, 'fed counters reset for the new day');
  eq(sleeper.s.animals.cow.fed, 0, 'cow fed counter stays 0');
  ok(sleepToasts.some((t) => /2 eggs collected/.test(t)), 'sleep toast reports the collection');
  ok(sleepToasts.some((t) => /Unfed cow/.test(t)), 'unfed animals get a quiet reminder');
  eq(sleeper.s.xp, 0, 'no XP from the care loop');

  // Goods cap at sleep: 98 eggs + 2 fed chickens => only room for 1.
  const capped = new Game(data, makeState({ level: 4, cash: 0 }));
  capped.s.animals.chicken = { count: 2, fed: 2 };
  capped.s.inventory.goods = { egg: 98, milk: 0 };
  capped.sleep();
  eq(capped.s.inventory.goods.egg, 99, 'goods stop at the 99 cap');

  // ---- 6. Selling goods ---------------------------------------------------
  const seller = new Game(data, makeState({ level: 4, cash: 0 }));
  seller.s.inventory.goods = { egg: 5, milk: 0 };
  const sellToasts = [];
  seller.on('toast', (t) => sellToasts.push(t));
  const xpSell = seller.s.xp;
  eq(seller.sellGood('egg', 2), 80, '2 eggs x 40g');
  eq(seller.s.inventory.goods.egg, 3, 'stack decremented');
  eq(seller.s.cash, 80, 'cash credited');
  eq(seller.s.xp, xpSell, 'selling goods grants no XP (approved)');
  eq(seller.sellGood('egg', 99), 120, 'sell-all clamps to what you hold');
  eq(seller.sellGood('egg', 1), 0, 'empty stack sells nothing');
  // Rebirth multiplier applies like every other market sale.
  seller.s.rebirth = { count: 1 };
  seller.s.inventory.goods = { milk: 1 };
  const mult = 1 + data.rebirth.cashMultiplierPerTier;
  eq(seller.sellGood('milk', 1), Math.round(95 * mult), 'milk price scales with rebirth multiplier');

  // ---- 7. penView (panel model) -------------------------------------------
  const view = Animals.penView(data, makeState({ level: 7 }));
  eq(view.feedCropName, 'Potato', 'view names the feed crop');
  eq(view.types.length, 2, 'view lists both animals');
  eq(view.types[0].id, 'chicken', 'chicken first');
  const counted = makeState({ level: 7 });
  counted.animals = { chicken: { count: 3, fed: 1 }, cow: { count: 1, fed: 1 } };
  const v2 = Animals.penView(data, counted);
  eq(v2.types[0].unfed, 2, 'unfed = count - fed');
  eq(v2.types[1].unfed, 0, 'fed cow shows no unfed');

  // ---- 8. Buildings are solid + pens reachable ----------------------------
  ok(data.isSolid(37, 15), 'coop tiles are solid');
  ok(data.isSolid(38, 20), 'barn tiles are solid');
  ok(!data.isSolid(37, 17), 'coop door tile is walkable (station)');
  ok(!data.isSolid(38, 23), 'barn door tile is walkable (station)');
  ok(!data.isSolid(37, 18), 'ground in front of the coop door is standable');

  console.log(`ANIMALS: ${checks} ASSERTIONS PASSED\n`);
} finally {
  // nothing global to restore
}
