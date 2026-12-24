#!/usr/bin/env node
// =============================================================================
// pacing-sim.mjs — headless pacing simulation (Phase 14B).
//
// Drives the REAL src/game.js rules (energy, growth, weather, seeded prices,
// requests, XP curve, level gates, sprinklers, rebirth) with two scripted
// player policies:
//
//   efficient — works every field every day, picks all forage, completes all
//               requests, buys energy drinks to extend the day, reinvests in
//               seeds, saves toward the next purchase in a fixed priority list.
//   casual    — ~55% work quota, no drinks, only finishes requests it can
//               already pay, clears debris half-hearted, keeps a cash buffer.
//
// Reports (markdown, stdout; optional --json):
//   1. Purchase timeline: in-game day + player level at which each upgrade /
//      unlock becomes affordable and is bought (priority order).
//   2. Cash earned per day, bucketed by level band, season and rebirth tier.
//   3. Seed economics for the late-game crops (payback per plant).
//
// Usage:
//   node tools/pacing-sim.mjs                       # current data (BEFORE)
//   node tools/pacing-sim.mjs --prices cand.json    # candidate overlay (AFTER)
//   node tools/pacing-sim.mjs --days 400 --json out.json
//
// The candidate overlay is a plain JSON patch merged over data/*.json:
//   { "toolUpgrades": {...}, "sprinklers": {...}, "compostUpgrade": {...},
//     "plots": [...], "expansion": {...}, "seedCosts": {...},
//     "fertilizers": {...}, "energyDrink": {...}, "sprinkler": {...} }
// =============================================================================

import { readFileSync, writeFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState } from '../src/state.js';
import * as Growth from '../src/systems/growth.js';
import * as Sprinklers from '../src/systems/sprinklers.js';
import * as Time from '../src/systems/time.js';

// ---- CLI -------------------------------------------------------------------
const args = process.argv.slice(2);
function argOf(flag, fallback = null) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
}
const PRICES_PATH = argOf('--prices');
const MAX_DAYS = Number(argOf('--days', 730));
const JSON_PATH = argOf('--json');
const MODE = argOf('--mode', 'all'); // all | timeline | income

// ---- data + optional candidate overlay -------------------------------------
function loadData(pricesPath) {
  const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'));
  const data = buildData({
    config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
    levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json')
  });
  if (pricesPath) applyOverlay(data, JSON.parse(readFileSync(pricesPath, 'utf8')));
  return data;
}

function applyOverlay(data, o) {
  if (o.toolUpgrades) {
    for (const [tool, list] of Object.entries(o.toolUpgrades)) {
      data.items.toolUpgrades[tool] = list.map((up, i) => ({ ...data.items.toolUpgrades[tool][i], ...up }));
    }
  }
  if (o.sprinklers) {
    for (const [tier, def] of Object.entries(o.sprinklers)) {
      data.items.sprinklers[tier] = { ...data.items.sprinklers[tier], ...def };
    }
  }
  if (o.sprinkler) data.items.sprinkler = { ...data.items.sprinkler, ...o.sprinkler };
  if (o.compostUpgrade) data.items.compostUpgrade = { ...data.items.compostUpgrade, ...o.compostUpgrade };
  if (o.plots) {
    for (const p of o.plots) {
      const plot = data.plots.find((x) => x.id === p.id);
      if (plot) Object.assign(plot, p);
    }
  }
  if (o.expansion) data.config.expansion = { ...data.config.expansion, ...o.expansion };
  if (o.fertilizers) {
    for (const [tier, f] of Object.entries(o.fertilizers)) {
      data.items.fertilizers[tier] = { ...data.items.fertilizers[tier], ...f };
    }
  }
  if (o.energyDrink) data.items.energyDrink = { ...data.items.energyDrink, ...o.energyDrink };
  if (o.seedCosts) {
    for (const [id, cost] of Object.entries(o.seedCosts)) {
      if (data.cropsById[id]) data.cropsById[id].seedCost = cost;
    }
  }
}

