// Player-controlled hotbar layout helpers. Pure and DOM-free so saves, tests
// and the browser UI share one canonical item-ID representation.
//
// Supported hotbar slot IDs (or null for an empty slot):
//   - Base tools from data.config.hotbar: 'axe', 'pickaxe', 'hoe',
//     'wateringCan', 'scythe', 'seed', 'fertilizer'
//   - 'shovel', once bought (it is never part of the default layout)
//   - Specific seed packet: 'seed:<cropId>'
//   - Specific fertilizer tier: 'fertilizer:<tier>'
//   - Sprinkler: 'sprinkler'
//   - Energy drink: 'energyDrink'

import * as Economy from './economy.js';

const ALIASES = Object.freeze({
  'watering-can': 'wateringCan',
  'energy-drink': 'energyDrink',
  'sprinkler': 'sprinkler:basic',
  'rod': 'rod:bamboo'
});

export function hotbarSize(data) {
  const n = Number(data?.config?.hotbarSize);
  return Number.isInteger(n) && n > 0 ? n : 9;
}

export function normalizeHotbarItem(data, rawId) {
  if (typeof rawId !== 'string' || !rawId.trim()) return null;
  const id = ALIASES[rawId.trim()] || rawId.trim();
  const baseTools = data.config.hotbar || [];
  if (baseTools.includes(id)) return id;
  if (id === 'shovel' && data.items?.shovel) return id;
  if (id === 'energyDrink' && data.items?.energyDrink) return id;
  if (id.startsWith('sprinkler:')) {
    const tier = id.slice(10);
    return data.items?.sprinklers?.[tier] ? id : null;
  }
  if (id.startsWith('seed:')) {
    const cropId = id.slice(5);
    return data.cropsById?.[cropId] ? id : null;
  }
  if (id.startsWith('fertilizer:')) {
    const tier = id.slice(11);
    return data.items?.fertilizers?.[tier] ? id : null;
  }
  if (id.startsWith('rod:')) {
    const tier = id.slice(4);
    return data.fishing?.rods?.some((r) => r.id === tier) ? id : null;
  }
  return null;
}

export function isValidHotbarItem(data, id) {
  return normalizeHotbarItem(data, id) !== null;
}

/** First N unlocked crops matching the pre-custom-hotbar quick-seed slots. */
export function defaultQuickSeeds(data, state) {
  const size = hotbarSize(data);
  const base = data.config.hotbar || [];
  const quickCount = Math.max(0, size - base.length);
  return (data.crops || [])
    .filter((c) => Economy.isCropUnlocked(data, state, c))
    .slice(0, quickCount);
}

/** Default 9-slot layout: the 7 base tools plus the first 2 unlocked seeds. */
export function defaultHotbar(data, state) {
  const size = hotbarSize(data);
  const out = (data.config.hotbar || []).slice(0, size);
  const quick = defaultQuickSeeds(data, state);
  for (let i = 0; out.length < size; i++) {
    out.push(quick[i] ? `seed:${quick[i].id}` : null);
  }
  return out;
}

/** Sanitize a saved hotbar array; missing saves receive the default layout. */
export function sanitizeHotbar(data, state, raw) {
  if (!Array.isArray(raw)) return defaultHotbar(data, state);
  const size = hotbarSize(data);
  const out = [];
  for (let i = 0; i < size; i++) {
    const id = normalizeHotbarItem(data, raw[i]);
    out.push(id === 'shovel' && !state?.shovelOwned ? null : id);
  }
  return out;
}

