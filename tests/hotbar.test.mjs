// Custom player-controlled hotbar: default layout, save migration/sanitizing,
// assign/next-free/move/swap/clear/reset, depleted stackables, unequip toggle,
// touch cycling non-empty slots only, and inventory hotbar controls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { inventoryGridHTML, inventoryHotbarStripHTML } from '../src/item-ui.js';
import { installFakeDOM, FakeCanvas } from '../tools/pixel-canvas.mjs';
import { drawWorldScene } from '../src/renderer.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
installFakeDOM(theme);

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- custom hotbar (Part A) ----------------------------------------');

const g = new Game(data, createNewState(data, { username: 'hb', slot: 0 }));
const toasts = [];
g.on('toast', (t) => toasts.push(t));

// 1. Default 9-slot layout matches legacy toolbelt + first 2 unlocked seeds.
eq(g.s.hotbar, ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer', 'seed:turnip', 'seed:potato'],
  'new save starts with the default 9-slot layout');
eq(g.getHotbar().length, 9, 'getHotbar exposes 9 slots');
eq(g.resolveTool().tool, 'axe', 'slot 0 resolves to axe synchronously');

// 2. Existing save without hotbar migrates to default layout; unknown items become null.
{
  const legacy = JSON.parse(JSON.stringify(g.toJSON()));
  delete legacy.hotbar;
  legacy.activeTool = 2;
  const loaded = sanitizeState(data, legacy);
  eq(loaded.hotbar, g.s.hotbar, 'legacy save without hotbar gets default layout');
  eq(loaded.activeTool, 2, 'legacy activeTool preserved');

  const dirty = JSON.parse(JSON.stringify(g.toJSON()));
  dirty.hotbar = ['axe', 'unknown_sword', 'crop:turnip', 'wood', 'seed:nope', 'fertilizer:mega', 'energy-drink', 'watering-can', 'sprinkler', 'extra'];
  dirty.activeTool = 1; // points to unknown_sword -> sanitized to null
  const clean = sanitizeState(data, dirty);
  eq(clean.hotbar, ['axe', null, null, null, null, null, 'energyDrink', 'wateringCan', 'sprinkler:basic'],
    'unknown/non-usable items become null, aliases normalize, length clamped to 9');
  eq(clean.activeTool, null, 'activeTool pointing to a removed/empty slot becomes empty hands (null)');
}

// 3. Empty hands toggle, explicit unequip, and save round-trip of null activeTool.
ok(g.setTool(2), 'select hoe (slot 2)');
eq(g.s.activeTool, 2, 'activeTool is 2');
ok(g.setTool(2), 'selecting active slot again unequips');
eq(g.s.activeTool, null, 're-selecting active slot selects empty hands');
eq(g.resolveTool().tool, null, 'empty hands resolves to null tool');
ok(g.setTool(2, { toggle: false }), 'select hoe again');
ok(g.setTool(2, { toggle: false }), 'non-toggling select keeps slot equipped');
eq(g.s.activeTool, 2, 'still equipped with toggle: false');
ok(g.unequip(), 'explicit unequip succeeds');
eq(g.s.activeTool, null, 'unequip sets activeTool to null');
{
  const saved = JSON.parse(JSON.stringify(g.toJSON()));
  const restored = sanitizeState(data, saved);
  eq(restored.activeTool, null, 'empty hands state survives save/load');
}

// 4. Assign, next-free, move, swap, clear, reset with feedback.
toasts.length = 0;
ok(!g.assignToNextFreeHotbarSlot('energyDrink'), 'next-free rejects when all 9 slots are full');
ok(toasts.at(-1).includes('No free hotbar slots'), 'full hotbar gives clear feedback');
ok(g.clearHotbarSlot(8), 'clear slot 9');
eq(g.s.hotbar[8], null, 'slot 9 is now empty');
ok(g.assignToNextFreeHotbarSlot('energyDrink'), 'assign energyDrink to next free slot');
eq(g.s.hotbar[8], 'energyDrink', 'energyDrink placed in slot 9');
ok(!g.assignToNextFreeHotbarSlot('energyDrink'), 'cannot duplicate energyDrink via next-free');

