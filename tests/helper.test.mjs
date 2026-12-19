// Phase 16 — Hire Helper: contract, payday rule, live work, ground loot.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const data = buildData({
  config: JSON.parse(read('data/config.json')),
  crops: JSON.parse(read('data/crops.json')),
  items: JSON.parse(read('data/items.json')),
  levels: JSON.parse(read('data/levels.json')),
  rebirth: JSON.parse(read('data/rebirth.json')),
  npcs: JSON.parse(read('data/npcs.json')),
  fishing: JSON.parse(read('data/fishing.json')),
  helper: JSON.parse(read('data/helper.json')),
  whatsnew: JSON.parse(read('data/whatsnew.json')),
});

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

const STEP = 0.05;
const tickFor = (g, seconds) => {
  for (let t = 0; t < seconds; t += STEP) g.helper.update(STEP);
};
const setTile = (g, x, y, patch) => Object.assign(g.s.tiles[y * g.s.cols + x], patch);
const grantHilltop = (g) => { g.s.expansions.push(data.helper.unlockPlot); };
// Deterministic field: drop every generated object so only the crafted task
// tiles compete for the helper's attention.
const scrubObjects = (g) => { for (const t of g.s.tiles) t.object = null; };

console.log('--- helper data tables (approved Phase 16 decisions) ----------');
eq(data.helper.wage, 2000, 'wage is 2,000g/day');
eq(data.helper.unlockPlot, 4, 'gated behind Hilltop Meadow (plot 4)');
eq(data.helper.clearKinds, ['weed', 'branch'], 'clears weeds and branches only');
eq(data.helper.tasks, { harvest: true, water: true, clear: true }, 'all three tasks on');
ok(!data.helper.clearKinds.includes('tree') && !data.helper.clearKinds.includes('rock'),
  'never touches trees or rocks');

console.log('--- state defaults and older-save sanitization ----------------');
{
  const fresh = createNewState(data, { username: 'h', slot: 0 });
  eq(fresh.helper, { hired: false }, 'helper defaults to not hired');
  eq(fresh.ground, [], 'ground loot defaults to empty');

  const legacy = structuredClone(fresh);
  delete legacy.helper;
  delete legacy.ground;
  const fixed = sanitizeState(data, legacy);
  eq(fixed.helper, { hired: false }, 'older saves get the default contract');
  eq(fixed.ground, [], 'older saves get an empty ground');

  const dirty = sanitizeState(data, {
    ...fresh,
    helper: { hired: 1 },
    ground: [
      { x: 3, y: 4, itemId: 'wood', qty: 2, slot: 'resource' },
      { x: 'nope', y: 4, itemId: 'wood', qty: 2, slot: 'resource' },
      { x: 1, y: 2, itemId: '', qty: 1, slot: 'resource' },
      { x: 1, y: 2, itemId: 'herb', qty: -3, slot: 'forage' },
      { x: 1, y: 2, itemId: 'herb', qty: 1.9, slot: 'nonsense' },
    ],
  });
  eq(dirty.helper.hired, true, 'contract flag coerces to boolean');
  eq(dirty.ground, [{ x: 3, y: 4, itemId: 'wood', qty: 2, slot: 'resource' }],
    'malformed ground entries are dropped, valid ones kept');
}

console.log('--- hire gate & contract lifecycle -----------------------------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  eq(g.helper.gateOk(), false, 'locked before Hilltop Meadow');
  eq(g.hireHelper(), false, 'hire refused without Hilltop');
  eq(g.s.helper.hired, false, 'contract not created when locked');

  grantHilltop(g);
  eq(g.helper.gateOk(), true, 'unlocked once Hilltop is owned');
  ok(g.hireHelper(), 'hire succeeds with Hilltop');
  eq(g.s.helper.hired, true, 'contract active');
  ok(g.helper.actor, 'helper spawns on the farm');
  eq(g.helper.actor.x, data.helper.spawn.x, 'spawns at the farm door');
  eq(g.hireHelper(), false, 'double hire is a no-op');
  ok(g.fireHelper(), 'end contract works');
  eq(g.s.helper.hired, false, 'contract ended');
  tickFor(g, 0.2);
  eq(g.helper.actor, null, 'helper leaves the field when fired');
}

console.log('--- payday: paid for tomorrow, or leaves with no charge --------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  grantHilltop(g);
  g.hireHelper();

  g.s.cash = 3000;
  g.sleep();
  eq(g.s.cash, 1000, 'wage deducted at sleep (3000 - 2000)');
  eq(g.s.helper.hired, true, 'still hired after a paid day');
  eq(g.helper.actor?.x, data.helper.spawn.x, 'helper sent home for the night');

  g.s.cash = 500;
  const before = 500;
  g.sleep();
  eq(g.s.cash, before, 'no charge when short on cash');
  eq(g.s.helper.hired, false, 'contract ends when the wage cannot be paid');
  tickFor(g, 0.2);
  eq(g.helper.actor, null, 'no work happens after the contract ends');

  const idle = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  idle.s.cash = 1000;
  idle.sleep();
  eq(idle.s.cash, 1000, 'sleep never charges an unhired helper');
}

