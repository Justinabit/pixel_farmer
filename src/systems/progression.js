// Shared progression formulas. Tunable values live in data/config.json so
// saves from older versions can use the same safe defaults when fields are
// missing.

function progressionConfig(data) {
  return data?.config?.progression || {};
}

function staminaConfig(data) {
  return data?.config?.stamina || {};
}

function numeric(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

/** Maximum energy for a state or an explicit level. */
export function maxEnergy(data, stateOrLevel = null) {
  const cfg = staminaConfig(data);
  const progression = progressionConfig(data);
  const level = typeof stateOrLevel === 'number'
    ? stateOrLevel
    : numeric(stateOrLevel?.level, numeric(progression.levelBase, 1));
  const base = numeric(cfg.max, numeric(cfg.baseMax, 0));
  const levelBase = numeric(cfg.levelBase, numeric(progression.levelBase, 1));
  const perLevel = numeric(cfg.perLevel, numeric(cfg.levelBonus, 0));
  const milestoneBonus = (Array.isArray(progression.energyMilestones) ? progression.energyMilestones : [])
    .reduce((total, milestone) => {
      const atLevel = Number(milestone?.level);
      const bonus = Number(milestone?.bonus);
      return Number.isFinite(atLevel) && atLevel <= level && Number.isFinite(bonus)
        ? total + bonus : total;
    }, 0);
  return Math.max(0, Math.round(base + Math.max(0, level - levelBase) * perLevel + milestoneBonus));
}

/** Dynamic level cap / rebirth requirement for a state or rebirth count. */
export function levelCap(data, stateOrCount = null) {
  const cfg = progressionConfig(data);
  const legacyCap = numeric(data?.config?.levelCap, 0);
  const count = typeof stateOrCount === 'number'
    ? stateOrCount
    : numeric(stateOrCount?.rebirth?.count, 0);
  const step = numeric(cfg.rebirthLevelStep, legacyCap);
  const offset = numeric(cfg.rebirthTierOffset, step ? legacyCap / step : 0);
  return Math.max(0, Math.round(step * (count + offset)));
}

/** Absolute level where the post-level-10 linear XP rule begins. */
export function xpLinearStart(data) {
  const cfg = progressionConfig(data);
  return Math.max(1, Math.round(numeric(cfg.xpLinearStart, numeric(cfg.rebirthLevelStep, 1))));
}

/** Added XP cost per level after the linear anchor. */
export function xpLinearStep(data) {
  const cfg = progressionConfig(data);
  return Math.max(0, numeric(cfg.xpLinearStep, 0));
}