// ---- purchase priority list (fixed so BEFORE/AFTER are comparable) ---------
const PRIORITY = [
  // Tier 1 tools first — watering/tilling speed gates everything else.
  { id: 'hoe1', label: 'Sturdy Hoe (T1)', type: 'tool', tool: 'hoe', tier: 1 },
  { id: 'can1', label: 'Copper Can (T1)', type: 'tool', tool: 'wateringCan', tier: 1 },
  { id: 'scy1', label: 'Sturdy Scythe (T1)', type: 'tool', tool: 'scythe', tier: 1 },
  { id: 'axe1', label: 'Iron Axe (T1)', type: 'tool', tool: 'axe', tier: 1 },
  { id: 'pick1', label: 'Iron Pickaxe (T1)', type: 'tool', tool: 'pickaxe', tier: 1 },
  // then the first field, then the tier 2 tools, then the rest of the land,
  // then irrigation (sprinklers + compost), then the final field and the
  // top-tier sprinkler.
  { id: 'land1', label: 'East Field', type: 'expansion', plot: 1 },
  { id: 'hoe2', label: 'Broad Hoe (T2)', type: 'tool', tool: 'hoe', tier: 2 },
  { id: 'can2', label: 'Rain Can (T2)', type: 'tool', tool: 'wateringCan', tier: 2 },
  { id: 'scy2', label: 'Broad Scythe (T2)', type: 'tool', tool: 'scythe', tier: 2 },
  { id: 'axe2', label: 'Steel Axe (T2)', type: 'tool', tool: 'axe', tier: 2 },
  { id: 'pick2', label: 'Steel Pickaxe (T2)', type: 'tool', tool: 'pickaxe', tier: 2 },
  { id: 'land2', label: 'South Field', type: 'expansion', plot: 2 },
  { id: 'spr-basic', label: 'Basic Sprinkler (buy)', type: 'buySprinkler', tier: 'basic' },
  { id: 'compost', label: 'Rich Compost Bin', type: 'compost' },
  { id: 'spr-up1', label: 'Sprinkler upgrade Basic > Improved', type: 'upgradeSprinkler', from: 'basic', to: 'improved' },
  { id: 'land3', label: 'Southeast Field', type: 'expansion', plot: 3 },
  { id: 'spr-improved', label: 'Improved Sprinkler (buy)', type: 'buySprinkler', tier: 'improved' },
  { id: 'spr-up2', label: 'Sprinkler upgrade Improved > Advanced', type: 'upgradeSprinkler', from: 'improved', to: 'advanced' },
  { id: 'spr-advanced', label: 'Advanced Sprinkler (buy)', type: 'buySprinkler', tier: 'advanced' },
  { id: 'land4', label: 'Hilltop Meadow', type: 'expansion', plot: 4 }
];

/** Cost/level/materials of a priority event for the current state. */
function eventQuote(data, s, ev) {
  if (ev.type === 'tool') {
    const list = data.items.toolUpgrades[ev.tool] || [];
    const idx = (ev.tier || 1) - 1;
    const up = list[idx];
    if (!up) return null; // tier does not exist
    const owned = s.upgrades?.[ev.tool] || 0;
    // ready=false means the previous tier must be bought first; the event is
    // only purchasable when it is exactly the next tier.
    return { cost: up.cost, level: up.requiredLevel || 1, materials: up.materials || {}, name: up.name, ready: owned === idx, selfServe: true };
  }
  if (ev.type === 'expansion') {
    const plot = data.plots.find((p) => p.id === ev.plot);
    if (!plot || s.expansions.includes(plot.id)) return null;
    return {
      cost: Math.round(plot.baseCost * Math.pow(data.config.expansion.costScale,
        Math.max(0, s.expansions.length - data.plots.filter((p) => p.startOwned).length))),
      level: plot.requiredLevel, materials: {}, name: plot.name
    };
  }
  if (ev.type === 'buySprinkler') {
    const def = Sprinklers.getTierDef(data, ev.tier);
    if (!def) return null;
    return { cost: def.cost, level: def.requiredLevel, materials: def.materials || {}, name: def.name, selfServe: true };
  }
  if (ev.type === 'upgradeSprinkler') {
    const def = Sprinklers.getTierDef(data, ev.to);
    if (!def) return null;
    return { cost: def.upgradeCost, level: def.requiredLevel, materials: def.upgradeMaterials || {}, name: `${def.name} upgrade`, selfServe: true };
  }
  if (ev.type === 'compost') {
    const up = data.items.compostUpgrade;
    if (s.compostUpgraded) return null;
    return { cost: up.cost, level: up.requiredLevel, materials: up.materials || {}, name: up.name, selfServe: true };
  }
  return null;
}

function missingMaterials(s, materials) {
  const out = [];
  for (const [res, need] of Object.entries(materials || {})) {
    const have = s.resources[res] || 0;
    if (have < need) out.push(`${res} ${have}/${need}`);
  }
  return out;
}

function deductMaterials(s, materials) {
  for (const [res, need] of Object.entries(materials || {})) {
    s.resources[res] = Math.max(0, (s.resources[res] || 0) - need);
  }
}

