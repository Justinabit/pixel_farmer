// Clock, day/night phases and seasons. Pure functions over `state` + `data`.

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

/** Day/night tint used by the renderer. */
export function dayPhase(state) {
  const h = hour(state);
  if (h < 6) return { name: 'Night', alpha: 0.48, tint: '--color-sky-night' };
  if (h < 8) return { name: 'Dawn', alpha: 0.14, tint: '--color-sky-dusk' };
  if (h < 17) return { name: 'Day', alpha: 0, tint: '--color-sky-day' };
  if (h < 20) return { name: 'Dusk', alpha: 0.2, tint: '--color-sky-dusk' };
  return { name: 'Night', alpha: 0.48, tint: '--color-sky-night' };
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
  state.stamina = data.config.stamina.max;
  state.stats.totalDays = (state.stats.totalDays || 0) + 1;
  return {
    day: state.time.day,
    season: seasonName(state, data),
    seasonChanged: before !== state.time.season,
    absoluteDay: absoluteDay(state, data)
  };
}
