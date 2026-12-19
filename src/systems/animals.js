// =============================================================================
// Phase 18 — animals (client-only): coop & barn, potato feed, daily goods.
//
// Buy at Market → feed at the pens (potatoes only, approved) → sleep turns
// each fed animal's day into a product in `inventory.goods` → sell at Market.
// Fed = "paid for the coming day" (same model as the helper wage): unfed
// animals simply produce nothing — no death, no penalty beyond the miss.
// All numbers live in data/animals.json.
// =============================================================================

export function def(data, id) {
  return (data.animals?.animals || []).find((a) => a.id === id) || null;
}

export function list(data) {
  return data.animals?.animals || [];
}

export function goodDef(data, goodId) {
  return list(data).find((a) => a.product?.id === goodId) || null;
}

/** Correct counted plural: plural('Potato', 2) -> '2 Potatoes'. */
export function plural(name, n) {
  const qty = Math.max(0, Math.floor(n));
  if (qty === 1) return `1 ${name}`;
  const word = name === 'Potato' ? 'Potatoes' : name === 'Tomato' ? 'Tomatoes' : `${name}s`;
  return `${qty} ${word}`;
}

export function feedCropId(data) {
  return data.animals?.feedCrop || 'potato';
}

export function goodsCap(data) {
  return Math.max(1, Math.floor(data.animals?.goodsCap ?? 99));
}

/** Fresh per-animal counters for a new (or missing) save. */
export function emptyAnimals(data) {
  const out = {};
  for (const a of list(data)) out[a.id] = { count: 0, fed: 0 };
  return out;
}

export function sanitizeAnimals(data, raw) {
  const out = emptyAnimals(data);
  if (!raw || typeof raw !== 'object') return out;
  for (const a of list(data)) {
    const e = raw[a.id];
    if (!e || typeof e !== 'object') continue;
    const count = Math.max(0, Math.min(a.maxOwned, Math.floor(Number(e.count) || 0)));
    const fed = Math.max(0, Math.min(count, Math.floor(Number(e.fed) || 0)));
    out[a.id] = { count, fed };
  }
  return out;
}

/** Product stacks: known goods only, bounded 0..goodsCap. */
export function sanitizeGoods(data, raw) {
  const out = {};
  const cap = goodsCap(data);
  for (const a of list(data)) out[a.product.id] = 0;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const a of list(data)) {
      out[a.product.id] = Math.max(0, Math.min(cap, Math.floor(Number(raw[a.product.id]) || 0)));
    }
  }
  return out;
}

export function countOf(state, id) {
  return Number(state.animals?.[id]?.count) || 0;
}

export function fedOf(state, id) {
  return Number(state.animals?.[id]?.fed) || 0;
}

export function unfed(data, state, id) {
  return Math.max(0, countOf(state, id) - fedOf(state, id));
}

/**
 * Level + cap gate (cash is checked by the game so the toast can format it).
 * @returns {{ok: boolean, reason?: string}}
 */
export function buyGate(data, state, id) {
  const a = def(data, id);
  if (!a) return { ok: false, reason: 'Unknown animal.' };
  if (state.level < a.requiredLevel) {
    return { ok: false, reason: `${a.name} needs Level ${a.requiredLevel}.` };
  }
  if (countOf(state, id) >= a.maxOwned) {
    return { ok: false, reason: `Your ${a.home === 'coop' ? 'coop' : 'barn'} holds at most ${a.maxOwned} ${a.name.toLowerCase()}${a.maxOwned === 1 ? '' : 's'}.` };
  }
  return { ok: true };
}

/**
 * Feed unfed animals of one type with the feed crop (potatoes), partial floor:
 * as many as the pantry holds, capped at the unfed count. Mutates state.
 * @returns {{ok: boolean, fed: number, needed: number, used: number, had: number, reason?: string}}
 */
