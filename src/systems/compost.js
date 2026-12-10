// Compost bin: harvested crops become fertilizer after a day-based delay.
// High-value crops yield the Quality tier, cheap crops the Basic tier.

import { uid } from '../util.js';
import { absoluteDay } from './time.js';

export function addJob(state, data, cropId, qty) {
  const cfg = data.config.compost;
  if (state.compost.length >= cfg.maxJobs) return { ok: false, reason: 'The compost bin is full.' };
  const crop = data.cropsById[cropId];
  if (!crop) return { ok: false, reason: 'Unknown crop.' };
  if ((state.inventory.crops[cropId] || 0) < qty) return { ok: false, reason: 'Not enough crops.' };
  state.inventory.crops[cropId] -= qty;
  if (state.inventory.crops[cropId] <= 0) delete state.inventory.crops[cropId];
  state.compost.push({
    id: uid(), cropId, qty,
    readyDay: absoluteDay(state, data) + cfg.delayDays
  });
  return { ok: true, days: cfg.delayDays };
}

export function daysLeft(state, data, job) {
  return Math.max(0, job.readyDay - absoluteDay(state, data));
}

export function readyJobs(state, data) {
  return state.compost.filter((j) => daysLeft(state, data, j) === 0);
}

export function outputTier(data, crop) {
  return crop.baseSellPrice >= data.config.compost.qualityThreshold ? 'quality' : 'basic';
}

/** Collect all ready jobs into fertilizer items. Returns produced amounts. */
export function collect(state, data) {
  const ready = readyJobs(state, data);
  if (!ready.length) return { collected: 0, produced: [] };
  const boost = state.compostUpgraded ? data.items.compostUpgrade.yieldMultiplier : 1;
  const totals = { basic: 0, quality: 0 };
  for (const job of ready) {
    const crop = data.cropsById[job.cropId];
    if (!crop) continue;
    const tier = outputTier(data, crop);
    totals[tier] += Math.max(1, Math.round(crop.compostYield * job.qty * boost));
  }
  state.compost = state.compost.filter((j) => !ready.includes(j));
  for (const tier of ['basic', 'quality']) {
    if (totals[tier] > 0) {
      state.inventory.fertilizer[tier] = (state.inventory.fertilizer[tier] || 0) + totals[tier];
    }
  }
  return {
    collected: ready.length,
    produced: Object.entries(totals).filter(([, n]) => n > 0).map(([tier, amount]) => ({ tier, amount }))
  };
}
