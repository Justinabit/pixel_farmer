// Transient presentation only. Never owns inventory, world tiles, save data or
// gameplay RNG. Analytic ballistic contacts keep arcs/bounces elapsed-time based.
import { FOOT_TRAVEL } from '../art/farmer-motion.js';

export const FX_LIMITS = Object.freeze({ total: 192, particles: 144, drops: 24, trees: 6 });
export const TREE_FALL = Object.freeze({ tip: 0.72, hold: 0.18, fade: 0.5, duration: 1.4, frames: 18 });
export const DROP_TIMING = Object.freeze({ pause: 0.18, fly: 0.3 });
const EPS = 1e-9;
const category = f => f.kind === 'fallingTree' ? 'trees' : f.kind === 'drop' ? 'drops' : f.physics ? 'particles' : 'other';
const priority = f => f.text || f.kind === 'fallingTree' ? 3 : f.kind === 'drop' ? 2 : f.kind === 'cursor' ? 1 : 0;

export function fallDirection(x, y, player) {
  const dx = x + 0.5 - player.x, dy = y + 0.5 - player.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  if (Math.abs(dy) > EPS) return dy < 0 ? 'up' : 'down';
  return ['up', 'down', 'left', 'right'].includes(player.dir) ? player.dir : 'down';
}

export function treeFallFrame(age) {
  return Math.min(TREE_FALL.frames - 1, Math.floor(Math.max(0, age) / TREE_FALL.tip * (TREE_FALL.frames - 1)));
}

// Returns unused time after the final ground contact, so a drop can pause and
// begin flying in the SAME update, even if that update crossed several phases.
export function advanceBallistic(f, dt) {
  let remaining = dt;
  while (remaining > EPS && !f.resting) {
    const hit = (f.vz + Math.sqrt(f.vz * f.vz + 2 * f.gravity * Math.max(0, f.z))) / f.gravity;
    const h = Math.min(remaining, Math.max(0, hit));
    f.x += f.vx * h; f.y += f.vy * h;
    f.z = Math.max(0, f.z + f.vz * h - 0.5 * f.gravity * h * h);
    f.vz -= f.gravity * h;
    remaining -= h;
    if (hit <= h + EPS) {
      f.z = 0;
      if (f.bounce && f.bounces === 0) {
        f.bounces = 1; f.vz = Math.abs(f.vz) * 0.32;
        f.vx *= 0.55; f.vy *= 0.55;
      } else {
        f.resting = true; f.vx = 0; f.vy = 0; f.vz = 0;
      }
    } else break;
  }
  return f.resting ? remaining : 0;
}

