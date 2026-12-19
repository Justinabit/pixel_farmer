// Phase 15 fishing: pure, synchronous rules (data/fishing.json). No DOM, no
// timers, no randomness that is not injected — every decision here is testable
// headless, and every number comes from data, never from code constants.

/** @returns {object} the fishing table (empty-shaped if data has none). */
export function table(data) {
  return data?.fishing || {};
}

export function rodById(data, id) {
  return (table(data).rods || []).find((r) => r.id === id) || null;
}

export function baitById(data, id) {
  return (table(data).baits || []).find((b) => b.id === id) || null;
}

export function fishById(data, id) {
  return (table(data).fish || []).find((f) => f.id === id) || null;
}

export function rodOrder(data) {
  return (table(data).rods || []).map((r) => r.id);
}

export function ownedRods(state) {
  return Array.isArray(state?.fishing?.rods) ? state.fishing.rods : [];
}

export function ownsRod(state, id) {
  return ownedRods(state).includes(id);
}

/** Player-level + fishing-skill gate for a rod, with a human reason. */
export function rodGate(data, state, rod) {
  if (!rod) return { ok: false, reason: 'Unknown rod.' };
  if ((state.level || 1) < rod.requiredLevel) {
    return { ok: false, reason: `Needs LV ${rod.requiredLevel}` };
  }
  if ((state.fishing?.skill || 1) < rod.requiredSkill) {
    return { ok: false, reason: `Needs Fishing ${rod.requiredSkill}` };
  }
  return { ok: true, reason: '' };
}

// ---- spots -----------------------------------------------------------------

/**
 * Classify every water tile into a connected component and label components
 * at/above `spotSplitTiles` as 'lake', everything smaller as 'pond'. World
 * layouts are seed-dependent, so this runs on the actual terrain string.
 * @returns {{spotAt: (x:number,y:number)=>('pond'|'lake'|null), sizes: Map}}
 */
export function classifyWater(terrain, cols, rows, splitTiles) {
  const seen = new Uint8Array(cols * rows);
  const label = new Int8Array(cols * rows); // 0 none, 1 pond, 2 lake
  const stack = [];
  const at = (x, y) => y * cols + x;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== 'W' || seen[i]) continue;
    const component = [];
    stack.length = 0;
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const idx = stack.pop();
      component.push(idx);
      const x = idx % cols;
      const y = (idx / cols) | 0;
      const neighbours = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
      for (const [nx, ny] of neighbours) {
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const ni = at(nx, ny);
        if (!seen[ni] && terrain[ni] === 'W') { seen[ni] = 1; stack.push(ni); }
      }
    }
    const kind = component.length >= (splitTiles || 40) ? 2 : 1;
    for (const idx of component) label[idx] = kind;
  }
  return {
    spotAt: (x, y) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows) return null;
      const v = label[at(x, y)];
      return v === 2 ? 'lake' : v === 1 ? 'pond' : null;
    },
    label
  };
}

// ---- skill -----------------------------------------------------------------

export function skillMax(data) {
  return table(data).skill?.max || 10;
}

/** XP needed to go from `skill` to `skill + 1` (Infinity at the cap). */
export function skillXpToNext(data, skill) {
  const s = table(data).skill || {};
  if (skill >= (s.max || 10)) return Infinity;
  return Math.round((s.xpBase || 35) * Math.pow(s.xpGrowth || 1.42, skill - 1));
}

/**
 * Apply fishing XP; mutate `fishing` ({skill, xp}) in place.
 * @returns {number[]} levels gained, e.g. [4, 5]
 */
export function applySkillXp(data, fishing, xp) {
  const max = skillMax(data);
  const gained = [];
  let points = Math.max(0, Number(xp) || 0);
  fishing.xp = Math.max(0, Number(fishing.xp) || 0);
  while (fishing.skill < max) {
    const need = skillXpToNext(data, fishing.skill);
    if (!Number.isFinite(need) || fishing.xp + points < need) break;
    const pool = fishing.xp + points;
    points = 0;
    fishing.xp = pool - need;
    fishing.skill += 1;
    gained.push(fishing.skill);
  }
  if (points > 0) fishing.xp += points;
  if (fishing.skill >= skillMax(data)) fishing.xp = Math.max(0, fishing.xp);
  return gained;
}

export function unlockNotes(data, levels) {
  const u = table(data).skill?.unlocks || {};
  const notes = [];
  for (const lv of levels) {
    if (u.lake && lv === u.lake) notes.push('Lake spots unlocked — the deep north-east water now takes line.');
    if (u.legend && lv === u.legend) notes.push('Legendary fish now bite (one per season).');
    const rod = (table(data).rods || []).find((r) => r.requiredSkill === lv);
    if (rod) notes.push(`${rod.name} unlocked at the market.`);
  }
  return notes;
}

