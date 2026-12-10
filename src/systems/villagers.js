// Runtime-only villagers. Definition coordinates remain immutable home anchors;
// neither route choices, clocks nor positions belong to save/progression state.
import { seededRandom } from '../util.js';

export const VILLAGER = Object.freeze({ radius: 0.27, homeRadius: 3, notice: 2, step: 1 / 60 });
const EPS = 1e-9;
const DIRECTIONS = [['down', 0, 1], ['left', -1, 0], ['right', 1, 0], ['up', 0, -1]];
export function faceToward(n, p) {
  const dx = p.x - n.x, dy = p.y - n.y;
  if (Math.abs(dx) + Math.abs(dy) < EPS) return;
  n.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
}

export function createVillagers(game) {
  let accumulator = 0, dialogueId = null, reduced = false;
  const actors = game.data.npcs.map((definition, i) => ({
    ...definition, x: definition.x + 0.5, y: definition.y + 0.5,
    homeX: definition.x + 0.5, homeY: definition.y + 0.5,
    dir: definition.dir || 'down', moving: false, walk: 0, idle: 0,
    wait: 0.8 + i * 0.45, target: null, decisions: 0,
    speed: definition.id === 'pip' ? 1.3 : definition.id === 'fen' ? 0.85 : 1.05
  }));
  const stop = n => { n.moving = false; n.walk = 0; n.target = null; };
  const roll = n => seededRandom(`villager|${n.id}|${n.decisions++}`);
  function occupied(x, y, except = null, includePlayer = false) {
    const diameter = VILLAGER.radius * 2;
    if (actors.some(n => n !== except && Math.hypot(n.x - x, n.y - y) < diameter - EPS)) return true;
    const p = game.s.player;
    return includePlayer && Math.hypot(p.x - x, p.y - y) < diameter - EPS;
  }
  function canStand(x, y, actor) {
    if (Math.hypot(x - actor.homeX, y - actor.homeY) > VILLAGER.homeRadius + EPS) return false;
    const r = VILLAGER.radius;
    for (const dx of [-r, r]) for (const dy of [-r, r]) {
      const tx = Math.floor(x + dx), ty = Math.floor(y + dy);
      const tile = game.tile(tx, ty), terrain = game.terrainAt(tx, ty);
      if (game.data.isSolid(tx, ty) || !['G', 'D', 'P'].includes(terrain)
        || !tile || tile.object || tile.crop || game.data.stationAt(tx, ty)) return false;
    }
    return !occupied(x, y, actor, true);
  }
  function choose(n) {
    // Cardinal tile-centre goals avoid diagonal corner cuts. A stopped actor
    // can be between centres; short swept steps still check the full footprint.
    const start = Math.floor(roll(n) * DIRECTIONS.length);
    for (let i = 0; i < DIRECTIONS.length; i++) {
      const [dir, dx, dy] = DIRECTIONS[(start + i) % DIRECTIONS.length];
      const x = Math.floor(n.x) + 0.5 + dx, y = Math.floor(n.y) + 0.5 + dy;
      if (!canStand(x, y, n)) continue;
      n.target = { x, y }; n.dir = dir; return;
    }
    n.wait = 0.8 + roll(n); // boxed-in villagers wait/retry, never spin or teleport
  }
  function step(dt) {
    const p = game.s.player;
    for (const n of actors) {
      if (n.id === dialogueId || Math.hypot(n.x - p.x, n.y - p.y) <= VILLAGER.notice + EPS) {
        stop(n); n.idle += dt; n.wait = Math.max(n.wait, 0.5); faceToward(n, p); continue;
      }
      if (reduced) { stop(n); n.idle += dt; continue; }
      if (n.wait > EPS) { n.wait = Math.max(0, n.wait - dt); stop(n); n.idle += dt; continue; }
      if (!n.target) choose(n);
      if (!n.target) { n.moving = false; n.walk = 0; n.idle += dt; continue; }
      const dx = n.target.x - n.x, dy = n.target.y - n.y, distance = Math.hypot(dx, dy);
      const travel = Math.min(n.speed * dt, distance);
      const x = n.x + dx / (distance || 1) * travel, y = n.y + dy / (distance || 1) * travel;
      if (!canStand(x, y, n)) { stop(n); n.wait = 0.5 + roll(n); continue; }
      faceToward(n, n.target); n.x = x; n.y = y;
      n.moving = travel > EPS; n.walk += dt; n.idle = 0;
      if (travel + EPS >= distance) { n.target = null; n.wait = 0.8 + roll(n) * 1.8; }
    }
  }
  function update(dt, { paused = false } = {}) {
    if (paused || !Number.isFinite(dt) || dt <= 0) return;
    // One simulation cadence makes route decisions/contact checks independent
    // of display Hz; carry residual time rather than dropping fractional steps.
    accumulator += dt;
    while (accumulator + EPS >= VILLAGER.step) { step(VILLAGER.step); accumulator -= VILLAGER.step; }
  }
  function setDialogue(id) {
    dialogueId = actors.some(n => n.id === id) ? id : null;
    const n = actors.find(n => n.id === dialogueId);
    if (n) { stop(n); faceToward(n, game.s.player); }
  }
  function setReducedMotion(value) {
    reduced = !!value;
    if (reduced) for (const n of actors) stop(n);
  }
  return { actors, update, occupied, canStand, setDialogue, setReducedMotion,
    get dialogueId() { return dialogueId; } };
}
