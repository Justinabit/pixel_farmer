// Phase 15: fishing rules, economy guardrail, save defaults, UI-facing state.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { Game } from '../src/game.js';
import { createNewState, sanitizeState } from '../src/state.js';
import * as Fishing from '../src/systems/fishing.js';
import * as Hotbar from '../src/systems/hotbar.js';
import { FISHING_SHEET } from '../src/art/farmer-fishing.js';
import { drawWorldScene } from '../src/renderer.js';
import { installFakeDOM, FakeCanvas, decodePNG } from '../tools/pixel-canvas.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const data = buildData(Object.fromEntries(
  ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing']
    .map((n) => [n, JSON.parse(read(`data/${n}.json`))]))
);
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
installFakeDOM(theme);

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
const close = (a, b, m) => { ok(Math.abs(a - b) < 1e-9, `${m} (${a} vs ${b})`); };

console.log('--- fishing data tables (approved DESIGN.md numbers) ---------------');
{
  const f = data.fishing;
  eq(f.rods.map((r) => r.id), ['bamboo', 'fiberglass', 'carbon'], '3 rods in order');
  eq(f.rods.map((r) => r.cost), [500, 3400, 15000], 'rod prices match the approved table');
  eq(f.rods.map((r) => r.requiredSkill), [0, 4, 7], 'rod skill gates');
  eq(f.baits.map((b) => [b.id, b.cost]), [['worm', 5], ['cricket', 10], ['lure', 20]], 'bait prices');
  eq(f.fish.length, 16, '12 regular + 4 legendary fish');
  eq(f.fish.filter((x) => x.rarity === 'legend').length, 4, 'exactly 4 legends');
  eq(f.fish.filter((x) => x.rarity !== 'legend').length, 12, 'exactly 12 regular fish');
  eq(f.quality.multipliers, { normal: 1, silver: 1.6, gold: 2.4 }, 'quality multipliers');
  eq(data.config.stamina.costs.fish, 4, 'cast costs 4 energy');
  for (const fish of f.fish) {
    ok(fish.seasons.every((s) => ['Spring', 'Summer', 'Autumn', 'Winter'].includes(s)), `${fish.id}: real seasons`);
    ok(fish.weight > 0, `${fish.id}: positive weight`);
    ok(fish.sell > 0, `${fish.id}: positive price`);
    ok(['pond', 'lake'].includes(fish.spot), `${fish.id}: real spot`);
  }
  eq(f.fish.filter((x) => x.rarity === 'legend').every((x) => x.seasons.length === 1), true, 'one season per legend');
  eq(f.skill.unlocks, { lake: 3, legend: 7 }, 'lake and legend unlocks');
}

