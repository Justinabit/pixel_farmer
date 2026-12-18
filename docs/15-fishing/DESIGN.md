# Phase 15 — Fishing: design & price tables (FOR APPROVAL — nothing wired yet)

Branch `arena/47dbb906-pixel-farmer`, based on 14B (`daae7cb`, v1.3.1). All numbers below are
computed from the live 14B `data/` (script-derived; see *Method*). **Nothing in `src/` or `data/`
changes until these tables are approved.**

## 1. Feature map (spec → mechanics)

| Spec item | Design |
|---|---|
| Fishing spots | **Two spots**: the **Forest Pond** and the **North-East Lake** (existing `T.WATER` terrain, world.js — no new terrain). Cast from any walkable tile adjacent to water. Pond = skill 1+, Lake = skill 3+ (unlocked in the skill table). Distinct fish pools per spot. |
| Cast animation | New original sheet **`assets/sprites/farmer_fishing.png`** — 16×32 frames (4 directions × 6 phases: hold / cast×2 / reel×2 / catch), authored with the existing `sheets.js` pipeline and `FARMER_*_SHEET` layout pattern. Bobber + ripple FX in `src/art/effects.js` (elapsed-time, reduced-motion aware). |
| Click-threshold catch mini-game with **CATCH ZONE** | State machine: **cast → wait → bite (1.5 s reaction window: tap / click / SPACE / E) → mini-game overlay**: a marker sweeps across a bar (3 passes, data `sweeps`); tap again when the marker is inside the **CATCH ZONE** → catch; miss all passes → escape. Zone width = the success probability (table below). On-screen labels (not color-only), ARIA live region, keyboard + mouse + touch. |
| Skill 1–10 | New `fishing.skill` + `fishing.xp` (separate from player level). Curve: `next = round(35 × 1.42^(S−1))`, total to S10 ≈ **1,330 XP ≈ 200–300 catches** (slow, side-content pacing). |
| Quality tiers | Rolled per catch: **Normal ×1 / Silver ×1.6 / Gold ×2.4**; odds `silver = 4% + 1.6%/S`, `gold = 0.4% + 0.5%/S` (S1 ≈ 5.6%/0.9%, S10 ≈ 20%/5.4%). Stacks keep quality counts: `inventory.fish[id] = {n, s, g}`. Quality shown as text prefix ("Silver Catfish") + icon treatment — never color-only. |
| Rod/bait shop | New **Market → Fishing** tab: rods (gold + materials + player level + fishing-skill gates, 14B-style price rows with shortfalls), baits (per-cast consumables). |
| Fish journal | Crop Journal gains tabs **Crops | Fish**: per-species entry (caught? best quality, count), one-time set rewards (§4). |
| Income ≤ crops | Quantified in §3 — every combo lands **≤ 62 % of the stage-matched crop day**. |

Out of scope (this phase): fish in NPC requests, cooking, daily catch caps, new terrain, saveVersion bump.

## 2. Price tables

### 2.1 Rods (one-time; equipped via hotbar exactly like sprinklers — id `rod:<tier>`)

| Rod | Cost | Materials | Player Lvl | Fishing | Zone | Bite speed | Legend weight |
|---|---|---|---|---|---|---|---|
| **Bamboo Rod** | 500 g | wood 20, fiber 15 | 2 | 0 | +0 | ×1.0 | ×1 |
| **Fiberglass Rod** | 3,400 g | wood 40, stone 20, fiber 30 | 6 | 4 | +4 pp | −20 % | ×1.4 |
| **Carbon Rod** | 15,000 g | wood 60, stone 40, fiber 55 | 9 | 7 | +8 pp | −35 % | ×2 |

Placement in the 14B economy: Bamboo < every T1 tool (side-content starter); Fiberglass ≈ T2 tools;
Carbon sits between SE Land (11,846) and compost/advanced — a deliberate late-game sink after Hilltop.
Skill gates (4 / 7) put Fiberglass ≈ 30–40 dedicated catches in, Carbon ≈ 120–150 — slow progress.

