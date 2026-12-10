// Seeded daily weather: sun / rain (and snow in winter). Pure functions.
// Weather is deterministic per (worldSeed, absoluteDay) so saves stay stable.

import { seededRandom } from '../util.js';
import { seasonName } from './time.js';

export const TYPES = ['sun', 'rain', 'snow'];

export function weatherFor(state, data, absoluteDay) {
  const cfg = data.config.weather || {};
  const season = seasonName(state, data);
  const roll = seededRandom(`pf|weather|${state.worldSeed ?? 0}|${absoluteDay}`);
  if (season === 'Winter') {
    return roll < (cfg.chanceSnow ?? 0.35) ? 'snow' : 'sun';
  }
  return roll < (cfg.chanceRain ?? 0.28) ? 'rain' : 'sun';
}

export function label(type) {
  return type === 'rain' ? 'Rain' : type === 'snow' ? 'Snow' : 'Sunny';
}

/** Snow and rain both water the fields overnight, like in Stardew Valley. */
export function watersFields(type) {
  return type === 'rain' || type === 'snow';
}
