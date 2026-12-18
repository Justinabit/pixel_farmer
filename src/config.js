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
  whatsnew: '../data/whatsnew.json'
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
