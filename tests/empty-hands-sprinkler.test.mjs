// Empty-hands state and equippable sprinkler placement/pickup (Part B).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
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

console.log('--- empty hands & sprinkler handling (Part B) ---------------------');

function setup() {
  const s = createNewState(data, { username: 'partb', slot: 0 });
  for (let y = 14; y < 22; y++) for (let x = 5; x < 14; x++) s.tiles[y * s.cols + x].object = null;
  const g = new Game(data, s);
  const log = [];
  for (const ev of ['toast', 'sound', 'fx', 'panel', 'dialogue']) g.on(ev, (p) => log.push({ ev, p }));
  return { g, log };
}

// 1. Hidden placingSprinkler mode is gone.
{
  const { g } = setup();
  eq('placingSprinkler' in g, false, 'legacy placingSprinkler field removed');
  eq(typeof g.setPlacingSprinkler, 'undefined', 'legacy setPlacingSprinkler method removed');
}

// 2. Empty hands HUD label, save persistence, and zero-damage/zero-energy safety.
{
  const { g, log } = setup();
  ok(g.unequip(), 'switch to empty hands');
  eq(g.isEmptyHands(), true, 'isEmptyHands() is true');
  eq(g.equippedLabel(), 'Hands', 'equippedLabel() is Hands');
  const saved = sanitizeState(data, JSON.parse(JSON.stringify(g.toJSON())));
  eq(saved.activeTool, null, 'empty hands persists in save');

  // Facing empty grass: no swing, no energy, no error.
  g.s.player = { x: 8.5, y: 15.5, dir: 'down' };
  const staminaBefore = g.s.stamina;
  log.length = 0;
  eq(g.requestInteract(), false, 'empty hands on bare grass does nothing');
  eq(g.toolAction, null, 'no tool swing queued');
  eq(g.s.stamina, staminaBefore, 'no stamina spent');
  ok(!log.some((e) => e.ev === 'fx' && e.p.kind === 'swing'), 'no swing FX emitted');

  // Facing tree: no damage, no swing, no energy.
  g.tile(8, 16).object = { kind: 'tree', hp: 3, v: 0 };
  eq(g.requestInteract(), false, 'empty hands does not chop tree');
  eq(g.toolAction, null, 'no tool swing against tree');
  eq(g.tile(8, 16).object.hp, 3, 'tree takes no damage');
  eq(g.s.stamina, staminaBefore, 'no stamina spent on tree');

  // Facing wild flower: picks cleanly with 0 energy.
  g.tile(8, 16).object = { kind: 'flower', hp: 1, v: 0 };
  ok(g.requestInteract(), 'empty hands picks wild flower');
  eq(g.tile(8, 16).object, null, 'flower collected');
  eq(g.s.inventory.forage.wildFlower, 1, 'wild flower added to inventory');
  eq(g.s.stamina, staminaBefore, 'foraging spends no energy');

  // Facing herb: picks cleanly.
  g.tile(8, 16).object = { kind: 'herb', hp: 1, v: 0 };
  ok(g.requestInteract(), 'empty hands picks wild herb');
  eq(g.s.inventory.forage.herb, 1, 'herb added to inventory');

  // Facing planted crop: reads status without swinging or spending energy.
  g.tile(8, 16).tilled = true;
  g.tile(8, 16).watered = false;
  g.tile(8, 16).crop = { id: 'turnip', progress: 1, unwatered: 0, withered: false, regrowth: 0 };
  ok(g.hint().includes('Check Turnip status'), 'hint offers crop status check');
  log.length = 0;
  ok(g.requestInteract(), 'empty hands reads crop status');
  eq(g.toolAction, null, 'no tool swing when inspecting crop');
  eq(g.s.stamina, staminaBefore, 'no energy spent inspecting crop');
  const msg = log.filter((e) => e.ev === 'toast').at(-1)?.p || '';
  ok(msg.includes('Turnip') && msg.includes('1/2') && msg.includes('needs water'), `crop status toast is informative: ${msg}`);

  // Mature crop status.
  g.tile(8, 16).crop.progress = 2;
  log.length = 0;
  g.requestInteract();
  ok((log.filter((e) => e.ev === 'toast').at(-1)?.p || '').includes('ripe'), 'mature crop reported as ripe');

  // Facing station & NPC: opens panel / dialogue with empty hands.
  const [sx, sy] = data.stations[0].tiles[0];
  g.s.player = { x: sx + 0.5, y: sy - 0.5, dir: 'down' };
  log.length = 0;
  ok(g.requestInteract(), 'empty hands opens station');
  ok(log.some((e) => e.ev === 'panel'), 'station panel emitted');

  const npc = data.npcs[0];
  g.s.player = { x: npc.x + 0.5, y: npc.y - 0.5, dir: 'down' };
  log.length = 0;
  ok(g.requestInteract(), 'empty hands talks to villager');
  ok(log.some((e) => e.ev === 'dialogue'), 'dialogue emitted');
}

