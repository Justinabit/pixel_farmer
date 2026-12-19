// Sprinkler upgrades, coverage rules, save migration, art & FX (Part C).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import * as Sprinklers from '../src/systems/sprinklers.js';
import { createWorldFx } from '../src/systems/world-fx.js';
import { createArtSprites } from '../src/art/sprites.js';
import { createItemArt } from '../src/art/items.js';
import { sprinklerGridHTML, inventoryGroups } from '../src/item-ui.js';
import { drawWorldScene } from '../src/renderer.js';
import { installFakeDOM, FakeCanvas } from '../tools/pixel-canvas.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
installFakeDOM(theme);

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
const hash = (c) => { let h = 2166136261; for (const b of c.data) h = Math.imul(h ^ b, 16777619) >>> 0; return h; };

console.log('--- sprinkler upgrades & watering rules (Part C) ------------------');

function makeFlatField() {
  const s = createNewState(data, { username: 'partc', slot: 0 });
  const plot = data.config.plots.find((p) => p.id === s.expansions[0]);
  for (let y = plot.y; y < plot.y + plot.h; y++) {
    for (let x = plot.x; x < plot.x + plot.w; x++) {
      s.tiles[y * s.cols + x].object = null;
      s.tiles[y * s.cols + x].tilled = true;
      s.tiles[y * s.cols + x].watered = false;
    }
  }
  const setTerrain = (x, y, ch) => {
    const i = y * s.cols + x;
    s.terrain = s.terrain.slice(0, i) + ch + s.terrain.slice(i + 1);
  };
  return { g: new Game(data, s), s, plot, setTerrain };
}

// 1. Area math per tier read from data/items.json.
{
  const { s, plot } = makeFlatField();
  const cx = plot.x + 5;
  const cy = plot.y + 5;
  eq(Sprinklers.tierOrder(data), ['basic', 'improved', 'advanced'], '3 tiers in ascending order');
  eq(Sprinklers.rangeOffsets(data, 'basic').length, 4, 'basic offsets = 4');
  eq(Sprinklers.rangeOffsets(data, 'improved').length, 8, 'improved offsets = 8 (3x3 - center)');
  eq(Sprinklers.rangeOffsets(data, 'advanced').length, 24, 'advanced offsets = 24 (5x5 - center)');
  eq(Sprinklers.coverageTiles(s, data, cx, cy, 'basic').length, 4, 'basic waters 4 in open owned field');
  eq(Sprinklers.coverageTiles(s, data, cx, cy, 'improved').length, 8, 'improved waters 8 in open owned field');
  eq(Sprinklers.coverageTiles(s, data, cx, cy, 'advanced').length, 24, 'advanced waters 24 in open owned field');
  // Center is never included.
  for (const tier of ['basic', 'improved', 'advanced']) {
    ok(!Sprinklers.coverageTiles(s, data, cx, cy, tier).some((p) => p.x === cx && p.y === cy), `${tier} excludes center`);
  }
}

// 2. Ownership rule: sprinklers on a field border never water outside owned plots.
{
  const { s, plot } = makeFlatField();
  const bx = plot.x; // left edge of starter plot
  const by = plot.y + 4;
  // Till the tile immediately outside the owned plot to confirm it stays dry.
  s.tiles[by * s.cols + (bx - 1)].tilled = true;
  s.tiles[by * s.cols + (bx - 1)].watered = false;
  s.tiles[by * s.cols + bx].tilled = false;
  s.tiles[by * s.cols + bx].object = { kind: 'sprinkler', tier: 'basic', hp: 1, v: 0 };
  eq(Sprinklers.water(s, data), 3, 'border basic sprinkler waters only 3 owned tiles');
  eq(s.tiles[by * s.cols + (bx - 1)].watered, false, 'unowned tile outside plot stays dry');
}

