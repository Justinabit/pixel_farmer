// =============================================================================
// Cutscene walk planning (Phase 22B): A* over the walkable tile grid for the
// "Long way home" cutscene, plus the speed rule that decides how long the walk
// takes and when the sky time-lapse takes over. Pure and DOM-free: it only
// reads the game (tiles, terrain, actors) and never mutates state.
// =============================================================================

import { isBlockingObject } from '../world.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const EPS = 1e-9;

/** Non-blocking terrain the farmer may walk over (matches Game.blocked minus actors). */
const WALKABLE_TERRAIN = new Set(['G', 'D', 'P', 'S']);

/** A villager or the helper standing on this tile? */
export function actorAtTile(game, x, y) {
  const npcs = game.npcs || [];
  for (const n of npcs) {
    if (Math.floor(n.x) === x && Math.floor(n.y) === y) return { kind: 'villager', id: n.id, x: n.x, y: n.y };
  }
  const h = game.helperActor;
  if (h && Math.floor(h.x) === x && Math.floor(h.y) === y) return { kind: 'helper', id: 'helper', x: h.x, y: h.y };
  return null;
}

/**
 * Walkable tile for the cutscene path: inside the map, not solid, not water,
 * no blocking object, and (unless actors are ignored) nobody standing on it.
 */
export function walkableTile(game, x, y, opts = {}) {
  const data = game.data;
  if (x < 0 || y < 0 || x >= game.s.cols || y >= game.s.rows) return false;
  if (data.isSolid(x, y)) return false;
  const terrain = game.terrainAt(x, y);
  if (!WALKABLE_TERRAIN.has(terrain)) return false;
  const tile = game.tile(x, y);
  if (tile && tile.object && isBlockingObject(tile.object.kind, data)) return false;
  if (!opts.ignoreActors && actorAtTile(game, x, y)) return false;
  return true;
}

/**
 * A* from a fractional world position to a fractional target position.
 * Returns { points: [{x,y}], tiles, length, usedActors } or null when the
 * target cannot be reached even with actors treated as passable.
 * `points` starts at the exact `from`, visits tile centres, and ends at the
 * exact `to`; `length` is the walked distance in tiles.
 */
export function findPath(game, from, to, opts = {}) {
  const cols = game.s.cols, rows = game.s.rows;
  const sx = Math.floor(from.x), sy = Math.floor(from.y);
  const tx = Math.floor(to.x), ty = Math.floor(to.y);
  const startExact = { x: from.x, y: from.y };
  const endExact = { x: to.x, y: to.y };
  const direct = () => {
    const pts = [startExact];
    if (tx !== sx || ty !== sy) pts.push({ x: tx + 0.5, y: ty + 0.5 });
    pts.push(endExact);
    return finish(pts, 0, opts.ignoreActors ? true : false);
  };
  if (sx === tx && sy === ty) return direct();

  const attempt = (ignoreActors) => {
    const total = cols * rows;
    const gScore = new Float64Array(total).fill(Infinity);
    const came = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const open = []; // binary min-heap of [f, index]
    const h = (x, y) => Math.abs(x - tx) + Math.abs(y - ty);
    const push = (f, idx) => {
      open.push([f, idx]);
      let i = open.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (open[p][0] <= open[i][0]) break;
        [open[p], open[i]] = [open[i], open[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = open[0];
      const last = open.pop();
      if (open.length) {
        open[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < open.length && open[l][0] < open[m][0]) m = l;
          if (r < open.length && open[r][0] < open[m][0]) m = r;
          if (m === i) break;
          [open[m], open[i]] = [open[i], open[m]];
          i = m;
        }
      }
      return top;
    };
    const startIdx = sy * cols + sx;
    gScore[startIdx] = 0;
    push(h(sx, sy), startIdx);
    while (open.length) {
      const [, cur] = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % cols, cy = (cur / cols) | 0;
      if (cx === tx && cy === ty) {
        const out = [];
        for (let c = cur; c !== -1 && c !== startIdx; c = came[c]) out.push({ x: (c % cols) + 0.5, y: ((c / cols) | 0) + 0.5 });
        out.reverse();
        const pts = [startExact, ...out];
        pts.push(endExact);
        return finish(pts, cur, ignoreActors);
      }
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = ny * cols + nx;
        if (closed[ni]) continue;
        if (!(nx === tx && ny === ty) && !walkableTile(game, nx, ny, { ignoreActors })) continue;
        // The start tile may be occupied (e.g. by a villager); allow leaving it.
        const step = 1;
        const g = gScore[cur] + step;
        if (g < gScore[ni]) {
          gScore[ni] = g;
          came[ni] = cur;
          push(g + h(nx, ny), ni);
        }
      }
    }
    return null;
  };

  const withActors = attempt(!!opts.ignoreActors);
  if (withActors) return withActors;
  if (opts.ignoreActors) return null;
  const ignoring = attempt(true);
  return ignoring || null;
}

function finish(points, _node, usedActors) {
  const length = pathLength(points);
  return { points, tiles: points.length, length, usedActors: !!usedActors };
}

