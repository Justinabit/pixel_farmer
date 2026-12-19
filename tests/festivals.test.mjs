// Phase 17 — seasonal festivals: booth rules, claims, save sanitizing and
// the village-square booth interaction (DOM-free, real data/config).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import { Game } from '../src/game.js';
import * as Festivals from '../src/systems/festivals.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(readFileSync(join(root, 'data', f), 'utf8'));
const data = buildData({
  config: read('config.json'), crops: read('crops.json'), items: read('items.json'),
  levels: read('levels.json'), rebirth: read('rebirth.json'), npcs: read('npcs.json'),
  fishing: read('fishing.json'), helper: read('helper.json'),
  festivals: read('festivals.json'),
  whatsnew: read('whatsnew.json')
});

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

function makeState(overrides = {}) {
  const s = createNewState(data, { username: 'fest-test', slot: 0 });
  s.time = { day: 14, season: 0, minutes: 8 * 60 };
  s.inventory.crops = { turnip: 8 };
  s.inventory.fish = {};
  s.inventory.forage = {};
  s.festivals = { claimed: [] };
  return { ...s, ...overrides };
}

console.log('--- seasonal festivals (Phase 17) ---');

try {
  // ---- 1. Table shape (all numbers live in data/festivals.json) ----------
  eq(data.festivals.dayOfMonth, 14, 'festivals happen on day 14');
  eq(data.festivals.seasons.length, 4, 'one festival per season');
  for (const f of data.festivals.seasons) {
    ok(f.name && f.entry?.qty > 0 && f.rewardCash > 0, `${f.name} has entry + cash reward`);
    ok(Array.isArray(f.rewardItems) && f.rewardItems.length > 0, `${f.name} grants item rewards`);
    ok(f.lines && Object.keys(f.lines).length >= 3, `${f.name} has villager lines`);
  }
  eq(data.festivals.seasons.map((f) => f.season), [0, 1, 2, 3], 'seasons are indexed 0..3');

  // ---- 2. festivalForDay / absolute-day math -----------------------------
  const dps = data.config.time.daysPerSeason;
  eq(Festivals.festivalForDay(data, 13).name, 'Spring Seedling Fair', 'index 13 (day 14) = spring festival');
  eq(Festivals.festivalForDay(data, dps + 13).name, 'Summer Fishing Derby', 'index 41 = summer festival');
  eq(Festivals.festivalForDay(data, 2 * dps + 13).name, 'Autumn Harvest Potluck', 'index 69 = autumn festival');
  eq(Festivals.festivalForDay(data, 3 * dps + 13).name, 'Winter Lantern Fair', 'index 97 = winter festival');
  eq(Festivals.festivalForDay(data, 4 * dps + 13).name, 'Spring Seedling Fair', 'year 2 loops back to spring');
  eq(Festivals.festivalForDay(data, 12), null, 'index 12 (day 13) is not a festival');
  eq(Festivals.festivalForDay(data, 14), null, 'index 14 (day 15) is not a festival');
  eq(Festivals.festivalForDay(data, 0), null, 'day 0 is not a festival');

  // ---- 3. countEntry across slots ----------------------------------------
  const s = makeState();
  eq(Festivals.countEntry(s, data, { entry: { slot: 'crops', itemId: 'turnip', qty: 8 } }), 8, 'crops counted by item');
  s.inventory.fish = { carp: 2, bass: 1 };
  eq(Festivals.countEntry(s, data, { entry: { slot: 'fish', qty: 3 } }), 3, 'fish counted across species');
  s.inventory.forage = { flower: 2, herb: 3 };
  eq(Festivals.countEntry(s, data, { entry: { slot: 'forage', qty: 5 } }), 5, 'forage counted across kinds');

  // ---- 4. Claim rules -----------------------------------------------------
  const claimState = makeState();
  const good = Festivals.claim(claimState, data);
  eq(good.ok, true, 'claim succeeds with the entry in hand');
  eq(good.cash, 300, 'spring reward pays 300 g');
  eq(claimState.cash, 150 + 300, 'cash is added to the purse');
  eq(claimState.inventory.seeds.carrot, 2, 'carrot seeds granted');
  eq(claimState.inventory.crops.turnip, 8, 'entry crops are NOT consumed');
  ok(claimState.festivals.claimed.includes(13), 'claim is recorded by 0-based absolute day');
  const again = Festivals.claim(claimState, data);
  eq(again.ok, false, 'second claim on the same day fails');
  ok(/already claimed/.test(again.reason), 'duplicate claim explains itself');

  const poor = makeState({ inventory: { ...makeState().inventory, crops: { turnip: 7 } } });
  const noEntry = Festivals.claim(poor, data);
  eq(noEntry.ok, false, 'claim without enough entry fails');
  ok(/Bring 8 Turnips/.test(noEntry.reason), 'missing-entry message names the entry');

  const wrongDay = makeState({ time: { day: 15, season: 0, minutes: 8 * 60 } });
  eq(Festivals.claim(wrongDay, data).ok, false, 'claim on a non-festival day fails');

  // Each season pays the configured table.
  const seasonCash = [300, 400, 600, 500];
  const seasonSlot = ['crops', 'fish', 'crops', 'forage'];
  for (let i = 0; i < 4; i++) {
    const st = makeState({ time: { day: 14, season: i, minutes: 8 * 60 } });
    st.inventory.crops = { turnip: 8, potato: 10 };
    st.inventory.fish = { carp: 3 };
    st.inventory.forage = { flower: 5 };
    const r = Festivals.claim(st, data);
    eq(r.ok, true, `season ${i} claim works (${seasonSlot[i]} entry)`);
    eq(r.cash, seasonCash[i], `season ${i} pays ${seasonCash[i]} g`);
  }

  // ---- 5. boothView + nextFestival ---------------------------------------
  const viewActive = Festivals.boothView(makeState(), data);
  eq(viewActive.active, true, 'booth is active on festival day');
  eq(viewActive.ready, true, '8/8 turnips makes the claim button ready');
  const viewClosed = Festivals.boothView(makeState({ time: { day: 15, season: 0, minutes: 8 * 60 } }), data);
  eq(viewClosed.active, false, 'booth is closed off-season');
  eq(viewClosed.next.name, 'Summer Fishing Derby', 'closed booth points at the next festival');
  eq(viewClosed.next.day, 14, 'next festival is day 14');
  const viewClaimed = Festivals.boothView(makeState({ festivals: { claimed: [13] } }), data);
  eq(viewClaimed.claimed, true, 'booth shows the claimed state');
  eq(viewClaimed.ready, false, 'claimed booth is not ready again');

  // ---- 6. Sanitize: junk claim history is repaired ------------------------
  const dirty = sanitizeState(data, {
    ...createNewState(data, { username: 'fest-dirty', slot: 1 }),
    festivals: { claimed: [14, 'x', -3, 14.7, null, 999] }
  });
  eq(dirty.festivals.claimed, [14, 14, 999].sort((a, b) => a - b).filter((v, i, arr) => arr.indexOf(v) === i),
    'non-numeric and past claims are dropped, valid days kept sorted');
  const noFestivals = sanitizeState(data, createNewState(data, { username: 'fest-none', slot: 2 }));
  eq(noFestivals.festivals.claimed, [], 'missing festivals field defaults to an empty list');
  const capped = sanitizeState(data, {
    ...createNewState(data, { username: 'fest-cap', slot: 3 }),
    festivals: { claimed: Array.from({ length: 200 }, (_, i) => i + 1) }
  });
  eq(capped.festivals.claimed.length, 120, 'claim history is capped');
  eq(capped.festivals.claimed[119], 200, 'the newest claims survive the cap');

  // ---- 7. Game integration: claim + booth gate ---------------------------
  const g = new Game(data, makeState());
  const toasts = [];
  g.on('toast', (t) => toasts.push(t));
  eq(g.claimFestival(), true, 'game.claimFestival pays out');
  eq(g.s.cash, 450, 'game claim added 300 g to 150');
  ok(toasts.some((t) => /Spring Seedling Fair claimed/.test(t)), 'claim toast names the festival');
  eq(g.claimFestival(), false, 'game.claimFestival refuses a duplicate');

  // Booth gate: stand below the booth tiles (56,23) facing up.
  const gate = new Game(data, makeState({ time: { day: 15, season: 0, minutes: 8 * 60 } }));
  const gateToasts = [];
  const gatePanels = [];
  gate.on('toast', (t) => gateToasts.push(t));
  gate.on('panel', (p) => gatePanels.push(p));
  gate.s.player = { x: 56.5, y: 24.5, dir: 'up' };
  eq(gate.interact(), true, 'interact at the closed booth still returns true (toast, not a swing)');
  eq(gatePanels.length, 0, 'closed booth does not open the panel');
  ok(gateToasts.some((t) => /booth is closed/.test(t)), 'closed booth shows the quiet toast');
  ok(gateToasts.some((t) => /Summer Fishing Derby is Day 14/.test(t)), 'toast names the next festival day');

  const open = new Game(data, makeState());
  const openPanels = [];
  open.on('panel', (p) => openPanels.push(p));
  open.s.player = { x: 56.5, y: 24.5, dir: 'up' };
  eq(open.interact(), true, 'interact at the open booth returns true');
  eq(openPanels, ['festival'], 'open booth emits the festival panel');

  // ---- 8. Morning toast on sleep into a festival -------------------------
  const sleeper = new Game(data, makeState({ time: { day: 13, season: 0, minutes: 25 * 60 } }));
  const sleepToasts = [];
  sleeper.on('toast', (t) => sleepToasts.push(t));
  sleeper.sleep();
  ok(sleepToasts.some((t) => /Spring Seedling Fair today/.test(t)),
    'sleeping into day 14 announces the festival');

  // ---- 9. Endgame plot materials gate (approved table) -------------------
  const glade = data.plots.find((p) => p.id === 5);
  const south = data.plots.find((p) => p.id === 6);
  eq(glade.materials, { wood: 60, stone: 40, fiber: 30 }, 'Eastwood Glade material cost');
  eq(south.materials, { wood: 80, stone: 60, fiber: 40 }, 'Southmere Farm material cost');
  const buyer = new Game(data, makeState({
    level: 13, cash: 500000,
    resources: { wood: 59, stone: 40, fiber: 30 }
  }));
  const buyToasts = [];
  buyer.on('toast', (t) => buyToasts.push(t));
  eq(buyer.buyExpansion(5), false, 'materials short => purchase fails');
  ok(buyToasts.some((t) => /also needs/.test(t)), 'shortage toast names the missing materials');
  buyer.s.resources = { wood: 60, stone: 40, fiber: 30 };
  buyer.s.cash = 500000;
  eq(buyer.buyExpansion(5), true, 'with gold + materials the plot is bought');
  ok(buyer.s.expansions.includes(5), 'plot 5 recorded as owned');
  eq(buyer.s.resources, { wood: 0, stone: 0, fiber: 0 }, 'materials are spent on purchase');

  console.log(`FESTIVALS: ${checks} ASSERTIONS PASSED\n`);
} finally {
  // nothing global to restore
}