// 3. Water-blocking rule: never waters water tiles or through water.
{
  const { s, plot, setTerrain } = makeFlatField();
  const cx = plot.x + 5;
  const cy = plot.y + 5;
  // Place a vertical water barrier at x = cx + 1 spanning rows cy-1..cy+1.
  for (const dy of [-1, 0, 1]) setTerrain(cx + 1, cy + dy, 'W');
  const covered = Sprinklers.coverageTiles(s, data, cx, cy, 'advanced');
  const has = (x, y) => covered.some((p) => p.x === x && p.y === y);
  eq(has(cx + 1, cy), false, 'water tile itself is excluded');
  eq(has(cx + 2, cy), false, 'orthogonal tile behind water is blocked');
  eq(has(cx + 2, cy - 1), false, 'knight-move tile behind water is blocked');
  eq(has(cx + 2, cy + 1), false, 'knight-move tile below behind water is blocked');
  eq(has(cx + 2, cy + 2), false, 'diagonal tile behind diagonal water is blocked');
  eq(has(cx - 2, cy), true, 'opposite unblocked side is still watered');
  // Single water tile at (cx, cy - 1) blocks (cx, cy - 2) only along rays touching it.
  setTerrain(cx, cy - 1, 'W');
  const covered2 = Sprinklers.coverageTiles(s, data, cx, cy, 'advanced');
  ok(!covered2.some((p) => p.x === cx && p.y === cy - 2), 'single water tile blocks tile directly behind it');
  ok(covered2.some((p) => p.x === cx - 1 && p.y === cy - 1), 'adjacent non-water diagonal remains open');
}

// 4. Map-edge rule: raw coverage at corner (0, 0) never goes negative or out of bounds.
{
  const { s } = makeFlatField();
  const corner = Sprinklers.coverageTiles(s, data, 0, 0, 'advanced', { raw: true });
  eq(corner.length, 8, '5x5 sprinkler at (0,0) clips cleanly to 8 in-bounds tiles');
  ok(corner.every((p) => p.x >= 0 && p.y >= 0 && p.x < s.cols && p.y < s.rows), 'all clipped tiles in bounds');
}

// 5. Overlapping sprinklers never double-count or double-water.
{
  const { s, plot } = makeFlatField();
  const y = plot.y + 5;
  s.tiles[y * s.cols + (plot.x + 5)].tilled = false;
  s.tiles[y * s.cols + (plot.x + 5)].object = { kind: 'sprinkler', tier: 'basic', hp: 1, v: 0 };
  s.tiles[y * s.cols + (plot.x + 7)].tilled = false;
  s.tiles[y * s.cols + (plot.x + 7)].object = { kind: 'sprinkler', tier: 'basic', hp: 1, v: 0 };
  // Share (plot.x + 6, y): 4 + 4 - 1 = 7 distinct tiles.
  eq(Sprinklers.water(s, data), 7, 'two overlapping basic sprinklers count shared tile once (7, not 8)');
  eq(Sprinklers.water(s, data), 0, 'second pass counts 0');
}

