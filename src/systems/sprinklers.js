// Sprinklers: placed objects with upgrade tiers defined in data/items.json.
// Pure DOM-free calculations for coverage, water-blocking, ownership, morning
// watering, and upgrade costs/requirements.

export const SPRINKLER_RANGE = Object.freeze([
  [0, -1], [1, 0], [0, 1], [-1, 0]
]);

export function tierOrder(data) {
  const order = data?.items?.sprinklerOrder;
  if (Array.isArray(order) && order.length) return order;
  return Object.keys(data?.items?.sprinklers || { basic: true });
}

export function normalizeTier(data, rawTier) {
  const map = data?.items?.sprinklers;
  if (!map) return 'basic';
  if (typeof rawTier === 'string' && map[rawTier]) return rawTier;
  return tierOrder(data)[0] || 'basic';
}

export function getTierDef(data, tier = 'basic') {
  const id = normalizeTier(data, tier);
  return data?.items?.sprinklers?.[id] || null;
}

export function nextTierId(data, tier = 'basic') {
  const id = normalizeTier(data, tier);
  const order = tierOrder(data);
  const idx = order.indexOf(id);
  if (idx < 0 || idx + 1 >= order.length) return null;
  return order[idx + 1];
}

export function emptyInventory(data) {
  const out = {};
  for (const id of tierOrder(data)) out[id] = 0;
  return out;
}

export function sanitizeInventory(data, raw) {
  const out = emptyInventory(data);
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    out.basic = Math.max(0, Math.floor(raw));
    return out;
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const id of tierOrder(data)) {
      const n = Number(raw[id]);
      out[id] = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    }
  }
  return out;
}

export function countOwned(state, tier = 'basic') {
  const inv = state?.inventory?.sprinklers;
  if (typeof inv === 'number') return tier === 'basic' ? Math.max(0, Math.floor(inv)) : 0;
  if (!inv || typeof inv !== 'object') return 0;
  return Math.max(0, Math.floor(Number(inv[tier]) || 0));
}

export function totalOwned(data, state) {
  return tierOrder(data).reduce((sum, id) => sum + countOwned(state, id), 0);
}

/** Offsets covered by a sprinkler tier, read directly from data/items.json. */
export function rangeOffsets(data, tier = 'basic') {
  const def = getTierDef(data, tier);
  if (def && Array.isArray(def.offsets)) return def.offsets;
  return SPRINKLER_RANGE;
}

/**
 * Supercover grid traversal along the segment from (x+0.5, y+0.5) to
 * (nx+0.5, ny+0.5). Returns true if any intermediate tile strictly between
 * origin and target is water ('W'). Sprinklers never water through water.
 */
export function isBlockedByWater(state, data, x, y, nx, ny) {
  const dx = nx - x;
  const dy = ny - y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 4;
  if (steps <= 4) return false;
  const cols = state.cols ?? data.config.world.cols;
  const rows = state.rows ?? data.config.world.rows;
  const terrain = state.terrain;
  if (typeof terrain !== 'string') return false;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const gx = Math.floor(x + 0.5 + dx * t);
    const gy = Math.floor(y + 0.5 + dy * t);
    if ((gx === x && gy === y) || (gx === nx && gy === ny)) continue;
    if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) return true;
    if (terrain[gy * cols + gx] === 'W') return true;
  }
  return false;
}

/**
 * Tiles covered by a sprinkler of `tier` at (x, y).
 * When `raw` is false (default), enforces map bounds, not water, no watering
 * through water, and inside an owned field. When `raw` is true (used to draw
 * the footprint outline on an invalid placement tile), checks map bounds only.
 */
export function coverageTiles(state, data, x, y, tier = 'basic', { raw = false } = {}) {
  const cols = state?.cols ?? data.config.world.cols;
  const rows = state?.rows ?? data.config.world.rows;
  const out = [];
  for (const [dx, dy] of rangeOffsets(data, tier)) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
    if (!raw && state) {
      if (state.terrain?.[ny * cols + nx] === 'W') continue;
      if (isBlockedByWater(state, data, x, y, nx, ny)) continue;
      const plot = data.plotAt?.(nx, ny);
      if (!plot || !state.expansions?.includes(plot.id)) continue;
    }
    out.push({ x: nx, y: ny });
  }
  return out;
}

export function missingMaterials(state, data, materials = {}) {
  const missing = [];
  for (const [id, need] of Object.entries(materials || {})) {
    const qty = Math.max(0, Math.floor(Number(need) || 0));
    if (qty <= 0) continue;
    const have = Math.max(0, Math.floor(Number(state.resources?.[id]) || 0));
    if (have < qty) {
      const name = data.items?.resources?.[id]?.name || id;
      missing.push({ id, name, have, need: qty });
    }
  }
  return missing;
}

export function formatMaterials(data, materials = {}) {
  const parts = [];
  for (const [id, need] of Object.entries(materials || {})) {
    const qty = Math.max(0, Math.floor(Number(need) || 0));
    if (qty <= 0) continue;
    const name = data.items?.resources?.[id]?.name || id;
    parts.push(`${qty} ${name}`);
  }
  return parts;
}

export function formatCost(data, gold, materials = {}) {
  const parts = [];
  if (gold > 0) parts.push(`${gold}g`);
  parts.push(...formatMaterials(data, materials));
  return parts.join(' + ');
}

export function deductMaterials(state, materials = {}) {
  for (const [id, need] of Object.entries(materials || {})) {
    const qty = Math.max(0, Math.floor(Number(need) || 0));
    if (qty <= 0) continue;
    state.resources[id] = Math.max(0, (state.resources[id] || 0) - qty);
  }
}

/**
 * Water every eligible tilled tile covered by all placed sprinklers.
 * Overlapping sprinklers never water or count the same tile twice.
 * Returns { watered, sources } so callers can trigger morning spray FX.
 */
export function waterDetailed(state, data) {
  const cols = state.cols ?? data.config.world.cols;
  const rows = state.rows ?? data.config.world.rows;
  let watered = 0;
  const sources = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const tile = state.tiles[y * cols + x];
      if (!tile?.object || tile.object.kind !== 'sprinkler') continue;
      const tier = normalizeTier(data, tile.object.tier);
      const hitTiles = [];
      for (const { x: nx, y: ny } of coverageTiles(state, data, x, y, tier)) {
        const neighbour = state.tiles[ny * cols + nx];
        if (neighbour?.tilled && !neighbour.watered) {
          neighbour.watered = true;
          watered++;
          hitTiles.push({ x: nx, y: ny });
        }
      }
      sources.push({ x, y, tier, tiles: hitTiles });
    }
  }
  return { watered, sources };
}

/** Backward-compatible wrapper returning the number of newly watered tiles. */
export function water(state, data) {
  return waterDetailed(state, data).watered;
}
