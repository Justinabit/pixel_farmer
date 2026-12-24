// =============================================================================
// Game core: ALL state mutations live here. Completely DOM-free so the exact
// same code runs in the browser and in tests/loop.test.mjs.
// The UI layer only listens to emitted events and calls these public methods.
//
// Core loop (Stardew-style): clear the overgrown land -> till -> plant ->
// water -> sleep -> harvest -> sell / compost -> upgrade -> expand -> rebirth.
// =============================================================================

import { formatMoney, clamp, randInt, seededRandom } from './util.js';
import { isBlockingObject, spawnDailyForage } from './world.js';
import * as Festivals from './systems/festivals.js';
import * as Animals from './systems/animals.js';
import * as Time from './systems/time.js';
import * as Growth from './systems/growth.js';
import * as Economy from './systems/economy.js';
import * as Leveling from './systems/leveling.js';
import * as Rebirth from './systems/rebirth.js';
import * as Compost from './systems/compost.js';
import * as Sprinklers from './systems/sprinklers.js';
import * as Requests from './systems/requests.js';
import * as Journal from './systems/journal.js';
import * as Weather from './systems/weather.js';
import * as Hotbar from './systems/hotbar.js';
import { actionTiming, ANIMATED_TOOLS } from './systems/tool-action.js';
import { createVillagers } from './systems/villagers.js';
import { createHelper } from './systems/helper.js';
import { levelCap, maxEnergy } from './systems/progression.js';
import * as Fishing from './systems/fishing.js';

const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

// goal stat name -> cumulative stat field on state.stats
const GOAL_STAT = {
  cleared: 'cleared', tilled: 'tilled', planted: 'planted', watered: 'watered',
  harvested: 'totalHarvested', earned: 'totalEarned', chopped: 'chopped',
  mined: 'mined', foraged: 'foraged'
};

export class Game {
  constructor(data, state) {
    this.data = data;
    this.state = state;
    this.config = data.config;
    this._listeners = new Map();
    this.autosaveTimer = 0;
    this.toolAction = null; // transient: never included in s / toJSON()
    this._applyingToolAction = false;
    // Phase 15: transient cast/bite/mini-game timeline (skill + catches live
    // in s.fishing and are saved; this block never is).
    this.fishing = {
      phase: 'idle', x: 0, y: 0, spot: null, rodTier: null, baitId: null,
      fishId: null, rarity: 'common', t: 0, wait: 0, sweep: 0
    };
    this._waterMap = null; // lazily built spot classification for this terrain
    this.villagers = createVillagers(this);
    this.helper = createHelper(this);
    if (!Array.isArray(state.hotbar)) state.hotbar = Hotbar.defaultHotbar(data, state);
    if (!state.requests.length) state.requests = Requests.generateDaily(state, data);
  }

  // ---- tiny event bus -----------------------------------------------------
  on(name, fn) {
    if (!this._listeners.has(name)) this._listeners.set(name, []);
    this._listeners.get(name).push(fn);
    return this;
  }
  emit(name, payload) {
    for (const fn of this._listeners.get(name) || []) {
      try { fn(payload); } catch (err) { console.error(`[PixelFarmer] ${name} listener failed`, err); }
    }
  }
  get s() { return this.state; }

