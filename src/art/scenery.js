// Deterministic, non-blocking field and village decoration. Props are drawn
// once into a full-world offscreen canvas and never enter the object layer, so
// collision, farming, world generation and save data are untouched.

import { seededRandom } from '../util.js';
import { createCanvas } from './surface.js';

export function createSceneryLayer(data, theme, C, buildings) {
  const TILE = data.config.world.tile;
  const COLS = data.config.world.cols;
  const ROWS = data.config.world.rows;
  const WORLD_W = COLS * TILE;
  const WORLD_H = ROWS * TILE;
  const canvas = createCanvas(WORLD_W, WORLD_H);
  const ctx = canvas.getContext('2d');
  let builtSeed = null;
  let builtSeason = null;
  let propCount = 0;
  const lights = [];

  function canPlace(game, x, y) {
    if (x <= 0 || y <= 0 || x >= COLS - 1 || y >= ROWS - 1) return false;
    if (data.isSolid(x, y) || data.isPath(x, y) || data.stationAt(x, y) || data.structureAt(x, y)) return false;
    const i = y * COLS + x;
    const ch = game.s.terrain[i];
    if (ch === 'W' || ch === 'S') return false;
    const tile = game.s.tiles[i];
    if (tile?.object || tile?.tilled || tile?.crop) return false;
    const spawn = data.config.player;
    if (Math.abs(x - Math.floor(spawn.x)) + Math.abs(y - Math.floor(spawn.y)) <= 2) return false;
    return true;
  }

  function addProp(game, kind, x, y, variant, seasonName, align = {}) {
    if (!canPlace(game, x, y)) return false;
    const sprite = buildings.prop(kind, variant, seasonName);
    const dx = x * TILE + (align.ox || 0);
    const dy = y * TILE + (align.oy || 0);
    ctx.drawImage(sprite, dx, dy, sprite.width, sprite.height);
    propCount++;
    if (kind === 'lantern') {
      lights.push({ x: dx + 4, y: dy + 4, w: 4, h: 5, kind: 'lantern' });
    }
    return true;
  }

  function build(game, seasonName, seed) {
    ctx.clearRect(0, 0, WORLD_W, WORLD_H);
    lights.length = 0;
    propCount = 0;
    const key = (x, y) => `${x},${y}`;
    const fences = new Set();

    // Field fences: a low rail just outside each plot, with gate openings.
    for (const plot of data.plots) {
      const top = plot.y - 1, bottom = plot.y + plot.h;
      const left = plot.x - 1, right = plot.x + plot.w;
      for (let x = left; x <= right; x++) {
        for (const y of [top, bottom]) {
          const gate = x === plot.x + Math.floor(plot.w / 2);
          if (gate || fences.has(key(x, y))) continue;
          fences.add(key(x, y));
          if (addProp(game, 'fence', x, y, Math.floor(seededRandom(`${seed}|fence|${x}|${y}`) * 3), seasonName)) continue;
        }
      }
      // The vertical edge uses a center fence post with short side rails;
      // its sprite is intentionally distinct from horizontal rail segments.
      for (let y = top; y <= bottom; y++) {
        for (const x of [left, right]) {
          const gate = y === plot.y + Math.floor(plot.h / 2);
          if (gate || fences.has(key(x, y))) continue;
          fences.add(key(x, y));
          addProp(game, 'fenceV', x, y, Math.floor(seededRandom(`${seed}|fencev|${x}|${y}`) * 3), seasonName);
        }
      }
    }

    const lanternSpots = [
      [17, 10], [21, 11], [39, 11], [45, 13], [45, 18],
      [50, 22], [57, 20], [16, 13]
    ];
    for (const [x, y] of lanternSpots) {
      if (seededRandom(`${seed}|lantern|${x}|${y}`) < 0.22) continue;
      addProp(game, 'lantern', x, y, Math.floor(seededRandom(`${seed}|lanternv|${x}|${y}`) * 3),
        seasonName, { ox: 2, oy: -4 });
    }

    const barrelSpots = [[17, 8], [19, 9], [51, 22], [56, 22], [11, 12], [49, 19], [58, 24]];
    for (const [x, y] of barrelSpots) {
      if (seededRandom(`${seed}|barrel|${x}|${y}`) < 0.28) continue;
      addProp(game, 'barrel', x, y, Math.floor(seededRandom(`${seed}|barrelv|${x}|${y}`) * 3),
        seasonName, { ox: 1, oy: 0 });
    }

    const signSpots = [[5, 13], [22, 13], [36, 27], [47, 18], [52, 19], [7, 28]];
    for (const [x, y] of signSpots) {
      if (seededRandom(`${seed}|sign|${x}|${y}`) < 0.2) continue;
      addProp(game, 'signpost', x, y, Math.floor(seededRandom(`${seed}|signv|${x}|${y}`) * 3),
        seasonName, { ox: -1, oy: -4 });
    }
  }

  function sync(game, seasonName) {
    const seed = game.s.worldSeed ?? 0;
    if (builtSeed === seed && builtSeason === seasonName) return;
    builtSeed = seed;
    builtSeason = seasonName;
    build(game, seasonName, seed);
  }

  function draw(target, view) {
    const x = Math.max(0, Math.floor(view.x));
    const y = Math.max(0, Math.floor(view.y));
    const w = Math.max(1, Math.min(Math.ceil(view.w) + 2, WORLD_W - x));
    const h = Math.max(1, Math.min(Math.ceil(view.h) + 2, WORLD_H - y));
    target.drawImage(canvas, x, y, w, h, x, y, w, h);
  }

  return {
    sync, draw,
    invalidate() { builtSeed = null; builtSeason = null; },
    get lights() { return lights.map((l) => ({ ...l })); },
    get canvases() { return { scenery: canvas }; },
    get stats() { return { propCount, lights: lights.length }; }
  };
}
