import { ITEM_COLS, ITEM_SIZE, itemCatalog } from './items.js';
import { loadFarmerSheet } from './sheets.js';

function expectedAtlas(data) {
  const entries = itemCatalog(data);
  return {
    entries,
    width: ITEM_COLS * ITEM_SIZE,
    height: Math.ceil(entries.length / ITEM_COLS) * ITEM_SIZE,
    frameWidth: ITEM_SIZE,
    frameHeight: ITEM_SIZE
  };
}

/**
 * Validate each catalog entry independently. A bad rectangle only falls back
 * for that item; every correctly mapped entry remains available on the atlas.
 */
export function validateItemEntries(data, map) {
  const expected = expectedAtlas(data);
  const validIds = new Set();
  const brokenIds = [];
  const geometryValid = map?.width === expected.width
    && map?.height === expected.height
    && map?.frameWidth === expected.frameWidth
    && map?.frameHeight === expected.frameHeight
    && map?.items && typeof map.items === 'object' && !Array.isArray(map.items);

  if (!geometryValid) {
    return {
      geometryValid: false,
      validIds,
      brokenIds: expected.entries.map((entry) => entry.id),
      expected: {
        width: expected.width,
        height: expected.height,
        frameWidth: expected.frameWidth,
        frameHeight: expected.frameHeight
      }
    };
  }

  for (const entry of expected.entries) {
    const rect = map.items[entry.id];
    const valid = rect
      && Number.isInteger(rect.x) && Number.isInteger(rect.y)
      && Number.isInteger(rect.w) && Number.isInteger(rect.h)
      && rect.x === entry.x && rect.y === entry.y
      && rect.w === ITEM_SIZE && rect.h === ITEM_SIZE
      && rect.x >= 0 && rect.y >= 0
      && rect.x + rect.w <= map.width
      && rect.y + rect.h <= map.height;
    if (valid) validIds.add(entry.id);
    else brokenIds.push(entry.id);
  }

  return { geometryValid: true, validIds, brokenIds, expected };
}

/** Backwards-compatible all-correct predicate, useful to generators/tests. */
export function validateItemMapping(data, map) {
  return validateItemEntries(data, map).brokenIds.length === 0;
}

function warnBrokenItems(warn, reason, brokenIds) {
  if (!brokenIds.length) return '';
  const warning = `[PixelFarmer] Item atlas ${reason}; broken item IDs (${brokenIds.length}): ${brokenIds.join(', ')}. `
    + 'Valid atlas icons are retained; CSS fallbacks are used for the broken entries.';
  try { warn(warning); } catch { /* warnings must never block the game */ }
  return warning;
}

function failedAtlas(data, warn, reason, map = null) {
  const brokenIds = itemCatalog(data).map((entry) => entry.id);
  const warning = warnBrokenItems(warn, reason, brokenIds);
  return {
    ready: false,
    status: 'failed',
    image: null,
    map,
    validIds: new Set(),
    brokenIds,
    warning
  };
}

export async function loadItemAtlas(data, {
  fetcher = globalThis.fetch,
  createImage,
  warn = console.warn,
  timeoutMs = 4000
} = {}) {
  let timer;
  let map;
  try {
    const response = await Promise.race([
      fetcher('./assets/sprites/items.json').then((res) => {
        if (!res.ok) throw new Error(`mapping unavailable (${res.status})`);
        return res.json();
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('mapping timed out')), timeoutMs);
      })
    ]);
    map = response;
  } catch (error) {
    return failedAtlas(data, warn, `could not load mapping (${error.message})`);
  } finally {
    clearTimeout(timer);
  }

  const validation = validateItemEntries(data, map);
  if (!validation.geometryValid) {
    return failedAtlas(data, warn, 'has invalid atlas dimensions or metadata', map);
  }

  const sheet = await loadFarmerSheet({
    layout: {
      src: './assets/sprites/items.png',
      width: map.width,
      height: map.height,
      frameW: map.frameWidth,
      frameH: map.frameHeight,
      cols: ITEM_COLS,
      rows: map.height / ITEM_SIZE
    },
    createImage,
    // The atlas loader emits one consolidated warning that includes IDs.
    warn: () => {},
    timeoutMs
  });

  if (!sheet.ready) {
    const brokenIds = itemCatalog(data).map((entry) => entry.id);
    const warning = warnBrokenItems(
      warn,
      `could not load the sprite sheet (${sheet.warning || sheet.status})`,
      brokenIds
    );
    return { ...sheet, ready: false, map, validIds: new Set(), brokenIds, warning };
  }

  const warning = warnBrokenItems(warn, 'has invalid item rectangles', validation.brokenIds);
  return {
    ...sheet,
    ready: validation.validIds.size > 0,
    map,
    validIds: validation.validIds,
    brokenIds: validation.brokenIds,
    warning
  };
}
