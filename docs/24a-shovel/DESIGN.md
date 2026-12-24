# Phase 24A: shovel design

Status: **approved 2026-12-22** with the recommended defaults, including the seed-price rule.

## Findings and conflicts

1. **The shovel is more than convenience.** Today nothing removes an unripe, non-regrowing crop.
   `harvest` says "Keep watering!" and `removeCrop` accepts regrowing plants only. A season change
   can lock a tile for up to 84 days (a Winter-only crop). The shovel is the first way out.
2. **Phase 23A is not committed.** On approval it gets its own commit before any shovel code.
3. **3×1 direction.** The hoe and can row is always horizontal and ignores facing. The shovel reuses
   the scythe's area, which turns with the farmer.
4. **Foot press.** The action sheets keep both boots planted. The shovel needs its own pose that
   lifts one boot, and its own timing (0.45 s; other tools stay at 0.4 s).
5. **Withered crops never occur** (`growth.witherEnabled: false`). Tests will cover them; the manual
   checklist needs the `?e2e=1` hook to create one.
6. **The default hotbar is full** (7 tools + 2 seed slots), so buying the shovel cannot auto-place it.

## Decisions (recommended defaults)

| # | Question | Default |
|---|----------|---------|
| 1 | Acquisition | Market, **200g at LV 2**, no materials |
| 1 | Hotbar | Never in the default layout (new or old saves). On purchase it fills an empty slot if there is one; otherwise Inventory → Tools → Put in hotbar |
| 2 | Refund | **Nothing.** Fertilizer is lost; the confirm and result text say so |
| 2 | Ripe crops | **Confirm**, and say the scythe would harvest them |
| 3 | Confirm when | ripe, regrowing, **more than 1 watered day**, or **seed price ≥ 200g** (see below) |
| 3 | No confirm | brand-new or 1-day cheap seedlings, withered crops |
| 3 | Area | one confirm per swing: "Remove 4 crops: 2 Potato, 2 Turnip (1 ripe)? Seeds and fertilizer are not returned." |
| 3 | "Don't ask again" | Not added |
| 4 | Energy | **2 per swing** at every tier (`stamina.costs.dig`); no XP, stats, goal or request credit |
| 5 | Scythe | Unchanged. Keep its regrowing-plant confirm and mention the shovel there once owned |
| 6 | Targets | Crops only. No untilling. Nothing to dig → "Nothing to dig up", no energy. An object ahead gets the usual "You need the …" answer; objects on side tiles are skipped |
| 6 | Area shape | 3×1 across facing; 3×3 centred on the tile ahead (includes the farmer's tile), as the scythe |

**Seed-price rule.** It goes beyond "no confirm for brand-new seedlings". Without it, one mistap can
destroy a 1,500g Frost Pea seed with nothing back. It covers Blueberry, Ember Pepper, Starfruit,
Moonbloom and Frost Pea. Set `seedPriceFrom` to `null` to drop it.

A confirm opens before the swing starts, so cancelling leaves no half-finished action, no energy
spent and no tile changed. "Yes" plays the swing and digs on the strike frame.

## Prices

| Item | Cost | Level | Materials | Area | Efficient player | Casual player |
|------|------|-------|-----------|------|------------------|---------------|
| Shovel | 200g | 2 | none | 1 tile | day 1 | day 1 |
| Sturdy Shovel (T1) | 800g | 4 | 10 wood, 5 stone | 3×1 | day 17 | day 21 |
| Broad Shovel (T2) | 1,800g | 7 | 18 wood, 12 stone | 3×3 | day 37 | day 73 |

Alternatives, same levels and materials (day bought, efficient / casual):

| T1 / T2 price | T1 | T2 |
|---------------|----|----|
| 500g / 1,200g | 13 / 16 | 28 / 42 |
| **800g / 1,800g** | **17 / 21** | **37 / 73** |
| 1,200g / 2,800g (scythe-like) | 20 / 36 | 39 / 104 |

```json
"shovel": { "name": "Shovel", "cost": 200, "requiredLevel": 2, "materials": {},
  "confirm": { "moreThanDays": 1, "seedPriceFrom": 200 } },
"toolUpgrades": { "shovel": [
  { "name": "Sturdy Shovel", "cost": 800, "requiredLevel": 4,
    "materials": { "wood": 10, "stone": 5 }, "area": { "w": 3, "h": 1 }, "note": "Digs a 3x1 row." },
  { "name": "Broad Shovel", "cost": 1800, "requiredLevel": 7,
    "materials": { "wood": 18, "stone": 12 }, "area": { "w": 3, "h": 3 }, "note": "Digs a 3x3 patch." }
] }
```

### Method and limits

- A copy of `tools/pacing-sim.mjs` outside the repo, with the shovel added, over 15 seeds. "Day
  bought" is the median, buying in a fixed order (each shovel tier after the other tools of that tier).
  Both price tables are for buying without digging; with digging the casual script reaches T2 on day 84.
- Buying the shovel delays the Basic Sprinkler by about a week in all three price sets
  (efficient 21 → 27–29, casual 26 → 33–38). Other later purchases move within the sim's noise.
- Money earned by days 28–60, buying without digging: within −5% to +8% of today.
- Digging, efficient player: earnings moved at most about 7 points beyond buying alone (day 112),
  inside that noise.
- Digging, casual player: not a fair test. The script reseeds every freed tile even when it cannot
  water them, and ends 14% down at day 224.
- World materials never respawn, but supply is ample: about 3,750 wood and 620 stone on the map
  against 242 and 98 for one of every existing purchase (shovel adds 28 and 17).

## Refunds and abuse

Planting gives 3 XP, so plant → dig → replant is an XP loop.

| Loop | XP per energy | Seed gold per 3 XP |
|------|---------------|--------------------|
| Exists today: plant Strawberry → scythe removal (free) | 1.5 | 40g |
| Shovel, nothing returned (1 tile / 3×1 / 3×3, Turnip) | 0.75 / 1.1 / 1.35 | 12g |
| Shovel, 50% back when unripe | same | 6g |
| Shovel, seed back if planted today | same | **free** |
| Honest harvest, for scale | 2.7 | n/a |

With nothing returned, the shovel loop is worse per energy than today's but cheaper per seed. A
same-day seed refund makes XP cost energy only and needs a new saved field.

## Plan

- **24B, logic and data:** buy/own/upgrade, hotbar and tool lists, `digPlan`/`digCrop`, confirm,
  save sanitizing (no `SAVE_VERSION` bump), fixture from a save made with the 1.9.0 code, tests.
- **24C, art and feel:** three atlas icons, 4-direction dig frames (appended to the tools sheet),
  clods, flung plant, puff, sound, area preview with a ripe marker.
- **24D, release:** balance, accessibility, throttled-phone performance, soak, docs, v1.10.0
  (which also ships the unreleased 22D/22F and 23A work). Also cache-bust `farmer_tools.png`: it grew
  from 64×896 to 64×1152, and `vercel.json` lets browsers keep `farmer*` sprites for 30 days, so a
  stale copy would fail the size check and fall back to drawn art.

One commit per phase. After each: tests, contrast audit, smoke test, four browser sizes with console
check and screenshots, a list of what could not be verified, then a stop for approval.

## 24C as built

- **In the hand** the Shovel has a short T-grip: the icon's D-grip read as a black blob at world
  size. The tier pips stay on the icons only. It is carried at 45°, clear of the face.
- **Dig poses** are new body rows 28–31 of the tools sheet; hands and the raised boot are drawn in
  front of the shaft from rows 32–35. Facing up, the body is already in front.
- **Spray** per tile: 4 clods, 3 dust, 2 leaves; 2 / 2 / 1 when more than three plants come up.
- **Preview** reuses the scythe's area outline, with gold corners on every plant and a "!" badge on
  ripe ones.
- **Known limit:** on a landscape phone near the farmhouse the camera eases up to show the roof,
  and the bottom bar hides the two rows ahead of the farmer, ripe badges included (the scythe's
  preview too). The confirm still counts ripe crops. The cause is older: v1.9.0 already hides the
  tile ahead there (checked with the hoe).

## 24D as built (v1.10.0)

- **Balance:** no price changes. Same method as above, rerun on the shipped code over 120 seeds
  (the 15-seed figures swung too far to judge a few percent). Efficient / casual:

  | Check | Plan | Shipped |
  |-------|------|---------|
  | Median day bought: Shovel, T1, T2 | 1/1, 17/21, 37/73 | 1/1, 17/22, 35/69 |
  | Basic Sprinkler, later than without the shovel | about a week | 7 / 10 days |
  | Gold earned in days 28–60, against not buying (no digging) | −5% to +8% | −3% / +1% |

  - The 95% interval on the days 28–60 figure is about ±10 points, so the sim cannot pin it down
    more tightly.
  - Digging (efficient): +4% earned by day 112 against buying alone, inside the noise. The casual
    digging script ends 10% down because it reseeds tiles it cannot water (still not a fair test).
  - The Advanced Sprinkler comes later: 57 of 120 efficient runs own it by day 112, against 89
    without the shovel (v1.9.0: 29).
  - Against v1.9.0, gold earned by day 112 is +20% / +4% (+12% / +6% for players who skip the
    shovel, mostly the area scythe).
- **Accessibility:** the whole flow works from the keyboard (buy, Put in hotbar, equip, confirm);
  releasing Space or E does not answer the confirm, and focus starts on "Keep it" (or "Keep them"). Added: the
  confirm is described by its message, and its buttons are at least 44px on touch. Older and
  unchanged: any market tab switch or purchase sends keyboard focus back to the first tab, and the
  shared close button is 34px.
- **Cache-bust:** `farmer_tools.png?v=2`. Checked as a real v1.9.0 → 1.10.0 upgrade with
  `vercel.json`'s headers, with and without a service worker; without the query the stale sheet
  is reused and the tool poses fall back.
- **Throttled phone** (headless Chromium, 390×844, DPR 2, CPU 4×; range of three runs of three
  rounds each):

  | Scene, 7×7 field | Normal quality | Low quality |
  |------------------|----------------|-------------|
  | Hoe equipped, no preview | 52–53 fps | 57–59 fps |
  | Broad Scythe 3×3 preview | 49–52 fps | 57–59 fps |
  | Broad Shovel 3×3 preview | 51–53 fps | 57–59 fps |
  | 3×3 dig every 0.6 s | 46–47 fps | 51–56 fps |
  | 3×3 scythe harvest every 0.6 s | 39–41 fps | 48–53 fps |

  The preview costs nothing measurable, and a dig costs less than a scythe harvest.
- **Cutscene frame gate** (`tools/cutscene-perf.mjs`, 58 fps and p95 20 ms): desktop passes. The
  4× phone is flaky on this branch and on v1.9.0 alike (47–60 fps over both). Profiled in ABBA
  order, the two cost the same per frame (17.6 and 18.1 ms of CPU, medians of four) in the same
  functions.