ok(g.setTool(0, { toggle: false }), 'equip axe in slot 0');
ok(g.swapHotbarSlots(0, 2), 'swap slot 1 (axe) and slot 3 (hoe)');
eq([g.s.hotbar[0], g.s.hotbar[2]], ['hoe', 'axe'], 'axe and hoe swapped');
eq(g.s.activeTool, 2, 'activeTool follows the equipped item across swaps');
ok(g.setHotbarSlot(5, 'sprinkler'), 'assign sprinkler to slot 6');
eq(g.s.hotbar[5], 'sprinkler:basic', 'sprinkler normalized to sprinkler:basic');
ok(g.setHotbarSlot(7, 'fertilizer:quality'), 'assign quality fertilizer to slot 8');
eq(g.s.hotbar[7], 'fertilizer:quality', 'quality fertilizer assigned');
ok(!g.setHotbarSlot(1, 'crop:turnip'), 'non-usable harvested crop rejected');
ok(g.setHotbarSlot(4, 'axe'), 'assigning already-slotted axe swaps it without duplicating');
eq(g.s.hotbar.filter((x) => x === 'axe').length, 1, 'no duplicate axe in hotbar');
eq(g.s.activeTool, 4, 'activeTool tracks moved axe');

// Moving into an empty slot and clearing active slot.
ok(g.clearHotbarSlot(1), 'clear slot 2');
ok(g.moveHotbarSlot(4, 1), 'move axe into empty slot 2');
eq([g.s.hotbar[1], g.s.hotbar[4]], ['axe', null], 'move clears old slot');
eq(g.s.activeTool, 1, 'activeTool follows move');
ok(g.clearHotbarSlot(1), 'clear active slot');
eq(g.s.activeTool, null, 'clearing active slot leaves empty hands');

// 5. Depleted stackables stay in place, marked depleted (greyed out), and survive reload.
ok(g.setHotbarSlot(0, 'seed:turnip'), 'put turnip seeds in slot 1');
g.s.inventory.seeds = { turnip: 1 };
eq(g.getHotbar()[0].count, 1, 'slot shows quantity 1');
eq(g.getHotbar()[0].depleted, false, 'not depleted at 1');
for (let y = 14; y < 20; y++) for (let x = 5; x < 10; x++) {
  const t = g.tile(x, y);
  if (t) t.object = null;
}
g.till(6, 15);
ok(g.setTool(0, { toggle: false }), 'equip turnip seed slot');
ok(g.useTool(6, 15), 'plant last turnip seed');
eq(g.s.hotbar[0], 'seed:turnip', 'depleted slot stays in place');
eq(g.getHotbar()[0].count, 0, 'depleted slot reports count 0');
eq(g.getHotbar()[0].depleted, true, 'depleted slot is flagged depleted');
{
  const reloaded = sanitizeState(data, JSON.parse(JSON.stringify(g.toJSON())));
  eq(reloaded.inventory.seeds.turnip || 0, 0, 'depleted seeds stay 0 across save/load');
  eq(reloaded.hotbar[0], 'seed:turnip', 'depleted hotbar slot survives save/load');
}

// 6. Specific fertilizer tier and energy drink equipped in hotbar work properly.
g.s.inventory.fertilizer.quality = 1;
ok(g.setTool(7, { toggle: false }), 'equip quality fertilizer slot');
eq(g.resolveTool().fertilizerTier, 'quality', 'resolveTool returns specific fertilizer tier');
ok(g.useTool(6, 15), 'apply quality fertilizer from hotbar');
eq(g.tile(6, 15).fert, 'quality', 'tile received quality fertilizer');
eq(g.getHotbar()[7].depleted, true, 'quality fertilizer slot stays and shows depleted');

g.s.inventory.energyDrinks = 1;
g.s.stamina = 40;
ok(g.setTool(8, { toggle: false }), 'equip energy drink slot');
ok(g.requestInteract(), 'interact with energy drink equipped drinks it immediately');
eq(g.toolAction, null, 'drinking energy drink does not start a tool swing');
eq(g.s.stamina, 80, 'energy restored');
eq(g.getHotbar()[8].depleted, true, 'energy drink slot stays greyed out when empty');

