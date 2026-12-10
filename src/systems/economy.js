// Market economy: seeded daily price fluctuation, sales multiplier, unlocks
// and scaling land costs. All multipliers/percentages come from JSON config.

import { seededRandom } from '../util.js';
import { absoluteDay } from './time.js';

/** Deterministic per-day, per-crop multiplier in [1-f, 1+f]. */
export function priceFactor(data, state, cropId) {
  const f = data.config.economy.priceFluctuation;
  const r = seededRandom(`pixelfarmer|price|${absoluteDay(state, data)}|${cropId}`);
  return 1 + (r * 2 - 1) * f;
}

export function baseSellPrice(data, state, cropId) {
  const crop = data.cropsById[cropId];
  if (!crop) return 0;
  return Math.max(1, Math.round(crop.baseSellPrice * priceFactor(data, state, cropId)));
}

export function multiplier(data, state) {
  return 1 + state.rebirth.count * data.rebirth.cashMultiplierPerTier;
}

export function unitSellPrice(data, state, cropId) {
  return Math.max(1, Math.round(baseSellPrice(data, state, cropId) * multiplier(data, state)));
}

export function trendLabel(data, state, cropId) {
  const pct = Math.round((priceFactor(data, state, cropId) - 1) * 100);
  return { pct, text: `${pct >= 0 ? '+' : ''}${pct}%`, up: pct >= 0 };
}

export function isCropUnlocked(data, state, crop) {
  return state.level >= crop.requiredLevel && state.rebirth.count >= crop.requiredRebirth;
}

export function unlockRequirement(data, crop) {
  const bits = [];
  if (crop.requiredLevel > 1) bits.push(`Level ${crop.requiredLevel}`);
  if (crop.requiredRebirth > 0) bits.push(`Rebirth ${crop.requiredRebirth}`);
  return bits.length ? bits.join(' + ') : 'Available';
}

/** Cost scales with how many *extra* plots the player already bought. */
export function expansionCost(data, state, plot) {
  const starting = data.plots.filter((p) => p.startOwned).length;
  const extraBought = Math.max(0, state.expansions.length - starting);
  return Math.round(plot.baseCost * Math.pow(data.config.expansion.costScale, extraBought));
}

export function expansionAvailable(data, state, plot) {
  return state.level >= plot.requiredLevel && !state.expansions.includes(plot.id);
}