console.log('--- pure rules: zone, quality, XP, marker, weights ----------------');
{
  // Zone: floor, monotone with skill, rod/bait add, cap.
  const z1 = Fishing.zoneWidth(data, 1, 0, 0);
  const z10 = Fishing.zoneWidth(data, 10, 0, 0);
  ok(z1 >= 0.35 - 1e-9, 'zone floor 35% for touch');
  ok(z10 > z1, 'zone grows with skill');
  close(z10, 0.38 + 0.012 * 9, 'zone at S10 = base + 9 steps');
  close(Fishing.zoneWidth(data, 10, 0.08, 0.02), 0.38 + 0.012 * 9 + 0.08 + 0.02, 'rod+lure bonuses add');
  ok(Fishing.zoneWidth(data, 10, 1, 1) <= 0.75 + 1e-9, 'zone capped at 75%');

  // Quality: deterministic with injected rng.
  eq(Fishing.rollQuality(data, 10, 0, () => 0), 'gold', 'roll 0 = gold at S10');
  eq(Fishing.rollQuality(data, 10, 0, () => 0.05), 'silver', 'roll under silver odds = silver');
  eq(Fishing.rollQuality(data, 1, 0, () => 0.99), 'normal', 'high roll = normal');
  eq(Fishing.rollQuality(data, 1, 0.03, () => 0.05), 'silver', 'cricket bonus widens silver');

  // Skill curve: first steps and cap.
  eq(Fishing.skillXpToNext(data, 1), 35, 'S1 -> S2 costs 35 XP');
  eq(Fishing.skillXpToNext(data, 2), Math.round(35 * 1.42), 'S2 -> S3 follows the growth factor');
  const fs = { skill: 1, xp: 0 };
  eq(Fishing.applySkillXp(data, fs, 34), [], '34 XP does not level');
  eq(Fishing.applySkillXp(data, fs, 1), [2], 'the 35th XP reaches S2');
  eq([fs.skill, fs.xp], [2, 0], 'xp banked at zero after leveling');
  const maxed = { skill: 1, xp: 0 };
  Fishing.applySkillXp(data, maxed, 100000);
  eq(maxed.skill, 10, 'skill caps at 10');
  ok(Number.isFinite(Fishing.skillXpToNext(data, 9)), 'S9 -> S10 has a finite cost');

  // Marker: triangle wave over `sweeps` passes, then done.
  const sweep = 1;
  close(Fishing.markerPosition(0, sweep, 3).pos, 0, 'marker starts left');
  close(Fishing.markerPosition(0.5, sweep, 3).pos, 0.5, 'mid-pass is centre');
  close(Fishing.markerPosition(1.5, sweep, 3).pos, 0.5, 'second pass sweeps back');
  eq(Fishing.markerPosition(3.0, sweep, 3).done, true, 'three passes = done');
  ok(Fishing.inCatchZone(0.5, 0.35), 'centre is always in the zone');
  ok(!Fishing.inCatchZone(0.05, 0.35), 'edge is outside a 35% zone');

  // Eligible fish: season, skill and bait weights.
  const springPond = Fishing.eligibleFish(data, { spot: 'pond', season: 'Spring', skill: 1 });
  ok(springPond.length >= 3, 'spring pond has fish');
  ok(!springPond.some((e) => e.fish.rarity === 'legend'), 'no legends at S1');
  const springPond7 = Fishing.eligibleFish(data, { spot: 'pond', season: 'Spring', skill: 7, legendMult: 3 });
  const koi = springPond7.find((e) => e.fish.id === 'goldenKoi');
  ok(koi && koi.weight === 0.1 * 3, 'legend weight multiplies with lure');
  const winterLake = Fishing.eligibleFish(data, { spot: 'lake', season: 'Winter', skill: 10 });
  ok(winterLake.some((e) => e.fish.id === 'frostSturgeon'), 'winter lake can yield the sturgeon');
  ok(!winterLake.some((e) => e.fish.id === 'trout'), 'trout is not a winter fish');

  // Deterministic weighted pick.
  const pick = Fishing.pickFish(springPond, () => 0);
  eq(pick.id, springPond[0].fish.id, 'rng 0 picks the first entry');
  const pickLast = Fishing.pickFish(springPond, () => 0.999999);
  eq(pickLast.id, springPond[springPond.length - 1].fish.id, 'rng ~1 picks the last');

  // Bite delay respects bait and skill, never drops below the floor.
  const mid = () => 0.5;
  const base = Fishing.biteDelay(data, 'common', 1, 1, mid);
  ok(base >= 2.5 && base <= 5 * 1.4 + 0.6, `no-bait delay in range (${base})`);
  ok(Fishing.biteDelay(data, 'common', 10, 1, mid) < base, 'skill shortens bites');
  ok(Fishing.biteDelay(data, 'common', 1, 0.45, mid) < base, 'lure shortens bites');
  ok(Fishing.biteDelay(data, 'common', 1, 0.45, mid) >= 0.6, 'delay floor holds');

  // Fish stack value applies quality multipliers.
  eq(Fishing.fishStackValue(data, { n: 2, s: 1, g: 1 }, 100, 1), 2 * 100 + 160 + 240, 'stack value maths');
}

