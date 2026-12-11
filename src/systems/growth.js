// Crop growth: only watered crops progress, fertilizer shortens the schedule,
// out-of-season crops pause, and withering is an optional config flag.

import { seasonName } from './time.js';

export function fertilizerReduction(data, tier) {
  if (!tier) return 0;
  return data.items.fertilizers[tier]?.growthReduction || 0;
}

/**
 * Watered days needed to ripen. `regrowing` is the post-harvest cycle of a
 * regrowing crop: it uses `crop.regrow` and ignores fertilizer, which only
 * shortens the first growth.
 */
export function neededDays(data, crop, tier, regrowing = false) {
  if (regrowing) {
    const base = Number(crop?.regrow) || crop?.daysToMature || 1;
    return Math.max(1, Math.ceil(base));
  }
  return Math.max(1, Math.ceil(crop.daysToMature * (1 - fertilizerReduction(data, tier))));
}

/** True when the tile's plant is past its first harvest and growing again. */
export function isRegrowing(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  return !!crop?.regrow && (tile.crop?.regrowth || 0) > 0;
}

export function progressOf(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop) return 0;
  return Math.min(1, tile.crop.progress / neededDays(data, crop, tile.fert, isRegrowing(data, tile)));
}

export function stageOf(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop) return 0;
  return Math.min(crop.stages - 1, Math.floor(progressOf(data, tile) * (crop.stages - 1)));
}

export function isMature(data, tile) {
  const crop = data.cropsById[tile.crop?.id];
  if (!crop || !tile.crop) return false;
  return tile.crop.progress >= neededDays(data, crop, tile.fert, isRegrowing(data, tile));
}

export function inSeason(state, data, crop) {
  return crop.seasons.includes(seasonName(state, data));
}

/** Day-of-season a crop planted and watered today would be harvestable. */
export function finishDay(state, data, crop, tier) {
  return state.time.day + neededDays(data, crop, tier);
}

/**
 * Readiness of a crop planted right now: whether it is in season, which
 * day-of-season it would ripen, and whether that lands before the season ends.
 */
export function seasonStatus(state, data, crop, tier) {
  const season = seasonName(state, data);
  const inSeasonNow = crop.seasons.includes(season);
  const ready = inSeasonNow ? finishDay(state, data, crop, tier) : null;
  return {
    season,
    inSeason: inSeasonNow,
    ready,
    fits: inSeasonNow && ready <= data.config.time.daysPerSeason
  };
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
