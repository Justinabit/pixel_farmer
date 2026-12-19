# Phase 17 — Seasonal Festivals (v1.6.0) — design for approval

Four client-only festivals, one per season, on **day 14** of each season
(28-day seasons → mid-season, clear of the day-1 rush and the season edge).
Everything runs locally in the save — no server, no multiplayer, nothing to
configure.

## The four festivals

| # | Season · day | Festival | Turn in at the booth | ≈Sell value | Reward | ≈Reward value |
|---|---|---|---|---|---|---|
| 1 | Spring · D14 | **Seedling Fair** | 8 Turnips | 240 g | **300 g + 2 Carrot Seeds** | ≈335 g (+40 %) |
| 2 | Summer · D14 | **Fishing Derby** | 3 fish (any) | ≈100 g | **400 g + 1 Energy Drink** | ≈560 g |
| 3 | Autumn · D14 | **Harvest Potluck** | 10 crops (any) | ≈350 g | **600 g + 2 Potato Seeds** | ≈630 g (+80 %) |
| 4 | Winter · D14 | **Lantern Fair** | 5 forage items | ≈120 g | **500 g + 1 Energy Drink** | ≈660 g |

- **No player XP** from turn-ins (same rule as fishing and the helper).
- **Claimed once per occurrence** (keyed by absolute day): each festival
  repeats every year, and each repeat pays once. `state.festivals.claimed`
  defaults `[]` and is sanitized — older saves load untouched.
- **Economics:** ≈2,185 g across all four per in-game year ≈ **20 g/day
  amortized** — 1–3 % of a single stage-matched crop day. Premiums (+40–90 %
  over vendoring) make the booth worth walking to without ever replacing the
  farm as the earner. Hoarding to day 14 costs more in delayed sales than the
  premium pays.

## What happens on a festival day

1. **Morning toast/banner** on wake: “Seedling Fair is today in the village
   square.” (plain text — no emoji, contrast-checked tokens).
2. **Village decorations** — procedural bunting and lanterns over the square,
   drawn only while the festival is active (palette tokens only, static under
   reduced motion, no new PNG assets).
3. **Festival booth** — a station in the village square (tiles beside the
   market stall). `E`/tap opens the **festival panel**: flavor intro, turn-in
   progress (“you have 5 of 8”), the reward, and a Turn in button (disabled
   with a reason until the quota is met; “Claimed — see you next season”
   afterwards). On non-festival days the same booth answers with a quiet
   “The square is quiet — the fair returns next season.” toast.
4. **NPC festival lines** — each villager gains one seasonal festival line
   shown while the festival is active (data in `festivals.json`).
5. Keyboard / mouse / touch all reach the booth exactly like the market
   stall; the panel pauses the world like every other panel.

## Numbers & files

- All festival numbers (day, quotas, rewards, copy) in **`data/festivals.json`**;
  wiring in `src/systems/festivals.js` (pure rules + `Game` integration).
- Save field `festivals: { claimed: [] }` (default + sanitize, no saveVersion
  bump). Version **1.6.0**, sw precache += `festivals.js`, `festivals.json`,
  whatsnew entry, CHANGELOG, README, `tests/festivals.test.mjs`.

## Verification plan (after approval)

`npm test` (new festivals suite: day detection ×4 seasons, gating, turn-in
math, one-time claim, save sanitize, no-XP, reward-value guardrail),
contrast/readability/smoke audits, screenshots at 1280×720 / 390×844 /
844×390 / 810×1080 with touch emulation (booth panel, decorations, toast),
then WAIT for approval before the single Phase 17 commit.

---

## Build results (v1.6.0) — awaiting approval before the Phase 17 commit

**Shipped as implemented**
- `data/festivals.json` — day 14, four seasons, approved reward table verbatim, villager lines (mara/fen/pip).
- `src/systems/festivals.js` — DOM-free rules: `festivalForDay` / `activeToday` / `countEntry` / `boothView` / `nextFestival` / `claim`. Day math uses the game's 0-based `Time.absoluteDay` so weather, forage and claims share one numbering. Claims stored in `state.festivals.claimed` (absolute days, deduped/sorted/capped 120, sanitized on load).
- World 96×64 (`data/config.json`) + `src/world.js`: 3 new forest zones and 3 hidden waters (east lake 84,14 · south pond 30,54 · moss pond 60,50) — all beyond the old 72×44 bounds so existing saves' generated region stays byte-identical; new roads east {64,21,18×1} and south {46,29,1×19}; festival booth station tiles (56,23)(57,23) panel `festival`.
- Save schema **v3** (`src/migration.js`): v2→v3 keeps every old cell, splices fresh `generateWorld` land for new cells, overlays `config.paths` (clearing objects on road cells). `src/save.js` import validation now lets older grid sizes through when a migration will run.
- Booth: interact opens the panel on festival day; otherwise a quiet toast names the next festival. Sleep into day 14 toasts the morning announcement. `claimFestival()` pays cash + items without consuming the entry. Land rows show material costs; `buyExpansion` gates on `missingMaterials` and deducts them.
- Renderer: static bunting across the plaza top, active-day only (no motion — reduced-motion/low-quality safe).
- Versions: 1.6.0 everywhere (version.js / package.json / sw.js CACHE_VERSION + 2 precache entries / whatsnew / CHANGELOG / README).

**Verification**
- `npm test` → **EXIT=0, 21 suites** (new `tests/festivals.test.mjs` = 74 assertions; migration.test extended with a v2→v3 section; loop/fishing/migration version stamps updated).
- Contrast audit → **48/48 WCAG AA**.
- Playwright smoke → **0 failures** across 1280×720, 390×844, 844×390, 810×1080 (touch), Pause shows v1.6.0, zero console/page/network errors.
- Phase screenshots (`docs/screenshots/phase17/`, 13 PNGs, audit script 0 failures): title, fresh 96×64 world, festival square with bunting, festival panel, claim payout (150→450 g), land tab with material costs, closed-booth toast, east lake, south pond, what's-new 1.6.0, v1-fixture migration (day 10 + 1,234 g kept, saveVersion 3, 6,144 cells), phone festival + panel.

**Disclosure:** the approval question said "64×40 → 96×64 (2.3×)"; the actual pre-Phase-17 map was **72×44**, so 96×64 is **≈1.94×** (1.6× area, 3.0× cells vs the64×40 figure quoted).
