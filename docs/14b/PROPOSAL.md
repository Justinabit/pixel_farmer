# Phase 14B — Re-pricing proposal & results (APPLIED in v1.3.1)

Status: **applied** to `data/config.json`, `data/items.json`, `data/crops.json` with your
approval; balance tests, goal/hint copy and market shortfall messages updated in the same
release. Simulator: `tools/pacing-sim.mjs` (vanilla Node, no deps). It drives the **real
game rules and data** (energy costs, weather, crop growth/season rules, XP curve, level
gates, village requests, sprinkler coverage, compost jobs, material drops) and plays two
policies for N days:

- **efficient** — works until low energy (keeps 10 for watering), 3 Energy Drinks/day,
  always plants what fits the current/next season, full daily forage, all requests.
- **casual** — stops at 25 energy, ~14 heavy actions/day, at most 6 forage picks,
  small requests only.

Reports: days each of the 18 progression events becomes affordable (day + level),
cash earned per day by **level band**, **season** and **rebirth tier**, and late-game
seed payback. Rebirth timeline runs stay at tier 0; a separate run rebirths ASAP.

Run:

```bash
node tools/pacing-sim.mjs --days 750            # applied data (now == AFTER)
node tools/pacing-sim.mjs --prices docs/14b/pricing-candidate.json --days 750
node tools/pacing-sim.mjs --json out.json       # machine-readable
```

Full raw outputs: [`sim-before.md`](sim-before.md) (old data, final sim code),
[`sim-after.md`](sim-after.md) (applied data). Candidate overlay (kept for reference;
applied field-for-field): [`pricing-candidate.json`](pricing-candidate.json).

## Assumptions (same in BEFORE and AFTER, so both are comparable)

- Buys seeds only for tiles it can work soon; never buys fertilizer or compost inputs.
- Sells excess wood/stone/fiber but keeps a reserve for the next purchase's materials.
- Fixed purchase priority order (T1 hoe→can→axe→pick → East → T2 hoe→can→axe→pick →
  South → basic sprinkler → compost → up1 → SE → improved → up2 → advanced → Hilltop).
- Sprinklers water the rest of the night; their placement day has reduced harvest
  (evening watering), included in both runs.
- Efficient = rebirth 0 for timelines; a separate run rebirths ASAP for tier income.

## 1. Price table — BEFORE → AFTER (applied)

| Item | Before | Lvl | After | Lvl | Materials | Mult |
|---|---|---|---|---|---|---|
| Hoe T1 | 180g | L3 | 1300g | L4 | wood 15, fiber 10 | 7.2x |
| Hoe T2 | 520g | L6 | 3400g | L7 | wood 25, fiber 25 | 6.5x |
| Can T1 | 200g | L3 | 1050g | L4 | wood 10, stone 2 | 5.2x |
| Can T2 | 560g | L6 | 2400g | L7 | wood 22, stone 10 | 4.3x |
| Axe T1 | 260g | L3 | 1300g | L4 | stone 2, fiber 10 | 5.0x |
| Axe T2 | 640g | L6 | 2500g | L7 | stone 10, fiber 25 | 3.9x |
| Pickaxe T1 | 260g | L3 | 1100g | L4 | wood 8, fiber 10 | 4.2x |
| Pickaxe T2 | 640g | L6 | 2400g | L7 | stone 5, wood 12 | 3.8x |
| East Field | 350g | L2 | 1750g | L3 | — | 5.0x |
| South Field | 1013g | L4 | 5063g | L5 | — | 5.0x |
| Southeast Field | 2369g | L6 | 11846g | L7 | — | 5.0x |
| Hilltop Meadow | 5413g | L8 | 43000g (base 17477 ×1.35³) | L9 | — | 8.0x |
| Basic Sprinkler | 150g | L3 | 900g | L4 | stone 8, wood 12 | 6.0x |
| Improved Sprinkler | 400g | L5 | 2600g | L6 | stone 10, wood 20, fiber 15 | 6.5x |
| Sprinkler up1 (basic→improved) | 250g | L5 | 1700g | L6 | stone 8, wood 18, fiber 12 | 6.8x |
| Advanced Sprinkler | 900g | L8 | 42600g | L9 | stone 15, wood 30, fiber 25 | 47.3x |
| Sprinkler up2 (improved→advanced) | 500g | L8 | 40000g | L9 | stone 12, wood 30, fiber 25 | 80.0x |
| Rich Compost Bin | 300g | L5 | 1800g | L6 | wood 30, stone 8 | 6.0x |
| Basic Fertilizer | 18g | — | 90g | — | — | 5.0x |
| Quality Fertilizer | 45g | — | 240g | — | — | 5.3x |
| Energy Drink | 40g | — | 160g | — | — | 4.0x |
| Seed: Corn | 70g | L5 | 120g | same | — | 1.7x |
| Seed: Pumpkin | 95g | L7 | 175g | same | — | 1.8x |
| Seed: Blueberry | 60g | L1/R1 | 250g | same | — | 4.2x |
| Seed: Ember Pepper | 90g | L4/R1 | 225g | same | — | 2.5x |
| Seed: Melon | 120g | L3/R1 | 160g | same | — | 1.3x |
| Seed: Star Fruit | 180g | L5/R2 | 420g | same | — | 2.3x |
| Seed: Moonbloom | 240g | L7/R2 | 560g | same | — | 2.3x |
| Seed: Frost Pea | 300g | L6/R3 | 1500g | same | — | 5.0x |

