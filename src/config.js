// Loads every JSON data file and builds one immutable-ish `data` object.
// `loadData()` is browser-only (fetch); `buildData()` is pure and used by the
// Node end-to-end test so balance data is identical in both environments.

import { deepClone } from './util.js';

const FILES = {
  config: '../data/config.json',
  crops: '../data/crops.json',
  items: '../data/items.json',
  levels: '../data/levels.json',
  rebirth: '../data/rebirth.json',
  npcs: '../data/npcs.json',
  fishing: '../data/fishing.json',
  helper: '../data/helper.json',
  animals: '../data/animals.json',
  festivals: '../data/festivals.json',
  whatsnew: '../data/whatsnew.json',
  cutscenes: '../data/cutscenes.json'
};

export async function loadData() {
  const raw = {};
  await Promise.all(Object.entries(FILES).map(async ([key, rel]) => {
    const url = new URL(rel, import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load ${rel} (${res.status}). Serve the folder over http:// (see README).`);
    raw[key] = await res.json();
  }));
  return buildData(raw);
}

export function buildData(raw) {
  const config = deepClone(raw.config);
  const crops = deepClone(raw.crops.crops);
  const cropsById = Object.fromEntries(crops.map((c) => [c.id, c]));

  const data = {
    config,
    crops,
    cropsById,
    items: deepClone(raw.items),
    levels: deepClone(raw.levels),
    rebirth: deepClone(raw.rebirth),
    npcs: deepClone(raw.npcs.npcs),
    requests: deepClone(raw.npcs.requests),
    // Phase 15 fishing tables (data/fishing.json). Tests and older tooling may
    // build without the file; an empty-but-shaped default keeps every helper safe.
    fishing: deepClone(raw.fishing || {
      staminaKey: 'fish', spotSplitTiles: 40, reactionWindow: 1.5, sweeps: 3,
      reactionSuccess: 0.9, zone: { base: 0.38, perSkill: 0.012, min: 0.35, max: 0.75 },
      bite: { base: { common: [2.5, 5], rare: [3.5, 6.5], legend: [5, 8] },
        baitMult: { none: 1.4, worm: 0.85, cricket: 0.9, lure: 0.45 },
        perSkill: -0.02, minSeconds: 0.6 },
      marker: { passSeconds: { common: 1.15, rare: 0.95, legend: 0.8 }, perSkill: -0.015 },
      quality: { multipliers: { normal: 1, silver: 1.6, gold: 2.4 },
        silverBase: 0.04, silverPerSkill: 0.016, goldBase: 0.004, goldPerSkill: 0.005,
        cricketSilverBonus: 0.03 },
      skill: { max: 10, xpBase: 35, xpGrowth: 1.42, unlocks: { lake: 3, legend: 7 } },
      rods: [], baits: [], fish: [], journalRewards: []
    }),
    // Phase 16 helper tables (data/helper.json). Tests and older tooling may
    // build without the file; an empty-but-shaped default keeps every caller safe.
    helper: deepClone(raw.helper || {
      name: 'Rowan', role: 'Farmhand', wage: 2000, unlockPlot: 4,
      spawn: { x: 13.5, y: 13.5 }, walkSpeed: 1.65, workDelay: 0.5,
      scanInterval: 0.8, pickupRange: 0.7, groundCap: 150,
      clearKinds: ['weed', 'branch'],
      tasks: { harvest: true, water: true, clear: true }
    }),
    // Phase 18 animal tables (data/animals.json). Optional for older tooling:
    // an empty-but-shaped default keeps every helper safe.
    animals: deepClone(raw.animals || { feedCrop: 'potato', goodsCap: 99, animals: [] }),
    // Phase 17 festival tables (data/festivals.json). Optional for older
    // tooling: an empty-but-shaped default keeps every helper safe.
    festivals: deepClone(raw.festivals || { dayOfMonth: 14, seasons: [] }),
    // Phase 22 sleep cutscene timelines. Older tooling/tests may build without
    // the file: null means the legacy instant sleep (no cutscene).
    cutscenes: raw.cutscenes ? deepClone(raw.cutscenes) : null,

    // Curated "What's new" highlights (data/whatsnew.json -> entries array).
    whatsnew: deepClone(Array.isArray(raw.whatsnew?.entries)
      ? raw.whatsnew.entries
      : Array.isArray(raw.whatsnew) ? raw.whatsnew : []),
    plots: config.plots,
    structures: config.structures,
    stations: config.stations,
    seasons: config.time.seasons
  };

  data.plotAt = (x, y) => data.plots.find(
    (p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h
  ) || null;

  data.structureAt = (x, y) => data.structures.find(
    (s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h
  ) || null;

  data.stationAt = (x, y) => data.stations.find(
    (s) => s.tiles.some(([tx, ty]) => tx === x && ty === y)
  ) || null;

  data.npcAt = (x, y) => data.npcs.find((n) => n.x === x && n.y === y) || null;

  data.isSolid = (x, y) => {
    if (x < 0 || y < 0 || x >= config.world.cols || y >= config.world.rows) return true;
    if (x === 0 || y === 0 || x === config.world.cols - 1 || y === config.world.rows - 1) return true;
    return !!data.structureAt(x, y);
  };

  data.isPath = (x, y) => config.paths.some(
    (p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h
  );

  return data;
}
