// Fresh save-state factory + a defensive loader for older / partial saves.
// State now carries the whole persistent world: the terrain grid (as a compact
// string) and the mutable object layer (trees / rocks / weeds / forage) on top
// of every tile, plus gathered resources, weather and the goal chain.

import { deepClone } from './util.js';
import { generateWorld, worldSeedFor, spawnDailyForage } from './world.js';
import { maxEnergy } from './systems/progression.js';
import { defaultHotbar, sanitizeHotbar, hotbarSize } from './systems/hotbar.js';
import * as Sprinklers from './systems/sprinklers.js';
import * as Fishing from './systems/fishing.js';
import * as Animals from './systems/animals.js';
import { prepareLoad, SAVE_VERSION } from './migration.js';

export function createNewState(data, meta = {}) {
  const c = data.config;
  const { cols, rows } = c.world;
  const now = Date.now();
  const worldSeed = meta.worldSeed ?? worldSeedFor(meta.username || 'guest', meta.slot ?? 0);
  const world = generateWorld(worldSeed, c);

  const state = {
    version: c.version,
    saveVersion: SAVE_VERSION,
    username: meta.username || 'guest',
    slot: meta.slot ?? 0,
    createdAt: now,
    updatedAt: now,

    worldSeed,
    terrain: world.terrain,
    cols,
    rows,
    cash: c.startingCash,
    level: 1,
    xp: 0,
    rebirth: { count: 0 },
    time: { day: 1, season: 0, minutes: c.time.startHour * 60 },
    player: { x: c.player.x, y: c.player.y, dir: c.player.dir },
    stamina: maxEnergy(data, { level: 1 }),
    energyDrinkPurchases: 0,
    weather: 'sun',

    tiles: Array.from({ length: cols * rows }, (_, i) => ({
      tilled: false, watered: false, fert: null, crop: null,
      object: world.objects[i]
        ? { ...world.objects[i], hp: data.items.objectHp[world.objects[i].kind] || 1 }
        : null
    })),

    expansions: c.plots.filter((p) => p.startOwned).map((p) => p.id),
    inventory: {
      seeds: deepClone(c.startingSeeds),
      crops: {},
      fertilizer: deepClone(c.startingFertilizer),
      forage: {},
      energyDrinks: 0,
      sprinklers: Sprinklers.emptyInventory(data),
      fish: {},
      bait: {},
      goods: Animals.sanitizeGoods(data, null)
    },
    resources: { wood: 0, stone: 0, fiber: 0 },
    compost: [],
    compostUpgraded: false,
    journal: { discovered: [], harvested: [] },
    // Phase 15: fishing skill, journal and owned rods (baits live in inventory).
    fishing: Fishing.emptyFishing(),
    selectedBait: 'none',
    // Phase 16: hired farmhand contract + loot it leaves on the ground.
    helper: { hired: false },
    ground: [],
    // Phase 18: animal counts + potatoes-fed-today (per configured type).
    animals: Animals.emptyAnimals(data),
    upgrades: { hoe: 0, wateringCan: 0, axe: 0, pickaxe: 0, scythe: 0, shovel: 0 },
    // Phase 24: the Shovel is bought at the market; it is not part of the starting kit.
    shovelOwned: false,
    requests: [],
    stats: {
      totalHarvested: 0, totalEarned: 0, totalSold: 0, totalDays: 0, totalRebirths: 0,
      cleared: 0, tilled: 0, planted: 0, watered: 0, chopped: 0, mined: 0, foraged: 0, fished: 0
    },
    goals: { index: 0, progress: 0, done: [] },
    hotbar: [],
    activeTool: 0,
    selectedSeed: Object.keys(c.startingSeeds)[0],
    selectedFertilizer: 'basic',
    flags: { tutorialDone: false, cutsceneOffer: 0 }
  };

  state.hotbar = defaultHotbar(data, state);

  // A first scattering of wild plants so the map feels alive on day 1.
  spawnDailyForage(state, data, 0, c.forage?.perDay ?? 7);
  return state;
}