// 6. Buy costs, level gates, and upgrade paths (inventory & in-place).
{
  const { g, plot } = makeFlatField();
  const basic = data.items.sprinklers.basic;
  const imp = data.items.sprinklers.improved;
  const adv = data.items.sprinklers.advanced;
  // Verify exact-difference economy invariant.
  eq(basic.cost + imp.upgradeCost, imp.cost, 'basic + upgrade = improved buy cost');
  eq(imp.cost + adv.upgradeCost, adv.cost, 'improved + upgrade = advanced buy cost');

  // Buy improved: gated by level, cash, and its material set (from data).
  g.s.level = imp.requiredLevel - 1; g.s.cash = imp.cost; g.s.resources = { ...imp.materials };
  eq(g.buySprinkler('improved'), false, `improved blocked below LV ${imp.requiredLevel}`);
  g.s.level = imp.requiredLevel; g.s.resources.wood = imp.materials.wood - 1;
  eq(g.buySprinkler('improved'), false, 'improved blocked without enough wood');
  g.s.resources.wood = imp.materials.wood;
  ok(g.buySprinkler('improved'), `improved bought at LV ${imp.requiredLevel} with exact resources`);
  eq(g.s.inventory.sprinklers.improved, 1, '1 improved sprinkler added');
  eq([g.s.cash, g.s.resources.stone, g.s.resources.wood, g.s.resources.fiber], [0, 0, 0, 0], 'exact cost and materials deducted');

  // Upgrade in inventory: basic -> improved.
  g.s.inventory.sprinklers.basic = 1;
  g.s.cash = imp.upgradeCost;
  g.s.resources = { ...imp.upgradeMaterials };
  ok(g.upgradeInventorySprinkler('basic'), 'upgrade basic -> improved in inventory');
  eq(g.s.inventory.sprinklers.basic, 0, 'basic consumed');
  eq(g.s.inventory.sprinklers.improved, 2, 'improved incremented');
  eq([g.s.cash, g.s.resources.stone, g.s.resources.wood, g.s.resources.fiber], [0, 0, 0, 0], 'upgrade cost and materials deducted');

  // Place & pick up preserving tier across all 3 tiers.
  const px = plot.x + 5, py = plot.y + 5;
  g.tile(px, py).tilled = false;
  g.s.inventory.sprinklers = { basic: 1, improved: 1, advanced: 1 };
  for (const tier of ['basic', 'improved', 'advanced']) {
    ok(g.placeSprinklerAt(px, py, tier), `place ${tier}`);
    eq(g.tile(px, py).object.tier, tier, `placed object stores tier=${tier}`);
    eq(g.s.inventory.sprinklers[tier], 0, `${tier} decremented`);
    ok(g.pickupSprinkler(px, py), `pickup ${tier}`);
    eq(g.tile(px, py).object, null, 'tile cleared');
    eq(g.s.inventory.sprinklers[tier], 1, `${tier} restored with tier intact`);
  }

  // Upgrade placed sprinkler in place: improved -> advanced.
  ok(g.placeSprinklerAt(px, py, 'improved'), 'place improved');
  g.s.level = adv.requiredLevel - 1; g.s.cash = adv.upgradeCost; g.s.resources = { ...adv.upgradeMaterials };
  eq(g.upgradePlacedSprinkler(px, py), false, `in-place upgrade to advanced blocked below LV ${adv.requiredLevel}`);
  g.s.level = adv.requiredLevel;
  ok(g.upgradePlacedSprinkler(px, py), `in-place upgrade to advanced succeeds at LV ${adv.requiredLevel}`);
  eq(g.tile(px, py).object.tier, 'advanced', 'placed sprinkler is now advanced');
  eq(g.upgradePlacedSprinkler(px, py), false, 'cannot upgrade past advanced');
  ok(g.pickupSprinkler(px, py), 'pick up upgraded advanced sprinkler');
  eq(g.s.inventory.sprinklers.advanced, 2, 'upgraded tier preserved on pickup');
}

// 7. Save migration (legacy numeric count, legacy placed sprinkler without tier, unknown tier, hotbar alias).
{
  const raw = JSON.parse(JSON.stringify(createNewState(data, { username: 'legacy', slot: 0 })));
  raw.inventory.sprinklers = 3;
  raw.tiles[16 * raw.cols + 8].object = { kind: 'sprinkler', hp: 1, v: 0 };
  raw.tiles[16 * raw.cols + 9].object = { kind: 'sprinkler', tier: 'mythril', hp: 1, v: 0 };
  raw.tiles[16 * raw.cols + 10].object = { kind: 'sprinkler', tier: 'advanced', hp: 1, v: 0 };
  raw.hotbar = ['axe', 'sprinkler', 'sprinkler:improved', 'sprinkler:advanced', null, null, null, null, null];
  const clean = sanitizeState(data, raw);
  eq(clean.inventory.sprinklers, { basic: 3, improved: 0, advanced: 0 }, 'numeric sprinklers migrated to basic');
  eq(clean.tiles[16 * clean.cols + 8].object.tier, 'basic', 'missing placed tier defaults to basic');
  eq(clean.tiles[16 * clean.cols + 9].object.tier, 'basic', 'unknown placed tier defaults to basic');
  eq(clean.tiles[16 * clean.cols + 10].object.tier, 'advanced', 'valid placed tier preserved');
  eq(clean.hotbar[1], 'sprinkler:basic', 'legacy hotbar sprinkler aliased to sprinkler:basic');
  eq(clean.hotbar[2], 'sprinkler:improved', 'hotbar sprinkler:improved kept');
  eq(clean.hotbar[3], 'sprinkler:advanced', 'hotbar sprinkler:advanced kept');
}