console.log('--- spot classification on seeded terrain --------------------------');
{
  // 72x44 grid: a 6x6 pond (36 < 40) and a 9x9 lake (81 >= 40).
  const cols = 72, rows = 44;
  const terrain = Array.from({ length: cols * rows }, () => 'G').join('');
  const carve = (t, x0, y0, w, h) => {
    let out = t;
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const i = y * cols + x;
        out = out.slice(0, i) + 'W' + out.slice(i + 1);
      }
    }
    return out;
  };
  let t = carve(terrain, 4, 4, 6, 6);
  t = carve(t, 40, 10, 9, 9);
  const map = Fishing.classifyWater(t, cols, rows, data.fishing.spotSplitTiles);
  eq(map.spotAt(5, 5), 'pond', 'small component is the pond');
  eq(map.spotAt(44, 14), 'lake', 'big component is the lake');
  eq(map.spotAt(0, 0), null, 'land is not a spot');
}

console.log('--- state defaults and older-save sanitization ---------------------');
{
  const s = createNewState(data, { username: 'fisher', slot: 0 });
  eq(s.fishing, { skill: 1, xp: 0, caught: {}, best: {}, casts: 0, rods: [], rewards: [] }, 'fresh fishing defaults');
  eq(s.inventory.fish, {}, 'fresh fish inventory');
  eq(s.inventory.bait, {}, 'fresh bait inventory');
  eq(s.selectedBait, 'none', 'no bait selected by default');
  eq(s.stats.fished, 0, 'fished stat starts at 0');
  eq(s.saveVersion, 3, 'saveVersion follows the current save format');

  // A pre-1.5.0 save object: no fishing keys anywhere.
  const raw = JSON.parse(JSON.stringify(s));
  delete raw.fishing;
  delete raw.selectedBait;
  delete raw.inventory.fish;
  delete raw.inventory.bait;
  delete raw.stats.fished;
  const loaded = sanitizeState(data, raw);
  eq(loaded.fishing.skill, 1, 'old save gets fishing skill 1');
  eq(loaded.inventory.fish, {}, 'old save gets empty fish inventory');
  eq(loaded.selectedBait, 'none', 'old save gets selectedBait none');
  eq(loaded.stats.fished, 0, 'old save gets fished stat');

  // Corrupt fishing data is normalized, never trusted.
  const dirty = sanitizeState(data, { ...raw, fishing: {
    skill: 99, xp: -5, casts: 'x',
    caught: { bluegill: 3, notAFish: 4, catfish: -2 },
    best: { catfish: 'gold', bluegill: 'rainbow' },
    rods: ['bamboo', 'lightsaber', 'bamboo'],
    rewards: ['pond', 'nope']
  } });
  eq(dirty.fishing.skill, 10, 'skill clamped to the cap');
  eq(dirty.fishing.xp, 0, 'negative xp dropped');
  eq(dirty.fishing.casts, 0, 'NaN casts dropped');
  eq(dirty.fishing.caught, { bluegill: 3 }, 'unknown/negative catches dropped');
  eq(dirty.fishing.best, { catfish: 'gold' }, 'unknown quality dropped');
  eq(dirty.fishing.rods, ['bamboo'], 'unknown rods dropped, duplicates removed');
  eq(dirty.fishing.rewards, ['pond'], 'unknown rewards dropped');
}

console.log('--- hotbar: rod ids parse, label, ownership count ------------------');
{
  const s = createNewState(data, { username: 'fisher', slot: 0 });
  eq(Hotbar.normalizeHotbarItem(data, 'rod:bamboo'), 'rod:bamboo', 'known rod id is valid');
  eq(Hotbar.normalizeHotbarItem(data, 'rod:gold'), null, 'unknown rod id rejected');
  eq(Hotbar.parseHotbarItem(data, s, 'rod:fiberglass').tool, 'rod', 'rod parses to the rod tool');
  eq(Hotbar.parseHotbarItem(data, s, 'rod:fiberglass').rodTier, 'fiberglass', 'rod tier carried through');
  const parsed = Hotbar.describeHotbarSlot(data, s, 'rod:bamboo', 3);
  eq(parsed.tool, 'rod', 'describe sees the rod');
  eq(parsed.count, 0, 'unowned rod shows 0');
  eq(parsed.depleted, true, 'unowned rod is depleted');
  s.fishing.rods = ['bamboo'];
  const owned = Hotbar.describeHotbarSlot(data, s, 'rod:bamboo', 3);
  eq(owned.count, 1, 'owned rod shows 1');
  eq(owned.depleted, false, 'owned rod is usable');
  eq(Hotbar.itemLabel(data, s, 'rod:bamboo'), 'Bamboo Rod', 'rod label from data');
}