// ---- crop choice -----------------------------------------------------------
function bestCrop(data, s) {
  const season = Time.seasonName(s, data);
  const mult = 1 + s.rebirth.count * data.rebirth.cashMultiplierPerTier;
  let best = null;
  for (const c of data.crops) {
    if (s.level < c.requiredLevel || s.rebirth.count < c.requiredRebirth) continue;
    if (!c.seasons.includes(season)) continue;
    if (data.config.growth.outOfSeasonPauses) {
      const st = Growth.seasonStatus(s, data, c, null);
      if (!st.inSeason || !st.fits) continue;
    }
    const days = Math.max(1, c.daysToMature);
    const price = c.baseSellPrice * mult;
    // Regrow crops amortize the seed over several harvests.
    const harvests = c.regrow ? 4 : 1;
    const profit = (c.harvestYield * price * harvests - c.seedCost) / (days + (c.regrow ? c.regrow * (harvests - 1) : 0));
    if (!best || profit > best.profit) best = { crop: c, profit };
  }
  return best?.crop || data.cropsById.turnip;
}

// ---- policies --------------------------------------------------------------
const POLICIES = {
  efficient: {
    name: 'efficient',
    drinkWhile: (game, ctx) => game.s.stamina < 25 && ctx.drinks < 3
      && game.s.cash >= game.data.items.energyDrink.cost * 3 + 100,
    forageLimit: 60,
    requestFilter: () => true,
    actionQuota: Infinity,
    cropReserve: 0, // spends all energy on crops; clears debris in drink rounds
    clearAfterCropsEnergy: 8,
    seedBuffer: 0
  },
  casual: {
    name: 'casual',
    drinkWhile: () => false,
    forageLimit: 6,
    requestFilter: (req) => (req.qty || 0) <= 2,
    actionQuota: 30,
    cropReserve: 25, // keeps 25 energy so a little clearing always happens
    clearAfterCropsEnergy: 8,
    seedBuffer: 200
  }
};

