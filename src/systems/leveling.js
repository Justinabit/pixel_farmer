// Formula-based XP curve and level-up unlock tables.

import { levelCap, maxEnergy, xpLinearStart, xpLinearStep } from './progression.js';

export function xpToNext(data, level) {
  const { base, growth } = data.levels.curve;
  const anchorLevel = xpLinearStart(data);
  const anchor = Math.round(base * Math.pow(growth, anchorLevel - 1));
  if (level > anchorLevel) return anchor + xpLinearStep(data) * (level - anchorLevel);
  return Math.round(base * Math.pow(growth, level - 1));
}

export function xpFor(data, action) {
  return data.levels.xp[action] || 0;
}

/** Everything that becomes available at exactly `level` for a rebirth tier. */
export function unlocksAt(data, level, tier) {
  const crops = data.crops
    .filter((c) => c.requiredLevel === level && c.requiredRebirth <= tier)
    .map((c) => ({ type: 'Crop', name: c.name }));
  const plots = data.plots
    .filter((p) => p.requiredLevel === level && !p.startOwned)
    .map((p) => ({ type: 'Land', name: p.name }));
  const upgrades = [];
  for (const [tool, list] of Object.entries(data.items.toolUpgrades)) {
    for (const up of list) {
      if (up.requiredLevel === level) upgrades.push({ type: 'Upgrade', name: up.name });
    }
  }
  const shovel = data.items.shovel;
  if (shovel?.requiredLevel === level) upgrades.push({ type: 'Tool', name: shovel.name });
  const bin = data.items.compostUpgrade;
  if (bin.requiredLevel === level) upgrades.push({ type: 'Upgrade', name: bin.name });
  for (const tierId of data.items.sprinklerOrder || Object.keys(data.items.sprinklers || {})) {
    const sp = data.items.sprinklers?.[tierId];
    if (sp && sp.requiredLevel === level) upgrades.push({ type: 'Sprinkler', name: sp.name });
  }
  return [...crops, ...plots, ...upgrades];
}

export function unlocksForLevels(data, levels, tier) {
  const seen = new Set();
  const out = [];
  for (const lvl of levels) {
    for (const u of unlocksAt(data, lvl, tier)) {
      const key = `${u.type}:${u.name}`;
      if (!seen.has(key)) { seen.add(key); out.push({ ...u, level: lvl }); }
    }
  }
  return out;
}

/** Mutates xp/level; returns the levels gained (empty array if none). */
export function applyXp(data, state, amount) {
  const cap = levelCap(data, state);
  state.xp += Math.max(0, amount);
  const gained = [];
  while (state.level < cap && state.xp >= xpToNext(data, state.level)) {
    const oldMaxEnergy = maxEnergy(data, state);
    state.xp -= xpToNext(data, state.level);
    state.level += 1;
    const newMaxEnergy = maxEnergy(data, state);
    const energyIncrease = Math.max(0, newMaxEnergy - oldMaxEnergy);
    if (data.config.stamina.enabled && energyIncrease > 0) {
      state.stamina = Math.min(newMaxEnergy, (Number(state.stamina) || 0) + energyIncrease);
    }
    gained.push(state.level);
  }
  if (state.level >= cap) state.xp = Math.min(state.xp, xpToNext(data, cap));
  return gained;
}