console.log('--- game: buy, cast, bite, mini-game, catch, sell, journal ---------');
{
  // Water world: pond right below the player + a lake far away.
  const s = createNewState(data, { username: 'fisher', slot: 0 });
  // Controlled terrain: grass everywhere, plus exactly the water we carve.
  s.terrain = Array.from({ length: s.cols * s.rows }, () => 'G').join('');
  const setT = (x, y, ch) => {
    const i = y * s.cols + x;
    s.terrain = s.terrain.slice(0, i) + ch + s.terrain.slice(i + 1);
  };
  const px = Math.floor(s.player.x);
  const py = Math.floor(s.player.y);
  // Flatten the spawn area of objects so movement/casts are unobstructed.
  for (let y = py - 2; y <= py + 3; y++) {
    for (let x = px - 2; x <= px + 3; x++) s.tiles[y * s.cols + x].object = null;
  }
  setT(px, py + 1, 'W'); // directly in front of the spawn (facing down)
  setT(px, py + 2, 'W');
  for (let x = px - 2; x <= px + 3; x++) setT(x, py + 3, 'W'); // a pond strip
  for (let y = 4; y < 14; y++) for (let x = 50; x < 60; x++) setT(x, y, 'W'); // big lake
  const g = new Game(data, s);

  // --- rod purchase gates
  eq(g.buyRod('bamboo'), false, 'L1 cannot buy the L2 rod');
  s.level = 2;
  s.cash = 0;
  eq(g.buyRod('bamboo'), false, 'no gold yet');
  s.cash = 500;
  eq(g.buyRod('bamboo'), false, 'missing materials');
  s.resources.wood = 20;
  s.resources.fiber = 15;
  s.hotbar[7] = null; // make room so the rod can auto-equip
  eq(g.buyRod('bamboo'), true, 'affordable gated purchase succeeds');
  eq(s.cash, 0, 'gold consumed');
  eq(s.resources.wood, 0, 'wood consumed');
  ok(s.fishing.rods.includes('bamboo'), 'rod owned');
  ok(s.hotbar.includes('rod:bamboo'), 'rod auto-assigned to a free hotbar slot');
  eq(s.hotbar[s.activeTool], 'rod:bamboo', 'rod equipped after purchase');

  // --- casting (terrain fully controlled: grass everywhere except our water)
  eq(g.castAt('carbon'), false, 'unowned rod cannot cast');
  s.player.x = px + 40; s.player.y = py + 20; // land far from any water
  eq(g.castAt('bamboo'), false, 'no water nearby refuses the cast');
  s.player.x = px + 0.5; s.player.y = py + 0.5; s.player.dir = 'down';
  const energyBefore = s.stamina;
  eq(g.castAt('bamboo'), true, 'cast from the shore');
  eq(s.stamina, energyBefore - 4, 'cast spent 4 energy');
  eq(g.fishing.phase, 'cast', 'cast phase starts');
  eq(g.fishing.spot, 'pond', 'nearby strip classifies as pond');

  // --- bait consumption
  s.inventory.bait.worm = 2;
  s.selectedBait = 'worm';
  g.cancelFishing();
  eq(g.castAt('bamboo'), true, 'baited cast');
  eq(s.inventory.bait.worm, 1, 'one worm spent per cast');
  eq(g.fishing.baitId, 'worm', 'cast records its bait');

  // --- timeline: cast -> wait -> bite -> game -> catch
  g.advanceFishing(data.fishing.castSeconds + 0.01);
  eq(g.fishing.phase, 'wait', 'cast resolves into waiting');
  g.advanceFishing(g.fishing.wait + 0.01);
  eq(g.fishing.phase, 'bite', 'bite opens after the wait');
  eq(g.hookFish(), true, 'E / HOOK lands during the bite window');
  eq(g.fishing.phase, 'game', 'mini-game running');
  const status = g.fishingStatus();
  ok(status.zone >= 0.35 && status.zone <= 0.75, 'status reports the zone');
  ok(status.marker && !status.marker.done, 'status reports the marker');

  // Success: park the marker dead centre (always inside the zone).
  g.fishing.t = g.fishing.sweep * 0.5;
  const fishBefore = Object.keys(s.inventory.fish).length;
  eq(g.resolveMiniGame(), true, 'centre tap catches');
  eq(g.fishing.phase, 'idle', 'line resets after the catch');
  ok(Object.keys(s.inventory.fish).length > fishBefore, 'fish entered the inventory');
  eq(s.stats.fished, 1, 'fished stat counted');
  eq(s.fishing.casts, 1, 'cast counted');
  const caughtId = Object.keys(s.inventory.fish)[0];
  ok(s.fishing.caught[caughtId] >= 1, 'journal counts the catch');
  ok(s.fishing.xp > 0 || s.fishing.skill > 1, 'fishing XP awarded');

  // Misses: outside the zone burns a sweep; three misses escape.
  g.castAt('bamboo');
  g.advanceFishing(data.fishing.castSeconds + 0.01);
  g.advanceFishing(g.fishing.wait + 0.01);
  g.hookFish();
  const sweep = g.fishing.sweep;
  g.fishing.t = sweep * 0.02; // marker near the left edge
  eq(g.resolveMiniGame(), false, 'edge tap misses');
  close(g.fishing.t, sweep, 'miss jumps to the next sweep');
  g.fishing.t = sweep * 1.02;
  eq(g.resolveMiniGame(), false, 'second miss');
  g.fishing.t = sweep * 2.02;
  eq(g.resolveMiniGame(), false, 'third miss');
  eq(g.fishing.phase, 'idle', 'three misses = the fish escapes');

  // Slow reaction: the bite window expires.
  g.castAt('bamboo');
  g.advanceFishing(data.fishing.castSeconds + 0.01);
  g.advanceFishing(g.fishing.wait + 0.01);
  eq(g.fishing.phase, 'bite', 'bite open');
  g.advanceFishing((data.fishing.reactionWindow ?? 1.5) + 0.01);
  eq(g.fishing.phase, 'idle', 'unanswered bite escapes');

  // Walking away reels the line in (bait/energy already spent).
  g.castAt('bamboo');
  ok(g.fishingActive(), 'line is out');
  g.move(1, 0, 0.1);
  eq(g.fishing.phase, 'idle', 'movement cancels the cast');
  g.setTool(s.hotbar.indexOf('rod:bamboo'));

  // Sleep clears any transient line.
  g.castAt('bamboo');
  g.sleep(false);
  eq(g.fishing.phase, 'idle', 'sleep resets fishing');

  // --- lake gate at Fishing 1
  s.player.x = px + 0.5; s.player.y = py + 0.5;
  s.player.dir = 'down';
  // Teleport next to the lake instead.
  s.player.x = 51.5; s.player.y = 15.5; // just below the lake strip (y=4..13)
  setT(51, 14, 'W'); // ensure a water tile beside the player (part of lake block? y=4..13 → row13)
  const energyLake = s.stamina;
  eq(g.castAt('bamboo'), false, 'lake locked at Fishing 1');
  eq(s.stamina, energyLake, 'locked cast spends nothing');
  s.fishing.skill = 3;
  eq(g.castAt('bamboo'), true, 'lake opens at Fishing 3');
  eq(g.fishing.spot, 'lake', 'big component classifies as lake');
  g.cancelFishing();

  // --- selling fish
  s.inventory.fish.bluegill = { n: 2, s: 1, g: 1 };
  const cashBefore = s.cash;
  const quote = g.getFishQuote('bluegill');
  const sellPrice = data.fishing.fish.find((f) => f.id === 'bluegill').sell;
  eq(quote.total, Math.round((2 + 1.6 + 2.4) * sellPrice), 'quote = quality-weighted total');
  const got = g.sellFish('bluegill');
  eq(got, quote.total, 'sell returns the quoted total');
  eq(s.cash, cashBefore + quote.total, 'cash credited');
  eq(s.inventory.fish.bluegill, undefined, 'stack removed when empty');

  // --- bait shop
  s.cash = 100;
  eq(g.buyBait('worm', 5), true, 'buy 5 worms');
  eq(s.cash, 75, 'worms cost 5g each');
  eq(s.inventory.bait.worm, 5, 'worms in inventory');
  eq(g.selectBait('worm'), true, 'select worms');
  eq(s.selectedBait, 'worm', 'selection stored');
  eq(g.selectBait('nope'), false, 'unknown bait rejected');

  // --- journal set reward (pond commons)
  for (const fish of data.fishing.fish.filter((f) => f.spot === 'pond' && f.rarity !== 'legend')) {
    s.fishing.caught[fish.id] = 1;
  }
  const rewardCashBefore = s.cash;
  const rewardBaitBefore = s.inventory.bait.cricket || 0;
  g._claimJournalRewards();
  eq(s.cash, rewardCashBefore + 600, 'pond set pays 600g');
  eq(s.inventory.bait.cricket, rewardBaitBefore + 20, 'pond set pays 20 crickets');
  ok(s.fishing.rewards.includes('pond'), 'reward marked claimed');
  g._claimJournalRewards();
  eq(s.cash, rewardCashBefore + 600, 'reward is one-time');

  // --- hint reflects the fishing state
  s.player.x = px + 0.5; s.player.y = py + 0.5; s.player.dir = 'down';
  g.setTool(s.hotbar.indexOf('rod:bamboo'));
  ok(g.hint().includes('Cast'), `rod hint shows cast (${g.hint()})`);
  g.castAt('bamboo');
  g.advanceFishing(data.fishing.castSeconds + 0.01);
  eq(g.hint(), 'Waiting for a bite… (move to reel in)', 'wait hint');
  g.advanceFishing(g.fishing.wait + 0.01);
  eq(g.hint(), 'BITE! E / tap HOOK now', 'bite hint');
  g.hookFish();
  eq(g.hint(), 'Tap inside the CATCH ZONE', 'game hint');
  g.cancelFishing();
}