// ---- one simulated day -----------------------------------------------------
function workDay(game, policy, ctx) {
  const s = game.s;
  const data = game.data;
  let actions = 0;
  const quotaLeft = () => policy.actionQuota - actions;
  const drinkCost = data.items.energyDrink.cost;

  const ownedTiles = (fn) => {
    for (let y = 0; y < s.rows; y++) {
      for (let x = 0; x < s.cols; x++) {
        const plot = data.plotAt(x, y);
        if (!plot || !s.expansions.includes(plot.id)) continue;
        fn(x, y, s.tiles[y * s.cols + x]);
      }
    }
  };

  const sprinklerCovered = () => {
    const covered = new Set();
    for (let y = 0; y < s.rows; y++) {
      for (let x = 0; x < s.cols; x++) {
        const o = s.tiles[y * s.cols + x].object;
        if (o?.kind === 'sprinkler') {
          for (const t of Sprinklers.coverageTiles(s, data, x, y, Sprinklers.normalizeTier(data, o.tier))) {
            covered.add(t.y * s.cols + t.x);
          }
        }
      }
    }
    return covered;
  };

  const clearPass = (onlyOwned, energyFloor) => {
    const toolFor = { weed: 'scythe', branch: 'axe', bush: 'axe', rock: 'pickaxe', stump: 'axe', tree: 'axe' };
    const kindResource = { weed: 'fiber', bush: 'fiber', rock: 'stone', branch: 'wood', stump: 'wood', tree: 'wood' };
    // A planner clears what the remaining purchases still need first
    // (stone before rocks run out, wood before the last axe, ...).
    // Priority: feed the NEXT purchase in line (not the whole backlog —
    // summing everything keeps every resource "short" and re-freezes the
    // order). Once the next event's materials are covered, fall back to
    // the default order (weeds first, they block the fields).
    const need = { wood: 0, stone: 0, fiber: 0 };
    for (const ev of PRIORITY) {
      if (ctx.bought.has(ev.id)) continue;
      const q = eventQuote(data, s, ev);
      if (!q || q.ready === false) continue;
      if (!Object.keys(q.materials || {}).length) continue; // cash-only events don't drive gathering
      for (const [k, v] of Object.entries(q.materials || {})) need[k] += v;
      break; // first event that actually needs materials
    }
    // Rank 0 = feeds the next purchase and we're short on it (mine/chop
    // those FIRST), rank 1 = general buffer is low, rank 2 = surplus.
    const rank = (r) => {
      const stock = s.resources[r] || 0;
      if (need[r] > 0 && stock < need[r] + 10) return 0;
      if (stock < 10) return 1;
      return 2;
    };
    const wanted = ['weed', 'branch', 'bush', 'rock', 'stump', 'tree'].sort((a, b) =>
      rank(kindResource[a]) - rank(kindResource[b]));
    let progress = true;
    while (progress && s.stamina > energyFloor && quotaLeft() > 0) {
      progress = false;
      for (const kind of wanted) {
        const tool = toolFor[kind];
        const scan = (x, y, t) => {
          if (t.object?.kind !== kind) return false;
          if (game.clearObject(x, y, tool)) { actions++; return true; }
          return false;
        };
        let found = false;
        if (onlyOwned) {
          ownedTiles((x, y, t) => { if (!found && quotaLeft() > 0 && s.stamina > energyFloor) found = scan(x, y, t); });
        } else {
          for (let y = 0; y < s.rows && !found; y++) {
            for (let x = 0; x < s.cols && !found; x++) {
              if (quotaLeft() <= 0 || s.stamina <= energyFloor) break;
              found = scan(x, y, s.tiles[y * s.cols + x]);
            }
          }
        }
        if (found) { progress = true; break; }
      }
    }
  };

  const round = () => {
    // 1. harvest everything ripe (keeps policy.cropReserve energy for clearing).
    // An upgraded scythe swings at the first ripe tile found and takes the
    // whole area for one action; a player lining up swings would get more.
    ownedTiles((x, y, t) => {
      if (t.crop && !t.crop.withered && Growth.isMature(data, t) && quotaLeft() > 0
        && s.stamina >= 3 + policy.cropReserve) {
        const plan = game.scytheSweepPlan(x, y);
        const taken = (plan ? plan.ripe : [{ x, y }]).map((p) => s.tiles[p.y * s.cols + p.x].crop.id);
        if ((plan ? game.sweep(x, y) : game.harvest(x, y)) > 0) {
          actions++;
          if (ctx.stats) {
            for (const id of taken) ctx.stats.harvest[id] = (ctx.stats.harvest[id] || 0) + data.cropsById[id].harvestYield;
          }
        }
      }
    });
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE harvest] stam=' + s.stamina + ' cash=' + s.cash);
    // 1.5 regrow plants that are out of season would pause for months and
    // lock their tiles — a good farmer pulls them and replants in season.
    // (Non-regrow plants cannot be removed in the real game; those tiles
    // stay locked until the crop's season comes back.)
    ownedTiles((x, y, t) => {
      if (!t.crop || quotaLeft() <= 0) return;
      const c = data.cropsById[t.crop.id];
      if (!c || !c.regrow || Growth.isMature(data, t)) return;
      if (c.seasons.includes(Time.seasonName(s, data))) return;
      if (game.removeCrop(x, y)) actions++;
    });
    // 2. free forage
    let forage = 0;
    for (let y = 0; y < s.rows && forage < policy.forageLimit; y++) {
      for (let x = 0; x < s.cols && forage < policy.forageLimit; x++) {
        const o = s.tiles[y * s.cols + x].object;
        if (o && (o.kind === 'flower' || o.kind === 'herb' || o.kind === 'berryBush')) {
          if (game.pickForage(x, y)) { forage++; actions++; }
        }
      }
    }
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE forage] stam=' + s.stamina + ' cash=' + s.cash);
    // 3. village requests (before selling)
    for (const req of [...s.requests]) {
      if (req.completed || !policy.requestFilter(req)) continue;
      game.completeRequest(req.id);
    }
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE requests] stam=' + s.stamina + ' cash=' + s.cash);
    // 4. buy seeds for work we can actually do today
    const crop = bestCrop(data, s);
    let need = 0;
    ownedTiles((_x, _y, t) => { if ((t.tilled || game.isTillable(_x, _y)) && !t.crop && !t.object) need++; });
    const haveSeeds = s.inventory.seeds[crop.id] || 0;
    const want = Math.max(0, Math.min(need, 400) - haveSeeds);
    const cashBeforeSeeds = s.cash;
    if (want > 0 && s.cash >= crop.seedCost * want + policy.seedBuffer) {
      game.buySeed(crop.id, want);
    } else if (want > 0 && s.cash >= crop.seedCost + policy.seedBuffer) {
      game.buySeed(crop.id, Math.min(want, Math.floor((s.cash - policy.seedBuffer) / crop.seedCost)));
    }
    if (ctx.stats) ctx.stats.seedSpend += cashBeforeSeeds - s.cash;
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE seeds] stam=' + s.stamina + ' cash=' + s.cash);
    // 4.5 if the next purchase in line is short on materials, gather first
    // (a real player mines the rocks before the Copper Can can be bought).
    {
      const need = { wood: 0, stone: 0, fiber: 0 };
      for (const ev of PRIORITY) {
        if (ctx.bought.has(ev.id)) continue;
        const q = eventQuote(data, s, ev);
        if (!q || q.ready === false) continue;
        if (!Object.keys(q.materials || {}).length) continue;
        for (const [k, v] of Object.entries(q.materials || {})) need[k] += v;
        break;
      }
      if (Object.keys(need).some((k) => (s.resources[k] || 0) < need[k])) {
        clearPass(true, 20 + policy.cropReserve);
      }
    }
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE materials] stam=' + s.stamina + ' cash=' + s.cash);
    // 5. till / 6. plant / 7. water (energy-bounded inside the game)
    const covered = sprinklerCovered();
    ownedTiles((x, y, t) => {
      if (quotaLeft() <= 0 || s.stamina < 4 + policy.cropReserve) return;
      if (!t.tilled && !t.crop && game.isTillable(x, y)) {
        if (game.till(x, y) > 0) actions++;
      }
    });
    ownedTiles((x, y, t) => {
      if (quotaLeft() <= 0 || s.stamina < 2 + policy.cropReserve) return;
      if (t.tilled && !t.crop && (s.inventory.seeds[crop.id] || 0) > 0) {
        if (game.plant(x, y, crop.id)) actions++;
      }
    });
    ownedTiles((x, y, t) => {
      if (quotaLeft() <= 0 || s.stamina < 2 + policy.cropReserve) return;
      if (t.tilled && !t.watered && !covered.has(y * s.cols + x)) {
        if (game.water(x, y) > 0) actions++;
      }
    });
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE crops] stam=' + s.stamina + ' cash=' + s.cash);
    // 8. clear debris: owned plots first, then wild/material passes
    clearPass(true, policy.clearAfterCropsEnergy);
    // materials pass: everyone eventually wanders past their own fields,
    // but the casual player only does so with plenty of energy to spare
    const wildFloor = policy.name === 'efficient' ? 30 : 15;
    if (s.stamina > wildFloor && quotaLeft() > 0) clearPass(false, wildFloor);
    if (process.env.PF_SIM_TRACE) console.error('  [PHASE final-clear] stam=' + s.stamina);
    if (ctx.stats) ctx.stats.foragePicked = (ctx.stats.foragePicked || 0) + forage;
    if (ctx.stats) {
      let planted = 0, mature = 0, dry = 0, paused = 0;
      const byId = {};
      for (let y = 0; y < s.rows; y++) {
        for (let x = 0; x < s.cols; x++) {
          const plot = data.plotAt(x, y);
          if (!plot || !s.expansions.includes(plot.id)) continue;
          const t = s.tiles[y * s.cols + x];
          if (t.crop) {
            planted++;
            byId[t.crop.id] = (byId[t.crop.id] || 0) + 1;
            if (Growth.isMature(data, t)) mature++;
            const c = data.cropsById[t.crop.id];
            if (c && !c.seasons.includes(Time.seasonName(s, data))) paused++;
          }
          if (t.tilled && !t.watered) dry++;
        }
      }
      ctx.stats.plantedBy = byId;
      ctx.stats.paused = paused;
      ctx.stats.cropId = crop.id;
      ctx.stats.planted = planted;
      ctx.stats.mature = mature;
      ctx.stats.dry = dry;
    }
  };

  // up to 3 drink-extended rounds (efficient only)
  round();
  while (policy.drinkWhile(game, ctx) && ctx.drinks < 3) {
    if (!game.buyEnergyDrink(1)) break;
    if (game.drinkEnergy() <= 0) break;
    ctx.drinks++;
    round();
  }

  // 9. sell: crops always; forage always; bulk resources above a reserve
  if (ctx.stats) ctx.stats.cashBeforeSell = s.cash;
  game.sellAll();
  for (const id of ['wildFlower', 'herb', 'berries']) {
    if (s.inventory.forage[id]) game.sellResource(id, s.inventory.forage[id]);
  }
  const reserve = ctx.materialReserve ? ctx.materialReserve(s) : { wood: 0, stone: 0, fiber: 0 };
  for (const id of ['wood', 'stone', 'fiber']) {
    const keep = reserve[id] || 0;
    const sell = Math.max(0, (s.resources[id] || 0) - keep);
    if (sell > 0) game.sellResource(id, sell);
  }
  if (ctx.stats) {
    ctx.stats.sellGain = s.cash - ctx.stats.cashBeforeSell;
  }
}

