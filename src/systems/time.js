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
 * Renderer-only day/night lighting. The game clock is intentionally not
 * wrapped at midnight: 24:00–26:00 remains the late-night portion of the
 * same in-game day. Separate dusk/night overlays let dusk fade out while the
 * deeper night tint fades in around 19:00–21:00.
 */
export function dayPhase(state) {
  const minutes = Math.max(0, Number(state.time.minutes) || 0);
  const at = (hour) => hour * 60;
  let name = 'Night';
  let duskAlpha = 0;
  let nightAlpha = 0.48;
  let lightStrength = 1;

  if (minutes >= at(6) && minutes < at(8)) {
    name = 'Dawn';
    duskAlpha = 0.14 * (1 - smoothstep((minutes - at(6)) / (2 * 60)));
    nightAlpha = 0;
    lightStrength = 0;
  } else if (minutes >= at(8) && minutes < at(17)) {
    name = 'Day';
    nightAlpha = 0;
    lightStrength = 0;
  } else if (minutes >= at(17) && minutes < at(21)) {
    name = 'Dusk';
    lightStrength = smoothstep((minutes - at(17)) / (4 * 60));
    if (minutes < at(19)) {
      duskAlpha = 0.20 * smoothstep((minutes - at(17)) / (2 * 60));
      nightAlpha = 0;
    } else {
      const progress = smoothstep((minutes - at(19)) / (2 * 60));
      duskAlpha = 0.20 * (1 - progress);
      nightAlpha = 0.48 * progress;
    }
  }

  const overlays = [];
  if (duskAlpha > 0) overlays.push({ tint: '--color-sky-dusk', alpha: duskAlpha });
  if (nightAlpha > 0) overlays.push({ tint: '--color-sky-night', alpha: nightAlpha });
  const alpha = duskAlpha + nightAlpha;
  return {
    name,
    alpha,
    tint: nightAlpha > duskAlpha ? '--color-sky-night' : '--color-sky-dusk',
    duskAlpha,
    nightAlpha,
    overlays,
    lightStrength,
    // Kept as a compatibility alias for existing renderer consumers.
    nightStrength: lightStrength
  };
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
