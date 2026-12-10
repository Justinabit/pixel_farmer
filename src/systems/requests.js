// Data-driven daily NPC delivery requests (seeded by absolute day).

import { seededRandom, randInt } from '../util.js';
import { absoluteDay, seasonName } from './time.js';
import { isCropUnlocked, unitSellPrice } from './economy.js';

export function generateDaily(state, data) {
  const day = absoluteDay(state, data);
  const cfg = data.requests;
  const season = seasonName(state, data);
  const unlocked = data.crops.filter((c) => isCropUnlocked(data, state, c));
  let pool = cfg.seasonBias
    ? unlocked.filter((c) => c.seasons.includes(season))
    : unlocked;
  if (!pool.length) pool = unlocked;
  if (!pool.length) return [];

  const npcs = [...data.npcs];
  const count = Math.min(cfg.perDay, npcs.length);
  const out = [];
  for (let i = 0; i < count; i++) {
    const npcIndex = Math.floor(seededRandom(`pf|req-npc|${day}|${i}`) * npcs.length);
    const npc = npcs.splice(npcIndex, 1)[0];
    const crop = pool[Math.floor(seededRandom(`pf|req-crop|${day}|${i}`) * pool.length)];
    const qty = randInt(`pf|req-qty|${day}|${i}`, cfg.minQty, cfg.maxQty);
    out.push({
      id: `req-${day}-${i}`,
      npcId: npc.id,
      npcName: npc.name,
      cropId: crop.id,
      cropName: crop.name,
      qty,
      rewardCash: Math.round(unitSellPrice(data, state, crop.id) * qty * cfg.cashPerCrop),
      rewardXp: cfg.xp,
      completed: false,
      day
    });
  }
  return out;
}

export function requestLine(state, data, request) {
  const npc = data.npcs.find((n) => n.id === request?.npcId);
  const tpl = npc?.requestLine || 'TODO placeholder: Bring me {qty} {crop}.';
  return tpl.replace('{qty}', request?.qty ?? 0).replace('{crop}', request?.cropName ?? 'crops');
}

export function canComplete(state, request) {
  return !!request && !request.completed && (state.inventory.crops[request.cropId] || 0) >= request.qty;
}

/** Mutates state; returns the request on success. */
export function complete(state, request) {
  if (!canComplete(state, request)) return null;
  state.inventory.crops[request.cropId] -= request.qty;
  if (state.inventory.crops[request.cropId] <= 0) delete state.inventory.crops[request.cropId];
  state.cash += request.rewardCash;
  state.stats.totalEarned += request.rewardCash;
  request.completed = true;
  return request;
}