// ---- purchase attempts -----------------------------------------------------
function tryPurchases(game, ctx) {
  const s = game.s;
  const data = game.data;
  let bought = true;
  while (bought) {
    bought = false;
    for (let i = 0; i < PRIORITY.length; i++) {
      const ev = PRIORITY[i];
      if (ctx.bought.has(ev.id)) continue;
      const q = eventQuote(data, s, ev);
      if (!q) { ctx.bought.add(ev.id); bought = true; break; } // maxed/not applicable
      if (q.ready === false) continue; // earlier tier still pending
      if (s.level < q.level || s.cash < q.cost) continue;
      const missing = missingMaterials(s, q.materials);
      if (missing.length) continue;
      let ok = false;
      if (ev.type === 'tool') ok = game.buyUpgrade(ev.tool);
      else if (ev.type === 'expansion') ok = game.buyExpansion(ev.plot);
      else if (ev.type === 'compost') ok = game.buyCompostUpgrade();
      else if (ev.type === 'buySprinkler') {
        ok = game.buySprinkler(ev.tier);
        if (ok) placeAnySprinkler(game, ev.tier);
      } else if (ev.type === 'upgradeSprinkler') {
        ok = upgradeAnySprinkler(game, ev.from, ev.to);
      }
      if (!ok) continue;
      // Sprinkler, tool and compost paths all enforce materials inside the
      // game itself (post-14B); expansion and cash-only paths still get any
      // overlay garnish enforced here.
      if (!q.selfServe) deductMaterials(s, q.materials);
      ctx.bought.add(ev.id);
      ctx.purchases.push({
        event: ev.id, label: q.name || ev.label,
        day: ctx.day ?? Time.absoluteDay(s, data) + 1,
        season: Time.seasonName(s, data),
        level: s.level, cashPaid: q.cost, materials: q.materials,
        rebirth: s.rebirth.count
      });
      bought = true;
      break;
    }
  }
}

