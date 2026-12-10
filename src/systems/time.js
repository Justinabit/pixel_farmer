// Clock, day/night phases and seasons. Pure functions over `state` + `data`.

import { maxEnergy } from './progression.js';

export function absoluteDay(state, data) {
  return state.time.season * data.config.time.daysPerSeason + (state.time.day - 1);
}

export function seasonName(state, data) {
  return data.config.time.seasons[state.time.season % data.config.time.seasons.length].name;
}

export function seasonInfo(state, data) {
  return data.config.time.seasons[state.time.season % data.config.time.seasons.length];
}

export function hour(state) {
  return Math.floor(state.time.minutes / 60);
}

function smoothstep(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/**
 * Visual day/night tint. The clock remains the game's existing clock; only
 * the renderer-facing alpha is smoothed across two-hour dawn and three-hour
 * dusk windows so a minute tick cannot pop the scene between flat colors.
 */
export function dayPhase(state) {
  const minutes = ((state.time.minutes % 1440) + 1440) % 1440;
  let name = 'Night';
  let tint = '--color-sky-night';
  let alpha = 0.48;

  if (minutes >= 360 && minutes < 480) {
    name = 'Dawn';
    tint = '--color-sky-dusk';
    alpha = 0.48 * (1 - smoothstep((minutes - 360) / 120));
  } else if (minutes >= 480 && minutes < 1020) {
    name = 'Day';
    tint = '--color-sky-day';
    alpha = 0;
  } else if (minutes >= 1020 && minutes < 1200) {
    name = 'Dusk';
    tint = '--color-sky-dusk';
    alpha = 0.48 * smoothstep((minutes - 1020) / 180);
  }

  return { name, alpha, tint, nightStrength: alpha / 0.48 };
}

/** Advance the clock by real seconds. Returns true when the day should end. */
export function advanceClock(state, data, dtSeconds) {
  state.time.minutes += data.config.time.minutesPerSecond * dtSeconds;
  return state.time.minutes >= data.config.time.endHour * 60;
}

export function nextDay(state, data) {
  const before = state.time.season;
  state.time.day += 1;
  if (state.time.day > data.config.time.daysPerSeason) {
    state.time.day = 1;
    state.time.season = (state.time.season + 1) % data.config.time.seasons.length;
  }
  state.time.minutes = data.config.time.startHour * 60;
  state.stamina = maxEnergy(data, state);
  state.energyDrinkPurchases = 0;
  state.stats.totalDays = (state.stats.totalDays || 0) + 1;
  return {
    day: state.time.day,
    season: seasonName(state, data),
    seasonChanged: before !== state.time.season,
    absoluteDay: absoluteDay(state, data)
  };
}