export function parseHotbarItem(data, state, rawId) {
  const id = normalizeHotbarItem(data, rawId);
  if (!id || (id === 'shovel' && !state?.shovelOwned)) {
    return { itemId: null, tool: null, seedId: null, fertilizerTier: null, sprinklerTier: null };
  }
  if (id === 'seed') {
    return { itemId: id, tool: 'seed', seedId: state.selectedSeed || null, fertilizerTier: null, sprinklerTier: null };
  }
  if (id.startsWith('seed:')) {
    return { itemId: id, tool: 'seed', seedId: id.slice(5), fertilizerTier: null, sprinklerTier: null };
  }
  if (id === 'fertilizer') {
    return { itemId: id, tool: 'fertilizer', seedId: null, fertilizerTier: state.selectedFertilizer || 'basic', sprinklerTier: null };
  }
  if (id.startsWith('fertilizer:')) {
    return { itemId: id, tool: 'fertilizer', seedId: null, fertilizerTier: id.slice(11), sprinklerTier: null };
  }
  if (id.startsWith('sprinkler:')) {
    return { itemId: id, tool: 'sprinkler', seedId: null, fertilizerTier: null, sprinklerTier: id.slice(10) };
  }
  if (id.startsWith('rod:')) {
    return { itemId: id, tool: 'rod', seedId: null, fertilizerTier: null, sprinklerTier: null, rodTier: id.slice(4) };
  }
  if (id === 'energyDrink') {
    return { itemId: id, tool: 'energyDrink', seedId: null, fertilizerTier: null, sprinklerTier: null };
  }
  return { itemId: id, tool: id, seedId: state.selectedSeed || null, fertilizerTier: null, sprinklerTier: null };
}

export function itemLabel(data, state, rawId) {
  const id = normalizeHotbarItem(data, rawId);
  if (!id) return 'Empty';
  if (id === 'energyDrink') return data.items.energyDrink.name;
  if (id.startsWith('sprinkler:')) {
    const tier = id.slice(10);
    return data.items.sprinklers?.[tier]?.name || data.items.sprinkler?.name || id;
  }
  if (id.startsWith('seed:')) {
    const c = data.cropsById[id.slice(5)];
    return c ? `${c.name}` : id;
  }
  if (id.startsWith('fertilizer:')) {
    const f = data.items.fertilizers[id.slice(11)];
    return f ? f.name : id;
  }
  if (id.startsWith('rod:')) {
    const rod = data.fishing?.rods?.find((r) => r.id === id.slice(4));
    return rod ? rod.name : id;
  }
  const tier = state?.upgrades?.[id] || 0;
  const up = data.items.toolUpgrades?.[id]?.[tier - 1];
  if (up?.name) return up.name;
  return data.items.toolLabels?.[id] || id;
}

const COMPACT_TOOL_LABELS = Object.freeze({
  axe: 'Axe',
  pickaxe: 'Pick',
  hoe: 'Hoe',
  wateringCan: 'Can',
  scythe: 'Scy.',
  shovel: 'Shovel',
  seed: 'Seeds',
  fertilizer: 'Fert.',
  energyDrink: 'Drink'
});

const COMPACT_CROP_LABELS = Object.freeze({
  turnip: 'Turnip',
  potato: 'Potato',
  carrot: 'Carrot',
  radish: 'Radish',
  strawberry: 'Berry',
  tomato: 'Tomato',
  cauliflower: 'Cauli.',
  watermelon: 'Melon',
  blueberry: 'Blue.',
  corn: 'Corn',
  pumpkin: 'Pump.',
  cranberry: 'Cran.',
  starfruit: 'Star',
  pineapple: 'Pine.',
  sunflower: 'Sun.',
  ancientFruit: 'Anc.',
  ancient_fruit: 'Anc.'
});

const COMPACT_SPRINKLER_LABELS = Object.freeze({
  basic: 'Basic',
  improved: 'Impr.',
  advanced: 'Adv.'
});

function abbreviateCompact(text) {
  const clean = String(text || '').trim();
  if (clean.length <= 6) return clean;
  return `${clean.slice(0, 5).trimEnd()}.`;
}