/**
 * Merge a loaded save over a fresh state so missing fields never crash the
 * game. First runs the save-version migration pipeline (Phase 14): older saves
 * are upgraded in memory, and saves from a newer build throw SaveVersionError
 * instead of being silently overwritten. Always stamps the current saveVersion.
 */
export function sanitizeState(data, raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const prep = prepareLoad(data, raw);
    raw = prep.state;
  }
  const base = createNewState(data, {
    username: raw?.username, slot: raw?.slot,
    worldSeed: typeof raw?.worldSeed === 'number' ? raw.worldSeed : undefined
  });
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  out.rebirth = { ...base.rebirth, ...(raw.rebirth || {}) };
  out.time = { ...base.time, ...(raw.time || {}) };
  out.player = { ...base.player, ...(raw.player || {}) };
  const rawSeeds = raw.inventory?.seeds;
  const seeds = rawSeeds && typeof rawSeeds === 'object' && !Array.isArray(rawSeeds)
    ? Object.fromEntries(
      Object.entries(rawSeeds)
        .filter(([id]) => !!data.cropsById?.[id])
        .map(([id, n]) => [id, Math.max(0, Math.floor(Number(n) || 0))])
        .filter(([, n]) => n > 0)
    )
    : deepClone(base.inventory.seeds);
  const rawFert = raw.inventory?.fertilizer;
  const fertilizer = { ...base.inventory.fertilizer };
  if (rawFert && typeof rawFert === 'object' && !Array.isArray(rawFert)) {
    for (const tier of Object.keys(data.items.fertilizers || {})) {
      fertilizer[tier] = Math.max(0, Math.floor(Number(rawFert[tier]) || 0));
    }
  }
  out.inventory = {
    seeds,
    crops: { ...(raw.inventory?.crops || {}) },
    fertilizer,
    forage: { ...(raw.inventory?.forage || {}) },
    energyDrinks: Math.max(0, Number(raw.inventory?.energyDrinks) || 0),
    sprinklers: Sprinklers.sanitizeInventory(data, raw.inventory?.sprinklers),
    fish: Fishing.sanitizeFishInventory(data, raw.inventory?.fish),
    bait: Fishing.sanitizeBaitInventory(data, raw.inventory?.bait),
    goods: Animals.sanitizeGoods(data, raw.inventory?.goods)
  };
  out.resources = { ...base.resources, ...(raw.resources || {}) };
  out.journal = {
    discovered: Array.isArray(raw.journal?.discovered) ? [...raw.journal.discovered] : [],
    harvested: Array.isArray(raw.journal?.harvested) ? [...raw.journal.harvested] : []
  };
  // Phase 15 additions: older saves simply receive the defaults above.
  out.fishing = Fishing.sanitizeFishing(data, raw.fishing);
  // Phase 16 additions: contract flag + bounded, shape-checked ground loot.
  out.helper = { hired: !!raw.helper?.hired };
  out.ground = Array.isArray(raw.ground)
    ? raw.ground.filter((g) => g && Number.isInteger(g.x) && Number.isInteger(g.y)
      && typeof g.itemId === 'string' && g.itemId.length > 0
      && ['resource', 'forage', 'seed'].includes(g.slot)
      && Number.isFinite(g.qty) && g.qty > 0)
      .slice(0, 150)
      .map((g) => ({ x: g.x, y: g.y, itemId: g.itemId, qty: Math.min(999, Math.floor(g.qty)), slot: g.slot }))
    : [];
  out.selectedBait = raw.selectedBait === 'none' || Fishing.baitById(data, raw.selectedBait)
    ? raw.selectedBait : 'none';
  // Phase 17: festival claim history — absolute day numbers, bounded + sorted.
  // Phase 18: animal counters (count bounded by cap, fed bounded by count).
  out.animals = Animals.sanitizeAnimals(data, raw.animals);
  out.festivals = {
    claimed: Array.isArray(raw.festivals?.claimed)
      ? [...new Set(raw.festivals.claimed
          .filter((d) => Number.isFinite(d) && d >= 1)
          .map((d) => Math.floor(d)))]
          .sort((a, b) => a - b).slice(-120)
      : []
  };
  out.upgrades = { ...base.upgrades, ...(raw.upgrades || {}) };
  const shovelTiers = data.items.toolUpgrades.shovel?.length || 0;
  out.upgrades.shovel = Math.max(0, Math.min(shovelTiers, Math.floor(Number(out.upgrades.shovel) || 0)));
  // An upgraded Shovel implies an owned one; never take away a paid tier.
  out.shovelOwned = !!raw.shovelOwned || out.upgrades.shovel > 0;
  out.stats = { ...base.stats, ...(raw.stats || {}) };
  out.goals = {
    index: Number(raw.goals?.index) || 0,
    progress: Number(raw.goals?.progress) || 0,
    done: Array.isArray(raw.goals?.done) ? [...raw.goals.done] : []
  };
  out.flags = { ...base.flags, ...(raw.flags || {}) };
  out.expansions = Array.isArray(raw.expansions) ? [...raw.expansions] : base.expansions;
  out.compost = Array.isArray(raw.compost) ? [...raw.compost] : [];
  out.requests = Array.isArray(raw.requests) ? [...raw.requests] : [];
  out.worldSeed = typeof raw.worldSeed === 'number' ? raw.worldSeed : base.worldSeed;
  out.weather = typeof raw.weather === 'string' ? raw.weather : base.weather;
  out.cols = base.cols;
  out.rows = base.rows;
  out.energyDrinkPurchases = Math.max(0, Number(raw.energyDrinkPurchases) || 0);
  out.hotbar = sanitizeHotbar(data, out, raw.hotbar);
  const maxSlot = hotbarSize(data) - 1;
  if (raw.activeTool === null || raw.activeTool === -1) {
    out.activeTool = null;
  } else if (raw.activeTool === undefined) {
    out.activeTool = out.hotbar[0] ? 0 : null;
  } else {
    const idx = Math.floor(Number(raw.activeTool));
    if (Number.isFinite(idx) && idx >= 0 && idx <= maxSlot && out.hotbar[idx]) out.activeTool = idx;
    else out.activeTool = null;
  }
  const loadedMaxEnergy = maxEnergy(data, out);
  const loadedEnergy = Number(raw.stamina);
  out.stamina = Number.isFinite(loadedEnergy)
    ? Math.max(0, Math.min(loadedMaxEnergy, loadedEnergy))
    : loadedMaxEnergy;

  // Terrain string from the save (or regenerate from the seed for old saves).
  if (typeof raw.terrain === 'string' && raw.terrain.length === base.cols * base.rows) {
    out.terrain = raw.terrain;
  } else {
    out.terrain = base.terrain;
    out.tiles = base.tiles;
    return out;
  }

  if (!Array.isArray(out.tiles) || out.tiles.length !== base.cols * base.rows) {
    out.tiles = base.tiles;
  } else {
    // The object layer is authoritative from the save: a cleared tile (null)
    // must stay cleared and never be respawned from the fresh map.
    out.tiles = out.tiles.map((t) => ({
      tilled: !!t?.tilled, watered: !!t?.watered,
      fert: t?.fert || null,
      // Crops are normalized (including the 1.1.0 regrowth counter) so an old
      // save's plant always has the fields the growth system now reads.
      crop: t?.crop && typeof t.crop === 'object' && data.cropsById[t.crop.id]
        ? {
          id: t.crop.id,
          progress: Math.max(0, Number(t.crop.progress) || 0),
          unwatered: Math.max(0, Number(t.crop.unwatered) || 0),
          withered: !!t.crop.withered,
          regrowth: Math.max(0, Number(t.crop.regrowth) || 0)
        }
        : null,
      object: t?.object && typeof t.object === 'object'
        ? {
          kind: t.object.kind,
          hp: Number(t.object.hp) || 1,
          v: Number(t.object.v) || 0,
          ...(t.object.kind === 'sprinkler' ? { tier: Sprinklers.normalizeTier(data, t.object.tier) } : {})
        }
        : null
    }));
  }
  return out;
}