// ---- catch rolls -----------------------------------------------------------

/** CATCH ZONE width (0..1 of the bar) for the current loadout. */
export function zoneWidth(data, skill, rodZone = 0, baitZone = 0) {
  const z = table(data).zone || {};
  const raw = (z.base ?? 0.38) + (z.perSkill ?? 0.012) * Math.max(0, skill - 1) + rodZone + baitZone;
  return Math.min(z.max ?? 0.75, Math.max(z.min ?? 0.35, raw));
}

/** Quality tier roll: 'normal' | 'silver' | 'gold'. */
export function rollQuality(data, skill, silverBonus = 0, rng = Math.random) {
  const q = table(data).quality || {};
  const silverP = (q.silverBase ?? 0.04) + (q.silverPerSkill ?? 0.016) * Math.max(0, skill - 1) + silverBonus;
  const goldP = (q.goldBase ?? 0.004) + (q.goldPerSkill ?? 0.005) * Math.max(0, skill - 1);
  const roll = rng();
  if (roll < goldP) return 'gold';
  if (roll < goldP + silverP) return 'silver';
  return 'normal';
}

export function qualityMultiplier(data, quality) {
  const m = table(data).quality?.multipliers || {};
  return m[quality] ?? 1;
}

export function qualityLabel(quality) {
  return quality === 'gold' ? 'Gold' : quality === 'silver' ? 'Silver' : '';
}

/** Fish that can bite right now: spot + season + skill gates + bait weights. */
export function eligibleFish(data, { spot, season, skill, rareMult = 1, legendMult = 1 }) {
  const unlocks = table(data).skill?.unlocks || {};
  const out = [];
  for (const f of table(data).fish || []) {
    if (f.spot !== spot) continue;
    if (!f.seasons.includes(season)) continue;
    if (f.rarity === 'legend') {
      if (skill < (unlocks.legend || 7)) continue;
      out.push({ fish: f, weight: f.weight * legendMult });
    } else if (f.rarity === 'rare') {
      out.push({ fish: f, weight: f.weight * rareMult });
    } else {
      out.push({ fish: f, weight: f.weight });
    }
  }
  return out.filter((e) => e.weight > 0);
}

/** Weighted pick from eligibleFish() output. */
export function pickFish(eligible, rng = Math.random) {
  if (!eligible.length) return null;
  let total = 0;
  for (const e of eligible) total += e.weight;
  let roll = rng() * total;
  for (const e of eligible) {
    roll -= e.weight;
    if (roll <= 0) return e.fish;
  }
  return eligible[eligible.length - 1].fish;
}

/** Seconds until the bobber dips for a fish of this rarity. */
export function biteDelay(data, rarity, skill, baitMult = 1, rng = Math.random) {
  const b = table(data).bite || {};
  const range = b.base?.[rarity] || b.base?.common || [2.5, 5];
  const [lo, hi] = range;
  const base = lo + rng() * (hi - lo);
  const scaled = base * baitMult * (1 + (b.perSkill ?? -0.02) * Math.max(0, skill - 1));
  return Math.max(b.minSeconds ?? 0.6, scaled);
}

/** One-way sweep duration for the mini-game marker (seconds). */
export function sweepSeconds(data, rarity, skill) {
  const m = table(data).marker || {};
  const base = m.passSeconds?.[rarity] ?? m.passSeconds?.common ?? 1.15;
  return Math.max(0.45, base * (1 + (m.perSkill ?? -0.015) * Math.max(0, skill - 1)));
}

/**
 * Marker position for elapsed time: triangle wave across 0..1 for `sweeps`
 * one-way passes, then done. Pure — the overlay and the tests share it.
 * @returns {{pos:number, pass:number, done:boolean}}
 */
export function markerPosition(elapsed, passSeconds, sweeps = 3) {
  const t = Math.max(0, elapsed);
  const cycle = t / Math.max(0.05, passSeconds);
  // +1e-9: a sweep boundary computed as `3 * sweep / sweep` must land on pass 3.
  const pass = Math.floor(cycle + 1e-9);
  if (pass >= sweeps) return { pos: 1, pass: sweeps, done: true };
  const frac = cycle - pass;
  const pos = pass % 2 === 0 ? frac : 1 - frac;
  return { pos, pass, done: false };
}

/** Is `pos` inside the centred CATCH ZONE of width `zone`? */
export function inCatchZone(pos, zone) {
  return Math.abs(pos - 0.5) <= zone / 2 + 1e-9;
}

// ---- journal ---------------------------------------------------------------