export function createWorldFx({ data, getGame, onSound = () => {}, random = Math.random, reducedMotion = false, quality = 'normal' }) {
  const items = [];
  const tile = data.config.world.tile;
  let reduced = !!reducedMotion, lowQuality = quality === 'low';
  let lastPlayer = null, stepDistance = 0, foot = 0, pickupCooldown = 0;
  const player = () => getGame()?.s.player;
  const resetSteps = () => {
    const p = player(); lastPlayer = p ? { x: p.x, y: p.y } : null; stepDistance = 0; foot = 0;
  };
  resetSteps();

  function insert(f) {
    const type = category(f);
    const totalCap = lowQuality ? Math.floor(FX_LIMITS.total / 2) : FX_LIMITS.total;
    const rawCap = FX_LIMITS[type];
    const cap = rawCap && type === 'particles' && lowQuality ? Math.min(48, rawCap) : rawCap;
    if (cap && items.filter(a => category(a) === type).length >= cap) return null;
    if (items.length >= totalCap) {
      const i = items.findIndex(a => priority(a) < priority(f));
      if (i < 0) return null;
      items.splice(i, 1); // only cosmetic effects can be discarded
    }
    items.push(f); return f;
  }

  function burst(kind, x, y, count, shake = true) {
    const created = [];
    if (lowQuality && kind === 'dust') return created;
    const scaled = lowQuality ? Math.max(1, Math.ceil(count * 0.45)) : count;
    count = Math.min(lowQuality ? 48 : FX_LIMITS.particles, Math.max(0, Math.floor(scaled)));
    for (let i = 0; i < count; i++) {
      const leaf = kind === 'leaf', dust = kind === 'dust', clod = kind === 'clod';
      const life = leaf ? 2 + random() * 0.3 : dust ? 0.35 : data.config.fx.particleLife;
      const f = insert({ kind: kind === 'spark' ? 'rockChip' : kind, physics: true,
        x, y, originX: x, originY: y, shake: shake && !dust, age: 0, phase: random() * Math.PI * 2,
        ox: (random() - 0.5) * 5, oy: (random() - 0.5) * 3,
        vx: reduced ? 0 : (random() - 0.5) * (dust ? 0.2 : clod ? 1.8 : 0.85),
        vy: reduced ? 0 : (random() - 0.5) * (clod ? 0.9 : 0.45),
        z: reduced ? 0 : leaf ? 12 + random() * 8 : dust ? 0 : clod ? 3 : 2,
        vz: reduced ? 0 : leaf ? 8 + random() * 8 : dust ? 6 : clod ? 42 + random() * 24 : 30 + random() * 18,
        gravity: leaf ? 28 : dust ? 65 : kind === 'water' ? 210 : clod ? 200 : 180,
        bounce: kind === 'chip' || kind === 'spark' || clod, bounces: 0, resting: reduced,
        life, maxLife: life });
      if (f) created.push(f);
    }
    return created;
  }

  function add(e) {
    const p = player(); if (!p) return [];
    const x = e.x ?? p.x, y = e.y ?? p.y;
    const cx = e.x === undefined ? p.x : x + 0.5;
    const cy = e.y === undefined ? p.y : y + 0.5;
    let f;
    if (e.kind === 'cursor') f = { kind: 'cursor', x, y, life: 0.85, maxLife: 0.85 };
    else if (e.kind === 'swing') f = { kind: 'swing', tool: e.tool, life: 0.3, maxLife: 0.3 };
    else if (e.text) f = { kind: e.kind || 'text', text: e.text, x: cx, y: y - 0.15,
      age: 0, life: data.config.fx.floatLife, maxLife: data.config.fx.floatLife };
    else if (e.kind === 'sprinklerSpray') {
      // Morning water-spray burst from a sprinkler; omitted under reduced motion.
      if (reduced) return [];
      const created = [...burst('water', x + 0.5, y + 0.35, 6, false)];
      const targets = Array.isArray(e.tiles) ? e.tiles : [];
      for (const pos of targets) {
        created.push(...burst('water', pos.x + 0.5, pos.y + 0.5, 2, false));
      }
      return created;
    } else if (e.kind === 'uproot') {
      // The dug plant is tossed clear: off to one side when facing up or down,
      // onward when facing sideways. Reduced motion just lets it vanish.
      if (reduced) return [];
      const side = random() < 0.5 ? -1 : 1;
      const [vx, vy] = e.dir === 'left' ? [-1, 0] : e.dir === 'right' ? [1, 0] : [side, e.dir === 'up' ? -0.3 : 0.3];
      f = { kind: e.kind, crop: e.crop, stage: e.stage, withered: !!e.withered, regrowing: !!e.regrowing,
        physics: true, x: cx, y: cy, age: 0, spin: side, z: 2, vx: vx * (0.8 + random() * 0.5),
        vy: vy + (random() - 0.5) * 0.3, vz: 52 + random() * 16, gravity: 180,
        bounce: false, bounces: 0, resting: false, life: 0.95, maxLife: 0.95 };
    } else if (e.kind === 'fallingTree') {
      if (reduced) return [];
      f = { kind: e.kind, x, y, variant: e.variant ?? 0, season: e.season,
        direction: fallDirection(x, y, p), age: 0, landed: false,
        life: TREE_FALL.duration, maxLife: TREE_FALL.duration };
    } else if (e.kind === 'drop') {
      if (!e.itemId || !(e.quantity > 0)) return [];
      const drops = [];
      for (let i = 0; i < Math.min(3, e.quantity); i++) {
        const life = reduced ? 0.45 : 3;
        f = insert({ kind: 'drop', itemId: e.itemId, x: cx, y: cy, age: 0,
          z: reduced ? 0 : 4, vz: reduced ? 0 : 30 + random() * 10, gravity: 180,
          vx: reduced ? 0 : (random() - 0.5) * 0.7, vy: reduced ? 0 : (random() - 0.5) * 0.4,
          bounce: true, bounces: 0, resting: reduced, stage: reduced ? 'static' : 'pop',
          stageAge: 0, life, maxLife: life });
        if (f) drops.push(f);
      }
      return drops;
    } else return burst(e.kind || 'leaf', cx, cy,
      e.count ?? (e.kind === 'water' ? 8 : e.kind === 'harvest' ? 10 : e.kind === 'chip' || e.kind === 'spark' ? 7 : 6));
    const created = insert(f); return created ? [created] : [];
  }

  function pickup() {
    if (pickupCooldown <= EPS) { onSound('pickup'); pickupCooldown = 0.08; }
  }

  function advanceDrop(f, dt) {
    if (f.stage === 'static') { if (f.life <= EPS) pickup(); return; }
    let remaining = dt;
    if (f.stage === 'pop') {
      remaining = advanceBallistic(f, remaining);
      if (!f.resting) return;
      f.stage = 'pause'; f.stageAge = 0;
    }
    if (f.stage === 'pause') {
      const h = Math.min(remaining, DROP_TIMING.pause - f.stageAge);
      f.stageAge += h; remaining -= h;
      if (f.stageAge + EPS < DROP_TIMING.pause) return;
      f.stage = 'fly'; f.stageAge = 0; f.fromX = f.x; f.fromY = f.y;
    }
    if (f.stage === 'fly') {
      f.stageAge = Math.min(DROP_TIMING.fly, f.stageAge + remaining);
      const p = player(); if (!p) { f.life = 0; return; }
      const t = f.stageAge / DROP_TIMING.fly, ease = t * t * (3 - 2 * t);
      f.x = f.fromX + (p.x - f.fromX) * ease;
      f.y = f.fromY + (p.y + 0.2 - f.fromY) * ease;
      f.z = Math.sin(t * Math.PI) * 6;
      if (t + EPS >= 1) { f.life = 0; pickup(); }
    }
  }

  function advance(f, dt) {
    f.age = (f.age || 0) + dt; f.life -= dt;
    if (f.kind === 'fallingTree') {
      if (!f.landed && f.age + EPS >= TREE_FALL.tip) {
        f.landed = true;
        const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[f.direction];
        const x = f.x + 0.5 + d[0] * 1.8, y = f.y + 0.5 + d[1] * 1.2;
        const children = [...burst('leaf', x, y, 10, false), ...burst('dust', x, y, 8)];
        const remaining = Math.max(0, f.age - TREE_FALL.tip);
        if (remaining) for (const child of children) advance(child, remaining);
        onSound('treeLand');
      }
    } else if (f.kind === 'drop') advanceDrop(f, dt);
    else if (f.physics) { if (!reduced) advanceBallistic(f, dt); }
    else if (f.text && !reduced) f.y -= 0.75 * dt;
  }

  function footsteps(dt) {
    const g = getGame(), p = g?.s.player; if (!p) { resetSteps(); return; }
    if (!lastPlayer) { resetSteps(); return; }
    const dx = p.x - lastPlayer.x, dy = p.y - lastPlayer.y;
    const distance = Math.hypot(dx, dy);
    lastPlayer = { x: p.x, y: p.y };
    if (reduced || g.toolAction || distance < EPS || distance > data.config.player.speed * dt * 1.5 + 0.05) {
      stepDistance = 0; foot = 0; return;
    }
    const stride = FOOT_TRAVEL * 2 / tile;
    stepDistance += distance;
    while (stepDistance + EPS >= stride) {
      stepDistance -= stride; foot++;
      const x = p.x - dx / distance * stepDistance, y = p.y - dy / distance * stepDistance;
      const terrain = g.terrainAt(Math.floor(x), Math.floor(y));
      if (terrain !== 'D' && terrain !== 'P' && !g.tile(Math.floor(x), Math.floor(y))?.tilled) continue;
      burst('dust', x + (foot % 2 ? -0.15 : 0.15), y + 0.25, 2);
    }
  }

  function update(dt, { paused = false } = {}) {
    if (paused || !Number.isFinite(dt) || dt <= 0) return;
    pickupCooldown = Math.max(0, pickupCooldown - dt);
    // Snapshot iteration: landing children are explicitly advanced only by the
    // time remaining after impact, never by a full frame a second time.
    for (const f of [...items]) if (items.includes(f)) advance(f, dt);
    for (let i = items.length - 1; i >= 0; i--) if (items[i].life <= EPS) items.splice(i, 1);
    footsteps(dt);
  }

  function clear() { items.length = 0; pickupCooldown = 0; resetSteps(); }
  function setReducedMotion(value) {
    const next = !!value;
    if (next && !reduced) {
      for (let i = items.length - 1; i >= 0; i--) {
        if (items[i].physics || items[i].kind === 'drop' || items[i].kind === 'fallingTree') items.splice(i, 1);
      }
      resetSteps();
    }
    reduced = next;
  }
  function setQuality(value) {
    lowQuality = value === 'low';
  }
  return {
    items, add, update, clear, setReducedMotion, setQuality,
    get reducedMotion() { return reduced; },
    get quality() { return lowQuality ? 'low' : 'normal'; }
  };
}