function placeAnySprinkler(game, tier) {
  const s = game.s;
  const data = game.data;
  let best = null;
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      const plot = data.plotAt(x, y);
      if (!plot || !s.expansions.includes(plot.id)) continue;
      const check = game.canPlaceSprinklerAt(x, y, tier);
      if (!check.ok) continue;
      const tilled = check.tiles.filter((t) => s.tiles[t.y * s.cols + t.x].tilled).length;
      if (!best || tilled > best.tilled) best = { x, y, tilled };
    }
  }
  if (best) game.placeSprinklerAt(best.x, best.y, tier);
}

function upgradeAnySprinkler(game, from, to) {
  const s = game.s;
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      const o = s.tiles[y * s.cols + x].object;
      if (o?.kind === 'sprinkler' && Sprinklers.normalizeTier(game.data, o.tier) === from) {
        if (game.upgradePlacedSprinkler(x, y)) return true;
      }
    }
  }
  return game.upgradeInventorySprinkler(from);
}

// ---- material reserve (never sell what a later purchase still needs) -------
// World materials are finite (trees/rocks/weeds never respawn), so a smart
// player keeps enough stock to cover EVERY remaining purchase combined.
function nextEventReserve(data, s, bought) {
  const reserve = { wood: 0, stone: 0, fiber: 0 };
  for (const ev of PRIORITY) {
    if (bought.has(ev.id)) continue;
    const q = eventQuote(data, s, ev);
    if (!q) continue;
    for (const [k, v] of Object.entries(q.materials || {})) reserve[k] += v;
  }
  for (const k of Object.keys(reserve)) if (reserve[k] > 0) reserve[k] += 5;
  return reserve;
}

// ---- the simulation --------------------------------------------------------
function runTimeline(data, policyName, maxDays) {
  const policy = POLICIES[policyName];
  const state = createNewState(data, { username: `sim-${policyName}`, slot: 3 });
  const game = new Game(data, state);
  const ctx = {
    bought: new Set(), purchases: [], drinks: 0,
    materialReserve: (s) => nextEventReserve(data, s, ctx.bought),
    stats: { harvest: {}, seedSpend: 0, sellGain: 0, foragePicked: 0 }
  };
  const daily = [];
  let prevEarned = state.stats.totalEarned;
  let rebirths = 0;

  for (let d = 0; d < maxDays; d++) {
    ctx.drinks = 0;
    ctx.day = d + 1; // sequential play day (the in-game calendar wraps every 112 days)
    ctx.stats = { harvest: {}, seedSpend: 0, sellGain: 0, foragePicked: 0 };
    workDay(game, policy, ctx);
    tryPurchases(game, ctx);
    const s = game.s;
    const earned = s.stats.totalEarned - prevEarned;
    prevEarned = s.stats.totalEarned;
    if (process.env.PF_SIM_DEBUG && d + 1 >= Number(process.env.PF_SIM_DEBUG || 0)) {
      const hv = Object.entries(ctx.stats.harvest).map(([k, v]) => `${k}x${v}`).join(',') || '-';
      const objs = {};
      for (const t of s.tiles) if (t.object) objs[t.object.kind] = (objs[t.object.kind] || 0) + 1;
      console.error(`[dbg] day ${ctx.day} ${Time.seasonName(s, data)} earn=${earned} harvest={${hv}} ` +
        `forage=${ctx.stats.foragePicked} seedSpend=${ctx.stats.seedSpend} sellGain=${ctx.stats.sellGain} cash=${s.cash} ` +
        `crop=${ctx.stats.cropId} planted=${ctx.stats.planted} mature=${ctx.stats.mature} dry=${ctx.stats.dry} paused=${ctx.stats.paused} by=${JSON.stringify(ctx.stats.plantedBy)} ` +
        `res=${JSON.stringify(s.resources)} objs=${JSON.stringify(objs)} stam=${s.stamina}`);
    }
    daily.push({
      day: ctx.day,
      season: Time.seasonName(s, data),
      level: s.level,
      cash: s.cash,
      earned,
      rebirth: s.rebirth.count,
      purchased: ctx.purchases.filter((p) => p.day === ctx.day).map((p) => p.event)
    });
    // Timeline runs stay at rebirth tier 0 on purpose: rebirth resets cash and
    // upgrades, which would scramble the "when is it affordable" question.
    if (ctx.bought.size >= PRIORITY.length) break;
    game.sleep();
    if (s.rebirth.count !== rebirths) rebirths = s.rebirth.count;
  }
  return { game, ctx, daily, policy: policyName };
}