- **Levels**: +1 on every gated item (as approved: "same or slightly higher").
- **Sprinkler invariants hold** (asserted in `tests/sprinklers.test.mjs`):
  basic 900 + up1 1700 = improved 2600; improved 2600 + up2 40000 = advanced 42600.
  No arbitrage: buy-improved-then-upgrade costs exactly the same as buying advanced
  directly. This is also why **up2 is 40000** and not the 9000 first proposed — see
  "Simulator findings" §7.
- **Material totals** (one full set): wood 232, stone 90, fiber 157 vs world supply
  ≈ wood 1400 / stone 310 / fiber 660 → comfortable, still requires deliberate
  gathering (stone is scarce early: the home farm zone has ~0–5 rocks; mining opens
  on day ~11 via the wild pass; fiber = bushes + weeds only, berry bushes are not
  choppable by design).

### Why most seeds are <4x

Seed cost must stay ≤ ~50–60% of the crop's full-cycle gross value or the crop is a
trap. Gross value is fixed (sell prices unchanged by mandate), so the cap forces the
multiplier: corn/pumpkin/starfruit/moonbloom land at exactly ~50–60% of gross; a 4x
raise on them would put cost **above** gross value (loss-making seeds) — rejected
without touching sell prices, which the sim proved unnecessary. All 8 raised seeds
pay back in **1 harvest** (see `sim-after.md` seed table).

## 2. Days to afford — BEFORE vs AFTER

### Efficient player (target player)

| Purchase | BEFORE day | AFTER day | Season (after) |
|---|---|---|---|
| Hoe T1 | 1 | 9 | Spring |
| Can T1 | 1 | 13 | Spring |
| Axe T1 | 1 | 13 | Spring |
| Pickaxe T1 | 1 | 11 | Spring |
| East Field | 2 | 9 | Spring |
| Basic Sprinkler | 5 | 13 | Spring |
| Hoe T2 | 2 | 23 | Spring |
| Can T2 | 3 | 29 | Summer |
| Axe T2 | 8 | 24 | Spring |
| Pickaxe T2 | 11 | 24 | Spring |
| South Field | 11 | 42 | Summer |
| Compost bin | 10 | 43 | Summer |
| Sprinkler up1 | 6 | 43 | Summer |
| Southeast Field | 18 | 46 | Summer |
| Improved Sprinkler | 11 | 48 | Summer |
| **Sprinkler up2** | **13** | **80** | **Autumn** |
| **Advanced Sprinkler** | **24** | **82** | **Autumn** |
| **Hilltop Meadow (final)** | **43** | **84** | **Autumn** |

Targets → results: T1 tier by days 8–12 → 9–13 ✓; T2 tier by days 20–30 → 23–29 ✓;
top upgrades "most of a year" (days 80–110) → up2 80, advanced 82, final land 84 ✓.
**Total run: 43 days → 84 days.**

### Casual player

| Purchase | BEFORE day | AFTER day |
|---|---|---|
| Hoe/Can/Axe/Pick T1 | 2/3/5/8 | 14/19/20/20 |
| East Field | 8 | 29 |
| Basic Sprinkler | 7 | 23 |
| Compost bin | 9 | 41 |
| Sprinkler up1 | 12 | 81 |
| T2 hoe/can/axe/pick | 20/22/22/26 | 69/52/75/69 |
| South Field | 29 | 125 |
| Improved Sprinkler | 18 | 103 |
| Southeast Field | 39 | 137 |
| Sprinkler up2 | 38 | 280 |
| Advanced Sprinkler | 52 | 505 |
| Hilltop Meadow (final) | 50 | 692 |

**Casual full completion: 52 days → 692 days** (≈6 in-game years on the deliberately
throttled casual policy: 14 heavy actions/day, 6 forage picks/day, 25-energy stop —
the profile exists to bound the slow end; nothing is locked out: 0 events not bought).

## 3. Cash earned per day — by level, season, rebirth tier

### Efficient, timeline run (rebirth 0)

| Level band | BEFORE g/day (days) | AFTER g/day (days) |
|---|---|---|
| LV 4–6 | 904 (1) | 904 (1) |
| LV 7–9 | 429 (4) | 382 (5) |
| LV 10 | 1799 (38) | 4472 (78) |

| Season | BEFORE g/day (days) | AFTER g/day (days) |
|---|---|---|
| Spring | 1028 (28) | 1081 (28) |
| Summer | 2811 (15) | 3473 (28) |
| Autumn | — (run ended) | 8005 (28) |

Gross earned stays similar; the seed raises are the sink that funds the slower
progression (the player recycles far more of every harvest back into seeds).

### Casual, timeline run