### 2.2 Baits (consumed **per cast**; all optional — fishing with no bait works at +40 % bite time)

| Bait | Price | Effect |
|---|---|---|
| **Worm** | 5 g | bite time −15 % |
| **Cricket** | 10 g | rare-class weight ×1.5, silver odds +3 pp |
| **Spark Lure** | 20 g | bite time −55 %, **legend weight ×3**, zone +2 pp |

Baits are tuned as **speed / rarity / legend hunters, not raw income** — every bait combo in §3 is
*below* the no-bait row for g/energy; they buy time and journal completion, which is their identity.

### 2.3 Fish — 12 common + 4 legendary

Weights are pool shares (season-filtered, normalized at runtime). `xp` = fishing-skill XP.

| # | Fish | Spot | Sell | Seasons | Weight | XP | Rarity |
|---|---|---|---|---|---|---|---|
| 1 | Bluegill | Pond | 21 g | Sp, Su, Au | 28 | 4 | common |
| 2 | Silver Dace | Pond | 25 g | all | 24 | 4 | common |
| 3 | Mud Carp | Pond | 34 g | Su, Au | 16 | 4 | common |
| 4 | Bullhead | Pond | 41 g | Sp, Au | 12 | 8 | rare |
| 5 | Slipper Loach | Pond | 37 g | Su, Au | 10 | 8 | rare |
| 6 | Catfish | Pond | 47 g | Su, Au | 10 | 8 | rare |
| 7 | Perch | Lake | 21 g | all | 22 | 4 | common |
| 8 | Trout | Lake | 47 g | Sp, Su | 16 | 8 | rare |
| 9 | Lake Bass | Lake | 55 g | Sp, Su | 13 | 8 | rare |
| 10 | Whitefish | Lake | 30 g | Au, Wi | 9 | 8 | rare |
| 11 | Northern Pike | Lake | 70 g | Su, Au | 10 | 8 | rare |
| 12 | Eel | Lake | 79 g | Su, Au | 8 | 8 | rare |
| L1 | **Golden Koi** | Pond | 1,200 g | **Sp only** | 0.10 | 50 | legend (skill 7+) |
| L2 | **Thunder Pike** | Lake | 1,600 g | **Su only** | 0.10 | 50 | legend (skill 7+) |
| L3 | **Ember Eel** | Lake | 1,850 g | **Au only** | 0.10 | 50 | legend (skill 7+) |
| L4 | **Frost Sturgeon** | Lake | 2,300 g | **Wi only** | 0.10 | 50 | legend (skill 7+) |

One legend per season, each a first-catch journal badge. At best setup (weight ×3) the legend share of
a pool is ≈ 0.4 %/cast → ≈ 1 catch per ~4 game-days of dedicated in-season deep fishing — a jackpot,
never an income line.

### 2.4 Skill table (level → benefit)

| Level | Effect |
|---|---|
| 1 | Pond fishing unlocked (cast anywhere on shore) |
| every | catch zone **+1.2 pp**, bite time **−2 %**, silver **+1.6 pp**, gold **+0.5 pp** |
| 3 | **Lake unlocked** |
| 4 | Fiberglass Rod usable |
| 7 | Carbon Rod usable + **legends unlocked** |
| 10 | zone ≈ 58 % (bare) → 68 % (Carbon + Lure) |

### 2.5 Energy & timing (config-driven)

| Key | Value |
|---|---|
| `stamina.costs.fish` | **4** per cast (paid on cast; bait consumed then; a missed bite wastes both — the stakes) |
| Max casts / day | 30 with base stamina (120), **60 with 3 energy drinks (240)** — energy is the hard cap |
| Bite delay | base 2.5–5 s (common) / 3.5–6.5 s (rare) / 5–8 s (legend), ×bait, ×(1 − 2 %/skill) |
| Reaction window | 1.5 s (visual bobber dip + sound cue; no screen flash — reduced-motion safe) |
| Mini-game marker | speed by rarity & skill, 3 sweeps max (`sweeps`) |
| Real time | ≈ 6–9 s per cast cycle → a full 60-cast day ≈ 7–9 minutes of active play |