/** Long-run income report: rebirths as soon as eligible. */
function runIncome(data, policyName, maxDays) {
  const policy = POLICIES[policyName];
  const state = createNewState(data, { username: `sim-income-${policyName}`, slot: 1 });
  const game = new Game(data, state);
  const ctx = {
    bought: new Set(), purchases: [], drinks: 0,
    materialReserve: (s) => nextEventReserve(data, s, ctx.bought)
  };
  const daily = [];
  let prevEarned = state.stats.totalEarned;

  for (let d = 0; d < maxDays; d++) {
    ctx.drinks = 0;
    ctx.day = d + 1;
    workDay(game, policy, ctx);
    tryPurchases(game, ctx);
    const s = game.s;
    const earned = s.stats.totalEarned - prevEarned;
    prevEarned = s.stats.totalEarned;
    daily.push({
      day: ctx.day,
      season: Time.seasonName(s, data),
      level: s.level,
      cash: s.cash,
      earned,
      rebirth: s.rebirth.count
    });
    if (game.canRebirth()) {
      const tierBefore = s.rebirth.count;
      if (game.doRebirth()) {
        prevEarned = game.s.stats.totalEarned;
        ctx.bought.clear(); // upgrades reset with the run
        ctx.purchases = [];
        daily[daily.length - 1].rebirthedTo = tierBefore + 1;
      }
    }
    game.sleep();
  }
  return { daily, policy: policyName };
}

// ---- reports ---------------------------------------------------------------
function bucketAvg(daily, keyFn) {
  const map = new Map();
  for (const d of daily) {
    const k = keyFn(d);
    const cur = map.get(k) || { days: 0, earned: 0 };
    cur.days += 1;
    cur.earned += d.earned;
    map.set(k, cur);
  }
  return [...map.entries()].map(([k, v]) => ({ key: k, days: v.days, perDay: Math.round(v.earned / Math.max(1, v.days)) }));
}

function levelBand(level) {
  if (level <= 3) return 'LV 1-3';
  if (level <= 6) return 'LV 4-6';
  if (level <= 9) return 'LV 7-9';
  return 'LV 10 (cap)';
}

function seedReport(data, timeline) {
  const rows = [];
  const s = timeline.game.s;
  for (const c of data.crops) {
    if (c.requiredRebirth === 0 && c.requiredLevel <= 5) continue; // early game seeds only in appendix
    const price = c.baseSellPrice;
    const profit = c.harvestYield * price - c.seedCost;
    rows.push({
      seed: c.name, cost: c.seedCost, sell: price, yield: c.harvestYield,
      unlock: `LV ${c.requiredLevel}${c.requiredRebirth ? ` / Rebirth ${c.requiredRebirth}` : ''}`,
      profitPerPlant: profit,
      paybackHarvests: profit > 0 ? 1 : 'never'
    });
  }
  return rows;
}

function printTable(headers, rows) {
  const widths = headers.map((h, i) => Math.max(String(h).length, ...rows.map((r) => String(r[i] ?? '').length)));
  const line = (cells) => '| ' + cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join(' | ') + ' |';
  console.log(line(headers));
  console.log('|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|');
  for (const r of rows) console.log(line(r));
}

// ---- main ------------------------------------------------------------------
const data = loadData(PRICES_PATH);
console.log(`\n# Pixel Farmer pacing simulation (${PRICES_PATH ? `AFTER: ${PRICES_PATH}` : 'BEFORE: current data'})`);
console.log(`Max days: ${MAX_DAYS} · mode: ${MODE}`);
console.log(`
## Assumptions (both policies)
- Drives the real Game: energy costs, seeded weather/prices, growth rules, XP curve, level gates, requests, sprinkler coverage.
- Buys seeds only for tiles it can work soon; never buys fertilizer or compost inputs (conservative, identical in BEFORE/AFTER).
- Picks wild forage (free energy) and sells crops after filling village requests.
- Sells excess wood/stone/fiber but keeps a reserve for the next purchase's materials.
- Buys from a FIXED priority order (listed below) so BEFORE and AFTER are comparable; days are absolute in-game days (season = 28 days).
- The efficient player drinks up to 3 Energy Drinks/day to keep working; the casual player stops at 25 energy, caps ~14 heavy actions/day, picks at most 6 forage and only finishes small requests.
- Sprinklers are placed at the best tilled spot and water the rest of the night (their energy saving is included).
- Timeline runs stay at rebirth 0; a separate long-run rebirths ASAP to report income per tier.`);