export function describeHotbarSlot(data, state, rawId, index) {
  const parsed = parseHotbarItem(data, state, rawId);
  const id = parsed.itemId;
  if (!id) {
    return {
      index,
      itemId: null,
      tool: null,
      seedId: null,
      fertilizerTier: null,
      sprinklerTier: null,
      iconId: null,
      label: 'Empty',
      compactLabel: '—',
      fullLabel: `Empty slot ${index + 1}`,
      count: null,
      stackable: false,
      depleted: false,
      empty: true
    };
  }
  const labels = data.items.toolLabels || {};
  let label = labels[id] || id;
  let compactLabel = COMPACT_TOOL_LABELS[id] || abbreviateCompact(label);
  let fullLabel = label;
  let iconId = id;
  let count = null;
  let stackable = false;

  if (id === 'seed') {
    const sid = state.selectedSeed;
    const crop = sid ? data.cropsById[sid] : null;
    label = labels.seed || 'Seed Bag';
    compactLabel = COMPACT_TOOL_LABELS.seed;
    fullLabel = crop ? `${label} (${crop.name})` : label;
    iconId = crop ? `seed:${sid}` : 'seed';
    count = sid ? Math.max(0, Number(state.inventory?.seeds?.[sid]) || 0) : 0;
    stackable = true;
  } else if (id.startsWith('seed:')) {
    const sid = parsed.seedId;
    const crop = data.cropsById[sid];
    label = crop ? crop.name : sid;
    compactLabel = COMPACT_CROP_LABELS[sid] || abbreviateCompact(label);
    fullLabel = crop ? `${crop.name} seeds` : sid;
    iconId = `seed:${sid}`;
    count = Math.max(0, Number(state.inventory?.seeds?.[sid]) || 0);
    stackable = true;
  } else if (id === 'fertilizer') {
    const tier = state.selectedFertilizer || 'basic';
    const fert = data.items.fertilizers[tier];
    label = labels.fertilizer || 'Fertilizer';
    compactLabel = COMPACT_TOOL_LABELS.fertilizer;
    fullLabel = fert ? `${label} (${fert.name})` : label;
    iconId = fert ? `fertilizer:${tier}` : 'fertilizer';
    count = Math.max(0, Number(state.inventory?.fertilizer?.[tier]) || 0);
    stackable = true;
  } else if (id.startsWith('fertilizer:')) {
    const tier = parsed.fertilizerTier;
    const fert = data.items.fertilizers[tier];
    label = fert ? fert.name : tier;
    compactLabel = tier === 'quality' ? 'Q.Fert' : 'Fert.';
    fullLabel = label;
    iconId = `fertilizer:${tier}`;
    count = Math.max(0, Number(state.inventory?.fertilizer?.[tier]) || 0);
    stackable = true;
  } else if (id.startsWith('sprinkler:')) {
    const tier = parsed.sprinklerTier;
    const def = data.items.sprinklers?.[tier];
    label = def ? `${def.shortName} Spr.` : (data.items.sprinkler?.name || 'Sprinkler');
    compactLabel = COMPACT_SPRINKLER_LABELS[tier] || abbreviateCompact(def?.shortName || label);
    fullLabel = def ? def.name : 'Sprinkler';
    iconId = tier === 'basic' ? 'sprinkler' : `sprinkler:${tier}`;
    const inv = state.inventory?.sprinklers;
    count = typeof inv === 'number'
      ? (tier === 'basic' ? Math.max(0, Math.floor(inv)) : 0)
      : Math.max(0, Math.floor(Number(inv?.[tier]) || 0));
    stackable = true;
  } else if (id === 'energyDrink') {
    label = data.items.energyDrink.name;
    compactLabel = COMPACT_TOOL_LABELS.energyDrink;
    fullLabel = label;
    iconId = 'energyDrink';
    count = Math.max(0, Number(state.inventory?.energyDrinks) || 0);
    stackable = true;
  } else if (id.startsWith('rod:')) {
    const rod = data.fishing?.rods?.find((r) => r.id === id.slice(4));
    const owned = Array.isArray(state.fishing?.rods) && state.fishing.rods.includes(id.slice(4));
    label = rod ? rod.name : 'Rod';
    compactLabel = abbreviateCompact(rod ? rod.name.replace(/ Rod$/i, '') : 'Rod');
    fullLabel = rod ? rod.name : id;
    iconId = id;
    count = owned ? 1 : 0;
    stackable = false;
  } else {
    const tier = state.upgrades?.[id] || 0;
    const up = data.items.toolUpgrades?.[id]?.[tier - 1];
    label = labels[id] || id;
    compactLabel = COMPACT_TOOL_LABELS[id] || abbreviateCompact(label);
    fullLabel = up?.name || label;
    iconId = tier ? `upgrade:${id}:${tier}` : id;
  }

  return {
    index,
    itemId: id,
    tool: parsed.tool,
    seedId: parsed.seedId,
    fertilizerTier: parsed.fertilizerTier,
    sprinklerTier: parsed.sprinklerTier,
    iconId,
    label,
    compactLabel,
    fullLabel,
    count,
    stackable,
    depleted: (stackable && count <= 0) || (id.startsWith('rod:') && count <= 0),
    empty: false
  };
}
