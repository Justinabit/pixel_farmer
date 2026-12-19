# Phase 18 — Animals (design, prices awaiting approval)

Status: **PROPOSAL — no code written yet.** All numbers live in `data/animals.json`
once approved; nothing here is wired in before sign-off.

## Loop (client-only, synchronous, no XP)

1. **Buy** an animal from Market → *Animals* tab (level + cash gated, per-animal cap).
2. **Feed** daily at the pens (new map buildings): pick a crop you own; each
   animal eats `feedQty` units that day. Fed = "paid for the coming day"
   (same approved model as the helper wage).
3. **Sleep** → each fed animal produces its product into `inventory.goods`
   (auto-collected; unfed animals simply produce nothing that day — no death,
   no penalty beyond the missed output).
4. **Sell** goods at Market → *Sell* tab (fixed price × rebirth multiplier,
   like resources — no daily fluctuation).

## Map: two new buildings + one station

- **Coop** (4×3) at (36,14) and **Barn** (5×4) at (36,18) — the empty wedge
  between East Field (ends x33) and the village (starts x45), north of Hilltop
  (starts y28). Procedural original art in `art/buildings.js` (same style as
  stall/well); structures are already solid (`data.isSolid`) and the world
  generator clears objects around them on fresh saves.
- Door tiles → one new station `animals` (panel `animals`):
  coop front `[[37,17],[38,17]]`, barn front `[[38,22],[39,22]]`.
- New path stubs connecting to the x46 road: `{37,17,9×1}`, `{41,18,1×5}`,
  `{38,22,4×1}`.
- **Save schema v4**: v3→v4 clears objects (and any tilled/crop, defensively)
  on the new structure footprints + 1-tile margin, stamps `saveVersion: 4`.
  Nothing else changes; old farms keep every cell.

## State (defaults + sanitize, as always)

```
state.animals  = { chicken: { count: 0, fed: 0 }, cow: { count: 0, fed: 0 } }
state.inventory.goods = { egg: 0, milk: 0 }        // cap 99 each
state.festivals… (unchanged)                        // saveVersion 4
```

## Price table (the approval ask)

| Animal | Home | Unlock | Buy | Cap | Feed/day | Product | Sell | Net/day† | Payback† |
|---|---|---|---|---|---|---|---|---|---|
| Chicken | Coop | LV 4 | **450 g** | 4 | 1 crop unit (any) | Egg | **40 g** | ≈ +10…13 g | ~35–45 days |
| Cow | Barn | LV 7 | **1,500 g** | 2 | 2 crop units (any) | Milk | **95 g** | ≈ +35 g | ~43 days |

† Net = product sell − feed cost, valued at the cheapest crops (strawberry 27 g,
turnip/potato 30 g — the player chooses what to feed; feeding premium crops is
allowed but pointless). Payback at those margins.

### Balance vs approved 14B baselines (`docs/14b/sim-after.md`)

| Benchmark | Cash/day | Full stock (4 chickens + 2 cows) ≈ +122 g/day |
|---|---|---|
| Casual LV 1–3 | 88 g | chickens locked until LV 4 |
| Casual LV 4–6 | 93 g | 1 chicken ≈ +13 g → **+14 %** |
| Casual LV 7–9 | 280 g | full stock ≈ **+44 %** (all gated + daily chore) |
| Casual LV 10 | 771 g | **+16 %** |
| Efficient LV 4–6 → LV 10 | 904 → 4,472 g | ≤ +14 % — always a side dish |

Per-tile crop net for reference (from `data/crops.json`): turnip 9, carrot 18,
corn 24, melon 20, starfruit 70 g/day/tile — animals never beat actively
farming good tiles; they pay for standing gold + a daily feed click.

## UI

- Market → **Animals** tab: buy rows (cost, LV lock, cap) + rule hints.
- Pens panel (`animals`): per-type status rows (`Chicken ×2 · fed 1/2 · Egg 40 g`),
  crop-chip **Feed** buttons for unfed animals, goods counts, cap/lock hints.
- Market → **Sell** tab gains a *Goods* section (egg/milk rows, sell ×1/all).
- Sleep toast: `2 eggs collected.` / `Your cows are unfed — no milk tomorrow.`
- All buttons: keyboard, mouse, touch; text passes contrast; fits 360×640.

## Verification plan (per standing workflow)

`tests/animals.test.mjs` (buy gates, feed math, sleep production, goods sell,
v4 migration object-clearing, sanitize defaults) → full battery → contrast
audit → Playwright smoke (4 viewports) → phase screenshots → report → WAIT →
one commit (`feat: Phase 18 — animals: coop, barn & daily care (v1.7.0)`).

---

## Build results (v1.7.0) — awaiting approval before the Phase 18 commit

**Shipped exactly as approved** (prices, roster, map buildings, potato feed):

- `data/animals.json` — chicken (LV 4, 450 g, cap 4, 1 potato → egg 40 g) and
  cow (LV 7, 1,500 g, cap 2, 2 potatoes → milk 95 g); `feedCrop: potato`,
  `goodsCap: 99`. Net/day with potato feed: chicken **+10 g**, cow **+35 g**;
  full stock **+110 g/day** (vs 14B casual baselines 93 / 280 / 771 g/day —
  +12 %, +39 %, +14 %; actively farmed tiles still beat animals everywhere).
- `src/systems/animals.js` — DOM-free rules: buy gates (level/cap), partial-floor
  potato feeding, sleep production (fed → goods, unfed → quiet reminder, no
  death), fixed-price × rebirth-multiplier sales, pen view model, counted
  plurals ("2 Potatoes").
- Map: **Coop (36,14,4×3)** + **Barn (36,19,5×4)** with original procedural art
  (`art/buildings.js`), path stubs `{37,17,9×1}`, `{41,18,1×6}`, `{38,23,4×1}`,
  one `animals` station at the four door tiles. Barn sits one row lower than
  first drafted so the coop's door row has standable ground.
- **Save schema v4** — v3→v4 clears objects/tilled/crops on every structure's
  keep-out rectangle (structure + 1 tile, exactly what fresh generation keeps
  clear); all other cells untouched.
- Market → **Animals** tab (buy rows), pens panel (status + Feed buttons +
  storage), Market → Sell **Animal goods** section (egg/milk rows).
- Sleep: `2 eggs collected` in the morning summary + `Unfed cow — no goods
  tomorrow` reminder. Approved: **no XP** anywhere in the care loop (selling
  goods also grants none — asserted in tests).
- Versions: 1.7.0 everywhere (version.js / package.json / sw.js + 2 precache
  entries / whatsnew / CHANGELOG / README).

**Verification**

- `npm test` → **EXIT=0, 22 suites** (new `tests/animals.test.mjs` = 62
  assertions; migration.test grew to 102 with a v3→v4 section; version stamps
  updated to v4 / 1.7.0).
- Contrast audit → **48/48 WCAG AA**.
- Playwright smoke → **0 failures** across 1280×720, 390×844, 844×390,
  810×1080 touch · Pause shows v1.7.0 · zero console/page/network errors.
- Phase screenshots (`docs/screenshots/phase18/`, 10 PNGs, audit 0 failures):
  coop + barn on the map, Market → Animals (prices shown), pens panel, feed
  toast (2 Potatoes), morning collection (2 eggs + unfed-cow reminder), Sell
  tab animal goods, v1-fixture migration → saveVersion 4 (day 10 + 1,234 g
  kept, 6,144 cells), what's-new 1.7.0, phone coop + pens (no overflow).