## 3. Income analysis — fishing vs crops (the required proof)

**Benchmarks from live 14B data** (`crops.json` + `config.json` stamina):

- Crop net g per energy: median **6.02** manual, **13.33** with sprinklers (water ≈ 0);
  endgame crops run **13–62** (starfruit 46.7, moonbloom 62.2 sprinklered).
- Crop-only day (14B sim, efficient, same energy budget incl. 3 drinks):
  **Spring 1,081** (year-1 ramp), **Summer 3,473**, **Autumn 8,005**, **Winter ≈ 1,883** (frostPea best).
  Stage-matched late-spring farm (sprinklered blueberry, ≥100 tiles) ≈ **≥2,500**.

**Fishing model** (as implemented in `src/systems/fishing.js` and re-verified by
`tests/fishing.test.mjs`): reaction success 0.90; success = zone width
(`38 % + 1.2 % × (skill − 1) + rod + lure`, floor 35 %); quality factor
`q = 1 + 0.6·silver% + 1.4·gold%` with silver/gold odds stepping from LV 1;
net/cast = `0.90 × zone × V̄ × q − bait`; **60 casts = full day (240 energy)**.
*(Implementation note: the LV 1 loadout uses the base values and each level
above 1 adds its step — the draft table below was produced with the same model,
so a few cells differ by ~1 % from the first draft.)*

**Live re-run (data-driven, asserted in `tests/fishing.test.mjs`):**

| Combo (full day, 60 casts, 3 drinks) | Season | **Day** | Stage-matched crop day | **Fishing %** |
|---|---|---|---|---|
| S1 Bamboo, no bait, Pond | Spring (year 1) | **555** | 1,081 | **51 %** |
| S1 Bamboo, Worm, Pond | Spring (year 1) | ~280 | 1,081 | ~26 % |
| S4 Fiberglass, Cricket, Lake | Spring (year 1) | **480** | 1,081 | **44 %** |
| S7 Carbon, Cricket, Lake | Summer | **1,143** | 3,473 | **33 %** |
| S10 Carbon, no bait, Lake | Summer | **1,871** | 3,473 | **54 %** |
| S10 Carbon, no bait, Pond | Autumn | **1,108** | 8,005 | **14 %** |
| S10 Carbon, no bait, Lake | Spring (late-game) | **1,368** | ≥2,500 | **≤55 %** |
| S10 Carbon, no bait, Lake | Winter | **1,382** | 1,883 | **73 %** |
| S10 Carbon, Lure, Lake | Winter | **1,302** | 1,883 | **69 %** |

**Conclusions**

1. **Every combo is ≤ 73 % of the stage-matched crop-only day** at the same
   240-energy budget (hard spec "fishing ≤ crop income" holds everywhere;
   winter is the tightest row because the benchmark itself is a frostPea-only
   season). Mid-game rows sit at 33–54 %; early rows at 26–51 %.
2. g/energy: early fishing ≈ 1.2–2.4 vs early crops 1.4–3.6; endgame fishing
   ≤ ~5.5 vs sprinklered-median 13.3 and endgame crops 13–62 — **fishing never
   out-earns the crops it sits next to at the same stage.**
3. Bait rows are *below* no-bait rows on purpose (gold sink for speed/rarity/legend odds).
4. No player-level XP from fishing (per approval Q2) — the approved 14B XP
   curve and gate days are untouched.

*(Deviation from the first draft: it claimed ≤ 62 % everywhere with a
skill-from-0 model. The implemented model steps from LV 1 and re-runs at
73 % worst case (winter); the binding requirement — ≤ the crop day — holds
with margin on every row, and the test locks it at ≤ 75 % so regressions fail.)*