console.log('--- live work: water, harvest, clear (no XP, no energy) --------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  grantHilltop(g);
  g.hireHelper();
  scrubObjects(g);
  const [sx, sy] = [Math.floor(data.helper.spawn.x), Math.floor(data.helper.spawn.y)];

  // A dry, planted, unripe crop one tile to the right of the door.
  setTile(g, sx + 1, sy, { tilled: true, watered: false, crop: { id: 'turnip', progress: 0 } });
  const xp0 = g.s.xp, energy0 = g.s.stamina, watered0 = g.s.stats.watered;
  tickFor(g, 3);
  ok(g.tile(sx + 1, sy).watered, 'helper waters the dry crop');
  eq(g.s.stats.watered, watered0 + 1, 'water stat credited');
  eq(g.s.xp, xp0, 'helper watering grants no player XP');
  eq(g.s.stamina, energy0, 'helper work spends no player energy');

  // Make the same crop ripe and dry it out again: harvest wins over watering.
  setTile(g, sx + 1, sy, { watered: false, crop: { id: 'turnip', progress: 9999 } });
  const harvestXp = g.s.xp, harvested0 = g.s.stats.totalHarvested;
  const crops0 = g.s.inventory.crops.turnip || 0;
  tickFor(g, 3);
  eq(g.tile(sx + 1, sy).crop, null, 'helper harvests the ripe crop');
  ok((g.s.inventory.crops.turnip || 0) > crops0, 'harvest lands in player inventory');
  eq(g.s.stats.totalHarvested, harvested0 + 1, 'harvest stat credited');
  eq(g.s.xp, harvestXp, 'helper harvesting grants no player XP');

  // A weed just inside Home Field (the plot starts at y=14): cleared, loot
  // left on the ground instead of auto-banked.
  setTile(g, sx, sy + 1, { object: { kind: 'weed', hp: 1, v: 0 } });
  const clearXp = g.s.xp, cleared0 = g.s.stats.cleared;
  const resources0 = { ...g.s.resources };
  tickFor(g, 3);
  eq(g.tile(sx, sy + 1).object, null, 'helper clears the weed');
  eq(g.s.stats.cleared, cleared0 + 1, 'clear stat credited');
  eq(g.s.resources, resources0, 'clearing loot does NOT auto-bank into resources');
  ok(g.s.ground.length >= 1, 'loot dropped on the ground instead');
  const drop = g.s.ground.find((d) => d.itemId === 'fiber');
  ok(drop && drop.qty >= 1 && drop.slot === 'resource', 'weed drops fiber as a ground item');
  eq(g.s.xp, clearXp, 'helper clearing grants no player XP');
}

console.log('--- ground loot: walk over to pick up --------------------------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  g.s.ground.push({ x: 20, y: 20, itemId: 'wood', qty: 3, slot: 'resource' });
  g.s.player.x = 30.5; g.s.player.y = 30.5;
  g.helper.update(STEP);
  eq(g.s.ground.length, 1, 'out of range: loot stays on the ground');
  eq(g.s.resources.wood, 0, 'nothing banked yet');

  g.s.player.x = 20.5; g.s.player.y = 20.5;
  g.helper.update(STEP);
  eq(g.s.ground.length, 0, 'walking over collects the loot');
  eq(g.s.resources.wood, 3, 'resource routed into storage');
}

console.log('--- scope guards: trees, rocks and unowned land ----------------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  grantHilltop(g);
  g.hireHelper();
  scrubObjects(g);
  const [sx, sy] = [Math.floor(data.helper.spawn.x), Math.floor(data.helper.spawn.y)];
  setTile(g, sx + 1, sy, { object: { kind: 'tree', hp: 3, v: 0 } });
  setTile(g, sx, sy + 1, { object: { kind: 'rock', hp: 3, v: 0 } });

  // A weed on an UNOWNED plot (East Field = plot 1) must be ignored.
  const unowned = data.plots.find((p) => !p.startOwned);
  const ux = unowned.x + 2, uy = unowned.y + 2;
  setTile(g, ux, uy, { object: { kind: 'weed', hp: 1, v: 0 } });
  const unownedKind = g.tile(ux, uy).object?.kind;

  tickFor(g, 6);
  eq(g.tile(sx + 1, sy).object?.kind, 'tree', 'trees are never touched');
  eq(g.tile(sx, sy + 1).object?.kind, 'rock', 'rocks are never touched');
  eq(g.tile(ux, uy).object?.kind, unownedKind, 'unowned-plot weeds stay the player\u2019s job');
}

console.log('--- helper idle when not hired ----------------------------------');
{
  const g = new Game(data, createNewState(data, { username: 'h', slot: 0 }));
  scrubObjects(g);
  const [sx, sy] = [Math.floor(data.helper.spawn.x), Math.floor(data.helper.spawn.y)];
  setTile(g, sx + 1, sy, { tilled: true, watered: false, crop: { id: 'turnip', progress: 0 } });
  tickFor(g, 3);
  eq(g.tile(sx + 1, sy).watered, false, 'no contract, no watering');
  eq(g.helper.actor, null, 'no actor without a contract');
}

console.log(`\nhelper.test: ${checks} checks passed`);