| Level band | BEFORE g/day | AFTER g/day |
|---|---|---|
| LV 1–3 | 92 | 88 |
| LV 4–6 | 95 | 93 |
| LV 7–9 | 122 | 280 |
| LV 10 | 644 | 771 |

| Season | BEFORE g/day | AFTER g/day |
|---|---|---|
| Spring | 210 (28d) | 974 (188d) |
| Summer | 818 (24d) | 1036 (168d) |
| Autumn | — | 476 (168d) |
| Winter | — | 523 (168d) |

### Rebirth tiers (separate run, rebirth ASAP)

| Tier | BEFORE g/day | AFTER g/day |
|---|---|---|
| R0 | 528 | 466 |
| R1 | 2010 | 2689 |
| R2 | 6133 | 5474 |
| R3 | 42 920 | 25 952 |
| R4 | 74 209 | 57 301 |
| R5 | 95 496 | 111 844 |
| R6 | 179 203 | 154 612 |
| R7 | 161 106 | 137 968 |
| R8 (new reach) | — | 175 142 |

Shape unchanged (exponential per tier; the seed raises cost the early rebirth tiers
~10–40% and are neutral later) → **rebirth curve: no change proposed or made.**

### What we did NOT change (and why)

- **Crop sell prices**: pacing achieved without them; seed raises absorb the late
  income stream instead. (Rule: change only if the sim proves necessity + smallest
  change — it does not prove necessity.)
- **XP curve**: level gates pass for both policies (efficient caps L10 ~day 43,
  casual ~day 60 of 692); raising XP would slow early tools without helping the
  late-game pacing problem. No change.
- **Material totals**: within supply; no farming of the void required.

## 4. Simulator findings worth knowing (report honestly)

1. **Watering can = income cap.** In BEFORE, the T1 can bought on day 1 still
   leaves watering energy-bound (water cost 4/tile, 12 base stamina). This is why
   the T1 tier sits at days 9–13 instead of day 1: it is the pacing anchor, not
   just a price.
2. **Stone scarcity is real.** ~0–5 rocks on the home plot; wild mining opens
   day ~11. Never price early content with heavy stone (we tried — T1 stalled).
   Candidate keeps stone to garnish (2–10) until T2.
3. **Forage is a burst income** (free energy, ~165 decor items sellable). Both
   policies already cap forage picks (efficient ~40/day, casual 6/day) to model a
   real player; nothing in the proposal relies on the burst.
4. **Out-of-season crops pause growth** (real game rule, by design). The sim's
   player removes its own out-of-season regrow crops at season boundaries (a real
   player can do this: removeCrop is available in-game); no game change made.
5. **Sprinkler placement days dip harvest** (watered only the next morning) —
   modeled in both runs.
6. **Spiky income** (big harvest days vs quiet days) means purchase days jitter
   ±3–5 days; windows (T1 ≈ 9–13, T2 ≈ 23–29, top tier 80–110) are the reliable
   statement, not exact days.
7. **Why the top three are priced where they are (invariant + seed-batch
   constraints).** Two hard constraints found by instrumenting the sim:
   (a) the sprinkler ladder must have no arbitrage — `improved + up2 = advanced`
   (existing test), and (b) the autumn planting window needs a **one-shot 24 000g
   seed batch on day 57**, while pre-batch cash peaks at ≈38 000g on day 56.
   Any of the three top purchases below ~40 000g fires on days 54–56, eats the
   seed batch, and collapses autumn income (8 005 → 4 496 g/day), sliding the
   whole tail past day 120. With `up2 > 38 019` the batch is always bought first
   (seeds run before purchases each day), and the parity chain then fixes
   `advanced = 40 000 + 2 600 = 42 600` and `Hilltop ≥ advanced` (43 000) to keep
   purchase order jump-free. Result: **80 / 82 / 84** — all three inside the
   approved 80–110 window. Earlier candidates (up2 9 000 / advanced 40 000 /
   Hilltop 35 675) hit the arbitrage rule; up2 22 000–34 000 variants all starved
   the autumn batch — both failure modes are reproducible from git history of
   this file if needed.

## 5. Applied in the v1.3.1 commit

1. `data/config.json` (plots), `data/items.json` (tools, sprinklers + legacy
   alias, compost, fertilizers, drink), `data/crops.json` (8 seed costs).
2. Game rules: tool upgrades and the compost bin now **check and consume
   materials** in `src/game.js` (previously cash-only), matching sprinklers.
3. Market UI: rows show the full price (gold + materials), disable when
   unaffordable, with shortfall toasts *"Need X more gold (have Y)"* /
   *"Need N more Stone (have M)"* across seeds, fertilizer, drinks, land, tools,
   compost and sprinklers.
4. Balance tests updated to the approved numbers (loop/progression/sprinklers;
   material-deduction assertions added; sprinkler gates derived from data).
5. `npm test` 21 suites green; contrast audit 48/48; Playwright smoke +
   multi-viewport screenshots (see `docs/screenshots/phase14b/`).
6. Version 1.3.1 (package.json, src/version.js, sw.js CACHE_VERSION), What's new
   entry, CHANGELOG section.