export function feed(data, state, id) {
  const a = def(data, id);
  if (!a) return { ok: false, fed: 0, needed: 0, used: 0, had: 0, reason: 'Unknown animal.' };
  const need = unfed(data, state, id);
  const cropId = feedCropId(data);
  const cropName = data.cropsById?.[cropId]?.name || cropId;
  if (countOf(state, id) === 0) {
    return { ok: false, fed: 0, needed: 0, used: 0, had: 0, reason: `Buy a ${a.name.toLowerCase()} first.` };
  }
  if (need === 0) {
    return { ok: false, fed: 0, needed: 0, used: 0, had: 0, reason: `Every ${a.name.toLowerCase()} is fed for today.` };
  }
  const had = Math.max(0, Math.floor(Number(state.inventory?.crops?.[cropId]) || 0));
  const maxFeed = Math.min(need, Math.floor(had / a.feedQty));
  if (maxFeed <= 0) {
    return {
      ok: false, fed: 0, needed: need * a.feedQty, used: 0, had,
      reason: `Need ${plural(cropName, need * a.feedQty)} to feed ${need} ${a.name.toLowerCase()}${need === 1 ? '' : 's'} (you have ${had}).`
    };
  }
  const used = maxFeed * a.feedQty;
  state.inventory.crops[cropId] = had - used;
  if (state.inventory.crops[cropId] <= 0) delete state.inventory.crops[cropId];
  state.animals[id].fed += maxFeed;
  return { ok: true, fed: maxFeed, needed: need * a.feedQty, used, had };
}

/**
 * Morning production: every fed animal yields one product (capped), then all
 * fed counters reset for the new day. Mutates state.
 * @returns {{collected: Array<{id: string, name: string, qty: number}>, unfed: Array<string>}}
 */
export function produce(data, state) {
  const collected = [];
  const unfedList = [];
  const cap = goodsCap(data);
  if (!state.inventory.goods || typeof state.inventory.goods !== 'object') state.inventory.goods = {};
  for (const a of list(data)) {
    const entry = state.animals?.[a.id];
    if (!entry) continue;
    const fed = Math.max(0, Math.floor(entry.fed) || 0);
    const count = Math.max(0, Math.floor(entry.count) || 0);
    entry.fed = 0;
    if (count > fed) unfedList.push(a.id);
    if (fed > 0) {
      const have = Math.max(0, Math.floor(Number(state.inventory.goods[a.product.id]) || 0));
      const room = Math.max(0, cap - have);
      const qty = Math.min(fed, room);
      if (qty > 0) {
        state.inventory.goods[a.product.id] = have + qty;
        collected.push({ id: a.product.id, name: a.product.name, qty });
      }
    }
  }
  return { collected, unfed: unfedList };
}

/** Fixed product price x rebirth multiplier (no daily fluctuation). */
export function goodUnitValue(data, state, goodId, multiplier) {
  const a = goodDef(data, goodId);
  if (!a) return 0;
  return Math.max(1, Math.round(a.product.sell * (multiplier ?? 1)));
}

/**
 * Sell goods from inventory. Mutates state; returns gold earned (0 on failure).
 */
export function sellGoods(data, state, goodId, qty, multiplier) {
  const a = goodDef(data, goodId);
  if (!a) return 0;
  const have = Math.max(0, Math.floor(Number(state.inventory?.goods?.[goodId]) || 0));
  let take = Math.min(have, Math.max(1, Math.floor(qty)));
  if (!Number.isFinite(take)) take = have;
  if (take < 1 || have < 1) return 0;
  const unit = goodUnitValue(data, state, goodId, multiplier);
  state.inventory.goods[goodId] = have - take;
  if (state.inventory.goods[goodId] <= 0) delete state.inventory.goods[goodId];
  return unit * take;
}

/** View model for the pens panel. */
export function penView(data, state) {
  const cropId = feedCropId(data);
  const crop = data.cropsById?.[cropId];
  return {
    feedCrop: cropId,
    feedCropName: crop?.name || cropId,
    feedHave: Math.max(0, Math.floor(Number(state.inventory?.crops?.[cropId]) || 0)),
    goods: { ...(state.inventory.goods || {}) },
    types: list(data).map((a) => {
      const count = countOf(state, a.id);
      const fed = Math.min(count, fedOf(state, a.id));
      return {
        id: a.id, name: a.name, home: a.home, count, fed,
        unfed: count - fed,
        feedQty: a.feedQty,
        product: a.product,
        maxOwned: a.maxOwned,
        requiredLevel: a.requiredLevel,
        locked: state.level < a.requiredLevel,
        blurb: a.blurb
      };
    })
  };
}
