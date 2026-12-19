// =============================================================================
// Seeded world generator: builds the WIDE outdoor map (overgrown farm, forest,
// lake, village) as a terrain grid + an object layer. DOM-free and pure so the
// Node tests can use the exact same world as the browser.
//
// Terrain chars: 'G' grass · 'D' dirt · 'S' sand · 'W' water · 'P' path
// Objects:       { kind, hp, v } — trees, stumps, branches, rocks, weeds,
//                bushes, berry bushes, flowers and herbs that the player must
//                clear (or forage) before the soil underneath can be farmed.
// =============================================================================

import { seededRandom, hashString, randInt } from './util.js';

// Terrain kinds
export const T = { GRASS: 'G', DIRT: 'D', SAND: 'S', WATER: 'W', PATH: 'P' };

// Zones decide object density and where forageables spawn.
const FOREST_ZONES = [
  { x: 1, y: 1, w: 45, h: 6 },     // north forest band
  { x: 1, y: 7, w: 3, h: 31 },     // west forest strip
  { x: 1, y: 38, w: 70, h: 4 },    // south forest band
  { x: 47, y: 31, w: 24, h: 7 },   // south-east forest
  // Phase 17 wilderness (96x64): denser east forest around the hidden lake,
  // an east-south belt under Eastwood Glade, and the deep-south treeline.
  { x: 72, y: 1, w: 24, h: 20 },
  { x: 72, y: 36, w: 24, h: 8 },
  { x: 1, y: 58, w: 94, h: 5 }
];
const VILLAGE_ZONE = { x: 45, y: 14, w: 26, h: 16 };
const LAKE = { cx: 58, cy: 7, rx: 11, ry: 6 };
const POND = { cx: 35, cy: 4, rx: 4, ry: 2.5 };
// Phase 17 hidden waters — all beyond the old 72x44 bounds so existing saves'
// generated region stays byte-identical after migration.
const WATERS = [
  { key: 'elake', cx: 84, cy: 14, rx: 7, ry: 5 },   // east wilderness lake
  { key: 'spond', cx: 30, cy: 54, rx: 5, ry: 3 },   // south pond
  { key: 'moss', cx: 60, cy: 50, rx: 4, ry: 2.5 }   // south-east mill pond
];
const PLAZA = { x: 47, y: 19, w: 17, h: 6 };

// Per-zone scatter probabilities per tile (order matters: first hit wins).
const SCATTER = {
  forest: [
    ['tree', 0.30], ['bush', 0.07], ['branch', 0.06], ['weed', 0.08],
    ['rock', 0.05], ['flower', 0.05], ['stump', 0.03], ['herb', 0.03]
  ],
  farm: [
    ['weed', 0.15], ['branch', 0.08], ['rock', 0.05], ['bush', 0.05],
    ['flower', 0.03], ['tree', 0.028], ['stump', 0.012], ['herb', 0.012]
  ],
  village: [
    ['flower', 0.05], ['weed', 0.045], ['branch', 0.012], ['herb', 0.012]
  ],
  wild: [
    ['tree', 0.13], ['weed', 0.10], ['bush', 0.06], ['branch', 0.05],
    ['flower', 0.05], ['rock', 0.04], ['stump', 0.02], ['herb', 0.03]
  ]
};

const inRect = (r, x, y) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

export function zoneAt(config, x, y) {
  if (FOREST_ZONES.some((r) => inRect(r, x, y))) return 'forest';
  if ((config.plots || []).some((p) => inRect(p, x, y))) return 'farm';
  if (inRect(VILLAGE_ZONE, x, y)) return 'village';
  return 'wild';
}

/** Deterministic per-save seed from account + slot (stable across sessions). */
export function worldSeedFor(username, slot) {
  return hashString(`pf-world|${username}|${slot}`);
}

function ellipseWobble(cx, cy, rx, ry, x, y, seedKey) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const wobble = (seededRandom(`${seedKey}|${x}|${y}`) - 0.5) * 0.42;
  return dx * dx + dy * dy < 1 + wobble;
}

/**
 * Generate the world for one save slot.
 * @returns {{ terrain: string, objects: Array<object|null> }}
 */