  // ---- read helpers -------------------------------------------------------
  tile(x, y) {
    const s = this.s;
    if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) return null;
    return s.tiles[y * s.cols + x];
  }
  terrainAt(x, y) {
    const s = this.s;
    if (x < 0 || y < 0 || x >= s.cols || y >= s.rows) return null;
    return s.terrain[y * s.cols + x];
  }
  isTillable(x, y) {
    const plot = this.data.plotAt(x, y);
    if (!plot || !this.s.expansions.includes(plot.id)) return false;
    const ch = this.terrainAt(x, y);
    if (ch !== 'G' && ch !== 'D') return false;
    const t = this.tile(x, y);
    return !!t && !t.object;
  }
  absoluteDay() { return Time.absoluteDay(this.s, this.data); }
  seasonName() { return Time.seasonName(this.s, this.data); }
  multiplier() { return Economy.multiplier(this.data, this.s); }
  maxEnergy() { return maxEnergy(this.data, this.s); }
  levelCap() { return levelCap(this.data, this.s); }
  canRebirth() { return Rebirth.canRebirth(this.data, this.s); }
  weatherLabel() { return Weather.label(this.s.weather); }

  facingTile() {
    const p = this.s.player;
    const [dx, dy] = DIRS[p.dir] || DIRS.down;
    return { x: Math.floor(p.x) + dx, y: Math.floor(p.y) + dy };
  }

  get npcs() { return this.villagers.actors; }
  get helperActor() { return this.helper.actor; }
  npcAt(x, y) {
    return this.npcs.find(n => Math.floor(n.x) === x && Math.floor(n.y) === y) || null;
  }
  setDialogueNpc(id) { this.villagers.setDialogue(id); }
  setReducedMotion(value) { this.villagers.setReducedMotion(value); }

  blocked(x, y) {
    const fx = Math.floor(x), fy = Math.floor(y);
    if (this.villagers.occupied(x, y)) return true;
    if (this.data.isSolid(fx, fy)) return true;
    if (this.terrainAt(fx, fy) === 'W') return true;
    const t = this.tile(fx, fy);
    return !!(t && t.object && isBlockingObject(t.object.kind, this.data));
  }

  move(dx, dy, dt) {
    if (this.toolAction || (!dx && !dy) || !Number.isFinite(dt) || dt <= 0) return;
    // Walking away with a line out reels it in: bait and energy are already spent.
    if (this.fishing.phase !== 'idle') this._cancelFishing('move');
    const p = this.s.player;
    const speed = this.config.player.speed;
    const len = Math.hypot(dx, dy) || 1;
    const vx = (dx / len) * speed * dt;
    const vy = (dy / len) * speed * dt;
    if (Math.abs(dx) >= Math.abs(dy)) p.dir = dx > 0 ? 'right' : 'left';
    else p.dir = dy > 0 ? 'down' : 'up';
    // Swept small steps prevent walking through a live villager at low Hz.
    const steps = Math.max(1, Math.ceil(Math.hypot(vx, vy) / 0.1));
    for (let i = 0; i < steps; i++) {
      if (!this.blocked(p.x + vx / steps, p.y)) p.x += vx / steps;
      if (!this.blocked(p.x, p.y + vy / steps)) p.y += vy / steps;
    }
    p.x = clamp(p.x, 1.1, this.s.cols - 1.1);
    p.y = clamp(p.y, 1.1, this.s.rows - 1.1);
  }

  tick(dt) {
    this.villagers.update(dt);
    this.helper.update(dt);
    this.advanceToolAction(dt);
    this.advanceFishing(dt);
    if (Time.advanceClock(this.s, this.data, dt)) {
      // Phase 22: the host may route the forced 2:00 AM sleep through the
      // cutscene director (condensed Type 2). Without the hook the old
      // synchronous sleep(true) runs exactly as before.
      if (typeof this.onAutoSleep === 'function') this.onAutoSleep();
      else this.sleep(true);
      return;
    }
    this.autosaveTimer += dt;
    if (this.autosaveTimer >= this.config.autosaveMinutes * 60) {
      this.autosaveTimer = 0;
      this.emit('autosave');
    }
  }

  // ---- tools / hotbar -----------------------------------------------------
  hotbarSize() { return Hotbar.hotbarSize(this.data); }

  quickSeeds() {
    return Hotbar.defaultQuickSeeds(this.data, this.s);
  }

  resolveTool() {
    const i = this.s.activeTool;
    if (i === null || i === undefined || i < 0) {
      return { itemId: null, tool: null, seedId: null, fertilizerTier: null, sprinklerTier: null };
    }
    const id = this.s.hotbar?.[i] ?? null;
    return Hotbar.parseHotbarItem(this.data, this.s, id);
  }

  /** A hotbar ID the player may place: the Shovel only once it is bought. */
  _hotbarId(rawItemId) {
    const id = Hotbar.normalizeHotbarItem(this.data, rawItemId);
    return id === 'shovel' && !this.s.shovelOwned ? null : id;
  }

  getHotbar() {
    const size = this.hotbarSize();
    const out = [];
    for (let i = 0; i < size; i++) {
      out.push(Hotbar.describeHotbarSlot(this.data, this.s, this.s.hotbar?.[i] ?? null, i));
    }
    return out;
  }

  _syncSelectionForSlot(id) {
    const parsed = Hotbar.parseHotbarItem(this.data, this.s, id);
    if (parsed.itemId?.startsWith('seed:') && parsed.seedId) this.s.selectedSeed = parsed.seedId;
    if (parsed.itemId?.startsWith('fertilizer:') && parsed.fertilizerTier) {
      this.s.selectedFertilizer = parsed.fertilizerTier;
    }
  }

  unequip() {
    if (this.toolAction) return false;
    if (this.s.activeTool === null) return true;
    this.s.activeTool = null;
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  setTool(i, opts = {}) {
    if (this.toolAction) return false;
    if (i === null || i === -1) return this.unequip();
    const size = this.hotbarSize();
    const idx = clamp(Math.floor(i), 0, size - 1);
    const id = this.s.hotbar?.[idx] ?? null;
    if (!id) {
      this.s.activeTool = null;
      this.emit('sound', 'click');
      this.emit('dirty');
      return true;
    }
    if (idx === this.s.activeTool && opts.toggle !== false) {
      return this.unequip();
    }
    this.s.activeTool = idx;
    this._syncSelectionForSlot(id);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  /** Cycle through non-empty hotbar slots only (used by the touch TOOL button). */
  cycleHotbar(step = 1) {
    if (this.toolAction) return false;
    const size = this.hotbarSize();
    const dir = step >= 0 ? 1 : -1;
    const filled = [];
    for (let i = 0; i < size; i++) {
      if (this.s.hotbar?.[i]) filled.push(i);
    }
    if (!filled.length) {
      this.s.activeTool = null;
      this.emit('toast', 'Hotbar is empty. Open Inventory to assign items.');
      this.emit('sound', 'error');
      this.emit('dirty');
      return false;
    }
    const cur = this.s.activeTool;
    let next;
    if (cur === null || cur === undefined || !filled.includes(cur)) {
      next = dir > 0 ? filled[0] : filled[filled.length - 1];
    } else {
      const pos = filled.indexOf(cur);
      next = filled[(pos + dir + filled.length) % filled.length];
    }
    return this.setTool(next, { toggle: false });
  }

  findHotbarSlot(rawItemId) {
    const id = Hotbar.normalizeHotbarItem(this.data, rawItemId);
    if (!id || !Array.isArray(this.s.hotbar)) return -1;
    return this.s.hotbar.indexOf(id);
  }

  equipHotbarItem(rawItemId) {
    if (this.toolAction) return false;
    const id = this._hotbarId(rawItemId);
    if (!id) return false;
    const existing = this.findHotbarSlot(id);
    if (existing >= 0) return this.setTool(existing, { toggle: false });
    const free = this.s.hotbar.findIndex((s) => !s);
    if (free >= 0) {
      this.s.hotbar[free] = id;
      this.emit('toast', `Added ${Hotbar.itemLabel(this.data, this.s, id)} to hotbar slot ${free + 1}.`);
      return this.setTool(free, { toggle: false });
    }
    this.emit('toast', `Hotbar is full. Use Put in hotbar to assign ${Hotbar.itemLabel(this.data, this.s, id)}.`);
    this.emit('sound', 'error');
    return false;
  }

  setHotbarSlot(index, rawItemId) {
    if (this.toolAction) return false;
    const size = this.hotbarSize();
    const idx = Math.floor(Number(index));
    if (!Number.isFinite(idx) || idx < 0 || idx >= size) return false;
    if (rawItemId === null || rawItemId === '') return this.clearHotbarSlot(idx);
    const id = this._hotbarId(rawItemId);
    if (!id) {
      this.emit('toast', 'That item cannot be placed in the hotbar.');
      this.emit('sound', 'error');
      return false;
    }
    const label = Hotbar.itemLabel(this.data, this.s, id);
    const existing = this.s.hotbar.indexOf(id);
    if (existing === idx) {
      this.emit('toast', `${label} is already in hotbar slot ${idx + 1}.`);
      return true;
    }
    if (existing >= 0) return this.swapHotbarSlots(existing, idx);
    this.s.hotbar[idx] = id;
    if (this.s.activeTool === idx) this._syncSelectionForSlot(id);
    this.emit('toast', `Put ${label} in hotbar slot ${idx + 1}.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  assignToNextFreeHotbarSlot(rawItemId) {
    if (this.toolAction) return false;
    const id = this._hotbarId(rawItemId);
    if (!id) {
      this.emit('toast', 'That item cannot be placed in the hotbar.');
      this.emit('sound', 'error');
      return false;
    }
    const label = Hotbar.itemLabel(this.data, this.s, id);
    const existing = this.s.hotbar.indexOf(id);
    if (existing >= 0) {
      this.emit('toast', `${label} is already in hotbar slot ${existing + 1}.`);
      this.emit('sound', 'error');
      return false;
    }
    const free = this.s.hotbar.findIndex((s) => !s);
    if (free < 0) {
      this.emit('toast', 'No free hotbar slots. Pick a slot to replace or clear one first.');
      this.emit('sound', 'error');
      return false;
    }
    return this.setHotbarSlot(free, id);
  }

  swapHotbarSlots(fromIndex, toIndex) {
    if (this.toolAction) return false;
    const size = this.hotbarSize();
    const a = Math.floor(Number(fromIndex));
    const b = Math.floor(Number(toIndex));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || a >= size || b >= size) return false;
    if (a === b) return true;
    const itemA = this.s.hotbar[a] ?? null;
    const itemB = this.s.hotbar[b] ?? null;
    if (!itemA && !itemB) return true;
    this.s.hotbar[a] = itemB;
    this.s.hotbar[b] = itemA;
    if (this.s.activeTool === a) this.s.activeTool = b;
    else if (this.s.activeTool === b) this.s.activeTool = a;
    if (itemA && itemB) {
      this.emit('toast', `Swapped slot ${a + 1} (${Hotbar.itemLabel(this.data, this.s, itemA)}) and slot ${b + 1} (${Hotbar.itemLabel(this.data, this.s, itemB)}).`);
    } else if (itemA) {
      this.emit('toast', `Moved ${Hotbar.itemLabel(this.data, this.s, itemA)} to hotbar slot ${b + 1}.`);
    } else {
      this.emit('toast', `Moved ${Hotbar.itemLabel(this.data, this.s, itemB)} to hotbar slot ${a + 1}.`);
    }
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  moveHotbarSlot(fromIndex, toIndex) {
    return this.swapHotbarSlots(fromIndex, toIndex);
  }

  clearHotbarSlot(index) {
    if (this.toolAction) return false;
    const size = this.hotbarSize();
    const idx = Math.floor(Number(index));
    if (!Number.isFinite(idx) || idx < 0 || idx >= size) return false;
    const prev = this.s.hotbar[idx] ?? null;
    if (!prev) return true;
    const label = Hotbar.itemLabel(this.data, this.s, prev);
    this.s.hotbar[idx] = null;
    if (this.s.activeTool === idx) this.s.activeTool = null;
    this.emit('toast', `Cleared ${label} from hotbar slot ${idx + 1}.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  resetHotbar() {
    if (this.toolAction) return false;
    this.s.hotbar = Hotbar.defaultHotbar(this.data, this.s);
    if (this.s.activeTool !== null && !this.s.hotbar[this.s.activeTool]) {
      this.s.activeTool = null;
    } else if (this.s.activeTool !== null) {
      this._syncSelectionForSlot(this.s.hotbar[this.s.activeTool]);
    }
    this.emit('toast', 'Hotbar reset to default layout.');
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  setSelectedSeed(cropId) {
    if (this.toolAction) return false;
    if (!this.data.cropsById[cropId]) return false;
    this.s.selectedSeed = cropId;
    const direct = this.findHotbarSlot(`seed:${cropId}`);
    const bag = this.findHotbarSlot('seed');
    if (direct >= 0) this.s.activeTool = direct;
    else if (bag >= 0) this.s.activeTool = bag;
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  setSelectedFertilizer(tier) {
    if (this.toolAction) return false;
    if (!this.data.items.fertilizers[tier]) return false;
    this.s.selectedFertilizer = tier;
    const direct = this.findHotbarSlot(`fertilizer:${tier}`);
    const bag = this.findHotbarSlot('fertilizer');
    if (direct >= 0) this.s.activeTool = direct;
    else if (bag >= 0) this.s.activeTool = bag;
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  /** True when nothing is equipped (the normal empty-hands state). */
  isEmptyHands() {
    return this.resolveTool().tool === null;
  }

  /** Human-readable label for the currently equipped item, or "Hands". */
  equippedLabel() {
    const i = this.s.activeTool;
    if (i === null || i === undefined || i < 0 || !this.s.hotbar?.[i]) return 'Hands';
    return Hotbar.itemLabel(this.data, this.s, this.s.hotbar[i]);
  }

  aoeTiles(cx, cy, tool) {
    let area = this.config.tools.baseArea;
    const lvl = this.s.upgrades[tool] || 0;
    const ups = this.data.items.toolUpgrades[tool];
    if (lvl > 0 && ups && ups[lvl - 1]) area = ups[lvl - 1].area;
    const out = [];
    const x0 = cx - Math.floor((area.w - 1) / 2);
    const y0 = cy - Math.floor((area.h - 1) / 2);
    for (let y = y0; y < y0 + area.h; y++) {
      for (let x = x0; x < x0 + area.w; x++) out.push({ x, y });
    }
    return out;
  }

  /** The owned tier's area around (cx, cy), turned to run across the farmer. */
  facingArea(cx, cy, tool, dir = this.s.player.dir) {
    const tiles = this.aoeTiles(cx, cy, tool);
    // Areas are written as seen facing up or down. Facing sideways turns them a
    // quarter, so the line always runs across the farmer.
    if (dir !== 'left' && dir !== 'right') return tiles;
    return tiles.map(({ x, y }) => ({ x: cx + (y - cy), y: cy + (x - cx) }));
  }

  // ---- upgraded scythe sweep (Phase 23A) ----------------------------------
  /** Tiles one scythe swing aimed at (cx, cy) covers at the owned tier. */
  scytheTiles(cx, cy, dir = this.s.player.dir) {
    return this.facingArea(cx, cy, 'scythe', dir);
  }

  /**
   * What an upgraded swing aimed at (x, y) would reach. Null for the plain
   * scythe, and when the tile ahead holds something the scythe cannot cut (it
   * then answers the way it always has). Read-only.
   */
  scytheSweepPlan(x, y, dir = this.s.player.dir) {
    if (!(this.s.upgrades.scythe > 0)) return null;
    const cuts = (obj) => this.data.items.objectTools[obj.kind] === 'scythe';
    const ahead = this.tile(x, y)?.object;
    if (ahead && !cuts(ahead)) return null;
    const plan = { tiles: [], ripe: [], weeds: [], withered: [] };
    for (const pos of this.scytheTiles(x, y, dir)) {
      const t = this.tile(pos.x, pos.y);
      if (!t) continue;
      plan.tiles.push(pos);
      if (t.object) { if (cuts(t.object)) plan.weeds.push(pos); }
      else if (t.crop?.withered) plan.withered.push(pos);
      else if (t.crop && Growth.isMature(this.data, t)) plan.ripe.push(pos);
    }
    return plan;
  }

  /** The area to outline in the world while an upgraded scythe is equipped. */
  scythePreview() {
    if (this.resolveTool().tool !== 'scythe') return null;
    const f = this.interactionAtFacing();
    if (f.station || f.npc || f.sprinkler || f.forage) return null;
    return this.scytheSweepPlan(f.x, f.y);
  }

  // ---- shovel (Phase 24B) --------------------------------------------------
  /** The area to outline in the world while the Shovel is equipped. */
  shovelPreview() {
    if (this.resolveTool().tool !== 'shovel') return null;
    const f = this.interactionAtFacing();
    if (f.station || f.npc || f.sprinkler || f.forage) return null;
    return this.digPlan(f.x, f.y);
  }

  /**
   * What one shovel swing aimed at (x, y) would dig up. Null without a Shovel,
   * or when the tile ahead holds an object (that answers the way it always
   * has). Only planted crops are ever listed. Read-only.
   */
  digPlan(x, y, dir = this.s.player.dir, tiles = this.facingArea(x, y, 'shovel', dir)) {
    if (!this.s.shovelOwned || this.tile(x, y)?.object) return null;
    const plan = { tiles: [], crops: [], ask: false };
    for (const pos of tiles) {
      const t = this.tile(pos.x, pos.y);
      if (!t) continue;
      plan.tiles.push(pos);
      const crop = t.crop && !t.object ? this.data.cropsById[t.crop.id] : null;
      if (!crop) continue;
      const stage = t.crop.withered ? 'withered'
        : Growth.isMature(this.data, t) ? 'ripe'
          : Growth.isRegrowing(this.data, t) ? 'regrowing'
            : t.crop.progress > 0 ? 'growing' : 'seedling';
      const ask = this._digNeedsConfirm(t, crop, stage);
      plan.crops.push({ ...pos, id: crop.id, name: crop.name, stage, fertilized: !!t.fert, ask });
      plan.ask = plan.ask || ask;
    }
    return plan;
  }

  /** Ripe and regrowing plants always ask; the rest follows items.json. */
  _digNeedsConfirm(t, crop, stage) {
    if (stage === 'withered') return false;
    if (stage === 'ripe' || stage === 'regrowing') return true;
    const rule = this.data.items.shovel?.confirm || {};
    return (Number.isFinite(rule.moreThanDays) && t.crop.progress > rule.moreThanDays)
      || (Number.isFinite(rule.seedPriceFrom) && crop.seedCost >= rule.seedPriceFrom);
  }

  /** Dig out the crop on one tile. Asks first when it is worth asking about. */
  digCrop(x, y, opts) {
    return this._digSwing(x, y, [{ x, y }], opts);
  }

  /** One shovel swing over the owned tier's area (what E and taps do). */
  digArea(x, y, opts) {
    return this._digSwing(x, y, null, opts);
  }

  _digSwing(x, y, tiles, { dir = this.s.player.dir, approved = null } = {}) {
    if (this.toolAction && !this._applyingToolAction) return 0;
    const plan = this.digPlan(x, y, dir, tiles || this.facingArea(x, y, 'shovel', dir));
    if (!plan) return 0;
    if (plan.ask && !approved) {
      this._askDig(x, y, dir, plan);
      return 0;
    }
    // After a "yes", dig only what was asked about and is still there.
    const crops = approved
      ? plan.crops.filter((c) => approved.some((a) => a.x === c.x && a.y === c.y && a.id === c.id))
      : plan.crops;
    if (!crops.length) {
      this.emit('toast', 'Nothing to dig up.');
      return 0;
    }
    if (!this.spend('dig')) return 0;
    // The soil stays tilled and keeps today's water; seed and fertilizer are gone.
    // A wide patch gets fewer bits per tile, or the spray would hide the dig.
    const wide = crops.length > 3;
    for (const c of crops) {
      const t = this.tile(c.x, c.y);
      // The plant as it looked in the ground, for the toss animation.
      this.emit('fx', {
        x: c.x, y: c.y, kind: 'uproot', dir, crop: c.id, stage: Growth.stageOf(this.data, t),
        withered: c.stage === 'withered', regrowing: c.stage === 'regrowing'
      });
      t.crop = null;
      t.fert = null;
      this.emit('fx', { x: c.x, y: c.y, kind: 'clod', count: wide ? 2 : 4 });
      this.emit('fx', { x: c.x, y: c.y, kind: 'dust', count: wide ? 2 : 3 });
      this.emit('fx', { x: c.x, y: c.y, kind: 'leaf', count: wide ? 1 : 2 });
    }
    const what = crops.length === 1 ? `the ${crops[0].name}` : `${crops.length} plants`;
    const lost = crops.some((c) => c.fertilized) ? ' The fertilizer is lost.' : '';
    this.emit('toast', `Dug up ${what}.${lost}`);
    this.emit('sound', 'dig');
    this.emit('dirty');
    return crops.length;
  }

  _digQuestion(crops) {
    const ripe = crops.filter((c) => c.stage === 'ripe').length;
    const fert = crops.some((c) => c.fertilized);
    if (crops.length === 1) {
      const [c] = crops;
      const what = c.stage === 'ripe' ? `the ripe ${c.name}`
        : c.stage === 'regrowing' ? `the regrowing ${c.name} plant` : `the ${c.name}`;
      const lost = fert ? 'The seed and fertilizer are' : 'The seed is';
      return `Dig up ${what}? ${lost} not returned.${ripe ? ' The Scythe would harvest it instead.' : ''}`;
    }
    const counts = new Map();
    for (const c of crops) counts.set(c.name, (counts.get(c.name) || 0) + 1);
    const list = [...counts].map(([name, n]) => `${n} ${name}`).join(', ');
    return `Dig up ${crops.length} crops: ${list}${ripe ? ` (${ripe} ripe)` : ''}? `
      + `Seeds${fert ? ' and fertilizer' : ''} are not returned.${ripe ? ' The Scythe harvests ripe crops.' : ''}`;
  }

  /** Open the one confirm a swing may need. Nothing changes until it is answered. */
  _askDig(x, y, dir, plan) {
    // Too tired to dig? Say so now instead of asking about a swing that cannot happen.
    if (!this._affords('dig')) {
      this.spend('dig');
      return false;
    }
    const one = plan.crops.length === 1;
    this.emit('confirm', {
      kind: 'dig', x, y, dir,
      crops: plan.crops.map((c) => ({ x: c.x, y: c.y, id: c.id })),
      title: one ? 'Dig up this crop?' : `Dig up ${plan.crops.length} crops?`,
      message: this._digQuestion(plan.crops),
      yes: 'Dig up', no: one ? 'Keep it' : 'Keep them'
    });
    return true;
  }

  /** "Yes" on the dig confirm: play the swing, then dig what was asked about. */
  confirmDig({ x, y, dir, crops }) {
    if (this.toolAction || this.resolveTool().tool !== 'shovel') return false;
    this.toolAction = { tool: 'shovel', x, y, dir, elapsed: 0, struck: false, approved: crops };
    return true;
  }

  useTool(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const { tool, seedId, fertilizerTier, sprinklerTier, rodTier } = this.resolveTool();
    if (!tool) return false;
    if (tool === 'energyDrink') return this.drinkEnergy() > 0;
    if (tool === 'sprinkler') return this.placeSprinklerAt(x, y, sprinklerTier);
    // Rods cast at the shore, not at the facing tile's objects.
    if (tool === 'rod') return this.castAt(rodTier);
    const t = this.tile(x, y);
    if (tool === 'scythe' && this.scytheSweepPlan(x, y)) return this.sweep(x, y);
    if (t && t.object) return this.clearObject(x, y, tool);
    if (!this._applyingToolAction) this.emit('fx', { kind: 'swing', tool });
    switch (tool) {
      case 'hoe': return this.till(x, y);
      case 'wateringCan': return this.water(x, y);
      case 'seed': return this.plant(x, y, seedId);
      case 'fertilizer': return this.fertilize(x, y, fertilizerTier);
      case 'scythe': return this.harvest(x, y);
      case 'shovel': return this.digArea(x, y);
      case 'axe': case 'pickaxe': return this.clearObject(x, y, tool);
      default: return false;
    }
  }

  // Shared routing keeps stations, dialogue, sprinklers and hand-picked forage immediate.
  interactionAtFacing() {
    const f = this.facingTile();
    const npc = this.npcAt(f.x, f.y) ||
      this.npcAt(Math.floor(this.s.player.x), Math.floor(this.s.player.y));
    const obj = this.tile(f.x, f.y)?.object;
    return { ...f, station: this.data.stationAt(f.x, f.y), npc,
      sprinkler: obj?.kind === 'sprinkler',
      forage: !!(obj && this.data.items.objectDrops[obj.kind]?.forage && !this.data.items.objectTools[obj.kind]) };
  }

  /** Browser-facing request. Core interact/useTool/till/etc. remain synchronous. */
  requestInteract() {
    // Phase 15: E / Space / canvas-tap drive the catch mini-game first.
    if (this.fishing.phase === 'bite') return this.hookFish();
    if (this.fishing.phase === 'game') return this.resolveMiniGame();
    if (this.fishing.phase === 'cast' || this.fishing.phase === 'wait') return false; // line is out: move to reel in
    if (this.toolAction) return false;
    const target = this.interactionAtFacing();
    if (target.station || target.npc || target.sprinkler || target.forage) return this.interact();
    const resolved = this.resolveTool();
    const tool = resolved.tool;
    if (!tool || tool === 'energyDrink' || tool === 'sprinkler') {
      return this.interact() !== false;
    }
    // Rods cast on their own fishing timeline (farmer_fishing.png frames),
    // not the generic tool-swing animation.
    if (tool === 'rod') return this.castAt(resolved.rodTier);
    if (!ANIMATED_TOOLS.includes(tool)) return false;
    // A dig that would destroy something worth asking about asks before it swings.
    if (tool === 'shovel') {
      const plan = this.digPlan(target.x, target.y);
      if (plan?.ask) return this._askDig(target.x, target.y, this.s.player.dir, plan);
    }
    this.toolAction = { tool, x: target.x, y: target.y, dir: this.s.player.dir,
      elapsed: 0, struck: false };
    return true;
  }

  advanceToolAction(dt, paused = false) {
    const a = this.toolAction;
    if (!a || paused || !Number.isFinite(dt) || dt <= 0) return;
    const timing = actionTiming(a.tool);
    a.elapsed = Math.min(timing.duration, a.elapsed + dt);
    if (!a.struck && a.elapsed + 1e-9 >= timing.strike) {
      // Mark before calling the core: events may open a panel or trigger saves.
      a.struck = true;
      this._applyingToolAction = true;
      try {
        if (a.approved) this.digArea(a.x, a.y, { dir: a.dir, approved: a.approved });
        else this.useTool(a.x, a.y);
      }
      catch (error) {
        this.toolAction = null;
        console.error('[PixelFarmer] tool action failed', error);
        this.emit('toast', 'That action could not finish. Please try again.');
        this.emit('sound', 'error');
      }
      finally { this._applyingToolAction = false; }
    }
    if (a.elapsed + 1e-9 >= timing.duration) this.toolAction = null;
  }

  interact() {
    if (this.toolAction && !this._applyingToolAction) return false;
    const f = this.interactionAtFacing();
    const station = f.station;
    if (station) {
      // Phase 17: the festival booth only opens on festival day (day 14).
      if (station.panel === 'festival') {
        const fest = Festivals.activeToday(this.data, this.s);
        if (!fest) {
          const next = Festivals.nextFestival(this.data, this.s);
          this.emit('toast', next
            ? `The booth is closed — ${next.name} is Day ${next.day} of the season.`
            : 'The festival booth is closed today.');
          this.emit('sound', 'error');
          return true;
        }
      }
      this.emit('sound', 'click');
      this.emit('panel', station.panel);
      return true;
    }
    const npc = f.npc;
    if (npc) {
      this.setDialogueNpc(npc.id);
      this.emit('sound', 'click');
      this.emit('dialogue', { npc });
      return true;
    }
    const resolved = this.resolveTool();
    const equipped = resolved.tool;
    const t = this.tile(f.x, f.y);
    const obj = t?.object;
    if (obj?.kind === 'sprinkler') {
      if (equipped !== null) {
        this.emit('toast', 'Unequip tools to pick up the sprinkler');
        this.emit('sound', 'error');
        return false;
      }
      const tier = Sprinklers.normalizeTier(this.data, obj.tier);
      if (Sprinklers.nextTierId(this.data, tier)) {
        this.emit('sound', 'click');
        this.emit('sprinklerPrompt', { x: f.x, y: f.y, tier });
        return true;
      }
      return this.pickupSprinkler(f.x, f.y);
    }
    if (obj) {
      const drop = this.data.items.objectDrops[obj.kind];
      const needed = this.data.items.objectTools[obj.kind];
      if (drop?.forage && !needed) {
        return this.pickForage(f.x, f.y);
      }
      if (needed) {
        if (!equipped) {
          const objName = this.data.items.objectNames[obj.kind] || obj.kind;
          this.emit('toast', `Hands empty. Equip the ${this.data.items.toolLabels[needed]} to clear ${objName}.`);
          return false;
        }
        if (equipped === 'energyDrink') return this.drinkEnergy() > 0;
        if (equipped === 'sprinkler') return this.placeSprinklerAt(f.x, f.y, resolved.sprinklerTier);
        // An upgraded scythe sweeps the whole area from a weed too.
        if (equipped === 'scythe' && this.scytheSweepPlan(f.x, f.y)) return this.sweep(f.x, f.y);
        return this.clearObject(f.x, f.y, equipped);
      }
    }
    if (!equipped) {
      if (t?.crop) return this.inspectCropStatus(f.x, f.y);
      return false;
    }
    return this.useTool(f.x, f.y);
  }

  /** Read-only crop status check used with empty hands (never spends energy or swings). */
  inspectCropStatus(x, y) {
    const t = this.tile(x, y);
    if (!t || !t.crop) return false;
    const crop = this.data.cropsById[t.crop.id];
    if (!crop) return false;
    let msg;
    if (t.crop.withered) {
      msg = `${crop.name} — withered. Clear it with the Scythe.`;
    } else if (Growth.isMature(this.data, t)) {
      msg = `${crop.name} — ripe and ready to harvest with the Scythe!`;
    } else {
      const regrowing = Growth.isRegrowing(this.data, t);
      const need = Growth.neededDays(this.data, crop, t.fert, regrowing);
      const details = [t.watered ? 'watered today' : 'needs water'];
      if (regrowing) details.push('regrowing');
      if (t.fert && this.data.items.fertilizers[t.fert]) {
        details.push(this.data.items.fertilizers[t.fert].name);
      }
      if (this.config.growth.outOfSeasonPauses && !Growth.inSeason(this.s, this.data, crop)) {
        details.push(`out of season (${crop.seasons.join('/')}), paused`);
      }
      msg = `${crop.name} — ${t.crop.progress}/${need} watered days (${details.join(', ')}).`;
    }
    this.emit('toast', msg);
    this.emit('sound', 'click');
    return msg;
  }

  /** Mouse/touch convenience: face a nearby tile and interact with it. */
  interactAt(x, y, animated = false) {
    if (this.toolAction) return false;
    const p = this.s.player;
    const px = Math.floor(p.x);
    const py = Math.floor(p.y);
    if (Math.abs(x - px) + Math.abs(y - py) > 1) {
      this.emit('fx', { x, y, kind: 'cursor' });
      this.emit('toast', 'Walk closer to that tile.');
      return;
    }
    if (y < py) p.dir = 'up';
    else if (y > py) p.dir = 'down';
    else if (x < px) p.dir = 'left';
    else if (x > px) p.dir = 'right';
    return animated ? this.requestInteract() : this.interact();
  }

  requestInteractAt(x, y) { return this.interactAt(x, y, true); }

  // ---- fishing (Phase 15) --------------------------------------------------

  /** Transient cast/bite/mini-game state → idle (never touches s.fishing). */
  _resetFishing() {
    this.fishing = {
      phase: 'idle', x: 0, y: 0, spot: null, rodTier: null, baitId: null,
      fishId: null, rarity: 'common', t: 0, wait: 0, sweep: 0
    };
  }

  _cancelFishing() {
    if (this.fishing.phase === 'idle') return;
    this._resetFishing();
    this.emit('dirty');
  }

  _escapeFishing(text) {
    if (this.fishing.phase === 'idle') return;
    const { x, y } = this.fishing;
    this._resetFishing();
    this.emit('fx', { x, y, text, kind: 'xp' });
    this.emit('sound', 'water');
    this.emit('dirty');
  }

  _isWater(x, y) {
    if (x < 0 || y < 0 || x >= this.s.cols || y >= this.s.rows) return false;
    return this.s.terrain[y * this.s.cols + x] === 'W';
  }

  /**
   * Pond vs lake for a water tile: connected components of the actual terrain
   * (maps are seed-dependent), components >= spotSplitTiles count as lake.
   * Cached per terrain string so tests that rewrite terrain stay correct.
   */
  _spotAt(x, y) {
    if (this._waterMapFor !== this.s.terrain) {
      this._waterMap = Fishing.classifyWater(
        this.s.terrain, this.s.cols, this.s.rows, this.data.fishing?.spotSplitTiles ?? 40
      );
      this._waterMapFor = this.s.terrain;
    }
    return this._waterMap.spotAt(x, y);
  }

  /** First orthogonally adjacent water tile around the player, or null. */
  _adjacentWater(px, py) {
    for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      if (this._isWater(px + dx, py + dy)) return { x: px + dx, y: py + dy };
    }
    return null;
  }

  /** True while a cast is out (used by movement, hint and the HUD). */
  fishingActive() {
    return this.fishing.phase !== 'idle';
  }

  /** Public "reel in" for the overlay: drops the line (bait/energy stay spent). */
  cancelFishing() {
    if (this.fishing.phase === 'idle') return false;
    this._cancelFishing();
    return true;
  }

  /** Snapshot for the CATCH ZONE overlay (pure reads; no reveals). */
  fishingStatus() {
    const f = this.fishing;
    const skill = this.s.fishing?.skill || 1;
    const rod = Fishing.rodById(this.data, f.rodTier);
    const bait = f.baitId ? Fishing.baitById(this.data, f.baitId) : null;
    const zone = Fishing.zoneWidth(this.data, skill, rod?.zoneBonus || 0, bait?.zoneBonus || 0);
    const marker = f.phase === 'game'
      ? Fishing.markerPosition(f.t, f.sweep, this.data.fishing?.sweeps ?? 3)
      : null;
    return {
      phase: f.phase, x: f.x, y: f.y, spot: f.spot, rarity: f.rarity,
      zone, marker,
      waitProgress: f.phase === 'wait' && f.wait > 0 ? Math.min(1, f.t / f.wait) : 0,
      windowProgress: f.phase === 'bite'
        ? Math.min(1, f.t / (this.data.fishing?.reactionWindow ?? 1.5)) : 0,
      skill
    };
  }

  /** Elapsed-time timeline: wait → bite → (hook) → mini-game → catch/escape. */
  advanceFishing(dt) {
    const f = this.fishing;
    if (!f || f.phase === 'idle') return;
    if (this.toolAction) return; // an unrelated tool swing plays out first
    if (!Number.isFinite(dt) || dt <= 0) return;
    f.t += dt;
    const d = this.data.fishing || {};
    if (f.phase === 'cast' && f.t >= (d.castSeconds ?? 0.5)) {
      f.phase = 'wait';
      f.t = 0;
      this.emit('dirty');
    } else if (f.phase === 'wait' && f.t >= f.wait) {
      f.phase = 'bite';
      f.t = 0;
      this.emit('sound', 'pickup');
      this.emit('dirty');
    } else if (f.phase === 'bite' && f.t >= (d.reactionWindow ?? 1.5)) {
      this._escapeFishing('It lost interest…');
    } else if (f.phase === 'game') {
      const marker = Fishing.markerPosition(f.t, f.sweep, d.sweeps ?? 3);
      if (marker.done) this._escapeFishing('It got away…');
    }
  }

  /**
   * Cast at the shore: facing water wins, otherwise any water tile next to the
   * player. Spends the fish energy cost, consumes one selected bait (if any)
   * and picks the fish now — its rarity sets the bite delay.
   */
  castAt(rodTier) {
    if (this.toolAction && !this._applyingToolAction) return false;
    if (this.fishing.phase !== 'idle') return false;
    const d = this.data.fishing || {};
    const rod = Fishing.rodById(this.data, rodTier);
    if (!rod) return false;
    if (!Fishing.ownsRod(this.s, rod.id)) {
      this.emit('toast', `Buy the ${rod.name} at the market first.`);
      this.emit('sound', 'error');
      return false;
    }
    const facing = this.facingTile();
    let target = this._isWater(facing.x, facing.y) ? facing : null;
    if (!target) {
      target = this._adjacentWater(Math.floor(this.s.player.x), Math.floor(this.s.player.y));
    }
    if (!target) {
      this.emit('toast', 'Cast from the shore — stand next to the water and face it.');
      this.emit('sound', 'error');
      return false;
    }
    const spot = this._spotAt(target.x, target.y);
    if (!spot) {
      this.emit('toast', 'That water is too shallow to fish.');
      this.emit('sound', 'error');
      return false;
    }
    const unlocks = d.skill?.unlocks || {};
    const skill = this.s.fishing?.skill || 1;
    if (spot === 'lake' && skill < (unlocks.lake ?? 3)) {
      this.emit('toast', `The lake needs Fishing ${unlocks.lake ?? 3} — try the forest pond.`);
      this.emit('sound', 'error');
      return false;
    }
    // Resolve the bait before paying so a bad roll never costs anything.
    const selected = this.s.selectedBait;
    const baitCount = this.s.inventory?.bait?.[selected] || 0;
    const bait = baitCount > 0 ? Fishing.baitById(this.data, selected) : null;
    const eligible = Fishing.eligibleFish(this.data, {
      spot, season: this.seasonName(), skill,
      rareMult: bait?.rareMult || 1,
      legendMult: (rod.legendMult || 1) * (bait?.legendMult || 1)
    });
    const fish = Fishing.pickFish(eligible);
    if (!fish) {
      this.emit('toast', 'Nothing is biting here right now.');
      this.emit('sound', 'error');
      return false;
    }
    if (!this.spend(d.staminaKey || 'fish')) return false;
    if (bait) {
      const left = baitCount - 1;
      if (left > 0) this.s.inventory.bait[selected] = left;
      else delete this.s.inventory.bait[selected];
    }
    const biteMult = bait?.biteMult ?? d.bite?.baitMult?.none ?? 1;
    const wait = Fishing.biteDelay(this.data, fish.rarity, skill, rod.biteMult * biteMult);
    this.fishing = {
      phase: 'cast', x: target.x, y: target.y, spot,
      rodTier: rod.id, baitId: bait ? bait.id : null,
      fishId: fish.id, rarity: fish.rarity,
      t: 0, wait, sweep: Fishing.sweepSeconds(this.data, fish.rarity, skill)
    };
    this.emit('sound', 'water');
    this.emit('dirty');
    return true;
  }

  /** Bite window: E / Space / tap HOOK. */
  hookFish() {
    if (this.fishing.phase !== 'bite') return false;
    this.fishing.phase = 'game';
    this.fishing.t = 0;
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  /**
   * Click-threshold resolve: inside the centred CATCH ZONE = catch; outside
   * burns the current sweep (three misses = escape).
   */
  resolveMiniGame() {
    const f = this.fishing;
    if (f.phase !== 'game') return false;
    const d = this.data.fishing || {};
    const marker = Fishing.markerPosition(f.t, f.sweep, d.sweeps ?? 3);
    if (marker.done) {
      this._escapeFishing('It got away…');
      return false;
    }
    const skill = this.s.fishing?.skill || 1;
    const rod = Fishing.rodById(this.data, f.rodTier);
    const bait = f.baitId ? Fishing.baitById(this.data, f.baitId) : null;
    const zone = Fishing.zoneWidth(this.data, skill, rod?.zoneBonus || 0, bait?.zoneBonus || 0);
    if (Fishing.inCatchZone(marker.pos, zone)) {
      this._finishCatch();
      return true;
    }
    // Missed this sweep: jump to the start of the next one; the last miss
    // (pass N of N) ends the chase outright.
    const sweeps = d.sweeps ?? 3;
    const next = (marker.pass + 1) * f.sweep;
    f.t = next;
    this.emit('sound', 'error');
    if (marker.pass + 1 >= sweeps) this._escapeFishing('It got away…');
    else this.emit('dirty');
    return false;
  }

  /** Landed fish: inventory, journal, fishing XP, set rewards. */
  _finishCatch() {
    const f = this.fishing;
    const d = this.data.fishing || {};
    const fish = Fishing.fishById(this.data, f.fishId);
    if (!fish) { this._escapeFishing('It got away…'); return; }
    const skill = this.s.fishing?.skill || 1;
    const bait = f.baitId ? Fishing.baitById(this.data, f.baitId) : null;
    const quality = Fishing.rollQuality(this.data, skill, bait?.silverBonus || 0);
    const bucket = quality === 'gold' ? 'g' : quality === 'silver' ? 's' : 'n';
    const inv = this.s.inventory.fish;
    const stack = inv[fish.id] || { n: 0, s: 0, g: 0 };
    stack[bucket] = (stack[bucket] || 0) + 1;
    inv[fish.id] = stack;
    this.s.fishing.caught[fish.id] = (this.s.fishing.caught[fish.id] || 0) + 1;
    const rank = { normal: 0, silver: 1, gold: 2 };
    if (rank[quality] > rank[this.s.fishing.best[fish.id] || 'normal']) {
      this.s.fishing.best[fish.id] = quality;
    }
    this.s.fishing.casts += 1;
    this.s.stats.fished += 1;
    const qLabel = Fishing.qualityLabel(quality);
    this.emit('fx', { x: f.x, y: f.y, text: `Caught ${qLabel ? qLabel + ' ' : ''}${fish.name}!`, kind: 'xp' });
    this.emit('toast', `Caught ${qLabel ? qLabel + ' ' : ''}${fish.name}!`);
    this.emit('sound', 'harvest');
    this._resetFishing();
    const levels = Fishing.applySkillXp(this.data, this.s.fishing, fish.xp);
    if (levels.length) {
      this.emit('toast', `Fishing LV ${this.s.fishing.skill}!`);
      for (const note of Fishing.unlockNotes(this.data, levels)) this.emit('toast', note);
      this.emit('sound', 'levelup');
      this.emit('fx', { x: f.x, y: f.y, text: `Fishing LV ${this.s.fishing.skill}!`, kind: 'xp' });
    }
    this._claimJournalRewards();
    this.emit('dirty');
  }

  /** One-time Fish Journal set rewards (cash + bait + badge). */
  _claimJournalRewards() {
    const claimed = Fishing.claimableRewards(this.data, this.s.fishing);
    for (const reward of claimed) {
      this.s.fishing.rewards.push(reward.id);
      if (reward.cash) {
        this.s.cash += reward.cash;
        this.s.stats.totalEarned += reward.cash;
      }
      if (reward.baits) {
        for (const [id, n] of Object.entries(reward.baits)) {
          this.s.inventory.bait[id] = (this.s.inventory.bait[id] || 0) + n;
        }
      }
      const bits = [`Fish Journal: ${reward.desc}!`];
      if (reward.cash) bits.push(`+${formatMoney(reward.cash)}`);
      if (reward.badge) bits.push(`Badge: ${reward.badge}`);
      this.emit('toast', bits.join(' '));
      this.emit('sound', 'levelup');
    }
  }

  /** Market → Fishing: buy a rod (gold + materials + level + skill gates). */
  buyRod(tierId) {
    const rod = Fishing.rodById(this.data, tierId);
    if (!rod) return false;
    if (Fishing.ownsRod(this.s, rod.id)) {
      this.emit('toast', `You already own the ${rod.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    const gate = Fishing.rodGate(this.data, this.s, rod);
    if (!gate.ok) {
      this.emit('toast', gate.reason);
      this.emit('sound', 'error');
      return false;
    }
    const missing = Sprinklers.missingMaterials(this.s, this.data, rod.materials || {});
    if (missing.length) {
      this.emit('toast', `Missing ${missing.map((m) => `${m.need - m.have} ${m.name}`).join(', ')}.`);
      this.emit('sound', 'error');
      return false;
    }
    if (this.s.cash < rod.cost) {
      this.emit('toast', `Need ${formatMoney(rod.cost - this.s.cash)} more gold.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= rod.cost;
    for (const [id, n] of Object.entries(rod.materials || {})) {
      this.s.resources[id] = Math.max(0, (this.s.resources[id] || 0) - n);
    }
    this.s.fishing.rods.push(rod.id);
    this.emit('toast', `Bought the ${rod.name}.`);
    this.emit('sound', 'sell');
    this.equipHotbarItem(`rod:${rod.id}`);
    this.emit('dirty');
    return true;
  }

  /** Market → Fishing: buy bait stacks (consumed one per cast). */
  buyBait(baitId, qty = 1) {
    const bait = Fishing.baitById(this.data, baitId);
    if (!bait) return false;
    const n = Math.max(1, Math.floor(qty));
    const cost = bait.cost * n;
    if (this.s.cash < cost) {
      this.emit('toast', `Need ${formatMoney(cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= cost;
    this.s.inventory.bait[bait.id] = (this.s.inventory.bait[bait.id] || 0) + n;
    this.emit('toast', `Bought ${n} ${bait.name}${n === 1 ? '' : 's'}.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  /** Which bait the next cast spends ('none' = free, slower bites). */
  selectBait(baitId) {
    if (baitId !== 'none' && !Fishing.baitById(this.data, baitId)) return false;
    this.s.selectedBait = baitId;
    const label = baitId === 'none' ? 'No bait' : Fishing.baitById(this.data, baitId).name;
    this.emit('toast', `Next cast uses: ${label}.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  /** Quote for one fish: per-quality unit prices with the sale multiplier. */
  getFishQuote(id) {
    const fish = Fishing.fishById(this.data, id);
    if (!fish) return null;
    const m = this.multiplier();
    const unit = (q) => Math.round(fish.sell * Fishing.qualityMultiplier(this.data, q) * m);
    const stack = this.s.inventory.fish[id] || { n: 0, s: 0, g: 0 };
    return {
      fish, stack, normal: unit('normal'), silver: unit('silver'), gold: unit('gold'),
      total: Fishing.fishStackValue(this.data, stack, fish.sell, m)
    };
  }

  /** Sell a quality-bucketed stack (qty spreads normal → silver → gold). */
  sellFish(id, qty = Infinity) {
    const fish = Fishing.fishById(this.data, id);
    const stack = this.s.inventory.fish[id];
    if (!fish || !stack) {
      this.emit('toast', `No ${fish ? fish.name : 'fish'} to sell.`);
      this.emit('sound', 'error');
      return 0;
    }
    const have = (stack.n || 0) + (stack.s || 0) + (stack.g || 0);
    let left = Math.min(have, Math.max(1, Math.floor(qty)));
    if (!Number.isFinite(left)) left = have;
    if (left < 1) { this.emit('sound', 'error'); return 0; }
    const sold = { n: 0, s: 0, g: 0 };
    for (const key of ['n', 's', 'g']) {
      const take = Math.min(stack[key] || 0, left);
      sold[key] = take;
      left -= take;
    }
    const total = Fishing.fishStackValue(this.data, sold, fish.sell, this.multiplier());
    let remaining = (stack.n || 0) + (stack.s || 0) + (stack.g || 0) - (sold.n + sold.s + sold.g);
    if (remaining > 0) {
      this.s.inventory.fish[id] = {
        n: (stack.n || 0) - sold.n, s: (stack.s || 0) - sold.s, g: (stack.g || 0) - sold.g
      };
    } else {
      delete this.s.inventory.fish[id];
    }
    const units = sold.n + sold.s + sold.g;
    this.s.cash += total;
    this.s.stats.totalEarned += total;
    this.s.stats.totalSold += units;
    if (total > 0) {
      this.addXp(Leveling.xpFor(this.data, 'sell') * units, 'sell');
      this.emit('fx', { text: `+${formatMoney(total)}`, kind: 'cash' });
      this.emit('sound', 'sell');
    }
    this.checkGoals();
    this.emit('dirty');
    return total;
  }

  // ---- stamina / XP -------------------------------------------------------
  _affords(action) {
    return !this.config.stamina.enabled || this.s.stamina >= (this.config.stamina.costs[action] || 0);
  }

  spend(action) {
    if (!this.config.stamina.enabled) return true;
    const cost = this.config.stamina.costs[action] || 0;
    if (!this._affords(action)) {
      this.emit('toast', 'Too tired. Sleep in the farmhouse or drink an Energy Drink to restore energy.');
      this.emit('sound', 'error');
      return false;
    }
    this.s.stamina -= cost;
    return true;
  }

  addXp(amount, reason, x, y) {
    if (amount <= 0) return;
    const levelBefore = this.s.level;
    const previousMaxEnergy = maxEnergy(this.data, this.s);
    const levels = Leveling.applyXp(this.data, this.s, amount);
    this.emit('fx', { x, y, text: `+${Math.round(amount)} XP`, kind: 'xp' });
    if (levels.length) {
      const currentMaxEnergy = maxEnergy(this.data, this.s);
      this.emit('levelup', {
        levels,
        levelBefore,
        previousMaxEnergy,
        maxEnergy: currentMaxEnergy,
        energyIncrease: Math.max(0, currentMaxEnergy - previousMaxEnergy),
        unlocks: Leveling.unlocksForLevels(this.data, levels, this.s.rebirth.count)
      });
      this.emit('sound', 'levelup');
    }
    this.emit('dirty');
  }

  // ---- goals (the opening quest chain) ------------------------------------
  goalView() {
    const list = this.config.goals || [];
    const cur = list[this.s.goals.index] || null;
    return {
      current: cur
        ? { ...cur, have: Math.min(this.s.stats[GOAL_STAT[cur.stat]] || 0, cur.target) }
        : null,
      doneCount: this.s.goals.done.length,
      total: list.length
    };
  }

  checkGoals() {
    const list = this.config.goals || [];
    let guard = 0;
    while (this.s.goals.index < list.length && guard++ < 40) {
      const g = list[this.s.goals.index];
      const val = this.s.stats[GOAL_STAT[g.stat]] || 0;
      if (val < g.target) break;
      this.completeGoal(g);
    }
  }

  completeGoal(g) {
    this.s.goals.done.push(g.id);
    this.s.goals.index += 1;
    this.s.goals.progress = 0;
    const r = g.reward || {};
    if (r.cash) this.s.cash += r.cash;
    if (r.seeds) {
      for (const [id, n] of Object.entries(r.seeds)) {
        this.s.inventory.seeds[id] = (this.s.inventory.seeds[id] || 0) + n;
      }
    }
    const bits = [`Farm Goal complete: ${g.desc}!`];
    if (r.cash) bits.push(`+${formatMoney(r.cash)}`);
    if (r.xp) bits.push(`+${r.xp} XP`);
    if (r.seeds) bits.push(`+${Object.values(r.seeds).reduce((a, b) => a + b, 0)} seeds`);
    this.emit('toast', bits.join(' '));
    this.emit('fx', { text: 'GOAL COMPLETE!', kind: 'cash' });
    this.emit('sound', 'levelup');
    if (r.xp) this.addXp(r.xp, 'request');
    this.emit('dirty');
  }

  // ---- farm actions -------------------------------------------------------
  till(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const candidates = this.aoeTiles(x, y, 'hoe').filter(({ x: tx, y: ty }) => {
      const t = this.tile(tx, ty);
      return t && this.isTillable(tx, ty) && !t.tilled && !t.crop;
    });
    if (!candidates.length) {
      const t = this.tile(x, y);
      if (t?.object) {
        this.emit('toast', `Clear the ${this.data.items.objectNames[t.object.kind] || t.object.kind} first.`);
      } else {
        this.emit('toast', 'Nothing to till here. Clear the land and stay on your fields.');
      }
      return 0;
    }
    if (!this.spend('till')) return 0;
    for (const { x: tx, y: ty } of candidates) {
      this.tile(tx, ty).tilled = true;
      this.emit('fx', { x: tx, y: ty, kind: 'till' });
    }
    this.s.stats.tilled += candidates.length;
    this.addXp(Leveling.xpFor(this.data, 'till') * candidates.length, 'till', x, y);
    this.emit('sound', 'till');
    this.checkGoals();
    this.emit('dirty');
    return candidates.length;
  }

  water(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const candidates = this.aoeTiles(x, y, 'wateringCan').filter(({ x: tx, y: ty }) => {
      const t = this.tile(tx, ty);
      return t && t.tilled && !t.watered;
    });
    if (!candidates.length) { this.emit('toast', 'No dry tilled soil here.'); return 0; }
    if (!this.spend('water')) return 0;
    for (const { x: tx, y: ty } of candidates) {
      this.tile(tx, ty).watered = true;
      this.emit('fx', { x: tx, y: ty, kind: 'water' });
    }
    this.s.stats.watered += candidates.length;
    this.addXp(Leveling.xpFor(this.data, 'water') * candidates.length, 'water', x, y);
    this.emit('sound', 'water');
    this.checkGoals();
    this.emit('dirty');
    return candidates.length;
  }

  plant(x, y, seedId = this.s.selectedSeed) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    const crop = this.data.cropsById[seedId];
    if (!crop) { this.emit('toast', 'Select a seed in your inventory first.'); return false; }
    if (!t || !this.isTillable(x, y)) {
      if (t?.object) this.emit('toast', `Clear the ${this.data.items.objectNames[t.object.kind] || t.object.kind} first.`);
      else this.emit('toast', 'Seeds only grow on tilled soil inside your fields.');
      return false;
    }
    if (!t.tilled) { this.emit('toast', 'Till the soil with the Hoe first.'); return false; }
    if (t.crop) { this.emit('toast', 'That tile is already planted.'); return false; }
    if (!Economy.isCropUnlocked(this.data, this.s, crop)) {
      this.emit('toast', `${crop.name} is still locked: ${Economy.unlockRequirement(this.data, crop)}.`);
      this.emit('sound', 'error');
      return false;
    }
    if ((this.s.inventory.seeds[seedId] || 0) < 1) {
      this.emit('toast', `No ${crop.name} seeds left. Buy more at the market.`);
      this.emit('sound', 'error');
      return false;
    }
    if (!this.spend('plant')) return false;

    this.s.inventory.seeds[seedId] -= 1;
    if (this.s.inventory.seeds[seedId] <= 0) delete this.s.inventory.seeds[seedId];
    t.crop = Growth.createCrop(seedId);

    const first = Journal.discover(this.s, seedId);
    this.s.stats.planted += 1;
    this.addXp(Leveling.xpFor(this.data, 'plant') + (first ? Leveling.xpFor(this.data, 'discover') : 0), 'plant', x, y);
    this.emit('fx', { x, y, text: first ? `Discovered ${crop.name}!` : `Planted ${crop.name}`, kind: 'text' });
    if (first) this.emit('toast', `Crop Journal updated: ${crop.name}.`);
    const season = Growth.seasonStatus(this.s, this.data, crop, this.s.selectedFertilizer);
    if (this.config.growth.outOfSeasonPauses && !season.inSeason) {
      this.emit('toast', `${crop.name} is out of season (${crop.seasons.join('/')}); growth is paused.`);
    } else if (season.inSeason && !season.fits) {
      const need = Growth.neededDays(this.data, crop, this.s.selectedFertilizer);
      this.emit('toast', `${crop.name} needs ${need} watered days and will not ripen before the ${season.season} ends.`);
    }
    this.emit('fx', { x, y, kind: 'leaf' });
    this.emit('sound', 'plant');
    this.checkGoals();
    this.emit('dirty');
    return true;
  }

  fertilize(x, y, tier = this.s.selectedFertilizer) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    const chosen = tier || this.s.selectedFertilizer;
    const fert = this.data.items.fertilizers[chosen];
    if (!t || !t.tilled) { this.emit('toast', 'Fertilizer goes on tilled soil.'); return false; }
    if (!fert) { this.emit('toast', 'Select a fertilizer tier first.'); return false; }
    if (t.fert) { this.emit('toast', 'This soil is already fertilized.'); return false; }
    if ((this.s.inventory.fertilizer[chosen] || 0) < 1) {
      this.emit('toast', `No ${fert.name} left. Buy it or make it in the compost bin.`);
      this.emit('sound', 'error');
      return false;
    }
    if (!this.spend('fertilize')) return false;
    this.s.inventory.fertilizer[chosen] -= 1;
    t.fert = chosen;
    const crop = t.crop ? this.data.cropsById[t.crop.id] : null;
    const days = crop ? Growth.neededDays(this.data, crop, chosen) : null;
    this.addXp(Leveling.xpFor(this.data, 'fertilize'), 'fertilize', x, y);
    this.emit('fx', { x, y, text: days ? `${days} days to mature` : fert.name, kind: 'text' });
    this.emit('fx', { x, y, kind: 'till' });
    this.emit('sound', 'plant');
    this.emit('dirty');
    return true;
  }

  harvest(x, y, opts = {}) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    if (!t || !t.crop) {
      if (!opts.helper) this.emit('toast', 'Nothing to harvest here.');
      return 0;
    }
    const crop = this.data.cropsById[t.crop.id];
    if (t.crop.withered) {
      t.crop = null; t.fert = null;
      if (!opts.helper) this.emit('toast', 'Cleared a withered crop.');
      this.emit('dirty');
      return 0;
    }
    if (!Growth.isMature(this.data, t)) {
      const regrowing = Growth.isRegrowing(this.data, t);
      const need = Growth.neededDays(this.data, crop, t.fert, regrowing);
      if (crop.regrow) {
        // A regrowing plant can always be cleared with the scythe; the UI
        // confirms first so an unripe plant is never removed by accident.
        const season = Growth.seasonStatus(this.s, this.data, crop, t.fert);
        const ripeNote = !season.inSeason
          ? ` It is out of season (${season.season}) and will not grow until the season changes.`
          : season.fits
            ? ` It would ripen on day ${season.ready} of ${this.data.config.time.daysPerSeason}.`
            : ` It cannot ripen before the ${season.season} ends.`;
        this.emit('confirm', {
          kind: 'remove-crop', x, y,
          message: `Remove the ${crop.name} plant? It is not ripe yet, so removing it loses the plant and its unharvested fruit.${ripeNote}`
            + (this.s.shovelOwned ? ' Your Shovel can dig it up too.' : '')
        });
        return 0;
      }
      this.emit('toast', `${crop.name}: ${t.crop.progress}/${need} watered days. Keep watering!`);
      return 0;
    }
    if (!opts.helper && !this.spend('harvest')) return 0;
    const qty = this._takeCrop(x, y, t, crop);
    if (crop.regrow) {
      this.emit('toast', `${crop.name} harvested. It will regrow in ${crop.regrow} watered days.`);
    }
    if (!opts.helper) this.addXp(Leveling.xpFor(this.data, 'harvest'), 'harvest', x, y);
    this.emit('fx', { x, y, text: `+${qty} ${crop.name}`, kind: 'harvest' });
    this.emit('fx', { x, y, kind: 'harvest' });
    if (!opts.helper) this.emit('sound', 'harvest');
    this.checkGoals();
    this.emit('dirty');
    return qty;
  }

  /** Move one ripe crop into the inventory. Regrowing plants stay planted. */
  _takeCrop(x, y, t, crop) {
    const qty = crop.harvestYield;
    this.s.inventory.crops[crop.id] = (this.s.inventory.crops[crop.id] || 0) + qty;
    this.emit('fx', { x, y, kind: 'drop', itemId: crop.id, quantity: qty });
    this.s.stats.totalHarvested += qty;
    Journal.harvestFirst(this.s, crop.id);
    if (crop.regrow) {
      // The plant stays in the ground and starts its shorter regrowth cycle.
      // Fertilizer only ever shortens the first growth, so it is consumed.
      t.crop.progress = 0;
      t.crop.unwatered = 0;
      t.crop.regrowth = (t.crop.regrowth || 0) + 1;
    } else {
      t.crop = null;
    }
    t.fert = null;
    return qty;
  }

  /**
   * One upgraded scythe swing: harvest ripe crops, cut weeds and clear withered
   * crops across the whole area. Energy is paid once; XP, stats and loot count
   * per tile, as if each had been done on its own.
   */
  sweep(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const plan = this.scytheSweepPlan(x, y);
    if (!plan) return 0;
    if (!this._applyingToolAction) this.emit('fx', { kind: 'swing', tool: 'scythe' });
    const { ripe, weeds, withered } = plan;
    // Nothing in reach: the tile ahead answers as it does for the plain scythe
    // (growth status, or the confirm to remove an unripe regrowing plant).
    if (!ripe.length && !weeds.length && !withered.length) return this.harvest(x, y);
    const cost = ripe.length ? 'harvest' : weeds.length ? 'clear' : null;
    if (cost && !this.spend(cost)) return 0;

    const gained = new Map(); // summed loot, one floating line per item
    const gain = (name, n, kind) => {
      const row = gained.get(name) || { n: 0, kind };
      row.n += n;
      gained.set(name, row);
    };

    for (const pos of withered) {
      const t = this.tile(pos.x, pos.y);
      t.crop = null;
      t.fert = null;
    }

    const regrowing = new Map();
    for (const pos of ripe) {
      const t = this.tile(pos.x, pos.y);
      const crop = this.data.cropsById[t.crop.id];
      const qty = this._takeCrop(pos.x, pos.y, t, crop);
      gain(crop.name, qty, 'harvest');
      if (crop.regrow) regrowing.set(crop, (regrowing.get(crop) || 0) + qty);
      this.emit('fx', { x: pos.x, y: pos.y, kind: 'harvest' });
    }

    let cut = 0;
    for (const pos of weeds) {
      const t = this.tile(pos.x, pos.y);
      const obj = t.object;
      obj.hp -= 1 + this.s.upgrades.scythe;
      this.emit('fx', { x: pos.x, y: pos.y, kind: 'leaf' });
      if (obj.hp > 0) continue;
      t.object = null;
      cut++;
      this.s.stats.cleared += 1;
      const drop = this.data.items.objectDrops[obj.kind];
      if (drop) this._collectDrops(pos.x, pos.y, drop, gain);
    }

    for (const [crop, qty] of regrowing) {
      this.emit('toast', `${crop.name} ×${qty} harvested. Regrows in ${crop.regrow} watered days.`);
    }
    if (!ripe.length && !weeds.length) {
      this.emit('toast', withered.length === 1
        ? 'Cleared a withered crop.' : `Cleared ${withered.length} withered crops.`);
    }
    // Stacked above the aimed tile so the lines never cover each other.
    let line = 0;
    for (const [name, { n, kind }] of gained) {
      this.emit('fx', { x, y: y - 0.75 * line++, text: `+${n} ${name}`, kind });
    }
    const xp = Leveling.xpFor(this.data, 'harvest') * ripe.length
      + Leveling.xpFor(this.data, 'clear') * cut;
    this.addXp(xp, ripe.length ? 'harvest' : 'clear', x, y - 0.75 * line);
    if (ripe.length) this.emit('sound', 'harvest');
    else if (weeds.length) this.emit('sound', 'scythe');
    this.checkGoals();
    this.emit('dirty');
    return ripe.length + weeds.length + withered.length;
  }

  /** Remove a regrowing plant with the scythe, after the UI confirmation. */
  removeCrop(x, y) {
    // The scythe asks from the swing's strike frame, and the game stops ticking
    // while the question is up, so "yes" arrives before the swing has finished.
    if (this.toolAction && !this.toolAction.struck && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    if (!t || !t.crop) return false;
    const crop = this.data.cropsById[t.crop.id];
    if (!crop || !crop.regrow) {
      this.emit('toast', 'Only a regrowing plant needs removing.');
      this.emit('sound', 'error');
      return false;
    }
    t.crop = null;
    t.fert = null;
    this.emit('fx', { x, y, kind: 'leaf' });
    this.emit('toast', `Removed the ${crop.name} plant.`);
    this.emit('sound', 'scythe');
    this.emit('dirty');
    return true;
  }

  // ---- sprinklers ----------------------------------------------------------
  /** Validate sprinkler placement and return the reason + covered tiles. */
  canPlaceSprinklerAt(x, y, rawTier = 'basic') {
    const tier = Sprinklers.normalizeTier(this.data, rawTier);
    const item = Sprinklers.getTierDef(this.data, tier);
    if (!item) return { ok: false, tier, reason: 'Sprinklers are unavailable.', tiles: [], maxTiles: 0 };
    const maxTiles = item.offsets.length;
    const t = this.tile(x, y);
    if (!t) return { ok: false, tier, reason: 'Outside the map.', tiles: [], maxTiles };
    const plot = this.data.plotAt(x, y);
    const owned = !!(plot && this.s.expansions.includes(plot.id));
    const tiles = Sprinklers.coverageTiles(this.s, this.data, x, y, tier, { raw: !owned });
    const count = Sprinklers.countOwned(this.s, tier);
    if (count < 1) {
      return { ok: false, tier, reason: `No ${item.name} left in inventory.`, tiles, maxTiles };
    }
    if (!owned) {
      return { ok: false, tier, reason: 'Must be inside a field you own.', tiles, maxTiles };
    }
    const ch = this.terrainAt(x, y);
    if (ch !== 'G' && ch !== 'D') {
      return { ok: false, tier, reason: 'Must be on open grass or dirt.', tiles, maxTiles };
    }
    if (this.data.isSolid(x, y)) {
      return { ok: false, tier, reason: 'Blocked by a structure.', tiles, maxTiles };
    }
    if (t.object) {
      return { ok: false, tier, reason: 'Tile is occupied.', tiles, maxTiles };
    }
    if (t.crop) {
      return { ok: false, tier, reason: 'Cannot place on a planted crop.', tiles, maxTiles };
    }
    if (t.tilled) {
      return { ok: false, tier, reason: 'Choose untilled soil.', tiles, maxTiles };
    }
    return { ok: true, tier, reason: '', tiles, maxTiles };
  }

  /** Ghost preview data when a sprinkler is equipped from the hotbar. */
  sprinklerPreview(x, y) {
    const resolved = this.resolveTool();
    if (resolved.tool !== 'sprinkler') return null;
    const tier = Sprinklers.normalizeTier(this.data, resolved.sprinklerTier);
    const def = Sprinklers.getTierDef(this.data, tier);
    return { x, y, name: def?.shortName || 'Sprinkler', fullName: def?.name || 'Sprinkler',
      tintToken: def?.tintToken || '--color-leaf', ...this.canPlaceSprinklerAt(x, y, tier) };
  }

  /** Hover coverage preview for an already-placed sprinkler at (x, y). */
  sprinklerHoverPreview(x, y) {
    const obj = this.tile(x, y)?.object;
    if (!obj || obj.kind !== 'sprinkler') return null;
    const tier = Sprinklers.normalizeTier(this.data, obj.tier);
    const def = Sprinklers.getTierDef(this.data, tier);
    const tiles = Sprinklers.coverageTiles(this.s, this.data, x, y, tier);
    return { x, y, tier, name: def?.name || 'Sprinkler',
      tintToken: def?.tintToken || '--color-water-4', tiles };
  }

  /**
   * Place a sprinkler from inventory on an owned, empty tile. The tile must
   * be inside a field the player owns, with no object, crop or tilled soil.
   */
  placeSprinklerAt(x, y, rawTier = 'basic') {
    if (this.toolAction && !this._applyingToolAction) return false;
    const tier = Sprinklers.normalizeTier(this.data, rawTier);
    const check = this.canPlaceSprinklerAt(x, y, tier);
    if (!check.ok) {
      this.emit('toast', check.reason);
      this.emit('sound', 'error');
      return false;
    }
    const def = Sprinklers.getTierDef(this.data, tier);
    const t = this.tile(x, y);
    t.object = { kind: 'sprinkler', tier, hp: 1, v: 0 };
    const inv = this._sprinklerInv();
    inv[tier] = Math.max(0, (inv[tier] || 0) - 1);
    this.emit('fx', { x, y, kind: 'water' });
    this.emit('toast', `${def.name} placed. It waters up to ${check.tiles.length} tilled tiles each morning.`);
    this.emit('sound', 'water');
    this.emit('dirty');
    return true;
  }

  /** Pick a placed sprinkler back up into the inventory, preserving its tier. */
  pickupSprinkler(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    if (!t || !t.object || t.object.kind !== 'sprinkler') return false;
    const tier = Sprinklers.normalizeTier(this.data, t.object.tier);
    const def = Sprinklers.getTierDef(this.data, tier);
    t.object = null;
    const inv = this._sprinklerInv();
    inv[tier] = (inv[tier] || 0) + 1;
    const itemId = tier === 'basic' ? 'sprinkler' : `sprinkler:${tier}`;
    this.emit('fx', { x, y, kind: 'drop', itemId, quantity: 1, tier });
    this.emit('toast', `${def ? def.name : 'Sprinkler'} picked up.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  // ---- clearing & foraging ------------------------------------------------
  /**
   * Strike the object on (x, y) with `tool`. Trees/stumps/branches/bushes need
   * the Axe, rocks need the Pickaxe, weeds need the Scythe. Upgrade levels add
   * one damage per swing. Returns true when the object is fully cleared.
   */
  clearObject(x, y, tool = this.resolveTool().tool) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    const obj = t?.object;
    if (!obj) {
      this.emit('toast', 'Nothing to clear here.');
      return false;
    }
    if (obj.kind === 'sprinkler') {
      if (tool !== null) {
        this.emit('toast', 'Unequip tools to pick up the sprinkler');
        this.emit('sound', 'error');
      }
      return false;
    }
    const needed = this.data.items.objectTools[obj.kind];
    const drop = this.data.items.objectDrops[obj.kind];
    if (!needed) {
      if (drop?.forage) return this.pickForage(x, y);
      this.emit('toast', 'Nothing to clear here.');
      return false;
    }
    if (!tool) {
      const objName = this.data.items.objectNames[obj.kind] || obj.kind;
      this.emit('toast', `Hands empty. Equip the ${this.data.items.toolLabels[needed]} to clear ${objName}.`);
      return false;
    }
    if (tool !== needed) {
      this.emit('toast', `You need the ${this.data.items.toolLabels[needed]} for that.`);
      this.emit('sound', 'error');
      return false;
    }
    const action = needed === 'axe' ? 'chop' : needed === 'pickaxe' ? 'mine' : 'clear';
    if (!this.spend(action)) return false;
    if (!this._applyingToolAction) this.emit('fx', { kind: 'swing', tool: needed });

    const dmg = 1 + (this.s.upgrades[needed] || 0);
    obj.hp -= dmg;
    this.emit('sound', action === 'chop' ? 'chop' : action === 'mine' ? 'mine' : 'scythe');
    this.emit('fx', {
      x, y, kind: action === 'chop' ? 'chip' : action === 'mine' ? 'spark' : 'leaf'
    });
    if (obj.hp > 0) {
      this.emit('fx', { x, y, text: `${obj.hp} more hit${obj.hp === 1 ? '' : 's'}`, kind: 'text' });
      this.emit('dirty');
      return false;
    }

    // ---- object cleared: hand out the drops --------------------------------
    t.object = null;
    if (obj.kind === 'tree') this.emit('fx', { x, y, kind: 'fallingTree',
      variant: obj.v ?? (x * 3 + y * 13), season: this.seasonName() });
    this.s.stats.cleared += 1;
    if (action === 'chop') this.s.stats.chopped += 1;
    if (action === 'mine') this.s.stats.mined += 1;

    if (drop) {
      this._collectDrops(x, y, drop,
        (name, n, kind) => this.emit('fx', { x, y, text: `+${n} ${name}`, kind }));
    }
    this.addXp(Leveling.xpFor(this.data, action), action, x, y);
    this.checkGoals();
    this.emit('dirty');
    return true;
  }

  /** Hand out a cleared object's loot; `gain` reports each item for its text. */
  _collectDrops(x, y, drop, gain) {
    if (drop.resource) {
      const n = randInt(`drop|${x}|${y}|${this.s.stats.cleared}`, drop.min, drop.max);
      this.s.resources[drop.resource] = (this.s.resources[drop.resource] || 0) + n;
      this.emit('fx', { x, y, kind: 'drop', itemId: drop.resource, quantity: n });
      gain(this.data.items.resources[drop.resource]?.name || drop.resource, n, 'text');
    }
    if (drop.forage) {
      this.s.inventory.forage[drop.forage] = (this.s.inventory.forage[drop.forage] || 0) + 1;
      this.emit('fx', { x, y, kind: 'drop', itemId: drop.forage, quantity: 1 });
      gain(this.data.items.resources[drop.forage]?.name || drop.forage, 1, 'harvest');
    }
    if (drop.bonusSeed && seededRandom(`bonus|${x}|${y}|${this.s.stats.cleared}`) < drop.bonusSeed) {
      this.s.inventory.seeds.turnip = (this.s.inventory.seeds.turnip || 0) + 1;
      this.emit('fx', { x, y, kind: 'drop', itemId: 'seed:turnip', quantity: 1 });
      gain('Turnip Seed', 1, 'harvest');
    }
  }

  /** Hand-pick a wild plant (flower / herb / berry bush). */
  pickForage(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    const obj = t?.object;
    const drop = obj ? this.data.items.objectDrops[obj.kind] : null;
    if (!obj || !drop?.forage) {
      this.emit('toast', 'Nothing to gather here.');
      return false;
    }
    if (!this.spend('forage')) return false;
    t.object = null;
    const id = drop.forage;
    this.s.inventory.forage[id] = (this.s.inventory.forage[id] || 0) + 1;
    this.emit('fx', { x, y, kind: 'drop', itemId: id, quantity: 1 });
    this.s.stats.foraged += 1;
    const name = this.data.items.resources[id]?.name || id;
    this.addXp(Leveling.xpFor(this.data, 'forage'), 'forage', x, y);
    this.emit('fx', { x, y, text: `+1 ${name}`, kind: 'harvest' });
    this.emit('sound', 'forage');
    this.checkGoals();
    this.emit('dirty');
    return true;
  }

  // ---- time / sleeping ----------------------------------------------------
  sleep(auto = false) {
    this.toolAction = null;
    this._resetFishing();
    const growth = Growth.processDay(this.s, this.data);
    const info = Time.nextDay(this.s, this.data);
    // Phase 16: farmhand wage for the coming day. Can't pay → contract ends
    // with no work tomorrow and no charge (approved payday rule).
    const helperName = this.data.helper?.name || 'Rowan';
    const pay = this.helper.payday();
    if (pay === 'paid') {
      this.emit('toast', `Paid ${helperName} ${this.helper.wage()}g — working Day ${info.day}.`);
    } else if (pay === 'left') {
      this.emit('toast', `${helperName} left — couldn't afford the ${this.helper.wage()}g wage.`);
    }
    if (this.s.helper?.hired) this.helper.spawn(); // home for the night
    this.s.requests = Requests.generateDaily(this.s, this.data);

    // Weather for the new day; rain / snow waters every tilled tile overnight.
    const w = Weather.weatherFor(this.s, this.data, info.absoluteDay);
    this.s.weather = w;
    let weatherWatered = 0;
    if (Weather.watersFields(w)) {
      for (const t of this.s.tiles) {
        if (t.tilled && !t.watered) { t.watered = true; weatherWatered++; }
      }
    }
    // Sprinklers water eligible tilled tiles within their tier's range, free.
    const sprinklerResult = Sprinklers.waterDetailed(this.s, this.data);
    const sprinklerWatered = sprinklerResult.watered;
    const spawned = spawnDailyForage(this.s, this.data, info.absoluteDay, this.config.forage?.perDay ?? 7);
    // Phase 18: fed animals produce their goods for the morning.
    const goodsResult = Animals.produce(this.data, this.s);

    const parts = [];
    for (const g of goodsResult.collected) parts.push(`${g.qty} ${g.name.toLowerCase()}${g.qty === 1 ? '' : 's'} collected`);
    if (growth.grown) parts.push(`${growth.grown} crop${growth.grown === 1 ? '' : 's'} grew`);
    if (growth.matured) parts.push(`${growth.matured} ready to harvest`);
    if (growth.paused) parts.push(`${growth.paused} paused (dry or out of season)`);
    if (growth.withered) parts.push(`${growth.withered} withered`);
    if (weatherWatered) parts.push(`${Weather.label(w).toLowerCase()} watered ${weatherWatered} tiles`);
    if (sprinklerWatered) parts.push(`sprinklers watered ${sprinklerWatered} tiles`);
    if (spawned) parts.push(`${spawned} wild plants appeared`);
    this.emit('day', { info, growth, auto, weather: w, sprinklerWatered });
    for (const src of sprinklerResult.sources) {
      if (src.tiles.length > 0) {
        this.emit('fx', { x: src.x, y: src.y, kind: 'sprinklerSpray', tier: src.tier, tiles: src.tiles });
      }
    }
    this.emit('toast', auto
      ? `You fell asleep at 2:00. Day ${info.day}, ${info.season}. ${Weather.label(w)}.${sprinklerWatered ? ` Sprinklers watered ${sprinklerWatered} tiles.` : ''}`
      : `Day ${info.day}, ${info.season} · ${Weather.label(w)}. ${parts.length ? parts.join(', ') + '.' : ''}`);
    if (info.seasonChanged) this.emit('toast', `Season changed to ${info.season}! Check crop preferences.`);
    // Phase 17: festival morning announcement (booth in the village square).
    const festivalNow = Festivals.festivalForDay(this.data, info.absoluteDay);
    if (festivalNow) {
      this.emit('toast', `${festivalNow.name} today — bring ${festivalNow.entryLabel} to the festival booth in the village square!`);
    }
    if (goodsResult.unfed.length) {
      const names = goodsResult.unfed.map((id) => Animals.def(this.data, id)?.name.toLowerCase() || id);
      this.emit('toast', `Unfed ${names.join(' & ')} — no ${names.length > 1 ? 'goods' : 'goods'} tomorrow unless you feed them at the pens.`);
    }
    this.emit('sound', 'save');
    this.emit('save');
    this.emit('dirty');
    return info;
  }

  // ---- helper (Phase 16) ---------------------------------------------------
  hireHelper() {
    if (this.s.helper?.hired) return false;
    if (!this.helper.gateOk()) {
      this.emit('toast', 'A farmhand needs a home base — buy Hilltop Meadow first.');
      this.emit('sound', 'error');
      return false;
    }
    this.s.helper.hired = true;
    this.helper.spawn();
    const name = this.data.helper?.name || 'Rowan';
    this.emit('toast', `${name} is on the job — the ${this.helper.wage()}g wage is taken at tonight's sleep.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  fireHelper() {
    if (!this.s.helper?.hired) return false;
    this.s.helper.hired = false;
    this.emit('toast', `Contract ended with ${this.data.helper?.name || 'Rowan'}.`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  // ---- market -------------------------------------------------------------
  getSellQuote(cropId) {
    return {
      base: this.data.cropsById[cropId]?.baseSellPrice || 0,
      today: Economy.baseSellPrice(this.data, this.s, cropId),
      unit: Economy.unitSellPrice(this.data, this.s, cropId),
      trend: Economy.trendLabel(this.data, this.s, cropId)
    };
  }

  sellCrop(cropId, qty = 1) {
    const have = this.s.inventory.crops[cropId] || 0;
    const n = Math.min(have, Math.max(1, Math.floor(qty)));
    if (n < 1) { this.emit('toast', 'No harvested crops to sell.'); this.emit('sound', 'error'); return 0; }
    const unit = Economy.unitSellPrice(this.data, this.s, cropId);
    const total = unit * n;
    this.s.inventory.crops[cropId] -= n;
    if (this.s.inventory.crops[cropId] <= 0) delete this.s.inventory.crops[cropId];
    this.s.cash += total;
    this.s.stats.totalEarned += total;
    this.s.stats.totalSold += n;
    this.addXp(Leveling.xpFor(this.data, 'sell') * n, 'sell');
    this.emit('fx', { text: `+${formatMoney(total)}`, kind: 'cash' });
    this.emit('sound', 'sell');
    this.checkGoals();
    this.emit('dirty');
    return total;
  }

  sellAll() {
    let total = 0;
    for (const id of Object.keys({ ...this.s.inventory.crops })) {
      total += this.sellCrop(id, this.s.inventory.crops[id] || 0);
    }
    if (total) this.emit('toast', `Sold the whole basket for ${formatMoney(total)}.`);
    return total;
  }

  /** Sell gathered resources (wood / stone / fiber) or forage goods. */
  sellResource(id, qty = 1) {
    const res = this.data.items.resources[id];
    if (!res) return 0;
    const have = (this.s.resources[id] || 0) + (this.s.inventory.forage[id] || 0);
    const n = Math.min(have, Math.max(1, Math.floor(qty)));
    if (n < 1) { this.emit('toast', `No ${res.name} to sell.`); this.emit('sound', 'error'); return 0; }
    let left = n;
    const fromBulk = Math.min(this.s.resources[id] || 0, left);
    this.s.resources[id] = (this.s.resources[id] || 0) - fromBulk;
    left -= fromBulk;
    if (left > 0) this.s.inventory.forage[id] = (this.s.inventory.forage[id] || 0) - left;
    const total = Math.round(res.price * n * this.multiplier());
    this.s.cash += total;
    this.s.stats.totalEarned += total;
    this.addXp(Leveling.xpFor(this.data, 'sell') * n, 'sell');
    this.emit('fx', { text: `+${formatMoney(total)}`, kind: 'cash' });
    this.emit('sound', 'sell');
    this.checkGoals();
    this.emit('dirty');
    return total;
  }

  buySeed(cropId, qty = 1) {
    const crop = this.data.cropsById[cropId];
    if (!crop) return false;
    if (!Economy.isCropUnlocked(this.data, this.s, crop)) {
      this.emit('toast', `Locked: ${Economy.unlockRequirement(this.data, crop)}.`);
      this.emit('sound', 'error');
      return false;
    }
    const n = Math.max(1, Math.floor(qty));
    const cost = crop.seedCost * n;
    if (this.s.cash < cost) { this.emit('toast', `Need ${formatMoney(cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`); this.emit('sound', 'error'); return false; }
    this.s.cash -= cost;
    this.s.inventory.seeds[cropId] = (this.s.inventory.seeds[cropId] || 0) + n;
    this.s.selectedSeed = cropId;
    this.emit('toast', `Bought ${n} ${crop.name} seed${n === 1 ? '' : 's'}.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  buyFertilizer(tier, qty = 1) {
    const item = this.data.items.fertilizers[tier];
    if (!item) return false;
    const n = Math.max(1, Math.floor(qty));
    const cost = item.cost * n;
    if (this.s.cash < cost) { this.emit('toast', `Need ${formatMoney(cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`); this.emit('sound', 'error'); return false; }
    this.s.cash -= cost;
    this.s.inventory.fertilizer[tier] = (this.s.inventory.fertilizer[tier] || 0) + n;
    this.emit('toast', `Bought ${n} ${item.name}.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  buyEnergyDrink(qty = 1) {
    const item = this.data.items.energyDrink;
    if (!item) return false;
    const boughtToday = Math.max(0, Number(this.s.energyDrinkPurchases) || 0);
    const room = Math.max(0, item.maxPerDay - boughtToday);
    if (!room) {
      this.emit('toast', `The market has a daily limit of ${item.maxPerDay} ${item.name}s.`);
      this.emit('sound', 'error');
      return false;
    }
    const n = Math.min(room, Math.max(1, Math.floor(qty)));
    const cost = item.cost * n;
    if (this.s.cash < cost) {
      this.emit('toast', `Need ${formatMoney(cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= cost;
    this.s.inventory.energyDrinks = (this.s.inventory.energyDrinks || 0) + n;
    this.s.energyDrinkPurchases = boughtToday + n;
    this.emit('toast', `Bought ${n} ${item.name}${n === 1 ? '' : 's'}.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  /** Ensure inventory.sprinklers is a per-tier object. */
  _sprinklerInv() {
    if (!this.s.inventory.sprinklers || typeof this.s.inventory.sprinklers !== 'object') {
      this.s.inventory.sprinklers = Sprinklers.sanitizeInventory(this.data, this.s.inventory.sprinklers);
    }
    return this.s.inventory.sprinklers;
  }

  buySprinkler(rawTier = 'basic') {
    const tier = Sprinklers.normalizeTier(this.data, rawTier);
    const item = Sprinklers.getTierDef(this.data, tier);
    if (!item) return false;
    if (this.s.level < item.requiredLevel) {
      this.emit('toast', `The market sells ${item.name}s from Level ${item.requiredLevel}.`);
      this.emit('sound', 'error');
      return false;
    }
    if (this.s.cash < item.cost) {
      this.emit('toast', `Need ${formatMoney(item.cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}) for a ${item.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    const missing = Sprinklers.missingMaterials(this.s, this.data, item.materials);
    if (missing.length) {
      const m = missing[0];
      this.emit('toast', `Need ${m.need - m.have} more ${m.name} (have ${m.have}) for a ${item.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= item.cost;
    Sprinklers.deductMaterials(this.s, item.materials);
    const inv = this._sprinklerInv();
    inv[tier] = (inv[tier] || 0) + 1;
    this.emit('toast', `Bought a ${item.name}. Equip it from your hotbar (or Inventory) to place it.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  _checkSprinklerUpgrade(fromTier) {
    const current = Sprinklers.normalizeTier(this.data, fromTier);
    const nextId = Sprinklers.nextTierId(this.data, current);
    if (!nextId) return { ok: false, reason: 'Already at the highest sprinkler tier.' };
    const next = Sprinklers.getTierDef(this.data, nextId);
    if (this.s.level < next.requiredLevel) {
      return { ok: false, reason: `${next.name} unlocks at Level ${next.requiredLevel}.`, nextId, next };
    }
    if (this.s.cash < next.upgradeCost) {
      return { ok: false, reason: `Need ${formatMoney(next.upgradeCost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}) to upgrade to ${next.name}.`, nextId, next };
    }
    const missing = Sprinklers.missingMaterials(this.s, this.data, next.upgradeMaterials);
    if (missing.length) {
      const m = missing[0];
      return { ok: false, reason: `Need ${m.need - m.have} more ${m.name} (have ${m.have}) to upgrade to ${next.name}.`, nextId, next };
    }
    return { ok: true, current, nextId, next };
  }

  /** Upgrade one sprinkler in inventory to the next tier. */
  upgradeInventorySprinkler(fromTier = 'basic') {
    const current = Sprinklers.normalizeTier(this.data, fromTier);
    const inv = this._sprinklerInv();
    if ((inv[current] || 0) < 1) {
      const def = Sprinklers.getTierDef(this.data, current);
      this.emit('toast', `No ${def ? def.name : 'sprinkler'} in your inventory to upgrade.`);
      this.emit('sound', 'error');
      return false;
    }
    const check = this._checkSprinklerUpgrade(current);
    if (!check.ok) {
      this.emit('toast', check.reason);
      this.emit('sound', 'error');
      return false;
    }
    inv[current] -= 1;
    this.s.cash -= check.next.upgradeCost;
    Sprinklers.deductMaterials(this.s, check.next.upgradeMaterials);
    inv[check.nextId] = (inv[check.nextId] || 0) + 1;
    this.emit('toast', `Upgraded to ${check.next.name} (${check.next.patternLabel}).`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  /** Upgrade a placed sprinkler in place to the next tier. */
  upgradePlacedSprinkler(x, y) {
    if (this.toolAction && !this._applyingToolAction) return false;
    const t = this.tile(x, y);
    if (!t || !t.object || t.object.kind !== 'sprinkler') return false;
    const check = this._checkSprinklerUpgrade(t.object.tier);
    if (!check.ok) {
      this.emit('toast', check.reason);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= check.next.upgradeCost;
    Sprinklers.deductMaterials(this.s, check.next.upgradeMaterials);
    t.object.tier = check.nextId;
    this.emit('fx', { x, y, kind: 'water' });
    this.emit('toast', `Upgraded to ${check.next.name} (${check.next.patternLabel}).`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  drinkEnergy() {
    if (this.toolAction) return false;
    const item = this.data.items.energyDrink;
    const count = Math.max(0, Number(this.s.inventory.energyDrinks) || 0);
    if (!item || count < 1) {
      this.emit('toast', 'No Energy Drinks in your inventory. Buy one at the market.');
      this.emit('sound', 'error');
      return 0;
    }
    const maximum = this.maxEnergy();
    const current = Math.max(0, Number(this.s.stamina) || 0);
    if (current >= maximum) {
      this.emit('toast', 'Energy is already full. Save the drink for later.');
      this.emit('sound', 'error');
      return 0;
    }
    const restored = Math.min(item.energy, maximum - current);
    if (restored <= 0) return 0;
    this.s.inventory.energyDrinks = count - 1;
    this.s.stamina = Math.min(maximum, current + restored);
    this.emit('fx', { text: `+${restored} energy`, kind: 'energy' });
    this.emit('sound', 'drink');
    this.emit('toast', `Restored ${restored} energy.`);
    this.emit('dirty');
    return restored;
  }

  upgradeInfo(tool) {
    const lvl = this.s.upgrades[tool] || 0;
    const list = this.data.items.toolUpgrades[tool] || [];
    const next = list[lvl];
    return { level: lvl, next, maxed: !next, gated: !!next && this.s.level < next.requiredLevel };
  }

  buyShovel() {
    const def = this.data.items.shovel;
    if (this.s.shovelOwned) { this.emit('toast', `You already own a ${def.name}.`); return false; }
    if (this.s.level < def.requiredLevel) { this.emit('toast', `The ${def.name} needs Level ${def.requiredLevel}.`); this.emit('sound', 'error'); return false; }
    if (this.s.cash < def.cost) { this.emit('toast', `Need ${formatMoney(def.cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`); this.emit('sound', 'error'); return false; }
    const missing = Sprinklers.missingMaterials(this.s, this.data, def.materials);
    if (missing.length) {
      const m = missing[0];
      this.emit('toast', `Need ${m.need - m.have} more ${m.name} (have ${m.have}) for the ${def.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= def.cost;
    Sprinklers.deductMaterials(this.s, def.materials);
    this.s.shovelOwned = true;
    // Only ever fill an empty slot: the rest of the layout is the player's.
    const free = this.s.hotbar.findIndex((id) => !id);
    if (free >= 0) this.s.hotbar[free] = 'shovel';
    this.emit('toast', free >= 0
      ? `Bought a ${def.name}. It is in hotbar slot ${free + 1}.`
      : `Bought a ${def.name}. The hotbar is full: open Inventory and use Put in hotbar.`);
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  buyUpgrade(tool) {
    if (tool === 'shovel' && !this.s.shovelOwned) {
      this.emit('toast', `Buy a ${this.data.items.shovel.name} first.`);
      this.emit('sound', 'error');
      return false;
    }
    const info = this.upgradeInfo(tool);
    if (info.maxed) { this.emit('toast', 'This tool is fully upgraded.'); return false; }
    if (info.gated) { this.emit('toast', `${info.next.name} needs Level ${info.next.requiredLevel}.`); this.emit('sound', 'error'); return false; }
    if (this.s.cash < info.next.cost) { this.emit('toast', `Need ${formatMoney(info.next.cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`); this.emit('sound', 'error'); return false; }
    const missing = Sprinklers.missingMaterials(this.s, this.data, info.next.materials);
    if (missing.length) {
      const m = missing[0];
      this.emit('toast', `Need ${m.need - m.have} more ${m.name} (have ${m.have}) for ${info.next.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= info.next.cost;
    Sprinklers.deductMaterials(this.s, info.next.materials);
    this.s.upgrades[tool] += 1;
    this.emit('toast', `Upgraded to ${info.next.name}! ${info.next.note}`);
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  buyCompostUpgrade() {
    const up = this.data.items.compostUpgrade;
    if (this.s.compostUpgraded) { this.emit('toast', 'The compost bin is already upgraded.'); return false; }
    if (this.s.level < up.requiredLevel) { this.emit('toast', `Needs Level ${up.requiredLevel}.`); this.emit('sound', 'error'); return false; }
    if (this.s.cash < up.cost) { this.emit('toast', `Need ${formatMoney(up.cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}).`); this.emit('sound', 'error'); return false; }
    const missing = Sprinklers.missingMaterials(this.s, this.data, up.materials);
    if (missing.length) {
      const m = missing[0];
      this.emit('toast', `Need ${m.need - m.have} more ${m.name} (have ${m.have}) for ${up.name}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= up.cost;
    Sprinklers.deductMaterials(this.s, up.materials);
    this.s.compostUpgraded = true;
    this.emit('toast', `${up.name}: ${up.note}`);
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  buyExpansion(plotId) {
    const plot = this.data.plots.find((p) => p.id === Number(plotId));
    if (!plot || this.s.expansions.includes(plot.id)) return false;
    if (this.s.level < plot.requiredLevel) {
      this.emit('toast', `${plot.name} needs Level ${plot.requiredLevel}.`);
      this.emit('sound', 'error');
      return false;
    }
    const cost = Economy.expansionCost(this.data, this.s, plot);
    if (this.s.cash < cost) { this.emit('toast', `Need ${formatMoney(cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}) for ${plot.name}.`); this.emit('sound', 'error'); return false; }
    // Phase 17: endgame plots also cost materials (listed in data/config.json).
    if (plot.materials) {
      const missing = Sprinklers.missingMaterials(this.s, this.data, plot.materials);
      if (missing.length) {
        this.emit('toast', `${plot.name} also needs ${missing.map((m) => `${m.need} ${m.name}`).join(', ')}.`);
        this.emit('sound', 'error');
        return false;
      }
    }
    this.s.cash -= cost;
    if (plot.materials) Sprinklers.deductMaterials(this.s, plot.materials);
    this.s.expansions.push(plot.id);
    this.emit('toast', `${plot.name} is yours! ${plot.w * plot.h} tiles — clear the overgrowth to farm it.`);
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  /** Phase 18: buy an animal for the coop / barn (level, cap and cash gated). */
  buyAnimal(id) {
    const gate = Animals.buyGate(this.data, this.s, id);
    if (!gate.ok) {
      this.emit('toast', gate.reason);
      this.emit('sound', 'error');
      return false;
    }
    const a = Animals.def(this.data, id);
    if (this.s.cash < a.cost) {
      this.emit('toast', `Need ${formatMoney(a.cost - this.s.cash)} more gold (have ${formatMoney(this.s.cash)}) for a ${a.name.toLowerCase()}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.s.cash -= a.cost;
    this.s.animals[id].count += 1;
    this.emit('toast', `A ${a.name.toLowerCase()} joins your ${a.home} — feed it at the pens (${Animals.feedCropId(this.data)}s) for tomorrow's ${a.product.name.toLowerCase()}.`);
    this.emit('sound', 'sell');
    this.emit('dirty');
    return true;
  }

  /** Phase 18: feed unfed animals of one type with the feed crop (potatoes). */
  feedAnimals(id) {
    const r = Animals.feed(this.data, this.s, id);
    if (!r.ok) {
      this.emit('toast', r.reason);
      this.emit('sound', 'error');
      return false;
    }
    const a = Animals.def(this.data, id);
    const cropName = this.data.cropsById?.[Animals.feedCropId(this.data)]?.name || 'crop';
    this.emit('toast', r.fed < (r.needed / a.feedQty)
      ? `Fed ${r.fed} of ${r.needed / a.feedQty} ${a.name.toLowerCase()}${r.needed / a.feedQty === 1 ? '' : 's'} — ${Animals.plural(cropName, r.needed - r.used)} short.`
      : `Fed ${r.fed} ${a.name.toLowerCase()}${r.fed === 1 ? '' : 's'} for tonight (${Animals.plural(cropName, r.used)}).`);
    this.emit('sound', 'click');
    this.emit('dirty');
    return true;
  }

  /** Phase 18: sell goods (egg / milk) at the market — fixed price x multiplier. */
  sellGood(id, qty = 1) {
    const a = Animals.goodDef(this.data, id);
    const have = Number(this.s.inventory.goods?.[id]) || 0;
    if (!a || have < 1) {
      this.emit('toast', `No ${a ? a.product.name.toLowerCase() : 'goods'} to sell.`);
      this.emit('sound', 'error');
      return 0;
    }
    const take = Math.min(have, Math.max(1, Math.floor(qty)));
    const total = Animals.sellGoods(this.data, this.s, id, take, this.multiplier());
    if (total <= 0) return 0;
    this.s.cash += total;
    this.s.stats.totalEarned += total;
    this.emit('toast', `Sold ${take} ${a.product.name.toLowerCase()}${take === 1 ? '' : 's'} for ${formatMoney(total)}.`);
    this.emit('fx', { text: `+${total}g`, kind: 'cash' });
    this.emit('sound', 'sell');
    // Approved: animal goods grant no XP (the care loop stays XP-free).
    this.checkGoals();
    this.emit('dirty');
    return total;
  }

  /** Phase 17: claim today's festival reward at the village-square booth. */
  claimFestival() {
    const r = Festivals.claim(this.s, this.data);
    if (!r.ok) {
      this.emit('toast', r.reason);
      this.emit('sound', 'error');
      return false;
    }
    const extras = r.items.length ? ` + ${r.items.join(', ')}` : '';
    this.emit('toast', `${r.festival.name} claimed: ${formatMoney(r.cash)}${extras}!`);
    this.emit('fx', { text: `+${r.cash}g`, kind: 'cash' });
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  // ---- compost / requests -------------------------------------------------
  compostCrop(cropId, qty = 1) {
    const r = Compost.addJob(this.s, this.data, cropId, Math.max(1, Math.floor(qty)));
    if (!r.ok) { this.emit('toast', r.reason); this.emit('sound', 'error'); return false; }
    this.emit('toast', `Added to compost. Ready in ${r.days} day${r.days === 1 ? '' : 's'}.`);
    this.emit('sound', 'till');
    this.emit('dirty');
    return true;
  }

  collectCompost() {
    const r = Compost.collect(this.s, this.data);
    if (!r.collected) { this.emit('toast', 'Nothing is ready in the compost bin yet.'); return false; }
    const txt = r.produced.map((p) => `${p.amount} ${this.data.items.fertilizers[p.tier].name}`).join(', ');
    this.emit('toast', `Collected: ${txt}.`);
    this.emit('fx', { text: `+${txt}`, kind: 'cash' });
    this.emit('sound', 'harvest');
    this.emit('dirty');
    return true;
  }

  compostJobView() {
    return this.s.compost.map((j) => ({
      ...j,
      cropName: this.data.cropsById[j.cropId]?.name || j.cropId,
      daysLeft: Compost.daysLeft(this.s, this.data, j),
      tier: Compost.outputTier(this.data, this.data.cropsById[j.cropId] || { baseSellPrice: 0 })
    }));
  }

  completeRequest(id) {
    const req = this.s.requests.find((r) => r.id === id);
    if (!req) return false;
    if (req.completed) { this.emit('toast', 'Already delivered.'); return false; }
    if (!Requests.canComplete(this.s, req)) {
      this.emit('toast', `You need ${req.qty} ${req.cropName}.`);
      this.emit('sound', 'error');
      return false;
    }
    Requests.complete(this.s, req);
    this.addXp(req.rewardXp, 'request');
    this.emit('fx', { text: `+${formatMoney(req.rewardCash)} +${req.rewardXp} XP`, kind: 'cash' });
    this.emit('toast', `${req.npcName}: thank you! +${formatMoney(req.rewardCash)}, +${req.rewardXp} XP.`);
    this.emit('sound', 'levelup');
    this.emit('dirty');
    return true;
  }

  // ---- rebirth ------------------------------------------------------------
  rebirthInfo() {
    const count = this.s.rebirth.count;
    const nextCount = count + 1;
    return {
      eligible: this.canRebirth(),
      levelCap: this.levelCap(),
      count,
      nextCount,
      currentMultiplier: Rebirth.currentMultiplier(this.data, this.s),
      nextMultiplier: Rebirth.nextMultiplier(this.data, this.s),
      currentTier: Rebirth.tierInfo(this.data, count),
      nextTier: Rebirth.tierInfo(this.data, nextCount),
      newCrops: Rebirth.cropsAtTier(this.data, nextCount),
      resets: Rebirth.RESET_LIST,
      keeps: Rebirth.KEEP_LIST
    };
  }

  doRebirth() {
    const fresh = Rebirth.performRebirth(this.data, this.s);
    if (!fresh) {
      this.emit('toast', `Rebirth unlocks at Level ${this.levelCap()}.`);
      this.emit('sound', 'error');
      return false;
    }
    this.toolAction = null;
    this.state = fresh;
    this.state.requests = Requests.generateDaily(this.state, this.data);
    this.autosaveTimer = 0;
    const info = this.rebirthInfo();
    this.emit('rebirth', info);
    this.emit('sound', 'rebirth');
    this.emit('toast', `Rebirth ${fresh.rebirth.count}! Sales now x${info.currentMultiplier.toFixed(2)}.`);
    this.emit('save');
    this.emit('dirty');
    return true;
  }

  // ---- HUD helpers --------------------------------------------------------
  hint() {
    if (this.fishing.phase === 'bite') return 'BITE! E / tap HOOK now';
    if (this.fishing.phase === 'game') return 'Tap inside the CATCH ZONE';
    if (this.fishing.phase === 'cast') return 'Casting…';
    if (this.fishing.phase === 'wait') return 'Waiting for a bite… (move to reel in)';
    const f = this.facingTile();
    const resolved = this.resolveTool();
    const tool = resolved.tool;
    const station = this.data.stationAt(f.x, f.y);
    if (station) return `E  ${station.label}`;
    const npc = this.npcAt(f.x, f.y) ||
      this.npcAt(Math.floor(this.s.player.x), Math.floor(this.s.player.y));
    if (npc) return `E  Talk to ${npc.name}`;
    const t = this.tile(f.x, f.y);
    const obj = t?.object;
    if (obj?.kind === 'sprinkler') {
      const def = Sprinklers.getTierDef(this.data, obj.tier);
      const name = def ? def.name : 'Sprinkler';
      if (tool !== null) return `${name} — unequip tools to pick up`;
      return Sprinklers.nextTierId(this.data, obj.tier)
        ? `E  Pick up or upgrade ${name}`
        : `E  Pick up ${name}`;
    }
    if (tool === 'sprinkler') {
      const def = Sprinklers.getTierDef(this.data, resolved.sprinklerTier);
      const name = def ? def.name : 'Sprinkler';
      const preview = this.canPlaceSprinklerAt(f.x, f.y, resolved.sprinklerTier);
      return preview.ok
        ? `E  Place ${name} (waters ${preview.tiles.length} tiles)`
        : `Cannot place ${name}: ${preview.reason}`;
    }
    if (tool === 'scythe') {
      const plan = this.scytheSweepPlan(f.x, f.y);
      const parts = plan ? [
        plan.ripe.length && `harvest ${plan.ripe.length}`,
        plan.weeds.length && `cut ${plan.weeds.length} weed${plan.weeds.length === 1 ? '' : 's'}`,
        plan.withered.length && `clear ${plan.withered.length} withered`
      ].filter(Boolean) : [];
      if (parts.length) return `E  Scythe: ${parts.join(', ')}`;
    }
    if (tool === 'shovel' && !obj) {
      const crops = this.digPlan(f.x, f.y)?.crops || [];
      if (!crops.length) return 'E  Shovel';
      return crops.length === 1 ? `E  Shovel: dig up ${crops[0].name}` : `E  Shovel: dig up ${crops.length} plants`;
    }
    if (obj) {
      const names = this.data.items.objectNames;
      const name = names[obj.kind] || obj.kind;
      const needed = this.data.items.objectTools[obj.kind];
      const drop = this.data.items.objectDrops[obj.kind];
      if (!needed && drop?.forage) return `E  Pick ${name}`;
      if (needed) {
        return tool === null
          ? `Hands: need ${this.data.items.toolLabels[needed]} for ${name}`
          : `E  ${this.data.items.toolLabels[needed]}: clear ${name}`;
      }
    }
    if (!tool) {
      if (t?.crop) {
        const crop = this.data.cropsById[t.crop.id];
        return `E  Check ${crop ? crop.name : 'crop'} status`;
      }
      return 'Hands (empty)';
    }
    if (tool === 'energyDrink') return `E  Drink ${this.data.items.energyDrink.name}`;
    if (tool === 'rod') {
      const waterHere = this._isWater(f.x, f.y);
      const hasShore = this._adjacentWater(Math.floor(this.s.player.x), Math.floor(this.s.player.y)) !== null;
      if (waterHere) return 'E  Cast the line';
      if (hasShore) return 'E  Cast into the water (turn to face it)';
      return 'Walk to the shore to cast';
    }
    if (t && t.crop && !Growth.isMature(this.data, t)) {
      const crop = this.data.cropsById[t.crop.id];
      if (crop?.regrow) return `E  Scythe: remove ${crop.name}`;
    }
    if (t && this.isTillable(f.x, f.y) && t.crop && Growth.isMature(this.data, t)) {
      return `E  Harvest ${this.data.cropsById[t.crop.id].name}`;
    }
    return `E  ${this.data.items.toolLabels[tool] || tool}`;
  }

  trendText() {
    const id = this.s.selectedSeed;
    const crop = this.data.cropsById[id];
    if (!crop) return '';
    const q = this.getSellQuote(id);
    return `${crop.name} today ${q.today}g (${q.trend.text})`;
  }

  toJSON() {
    this.state.updatedAt = Date.now();
    return this.state;
  }
}