// 8. Morning report + spray FX (respecting reduced motion).
{
  const { g, plot } = makeFlatField();
  const px = plot.x + 5, py = plot.y + 5;
  g.tile(px, py).tilled = false;
  g.tile(px, py).object = { kind: 'sprinkler', tier: 'improved', hp: 1, v: 0 };
  const fxLog = [];
  const toasts = [];
  const worldFx = createWorldFx({ data, getGame: () => g, reducedMotion: false });
  g.on('day', () => worldFx.clear());
  g.on('fx', (e) => { fxLog.push(e); worldFx.add(e); });
  g.on('toast', (m) => toasts.push(m));
  g.sleep();
  ok(toasts.some((m) => m.includes('sprinklers watered 8 tiles')), 'morning report reports 8 watered tiles');
  const spray = fxLog.find((e) => e.kind === 'sprinklerSpray');
  ok(spray && spray.tier === 'improved' && spray.tiles.length === 8, 'sprinklerSpray FX emitted after day event');
  ok(worldFx.items.length > 0, 'spray particles survive day clear when motion is enabled');

  // With reduced motion, sprinklerSpray emits zero particles.
  worldFx.setReducedMotion(true);
  for (const pos of spray.tiles) g.tile(pos.x, pos.y).watered = false;
  worldFx.clear();
  g.sleep();
  eq(worldFx.items.length, 0, 'reduced motion suppresses morning water-spray particles');
}

// 9. Distinct 16x16 world sprites, distinct 32x32 atlas icons, hover preview, and grid diagram HTML.
{
  const sprites = createArtSprites(data, theme, (t) => theme[t]);
  const items = createItemArt(data, (t) => theme[t]);
  const worldHashes = new Set(['basic', 'improved', 'advanced'].map((tier) => hash(sprites.objectParts('sprinkler', 0, false, 'Spring', tier).base)));
  eq(worldHashes.size, 3, 'all 3 sprinkler tiers have distinct 16x16 world sprites');
  const iconHashes = new Set(['sprinkler', 'sprinkler:improved', 'sprinkler:advanced'].map((id) => hash(items.icon(id))));
  eq(iconHashes.size, 3, 'all 3 sprinkler tiers have distinct 32x32 atlas icons');

  const gBasic = sprinklerGridHTML(data, 'basic');
  const gImp = sprinklerGridHTML(data, 'improved');
  const gAdv = sprinklerGridHTML(data, 'advanced');
  eq((gBasic.match(/sp-wet/g) || []).length, 4, 'basic grid diagram marks 4 wet cells');
  eq((gImp.match(/sp-wet/g) || []).length, 8, 'improved grid diagram marks 8 wet cells');
  eq((gAdv.match(/sp-wet/g) || []).length, 24, 'advanced grid diagram marks 24 wet cells');

  const { g, plot } = makeFlatField();
  const px = plot.x + 5, py = plot.y + 5;
  g.tile(px, py).tilled = false;
  g.tile(px, py).object = { kind: 'sprinkler', tier: 'advanced', hp: 1, v: 0 };
  const c = new FakeCanvas(); c.width = 160; c.height = 160;
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, [], { x: (px - 4) * 16, y: (py - 4) * 16, w: 160, h: 160 });
  const basePx = new Uint8ClampedArray(c.data);
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, [], { x: (px - 4) * 16, y: (py - 4) * 16, w: 160, h: 160 }, { hoverTile: { x: px, y: py } });
  ok(basePx.some((v, i) => v !== c.data[i]), 'hovering a placed sprinkler renders tinted coverage preview');

  // Inventory lists all owned tiers with diagram & upgrade action.
  g.s.inventory.sprinklers = { basic: 1, improved: 1, advanced: 1 };
  const grp = inventoryGroups(g).find((gr) => gr.name === 'Sprinklers');
  eq(grp.items.length, 3, 'inventory displays all 3 owned sprinkler tiers');
  ok(grp.items[0].actions.some((a) => a.action === 'upgrade-sprinkler-inv'), 'basic has inventory upgrade action');
  ok(!grp.items[2].actions.some((a) => a.action === 'upgrade-sprinkler-inv'), 'advanced has no further upgrade action');
}

console.log(`SPRINKLERS: ${checks} ASSERTIONS PASSED\n`);
