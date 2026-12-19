// =============================================================================
// Phase 17 — seasonal festivals (client-only).
//
// One village-square booth event on `dayOfMonth` (14) of every 28-day season.
// Bringing the entry items to the booth once per occurrence pays the rewards
// from data/festivals.json. No XP, no timers, no server: claim state lives in
// `state.festivals.claimed` (absolute day numbers, sanitized on load).
// =============================================================================

// Day math follows Time.absoluteDay exactly: 0-based index
// (season * daysPerSeason + (day - 1)), so weather, forage, quests and the
// festival claim history all share one numbering.
import { absoluteDay as timeAbsoluteDay } from './time.js';

/** Season index for a 0-based absolute day. */
export function seasonForAbsolute(data, absoluteDay) {
  const dps = data.config.time.daysPerSeason;
  const seasons = data.config.time.seasons.length;
  const idx = Math.floor(absoluteDay);
  if (!Number.isFinite(idx) || idx < 0) return 0;
  return Math.floor(idx / dps) % seasons;
}

/** 0-based absolute day on which a season-index festival falls. */
export function festivalDayFor(data, seasonIndex, year = 0) {
  const dps = data.config.time.daysPerSeason;
  const seasons = data.config.time.seasons.length;
  const dom = Math.max(1, Math.min(dps, Math.floor(data.festivals?.dayOfMonth ?? 14)));
  return (seasonIndex + seasons * year) * dps + (dom - 1);
}

/** The festival happening on a 0-based absolute day, or null. */
export function festivalForDay(data, absoluteDay) {
  const dps = data.config.time.daysPerSeason;
  const idx = Math.floor(absoluteDay);
  if (!Number.isFinite(idx) || idx < 0) return null;
  const dom = Math.max(1, Math.min(dps, Math.floor(data.festivals?.dayOfMonth ?? 14)));
  if (idx % dps !== dom - 1) return null;
  const seasonIndex = seasonForAbsolute(data, idx);
  const entry = (data.festivals?.seasons || []).find((f) => f.season === seasonIndex);
  return entry ? { ...entry, day: dom, absoluteDay: idx } : null;
}

/** Today's festival for a live state, or null. */
export function activeToday(data, state) {
  return festivalForDay(data, absoluteDayOf(state, data));
}

function absoluteDayOf(state, data) {
  return timeAbsoluteDay(state, data);
}

export { absoluteDayOf as absoluteDay };

/** How many of the festival's entry the player currently holds. */
export function countEntry(state, data, festival) {
  const e = festival?.entry;
  if (!e) return 0;
  const inv = state.inventory || {};
  if (e.slot === 'fish') {
    return Object.values(inv.fish || {}).reduce((n, q) => n + (Number(q) || 0), 0);
  }
  if (e.slot === 'forage') {
    return Object.values(inv.forage || {}).reduce((n, q) => n + (Number(q) || 0), 0);
  }
  // crops slot — entry.itemId names one crop (e.g. turnip, potato)
  return Number(inv.crops?.[e.itemId] || 0);
}

function claimedList(state) {
  return Array.isArray(state.festivals?.claimed) ? state.festivals.claimed : [];
}

export function hasClaimed(state, absoluteDay) {
  return claimedList(state).includes(Math.floor(absoluteDay));
}

/** View model for the booth panel. */
export function boothView(state, data) {
  const today = activeToday(data, state);
  if (!today) {
    const next = nextFestival(data, state);
    return { active: false, claimed: false, next };
  }
  const have = countEntry(state, data, today);
  const claimed = hasClaimed(state, today.absoluteDay);
  return {
    active: true,
    claimed,
    festival: today,
    have,
    need: today.entry.qty,
    ready: !claimed && have >= today.entry.qty
  };
}

/** Next upcoming festival (for the closed-booth message). */
export function nextFestival(data, state) {
  const today = absoluteDayOf(state, data);
  const dps = data.config.time.daysPerSeason;
  const seasons = data.config.time.seasons.length;
  for (let offset = 0; offset < dps * seasons; offset++) {
    const f = festivalForDay(data, today + offset + 1);
    if (f) return f;
  }
  return null;
}

/**
 * Claim today's reward once. Consumes nothing — the entry is a "show us what
 * you grew" check, so crops/fish/forage stay in inventory (approved rule).
 * @returns {{ok: boolean, reason?: string, cash?: number, items?: Array}}
 */
export function claim(state, data) {
  const today = activeToday(data, state);
  if (!today) return { ok: false, reason: 'The festival booth is closed today.' };
  if (hasClaimed(state, today.absoluteDay)) {
    return { ok: false, reason: 'You already claimed today\'s festival reward.' };
  }
  const have = countEntry(state, data, today);
  if (have < today.entry.qty) {
    return { ok: false, reason: `Bring ${today.entryLabel} to the booth first.` };
  }
  if (!Array.isArray(state.festivals?.claimed)) {
    state.festivals = { claimed: [] };
  }
  state.festivals.claimed.push(today.absoluteDay);
  state.festivals.claimed.sort((a, b) => a - b);
  // Bounded history: keep the most recent claims (20 years of festivals fits).
  if (state.festivals.claimed.length > 120) {
    state.festivals.claimed = state.festivals.claimed.slice(-120);
  }
  const cash = Math.max(0, Math.floor(today.rewardCash || 0));
  state.cash = (Number(state.cash) || 0) + cash;
  const granted = [];
  for (const r of today.rewardItems || []) {
    const qty = Math.max(0, Math.floor(r.qty || 0));
    if (!qty) continue;
    if (r.kind === 'seed' && r.cropId) {
      if (!state.inventory.seeds) state.inventory.seeds = {};
      state.inventory.seeds[r.cropId] = (Number(state.inventory.seeds[r.cropId]) || 0) + qty;
      granted.push(`${qty} ${r.cropId} seed${qty === 1 ? '' : 's'}`);
    } else if (r.kind === 'energyDrink') {
      state.inventory.energyDrinks = (Number(state.inventory.energyDrinks) || 0) + qty;
      granted.push(`${qty} Energy Drink${qty === 1 ? '' : 's'}`);
    }
  }
  return { ok: true, cash, items: granted, festival: today };
}