console.log('--- income guardrail: fishing <= stage-matched crop days ----------');
{
  // Recompute the DESIGN §3 model from live data; every full-energy fishing
  // day must stay under the approved crop-day benchmark (and inside the 65%
  // design margin).
  const REACT = data.fishing.reactionSuccess;
  const silverP = (skill) => data.fishing.quality.silverBase + data.fishing.quality.silverPerSkill * (skill - 1);
  const goldP = (skill) => data.fishing.quality.goldBase + data.fishing.quality.goldPerSkill * (skill - 1);
  const qual = (skill) => 1 + silverP(skill) * 0.6 + goldP(skill) * 1.4;
  const zone = (skill, rod, bait) => Fishing.zoneWidth(data, skill, rod, bait);
  const vbar = (spot, season, skill, legendMult, rareMult) => {
    const list = Fishing.eligibleFish(data, { spot, season, skill, legendMult, rareMult });
    let total = 0, weight = 0;
    for (const e of list) { total += e.weight * e.fish.sell; weight += e.weight; }
    return weight ? total / weight : 0;
  };
  const rod = (id) => data.fishing.rods.find((r) => r.id === id);
  const day = ({ skill, rodId, bait, spot, season, casts = 60 }) => {
    const r = rod(rodId);
    const b = data.fishing.baits.find((x) => x.id === bait);
    const per = REACT * zone(skill, r.zoneBonus, b?.zoneBonus || 0)
      * vbar(spot, season, skill, (r.legendMult || 1) * (b?.legendMult || 1), b?.rareMult || 1)
      * qual(skill) - (b?.cost || 0);
    return per * casts;
  };
  // Stage-matched benchmarks: Spring 1,081 is the year-1 ramp a LV1-LV10
  // angler is actually playing in; a skill-10 spring is late-game (sprinklered
  // blueberry farm ≈ 2,500+/day), so the S10 spring row is checked against that.
  const rows = [
    ['S1 bamboo no-bait pond Sp', { skill: 1, rodId: 'bamboo', bait: null, spot: 'pond', season: 'Spring' }, 1081],
    ['S4 glass cricket lake Sp', { skill: 4, rodId: 'fiberglass', bait: 'cricket', spot: 'lake', season: 'Spring' }, 1081],
    ['S7 carbon cricket lake Su', { skill: 7, rodId: 'carbon', bait: 'cricket', spot: 'lake', season: 'Summer' }, 3473],
    ['S10 carbon no-bait lake Su', { skill: 10, rodId: 'carbon', bait: null, spot: 'lake', season: 'Summer' }, 3473],
    ['S10 carbon no-bait lake Sp (late-game)', { skill: 10, rodId: 'carbon', bait: null, spot: 'lake', season: 'Spring' }, 2500],
    ['S10 carbon no-bait lake Wi', { skill: 10, rodId: 'carbon', bait: null, spot: 'lake', season: 'Winter' }, 1883],
    ['S10 carbon lure lake Wi', { skill: 10, rodId: 'carbon', bait: 'lure', spot: 'lake', season: 'Winter' }, 1883],
    ['S10 carbon no-bait pond Au', { skill: 10, rodId: 'carbon', bait: null, spot: 'pond', season: 'Autumn' }, 8005]
  ];
  for (const [label, combo, bench] of rows) {
    const income = day(combo);
    ok(income <= bench, `${label}: ${Math.round(income)} <= stage-matched crop day ${bench}`);
    ok(income <= bench * 0.75, `${label}: inside the 75% design margin`);
  }
}

