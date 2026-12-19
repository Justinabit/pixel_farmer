// Phase 16 — the hired farmhand. Runtime-only actor (position, path and task
// state are never saved — like villagers); the save only keeps `helper.hired`
// and the `ground` drops the helper leaves for the player to pick up.
//
// Model (approved decisions): works LIVE during the day; waters, harvests and
// clears weeds/branches on owned fields; clearing drops land on the ground.
// The wage (data/helper.json) is charged at Sleep for the coming day; if cash
// < wage the contract ends with no work and no charge.
import { randInt, seededRandom } from '../util.js';
import * as Growth from './growth.js';

const WALKABLE_TERRAIN = ['G', 'D', 'P'];

export function createHelper(game) {
  const cfg = () => game.data.helper || {};
  let actor = null;          // { x, y, dir, moving, walk, idle } — runtime only
  let path = [];             // remaining tile-centre waypoints
  let target = null;         // { x, y, kind: 'harvest' | 'water' | 'clear' }
  let workT = 0;
  let scanT = 0;

  const hired = () => !!game.s.helper?.hired;
  const wage = () => Math.max(0, Math.floor(cfg().wage ?? 2000));
  const unlockPlot = () => cfg().unlockPlot ?? 4;
  const gateOk = () => game.s.expansions.includes(unlockPlot());

  function spawn() {
    const at = cfg().spawn || { x: 13.5, y: 13.5 };
    actor = { x: at.x, y: at.y, dir: 'down', moving: false, walk: 0, idle: 0 };
    path = [];
    target = null;
    workT = 0;
    scanT = 0;
  }

  function walkable(x, y) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (game.data.isSolid(x, y)) return false;
    if (!WALKABLE_TERRAIN.includes(game.terrainAt(x, y))) return false;
    // Objects (trees, rocks, the weeds being cleared) block stepping; crops
    // do not — the player walks over crops too.
    return !game.tile(x, y)?.object;
  }

  function ownedAt(x, y) {
    const plot = game.data.plotAt(x, y);
    return !!(plot && (plot.startOwned || game.s.expansions.includes(plot.id)));
  }

  const reach = (ax, ay, tx, ty) => Math.abs(ax - tx) + Math.abs(ay - ty) <= 1;

  // Nearest wanted task on owned land, harvest > water > clear.
  function findTask() {
    const s = game.s, data = game.data;
    const tasks = cfg().tasks || {};
    const kinds = cfg().clearKinds || [];
    const rows = data.config.world.rows, cols = data.config.world.cols;
    let best = null;
    const consider = (x, y, kind, pri) => {
      if (best && pri > best.pri) return;
      const d = Math.abs(x - actor.x) + Math.abs(y - actor.y);
      if (!best || pri < best.pri || d < best.d) best = { x, y, kind, pri, d };
    };
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const tile = s.tiles[y * cols + x];
        if (!tile) continue;
        if (tile.crop) {
          const ripe = tile.crop.withered || Growth.isMature(data, tile);
          if (ripe && tasks.harvest !== false) consider(x, y, 'harvest', 0);
          else if (!tile.watered && tasks.water !== false) consider(x, y, 'water', 1);
        } else if (tile.object && tasks.clear !== false && kinds.includes(tile.object.kind)) {
          if (ownedAt(x, y)) consider(x, y, 'clear', 2);
        }
      }
    }
    return best;
  }

  // Breadth-first path on walkable tiles to a tile that can reach (gx, gy)
  // (same tile or orthogonal neighbour). [] when already there, null when
  // unreachable.
  function pathTo(gx, gy) {
    const sx = Math.floor(actor.x), sy = Math.floor(actor.y);
    if (reach(sx, sy, gx, gy)) return [];
    const cols = game.data.config.world.cols, rows = game.data.config.world.rows;
    const seen = new Int32Array(cols * rows);
    const prev = new Int32Array(cols * rows).fill(-1);
    const start = sy * cols + sx;
    const queue = [start];
    seen[start] = 1;
    let found = -1;
    for (let head = 0; head < queue.length && found < 0; head++) {
      const cur = queue[head];
      const cx = cur % cols, cy = (cur / cols) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (seen[ni]) continue;
        if (!walkable(nx, ny)) continue;
        seen[ni] = 1;
        prev[ni] = cur;
        if (reach(nx, ny, gx, gy)) { found = ni; break; }
        queue.push(ni);
      }
    }
    if (found < 0) return null;
    const out = [];
    for (let cur = found; cur !== start && cur >= 0; cur = prev[cur]) {
      out.push({ x: (cur % cols) + 0.5, y: ((cur / cols) | 0) + 0.5 });
    }
    out.reverse();
    return out;
  }

  // ---- work actions --------------------------------------------------------

  function groundPush(x, y, itemId, qty, slot) {
    if (qty <= 0) return;
    const ground = game.s.ground;
    const hit = ground.find((g) => g.x === x && g.y === y && g.itemId === itemId);
    if (hit) { hit.qty += qty; return; }
    if (ground.length >= (cfg().groundCap ?? 150)) {
      // Graceful overflow: never destroy loot — bank it for the player.
      collectInto({ itemId, qty, slot });
      return;
    }
    ground.push({ x, y, itemId, qty, slot });
  }

  function collectInto(item) {
    const s = game.s;
    if (item.slot === 'seed') {
      const id = item.itemId.startsWith('seed:') ? item.itemId.slice(5) : item.itemId;
      s.inventory.seeds[id] = (s.inventory.seeds[id] || 0) + item.qty;
    } else if (item.slot === 'forage') {
      s.inventory.forage[item.itemId] = (s.inventory.forage[item.itemId] || 0) + item.qty;
    } else {
      s.resources[item.itemId] = (s.resources[item.itemId] || 0) + item.qty;
    }
  }

  function pickupGround() {
    const ground = game.s.ground;
    if (!ground.length) return;
    const p = game.s.player;
    const range = cfg().pickupRange ?? 0.7;
    for (let i = ground.length - 1; i >= 0; i--) {
      const item = ground[i];
      if (Math.hypot(item.x + 0.5 - p.x, item.y + 0.5 - p.y) > range) continue;
      ground.splice(i, 1);
      collectInto(item);
      const name = game.data.items.resources?.[item.itemId]?.name || item.itemId;
      game.emit('fx', { x: item.x, y: item.y, text: `+${item.qty} ${name}`, kind: 'text' });
      game.emit('sound', 'pickup');
      game.emit('dirty');
    }
  }

  function doHarvest(x, y) {
    // The player's harvest path minus energy, XP and sound (helper labor).
    return game.harvest(x, y, { helper: true }) > 0;
  }

  function doWater(x, y) {
    const t = game.tile(x, y);
    if (!t || !t.tilled || t.watered) return false;
    t.watered = true;
    game.s.stats.watered += 1;
    game.emit('fx', { x, y, kind: 'water' });
    game.checkGoals();
    game.emit('dirty');
    return true;
  }

  function doClear(x, y) {
    const t = game.tile(x, y);
    const obj = t?.object;
    const kinds = cfg().clearKinds || [];
    if (!obj || !kinds.includes(obj.kind)) return false;
    const needed = game.data.items.objectTools[obj.kind];
    if (!needed) return false; // forage-like objects stay the player's to pick
    const drop = game.data.items.objectDrops[obj.kind] || {};
    t.object = null;
    game.s.stats.cleared += 1;
    if (needed === 'axe') game.s.stats.chopped += 1;
    if (needed === 'pickaxe') game.s.stats.mined += 1;
    if (drop.resource) {
      const n = randInt(`drop|${x}|${y}|${game.s.stats.cleared}`, drop.min, drop.max);
      groundPush(x, y, drop.resource, n, 'resource');
    }
    if (drop.forage) groundPush(x, y, drop.forage, 1, 'forage');
    if (drop.bonusSeed && seededRandom(`bonus|${x}|${y}|${game.s.stats.cleared}`) < drop.bonusSeed) {
      groundPush(x, y, 'seed:turnip', 1, 'seed');
    }
    game.emit('fx', { x, y, kind: 'leaf' });
    game.checkGoals();
    game.emit('dirty');
    return true;
  }

  function perform() {
    const { x, y, kind } = target;
    if (kind === 'harvest') doHarvest(x, y);
    else if (kind === 'water') doWater(x, y);
    else if (kind === 'clear') doClear(x, y);
    target = null;
    path = [];
    workT = 0;
    scanT = 0.1; // look for the next job almost immediately
  }

  // ---- frame update --------------------------------------------------------

  function update(dt) {
    pickupGround();
    if (!hired()) { actor = null; path = []; target = null; return; }
    if (!actor) spawn();
    if (!(dt > 0)) return;

    scanT -= dt;
    if (!target && scanT <= 0) {
      const task = findTask();
      if (!task) {
        scanT = cfg().scanInterval ?? 0.8;
      } else {
        const route = pathTo(task.x, task.y);
        if (route === null) {
          scanT = 2; // boxed in or unreachable — back off before retrying
        } else {
          target = task;
          path = route;
          workT = 0;
        }
      }
    }
    if (!target) {
      if (actor) { actor.moving = false; actor.idle += dt; }
      return;
    }

    const inReach = reach(Math.floor(actor.x), Math.floor(actor.y), target.x, target.y);
    if (inReach && !path.length) {
      actor.moving = false;
      const dxT = target.x + 0.5 - actor.x, dyT = target.y + 0.5 - actor.y;
      actor.dir = Math.abs(dxT) > Math.abs(dyT)
        ? (dxT < 0 ? 'left' : 'right')
        : (dyT < 0 ? 'up' : 'down');
      workT += dt;
      if (workT >= (cfg().workDelay ?? 0.5)) perform();
      return;
    }

    const waypoint = path[0] || { x: target.x + 0.5, y: target.y + 0.5 };
    const dx = waypoint.x - actor.x, dy = waypoint.y - actor.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
      path.shift();
      return;
    }
    actor.moving = true;
    actor.walk += dt;
    actor.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    const step = Math.min(dist, (cfg().walkSpeed ?? 1.65) * dt);
    actor.x += (dx / dist) * step;
    actor.y += (dy / dist) * step;
    if (step >= dist - 1e-6) path.shift();
  }

  return {
    update,
    spawn,
    get actor() { return actor; },
    get target() { return target; },
    // Payday for the coming day. Returns 'paid' | 'left' | null.
    payday() {
      if (!hired()) return null;
      const w = wage();
      if (game.s.cash >= w) {
        game.s.cash -= w;
        return 'paid';
      }
      game.s.helper.hired = false;
      actor = null;
      return 'left';
    },
    gateOk,
    wage,
  };
}