// 7. Touch TOOL button cycles through non-empty slots only.
g.s.hotbar = [null, 'axe', null, null, 'hoe', null, null, null, 'energyDrink'];
g.s.activeTool = null;
ok(g.cycleHotbar(1), 'cycle from empty hands picks first non-empty');
eq(g.s.activeTool, 1, 'picked slot 1 (axe)');
ok(g.cycleHotbar(1), 'cycle skips empty slots');
eq(g.s.activeTool, 4, 'picked slot 4 (hoe)');
ok(g.cycleHotbar(1), 'cycle advances to slot 8');
eq(g.s.activeTool, 8, 'picked slot 8 (energyDrink)');
ok(g.cycleHotbar(1), 'cycle wraps to slot 1');
eq(g.s.activeTool, 1, 'wrapped to slot 1');
g.s.hotbar = Array(9).fill(null);
g.s.activeTool = null;
ok(!g.cycleHotbar(1), 'cycling an all-empty hotbar returns false');
eq(g.s.activeTool, null, 'stays in empty hands');

// 8. Reset restores default layout.
ok(g.resetHotbar(), 'reset hotbar succeeds');
eq(g.s.hotbar, ['axe', 'pickaxe', 'hoe', 'wateringCan', 'scythe', 'seed', 'fertilizer', 'seed:turnip', 'seed:potato'],
  'reset restores default layout');

// 9. Renderer handles empty hands and newly equippable items without throwing.
g.s.hotbar[0] = 'sprinkler';
g.s.hotbar[1] = 'energyDrink';
for (const active of [null, 0, 1]) {
  g.s.activeTool = active;
  const c = new FakeCanvas(); c.width = 96; c.height = 96;
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, [], { x: 10 * 16, y: 10 * 16, w: 96, h: 96 });
}
ok(true, 'renderer draws empty hands, sprinkler, and energy drink cleanly');

// 10. Inventory UI exposes Put in hotbar, Next free slot, strip, clear, reset and draggable attributes.
g.s.hotbar[1] = null;
g.s.hotbar[8] = null;
const view = inventoryGridHTML(g, 'energyDrink', { pickingFor: 'energyDrink' });
ok(view.html.includes('Put in hotbar') || view.html.includes('Pick a slot below'), 'inventory details exposes hotbar assignment button');
ok(view.html.includes('data-action="assign-next-free"'), 'inventory details exposes quick assign to next free slot when unassigned');
ok(view.html.includes('data-action="reset-hotbar"'), 'inventory hotbar strip exposes reset');
ok(view.html.includes('data-action="assign-hotbar-slot"'), 'picking mode turns slots into assign targets');
ok(view.html.includes('draggable="true"'), 'usable inventory items are draggable');
g.s.hotbar[1] = 'energyDrink';
const assignedView = inventoryGridHTML(g, 'energyDrink');
ok(assignedView.html.includes('Remove from slot 2'), 'inventory details shows remove action when already in hotbar');
const strip = inventoryHotbarStripHTML(g);
ok(strip.includes('data-action="clear-hotbar-slot"'), 'strip exposes clear button on filled slots');

// 11. Selecting a slot while a tool swing is active remains locked.
g.resetHotbar();
g.s.player = { x: 8.5, y: 15.5, dir: 'down' };
g.tile(8, 16).object = { kind: 'tree', hp: 3, v: 0 };
g.s.activeTool = 0;
ok(g.requestInteract(), 'start axe swing');
eq(g.setTool(1), false, 'setTool locked during toolAction');
eq(g.unequip(), false, 'unequip locked during toolAction');
eq(g.swapHotbarSlots(0, 1), false, 'swapHotbarSlots locked during toolAction');
eq(g.clearHotbarSlot(0), false, 'clearHotbarSlot locked during toolAction');
eq(g.cycleHotbar(1), false, 'cycleHotbar locked during toolAction');

console.log(`HOTBAR: ${checks} ASSERTIONS PASSED\n`);