export function generateWorld(seed, config) {
  const { cols, rows } = config.world;
  const s = String(seed);
  const terrain = new Array(cols * rows).fill(T.GRASS);
  const at = (x, y) => y * cols + x;
  const set = (x, y, ch) => { if (x >= 0 && y >= 0 && x < cols && y < rows) terrain[at(x, y)] = ch; };

  // ---- water: the big north-east lake + a small forest pond ----------------
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (ellipseWobble(LAKE.cx, LAKE.cy, LAKE.rx, LAKE.ry, x, y, `${s}|lake`)) set(x, y, T.WATER);
      else if (ellipseWobble(POND.cx, POND.cy, POND.rx, POND.ry, x, y, `${s}|pond`)) set(x, y, T.WATER);
      else {
        for (const w of WATERS) {
          if (ellipseWobble(w.cx, w.cy, w.rx, w.ry, x, y, `${s}|${w.key}`)) { set(x, y, T.WATER); break; }
        }
      }
    }
  }
  // ---- sandy shores around every water tile --------------------------------
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (terrain[at(x, y)] !== T.GRASS) continue;
      let nearWater = false;
      for (let dy = -1; dy <= 1 && !nearWater; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && terrain[at(nx, ny)] === T.WATER) { nearWater = true; break; }
        }
      }
      if (nearWater) set(x, y, T.SAND);
    }
  }
  // ---- village plaza (dirt) then paths on top ------------------------------
  for (let y = PLAZA.y; y < PLAZA.y + PLAZA.h; y++) {
    for (let x = PLAZA.x; x < PLAZA.x + PLAZA.w; x++) set(x, y, T.DIRT);
  }
  for (const p of config.paths || []) {
    for (let y = p.y; y < p.y + p.h; y++) {
      for (let x = p.x; x < p.x + p.w; x++) set(x, y, T.PATH);
    }
  }

  // ---- object layer --------------------------------------------------------
  const objects = new Array(cols * rows).fill(null);
  const keepOut = [];
  for (const st of config.structures || []) {
    keepOut.push({ x: st.x - 1, y: st.y - 1, w: st.w + 2, h: st.h + 2 });
  }
  for (const st of config.stations || []) {
    for (const [tx, ty] of st.tiles) keepOut.push({ x: tx, y: ty, w: 1, h: 1 });
  }
  const spawn = { x: config.player.x, y: config.player.y };

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const ch = terrain[at(x, y)];
      if (ch !== T.GRASS && ch !== T.DIRT) continue;
      if (keepOut.some((r) => inRect(r, x, y))) continue;
      // Leave the immediate spawn yard clear so the player never starts stuck.
      if (Math.abs(x - Math.floor(spawn.x)) + Math.abs(y - Math.floor(spawn.y)) <= 2) continue;

      const zone = zoneAt(config, x, y);
      const roll = seededRandom(`${s}|obj|${x}|${y}`);
      let acc = 0;
      for (const [kind, p] of SCATTER[zone]) {
        acc += p;
        if (roll < acc) {
          const v = randInt(`${s}|v|${x}|${y}`, 0, 3);
          objects[at(x, y)] = { kind, hp: 1, v };
          break;
        }
      }
    }
  }

  return { terrain: terrain.join(''), objects };
}

// ---- daily forage spawns ----------------------------------------------------
const FORAGE_KINDS = ['flower', 'flower', 'herb', 'berryBush'];

/**
 * Sprinkle new wild plants around the forest / village / wild zones.
 * Mutates `state.tiles[].object` (only fills empty tiles). Deterministic given
 * (worldSeed, absoluteDay) so a saved day always respawns the same plants.
 */
export function spawnDailyForage(state, data, absoluteDay, count) {
  const { cols, rows } = data.config.world;
  const s = String(state.worldSeed ?? 0);
  const maxOnMap = data.config.forage?.maxOnMap ?? 26;
  let onMap = 0;
  for (const t of state.tiles) if (t.object && (t.object.kind === 'flower' || t.object.kind === 'herb' || t.object.kind === 'berryBush')) onMap++;
  const room = Math.min(count, Math.max(0, maxOnMap - onMap));
  if (room <= 0) return 0;

  let spawned = 0;
  for (let i = 0; i < room * 6 && spawned < room; i++) {
    const x = randInt(`${s}|fg|${absoluteDay}|${i}|x`, 1, cols - 2);
    const y = randInt(`${s}|fg|${absoluteDay}|${i}|y`, 1, rows - 2);
    const tile = state.tiles[y * cols + x];
    const ch = state.terrain ? state.terrain[y * cols + x] : T.GRASS;
    if (!tile || tile.object || tile.tilled || tile.crop) continue;
    if (ch !== T.GRASS && ch !== T.DIRT) continue;
    const zone = zoneAt(data.config, x, y);
    if (zone === 'farm') continue; // wild plants stay in the wild
    if ((data.config.stations || []).some((st) => st.tiles.some(([tx, ty]) => tx === x && ty === y))) continue;
    if ((data.config.structures || []).some((st) => inRect(st, x, y))) continue;
    const kind = FORAGE_KINDS[randInt(`${s}|fgk|${absoluteDay}|${i}`, 0, FORAGE_KINDS.length - 1)];
    tile.object = { kind, hp: 1, v: randInt(`${s}|fgv|${absoluteDay}|${i}`, 0, 3) };
    spawned++;
  }
  return spawned;
}

/** True when the tile's object blocks walking / farming. */
export function isBlockingObject(kind, data) {
  return !!kind && (data.items.blockingObjects || []).includes(kind);
}