export function journalSets(data) {
  const fish = table(data).fish || [];
  const mk = (key, title, match) => ({
    key, title,
    ids: fish.filter(match).map((f) => f.id)
  });
  return [
    mk('pond', 'Forest Pond', (f) => f.spot === 'pond' && f.rarity !== 'legend'),
    mk('lake', 'North-East Lake', (f) => f.spot === 'lake' && f.rarity !== 'legend'),
    mk('legend', 'Legendaries', (f) => f.rarity === 'legend')
  ];
}

export function journalProgress(data, fishing) {
  const caught = fishing?.caught || {};
  return journalSets(data).map((set) => ({
    ...set,
    have: set.ids.filter((id) => (caught[id] || 0) > 0).length,
    total: set.ids.length,
    done: set.ids.every((id) => (caught[id] || 0) > 0)
  }));
}

/** Rewards for sets completed right now that were not claimed before. */
export function claimableRewards(data, fishing) {
  const claimed = fishing?.rewards || [];
  const progress = journalProgress(data, fishing);
  return (table(data).journalRewards || []).filter((r) => {
    if (claimed.includes(r.id)) return false;
    const set = progress.find((p) => p.key === r.set);
    return !!(set && set.done);
  });
}

// ---- sell ------------------------------------------------------------------

/** Total gold for a quality-bucketed stack {n, s, g} at base price. */
export function fishStackValue(data, stack, basePrice, multiplier = 1) {
  const n = Math.max(0, stack?.n || 0);
  const s = Math.max(0, stack?.s || 0);
  const g = Math.max(0, stack?.g || 0);
  const raw = n * qualityMultiplier(data, 'normal')
    + s * qualityMultiplier(data, 'silver')
    + g * qualityMultiplier(data, 'gold');
  return Math.round(raw * basePrice * multiplier);
}

// ---- save sanitizers (defaults for older saves; saveVersion stays 2) -------

const QUALITIES = ['normal', 'silver', 'gold'];

export function emptyFishing() {
  return { skill: 1, xp: 0, caught: {}, best: {}, casts: 0, rods: [], rewards: [] };
}

/** Normalize a loaded fishing block against the data tables. Never throws. */
export function sanitizeFishing(data, raw) {
  const out = emptyFishing();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const max = skillMax(data);
  const skill = Math.floor(Number(raw.skill));
  out.skill = Number.isFinite(skill) ? Math.min(max, Math.max(1, skill)) : 1;
  const xp = Math.floor(Number(raw.xp));
  out.xp = Number.isFinite(xp) && xp > 0 ? xp : 0;
  const casts = Math.floor(Number(raw.casts));
  out.casts = Number.isFinite(casts) && casts > 0 ? casts : 0;
  if (raw.caught && typeof raw.caught === 'object' && !Array.isArray(raw.caught)) {
    for (const [id, n] of Object.entries(raw.caught)) {
      const count = Math.floor(Number(n));
      if (fishById(data, id) && Number.isFinite(count) && count > 0) out.caught[id] = count;
    }
  }
  if (raw.best && typeof raw.best === 'object' && !Array.isArray(raw.best)) {
    for (const [id, q] of Object.entries(raw.best)) {
      if (fishById(data, id) && QUALITIES.includes(q)) out.best[id] = q;
    }
  }
  if (Array.isArray(raw.rods)) {
    out.rods = [...new Set(raw.rods.filter((id) => rodById(data, id)))];
  }
  if (Array.isArray(raw.rewards)) {
    const known = (table(data).journalRewards || []).map((r) => r.id);
    out.rewards = [...new Set(raw.rewards.filter((id) => known.includes(id)))];
  }
  return out;
}

/** Normalize inventory.fish: {id: {n, s, g}} with only known fish. */
export function sanitizeFishInventory(data, raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, stack] of Object.entries(raw)) {
    if (!fishById(data, id) || !stack || typeof stack !== 'object') continue;
    const clean = {};
    for (const q of QUALITIES) {
      const n = Math.floor(Number(stack[q === 'normal' ? 'n' : q === 'silver' ? 's' : 'g']));
      if (Number.isFinite(n) && n > 0) clean[q === 'normal' ? 'n' : q === 'silver' ? 's' : 'g'] = n;
    }
    if (clean.n || clean.s || clean.g) out[id] = clean;
  }
  return out;
}

/** Normalize inventory.bait: {id: count} with only known baits. */
export function sanitizeBaitInventory(data, raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, n] of Object.entries(raw)) {
    const count = Math.floor(Number(n));
    if (baitById(data, id) && Number.isFinite(count) && count > 0) out[id] = count;
  }
  return out;
}
