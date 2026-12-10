// Crop growth: only watered crops progress, fertilizer shortens the schedule,
// out-of-season crops pause, and withering is an optional config flag.

import { seasonName } from './time.js';

export function fertilizerReduction(data, tier) {
  if (!tier) return 0;
  return data.items.fertilizers[tier]?.growthReduction || 0;
}

export function neededDays(data, crop, tier) {
  return Math.max(1, Math.ceil(crop.daysToMature * (1 - fertilizerReduction(data, tier))));
}

export function progressOf(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop) return 0;
  return Math.min(1, tile.crop.progress / neededDays(data, crop, tile.fert));
}

export function stageOf(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop) return 0;
  return Math.min(crop.stages - 1, Math.floor(progressOf(data, tile) * (crop.stages - 1)));
}

export function isMature(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop || !tile.crop) return false;
  return tile.crop.progress >= neededDays(data, crop, tile.fert);
}

export function inSeason(state, data, crop) {
  return crop.seasons.includes(seasonName(state, data));
}

/** Called once at the end of every day (before nextDay). */
export function processDay(state, data) {
  const cfg = data.config.growth;
  const summary = { grown: 0, paused: 0, matured: 0, withered: 0 };
  for (const tile of state.tiles) {
    if (!tile.crop) { tile.watered = false; continue; }
    const crop = data.cropsById[tile.crop.id];
    if (!crop || tile.crop.withered) { tile.watered = false; continue; }

    const wasMature = isMature(data, tile);
    const seasonOk = !cfg.outOfSeasonPauses || inSeason(state, data, crop);

    if (tile.watered && seasonOk) {
      tile.crop.progress += 1;
      tile.crop.unwatered = 0;
      summary.grown += 1;
      if (!wasMature && isMature(data, tile)) summary.matured += 1;
    } else {
      tile.crop.unwatered = (tile.crop.unwatered || 0) + 1;
      summary.paused += 1;
      // Optional rule, behind config.growth.witherEnabled.
      if (cfg.witherEnabled && tile.crop.unwatered >= cfg.witherDays) {
        tile.crop.withered = true;
        summary.withered += 1;
      }
    }
    tile.watered = false;
  }
  return summary;
}

export function createCrop(cropId) {
  return { id: cropId, progress: 0, unwatered: 0, withered: false };
}