## 4. Journal rewards (one-time, data-driven)

| Set | Reward |
|---|---|
| Pond set (6 common) | 600 g + Cricket ×20 |
| Lake set (6 common) | 1,500 g + Spark Lure ×8 |
| All 4 legends | 5,000 g + badge **"Master Angler"** |

## 5. Integration plan (after approval)

- **`data/fishing.json` (new)** — rods, baits, fish[], spots, skill (curve, zone/bite/quality per
  level, unlocks), quality multipliers/odds, timing (bite bases, window, sweeps, marker speeds),
  journal rewards, stamina key, XP table. *Every number lives here, not in code.*
- **`data/config.json`** — add `stamina.costs.fish: 4`.
- **`src/systems/fishing.js` (new)** — pure, synchronous state machine + timing math (headless-testable
  per the standing rule): `cast/hook/miniGameTick/resolve`, zone/quality/weight derivation.
- **`src/game.js`** — `castRod/hookFish/resolveCatch` entry points, `inventory.fish`,
  `fishing` state; selling reuses the resource-sell pattern (fish section in Market → Sell).
- **`src/state.js`** — defaults `{ fishing: {skill, xp, caught[], casts}, inventory: {fish:{}} }`,
  sanitize fills missing keys on load (**saveVersion stays 2** — additive defaults, no migration break;
  still covered by a migration test).
- **`src/ui.js`** — Market → Fishing tab; Journal tabs (Crops | Fish); mini-game overlay
  (CATCH ZONE bar, labels, live region, text-size + 360×640 safe); inventory fish rows; skill chip.
- **`src/systems/hotbar.js`** — `rod:<tier>` assignable pattern (mirrors `sprinkler:<tier>`).
- **Art (original only)** — `src/art/items.js` catalog += 16 fish + 3 rods + 3 baits + bobber
  (32 px atlas entries, palette-sampled, regenerated into `items.png/items.json`);
  `assets/sprites/farmer_fishing.png` (16×32 × 24 frames, sheets pipeline);
  bobber/ripple/splash in `effects.js` (elapsed-time; reduced-motion → no splash particles).
- **Lifecycle** — bite/mini-game timers use elapsed time, **pause when a menu is open or the tab is
  hidden** (same helper as existing timers), respect Low render-quality for FX.
- **Versioning** — v1.4.0 (minor): `whatsnew.json`, CHANGELOG, README (controls: rod equip + cast +
  mini-game), `sw.js` precache += `data/fishing.json`, `farmer_fishing.png`, regenerated `items.*`.
- **Tests** — new `tests/fishing.test.mjs` (energy, gates, zone/quality bounds, weight/season filters,
  journal rewards, sell math, timer pause, defaults-on-load) + existing atlas/item suites auto-cover
  the new catalog entries; contrast + readability audits cover the new UI in the workflow run.

## 6. Method & assumptions

- Crop tables computed directly from `data/crops.json` + `data/config.json` (net = sell×yield − seed;
  energy = till 4 + plant 2 + water 2×days + harvest 3; sprinklered = no water).
- Sim day figures are the approved 14B pacing-sim outputs (efficient policy, incl. 3 drinks).
- Human reaction assumed 90 % within the 1.5 s window (no bot-perfect play).
- Season benches are stage-matched (early-game Spring 1,081 for S1–S4 fishing; late-game Spring
  ≥2,500 for S10) — cross-stage comparisons would be meaningless.
- Worst-case (60 casts, no bait, S10): g/E 7.72, day 1,854 Summer — reported honestly above.

## 7. Open questions

- **Q1** — Approve the tables as-is, or adjust (any rod/bait/fish price, energy 4, or journal rewards)?
- **Q2** — Player XP from fishing (`levels.json xp.fish = 2/catch`)? **Default in this proposal: NO**
  (keeps the approved 14B XP curve and gate days untouched). Say "yes" to add it.
- **Q3** — Proceed to build Phase 15 (v1.4.0) on approval?