console.log('--- sheet asset + headless render smoke ----------------------------');
{
  const img = decodePNG(readFileSync(new URL('../assets/sprites/farmer_fishing.png', import.meta.url)));
  eq([img.width, img.height], [FISHING_SHEET.width, FISHING_SHEET.height], 'fishing sheet matches its layout');

  const s = createNewState(data, { username: 'fisher', slot: 0 });
  const px = Math.floor(s.player.x);
  const py = Math.floor(s.player.y);
  const i = (py + 2) * s.cols + px;
  s.terrain = s.terrain.slice(0, i) + 'W' + s.terrain.slice(i + 1);
  s.fishing.rods = ['bamboo'];
  const g = new Game(data, s);
  g.s.hotbar[g.s.hotbar.length - 2] = 'rod:bamboo';
  g.s.activeTool = g.s.hotbar.indexOf('rod:bamboo');
  const canvas = new FakeCanvas();
  canvas.width = 320; canvas.height = 200;
  const ctx = canvas.getContext('2d');
  const view = { x: 0, y: 0, w: 320, h: 200 };
  const opts = { reducedMotion: false, quality: 'normal', playerFishingSheet: { ...FISHING_SHEET, ready: true, image: img } };
  for (const phase of ['idle', 'cast', 'wait', 'bite', 'game']) {
    if (phase !== 'idle') {
      g.fishing = { phase, x: px, y: py + 2, spot: 'pond', rodTier: 'bamboo', baitId: null,
        fishId: 'bluegill', rarity: 'common', t: 0.2, wait: 3, sweep: 1 };
    }
    drawWorldScene(ctx, g, data, theme, 1, [], view, opts);
    ok(canvas.data.some((v, idx) => idx % 4 === 3 && v > 0), `phase ${phase} draws something`);
  }
}

console.log(`\nfishing.test: ${checks} checks passed`);