console.log('\n## Purchase priority order');
printTable(['#', 'Event'], PRIORITY.map((e, i) => [i + 1, e.label]));

const timelines = {};
if (MODE === 'all' || MODE === 'timeline') {
  for (const policy of ['efficient', 'casual']) {
    const t = runTimeline(data, policy, MAX_DAYS);
    timelines[policy] = t;
    const boughtIds = new Set(t.ctx.purchases.map((p) => p.event));
    console.log(`\n## Purchase timeline — ${policy} player`);
    const rows = PRIORITY.map((ev) => {
      const p = t.ctx.purchases.find((x) => x.event === ev.id);
      const q = eventQuote(data, t.game.s, ev);
      if (p) return [ev.label, p.cashPaid, JSON.stringify(p.materials) === '{}' ? '—' : JSON.stringify(p.materials), p.level, p.day, p.season];
      if (boughtIds.has(ev.id)) return [ev.label, '—', '—', '—', 'n/a', 'maxed/not applicable'];
      if (q && q.ready === false) return [ev.label, q.cost, Object.keys(q.materials || {}).length ? JSON.stringify(q.materials) : '—', q.level, 'locked (earlier tier first)', ''];
      return [ev.label, q?.cost ?? '—', q && Object.keys(q.materials || {}).length ? JSON.stringify(q.materials) : '—', q?.level ?? '—', 'NOT BOUGHT', ''];
    });
    printTable(['Item', 'Cost', 'Materials', 'Lv at buy', 'Day bought', 'Season'], rows);
    const lastDay = t.daily.length ? t.daily[t.daily.length - 1].day : 0;
    const unbought = PRIORITY.filter((ev) => !boughtIds.has(ev.id)).length;
    const fin = t.game.s;
    console.log(`Simulated ${t.daily.length} days (reached day ${lastDay}); ${unbought} event(s) not reached.`);
    console.log(`End state: cash ${fin.cash}g, level ${fin.level}, resources ${JSON.stringify(fin.resources)}, ` +
      `expansions ${fin.expansions.length}/${data.plots.length}, energy ${fin.stamina}.`);
  }

  console.log('\n## Income per day (timeline runs, by level band / season)');
  for (const policy of ['efficient', 'casual']) {
    const t = timelines[policy];
    console.log(`\n### ${policy}`);
    printTable(['Bucket', 'Days', 'Cash earned / day'],
      bucketAvg(t.daily, (d) => levelBand(d.level)).map((b) => [b.key, b.days, `${b.perDay}g`]));
    printTable(['Season', 'Days', 'Cash earned / day'],
      bucketAvg(t.daily, (d) => d.season).map((b) => [b.key, b.days, `${b.perDay}g`]));
  }
}

if (MODE === 'all' || MODE === 'income') {
  console.log('\n## Long-run income by rebirth tier (efficient, rebirth ASAP)');
  const inc = runIncome(data, 'efficient', Math.min(MAX_DAYS, 730));
  const rows = bucketAvg(inc.daily, (d) => `Rebirth ${d.rebirth}`).map((b) => [b.key, b.days, `${b.perDay}g`]);
  printTable(['Rebirth tier', 'Days', 'Cash earned / day'], rows);
  const byLevel = bucketAvg(inc.daily, (d) => levelBand(d.level));
  printTable(['Level band (all tiers)', 'Days', 'Cash earned / day'],
    byLevel.map((b) => [b.key, b.days, `${b.perDay}g`]));
  const bySeason = bucketAvg(inc.daily, (d) => d.season);
  printTable(['Season (all tiers)', 'Days', 'Cash earned / day'],
    bySeason.map((b) => [b.key, b.days, `${b.perDay}g`]));
}

console.log('\n## Late-game seed economics (cost vs one full-grown plant)');
{
  const t = timelines.efficient || runTimeline(data, 'efficient', Math.min(MAX_DAYS, 120));
  const rows = seedReport(data, t).map((r) => [r.seed, `${r.cost}g`, `${r.sell}g`, r.yield, r.unlock,
    `${r.profitPerPlant}g`, String(r.paybackHarvests)]);
  printTable(['Seed', 'Cost', 'Base sell', 'Yield', 'Unlock', 'Profit/plant', 'Payback (harvests)'], rows);
}

if (JSON_PATH) {
  writeFileSync(JSON_PATH, JSON.stringify({
    prices: PRICES_PATH || 'current',
    timelines: Object.fromEntries(Object.entries(timelines).map(([k, t]) => [k, {
      purchases: t.ctx.purchases, daily: t.daily
    }]))
  }, null, 2));
  console.log(`\nWrote ${JSON_PATH}`);
}