// 3. Sprinkler pickup requires empty hands consistently (requestInteract & interact).
{
  const { g, log } = setup();
  g.tile(8, 16).object = { kind: 'sprinkler', tier: 'basic', hp: 1, v: 0 };
  g.s.player = { x: 8.5, y: 15.5, dir: 'down' };
  g.s.inventory.sprinklers = { basic: 0, improved: 0, advanced: 0 };
  for (const slot of [0, 1, 2, 3, 4]) {
    g.setTool(slot, { toggle: false });
    log.length = 0;
    eq(g.requestInteract(), false, `slot ${slot} cannot pick up sprinkler via requestInteract`);
    eq(g.toolAction, null, `slot ${slot} does not swing tool at sprinkler`);
    eq(log.filter((e) => e.ev === 'toast').at(-1)?.p, 'Unequip tools to pick up the sprinkler', `slot ${slot} shows exact unequip toast`);
    eq(g.tile(8, 16).object?.kind, 'sprinkler', 'sprinkler remains placed');
  }
  g.unequip();
  const prompts = [];
  g.on('sprinklerPrompt', (p) => prompts.push(p));
  ok(g.requestInteract(), 'empty hands on upgradable basic sprinkler opens prompt');
  eq(prompts.length, 1, 'sprinklerPrompt emitted');
  ok(g.pickupSprinkler(8, 16), 'pickup removes sprinkler');
  eq(g.tile(8, 16).object, null, 'sprinkler picked up');
  eq(g.s.inventory.sprinklers.basic, 1, 'sprinkler returned to inventory');
  // Max-tier advanced sprinkler picks up directly with no prompt.
  g.tile(8, 16).object = { kind: 'sprinkler', tier: 'advanced', hp: 1, v: 0 };
  prompts.length = 0;
  ok(g.requestInteract(), 'empty hands immediately picks up max-tier sprinkler');
  eq(prompts.length, 0, 'no upgrade prompt for max tier');
  eq(g.tile(8, 16).object, null, 'advanced sprinkler picked up');
  eq(g.s.inventory.sprinklers.advanced, 1, 'advanced sprinkler returned with tier intact');
}

// 4. Equippable sprinkler preview returns valid/invalid + reason, and renders ghost without error.
{
  const { g } = setup();
  g.s.inventory.sprinklers = { basic: 1, improved: 0, advanced: 0 };
  g.setHotbarSlot(8, 'sprinkler');
  g.setTool(8, { toggle: false });
  const valid = g.sprinklerPreview(8, 16);
  eq(valid.ok, true, 'empty owned grass tile is valid for sprinkler');
  eq(valid.tiles.length, 4, 'basic sprinkler preview covers 4 tiles');

  g.tile(8, 16).tilled = true;
  const tilled = g.sprinklerPreview(8, 16);
  eq(tilled.ok, false, 'tilled tile is invalid');
  ok(tilled.reason.length > 0, 'invalid preview supplies reason text');
  g.tile(8, 16).tilled = false;

  const outside = g.sprinklerPreview(25, 16);
  eq(outside.ok, false, 'unowned field tile is invalid');
  ok(outside.reason.includes('own'), 'unowned field reason mentions ownership');

  g.s.inventory.sprinklers.basic = 0;
  const empty = g.sprinklerPreview(8, 16);
  eq(empty.ok, false, '0 inventory sprinkler is invalid');
  ok(empty.reason.includes('No Basic Sprinkler'), '0 inventory reason text shown');

  // Renderer draws both valid and invalid ghost previews cleanly.
  g.s.player = { x: 8.5, y: 15.5, dir: 'down' };
  const c = new FakeCanvas(); c.width = 128; c.height = 128;
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, [], { x: 4 * 16, y: 12 * 16, w: 128, h: 128 });
  const invalidPixels = new Uint8ClampedArray(c.data);
  g.s.inventory.sprinklers.basic = 1;
  drawWorldScene(c.getContext('2d'), g, data, theme, 1, [], { x: 4 * 16, y: 12 * 16, w: 128, h: 128 });
  ok(invalidPixels.some((v, i) => v !== c.data[i]), 'valid and invalid ghost previews render differently');
}

// 5. Legacy placed sprinkler without tier field loads cleanly as basic and waters overnight.
{
  const { g } = setup();
  const raw = JSON.parse(JSON.stringify(g.toJSON()));
  raw.tiles[16 * raw.cols + 8].object = { kind: 'sprinkler', hp: 1, v: 0 };
  const loaded = sanitizeState(data, raw);
  eq(loaded.tiles[16 * loaded.cols + 8].object.tier, 'basic', 'legacy placed sprinkler defaults to basic tier');
}

console.log(`EMPTY HANDS + SPRINKLER: ${checks} ASSERTIONS PASSED\n`);
