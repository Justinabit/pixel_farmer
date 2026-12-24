// Prestige: reset the run, keep the journal + rebirth count + permanent bonus.

import { createNewState } from '../state.js';
import { levelCap } from './progression.js';

export function canRebirth(data, state) {
  return state.level >= levelCap(data, state);
}

export function currentMultiplier(data, state) {
  return 1 + state.rebirth.count * data.rebirth.cashMultiplierPerTier;
}

export function nextMultiplier(data, state) {
  return 1 + (state.rebirth.count + 1) * data.rebirth.cashMultiplierPerTier;
}

export function cropsAtTier(data, tier) {
  return data.crops.filter((c) => c.requiredRebirth === tier);
}

export function tierInfo(data, count) {
  return data.rebirth.tiers[Math.min(count, data.rebirth.tiers.length - 1)];
}

export const RESET_LIST = [
  'Level and XP', 'Cash and inventory', 'Seeds and fertilizer',
  'Farm expansions and tilled soil', 'Crops in the ground',
  'Shovel, tool upgrades and compost jobs', 'Day, season and daily requests'
];

export const KEEP_LIST = [
  'Rebirth count and tier', 'Crop Journal discoveries',
  'Permanent sale cash multiplier', 'Unlocked higher crop tiers'
];

/** Returns a brand-new state, or null when the level cap has not been reached. */
export function performRebirth(data, state) {
  if (!canRebirth(data, state)) return null;
  const fresh = createNewState(data, { username: state.username, slot: state.slot });
  fresh.rebirth.count = state.rebirth.count + 1;
  fresh.journal = JSON.parse(JSON.stringify(state.journal));
  fresh.createdAt = state.createdAt;
  fresh.stats.totalRebirths = (state.stats.totalRebirths || 0) + 1;
  fresh.updatedAt = Date.now();
  return fresh;
}