/** Polyline length in tiles. */
export function pathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}

/** Cumulative distances along a polyline. */
export function cumulative(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    out.push(out[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return out;
}

/** Position + facing at a walked distance along a polyline. */
export function pointAlong(points, dist, cum = null) {
  const cs = cum || cumulative(points);
  const total = cs[cs.length - 1];
  const d = Math.max(0, Math.min(total, dist));
  if (points.length === 1) return { x: points[0].x, y: points[0].y, dir: 'down' };
  let i = 1;
  while (i < cs.length - 1 && cs[i] < d) i++;
  const a = points[i - 1], b = points[i];
  const span = cs[i] - cs[i - 1];
  const k = span > EPS ? (d - cs[i - 1]) / span : 1;
  const x = a.x + (b.x - a.x) * k;
  const y = a.y + (b.y - a.y) * k;
  const dx = b.x - a.x, dy = b.y - a.y;
  let dir = 'down';
  if (Math.abs(dx) > Math.abs(dy)) dir = dx < 0 ? 'left' : 'right';
  else if (Math.abs(dy) > EPS) dir = dy < 0 ? 'up' : 'down';
  return { x, y, dir };
}

/** Nearest point index/distance of a polyline from the end (for teleport targets). */
export function distanceFromEnd(points, cum, tiles) {
  const total = cum[cum.length - 1];
  return Math.max(0, total - Math.max(0, Number(tiles) || 0));
}

/**
 * Speed rule for the Type 2 walk (all numbers come from data/cutscenes.json):
 *
 *   tNormal = distance / speed
 *   - tNormal <= maxWalkSeconds:  normal pace (short walks are slowed to minSeconds)
 *   - otherwise speed up, capped at maxSpeedMult; duration = tNormal / mult
 *   - if that would still exceed timelapseAfterSeconds: walk at max speed for
 *     timelapseAfterSeconds, dissolving through the sky time-lapse over the last
 *     timelapseDissolveSeconds and reappearing teleportTiles before the door,
 *     then walk the last tiles at max speed.
 *
 * Returns { mode, speedMult, walkSeconds, totalSeconds, reappearSeconds,
 *           speedLinesFrom, dissolveFrom, dissolveTo, teleportAt, teleportTiles, capped }.
 */
export function planWalk(walkCfg, distance, speed) {
  const w = walkCfg || {};
  const minSeconds = w.minSeconds ?? 0.8;
  const maxWalkSeconds = w.maxWalkSeconds ?? 5;
  const maxSpeedMult = w.maxSpeedMult ?? 2.2;
  const timelapseAfterSeconds = w.timelapseAfterSeconds ?? 11;
  const timelapseWalkSeconds = w.timelapseWalkSeconds ?? 2.5;
  const timelapseDissolveSeconds = w.timelapseDissolveSeconds ?? 0.5;
  const teleportTiles = w.teleportTiles ?? 4;
  const v = Math.max(0.1, Number(speed) || 5.2);
  const dist = Math.max(0, Number(distance) || 0);
  const tNormal = dist / v;
  const base = {
    mode: 'normal', speedMult: 1, walkSeconds: tNormal, totalSeconds: tNormal, reappearSeconds: 0,
    speedLinesFrom: Infinity, dissolveFrom: Infinity, dissolveTo: Infinity, teleportAt: Infinity,
    teleportTiles: 0, capped: false, tNormal
  };
  if (tNormal <= maxWalkSeconds + EPS) {
    if (tNormal >= minSeconds - EPS) return base;
    return { ...base, speedMult: tNormal > EPS ? tNormal / minSeconds : 1, walkSeconds: minSeconds, totalSeconds: minSeconds };
  }
  const mult = Math.min(maxSpeedMult, tNormal / maxWalkSeconds);
  const seconds = tNormal / mult;
  if (seconds <= timelapseAfterSeconds + EPS) {
    return { ...base, mode: 'speed', speedMult: mult, walkSeconds: seconds, totalSeconds: seconds, speedMultRequested: mult, capped: mult >= maxSpeedMult - 1e-9 };
  }
  // Sky time-lapse gate: walk at max speed for timelapseAfterSeconds, then the
  // dissolve covers the last timelapseDissolveSeconds and the farmer reappears
  // `teleportTiles` before the door (or keeps walking if closer than that).
  const reappearSeconds = teleportTiles / (v * maxSpeedMult);
  const dissolveFrom = timelapseAfterSeconds - timelapseDissolveSeconds;
  return {
    ...base, mode: 'timelapse', speedMult: maxSpeedMult, walkSeconds: timelapseAfterSeconds,
    totalSeconds: timelapseAfterSeconds + reappearSeconds, reappearSeconds,
    speedLinesFrom: Math.max(0, timelapseAfterSeconds - timelapseWalkSeconds),
    dissolveFrom, dissolveTo: timelapseAfterSeconds, teleportAt: timelapseAfterSeconds,
    teleportTiles, capped: true, speedMultRequested: mult
  };
}
