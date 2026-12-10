// Fresh save-state factory + a defensive loader for older / partial saves.

import { deepClone } from './util.js';

export function createNewState(data, meta = {}) {
  const c = data.config;
  const { cols, rows } = c.world;
  const now = Date.now();
  return {
    version: c.version,
    username: meta.username || 'guest',
    slot: meta.slot ?? 0,
    createdAt: now,
    updatedAt: now,

    cols,
    rows,
    cash: c.startingCash,                  // TODO: tuned in data/config.json
    level: 1,
    xp: 0,
    rebirth: { count: 0 },
    time: { day: 1, season: 0, minutes: c.time.startHour * 60 },
    player: { x: c.player.x, y: c.player.y, dir: c.player.dir },
    stamina: c.stamina.max,

    tiles: Array.from({ length: cols * rows }, () => ({
      tilled: false, watered: false, fert: null, crop: null
    })),

    expansions: c.plots.filter((p) => p.startOwned).map((p) => p.id),
    inventory: {
      seeds: deepClone(c.startingSeeds),
      crops: {},
      fertilizer: deepClone(c.startingFertilizer)
    },
    compost: [],
    compostUpgraded: false,
    journal: { discovered: [], harvested: [] },
    upgrades: { hoe: 0, wateringCan: 0 },
    requests: [],
    stats: { totalHarvested: 0, totalEarned: 0, totalSold: 0, totalDays: 0, totalRebirths: 0 },
    activeTool: 0,
    selectedSeed: Object.keys(c.startingSeeds)[0],
    selectedFertilizer: 'basic',
    flags: { tutorialDone: false }
  };
}

/** Merge a loaded save over a fresh state so missing fields never crash the game. */
export function sanitizeState(data, raw) {
  const base = createNewState(data, { username: raw?.username, slot: raw?.slot });
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  out.rebirth = { ...base.rebirth, ...(raw.rebirth || {}) };
  out.time = { ...base.time, ...(raw.time || {}) };
  out.player = { ...base.player, ...(raw.player || {}) };
  out.inventory = {
    seeds: { ...base.inventory.seeds, ...(raw.inventory?.seeds || {}) },
    crops: { ...(raw.inventory?.crops || {}) },
    fertilizer: { ...base.inventory.fertilizer, ...(raw.inventory?.fertilizer || {}) }
  };
  out.journal = {
    discovered: Array.isArray(raw.journal?.discovered) ? [...raw.journal.discovered] : [],
    harvested: Array.isArray(raw.journal?.harvested) ? [...raw.journal.harvested] : []
  };
  out.upgrades = { ...base.upgrades, ...(raw.upgrades || {}) };
  out.stats = { ...base.stats, ...(raw.stats || {}) };
  out.flags = { ...base.flags, ...(raw.flags || {}) };
  out.expansions = Array.isArray(raw.expansions) ? [...raw.expansions] : base.expansions;
  out.compost = Array.isArray(raw.compost) ? [...raw.compost] : [];
  out.requests = Array.isArray(raw.requests) ? [...raw.requests] : [];
  out.cols = base.cols;
  out.rows = base.rows;
  if (!Array.isArray(out.tiles) || out.tiles.length !== base.cols * base.rows) {
    out.tiles = base.tiles;
  } else {
    out.tiles = out.tiles.map((t) => ({
      tilled: !!t?.tilled, watered: !!t?.watered,
      fert: t?.fert || null, crop: t?.crop || null
    }));
  }
  return out;
}
