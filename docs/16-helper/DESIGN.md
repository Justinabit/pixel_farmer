# Phase 16 — Hire Helper (v1.5.0) — decisions & balance

Built exactly from the four user decisions taken before any code:

| Question | Decision |
|---|---|
| What does the helper do? | **Water + harvest + light clearing** — weeds and branches only, on land you own; trees, rocks and forage plants stay yours. Clearing loot lands **on the ground** for you to walk over. |
| When does it work? | **Live during the day** — a real actor wanders your fields in real time, pausing with menus and a hidden tab like every other clock. |
| Payday | **2,000 g at each Sleep, for the coming day.** Cash short → contract ends: **no work that day, no charge.** Rehire any time. |
| Unlock | **Market → Staff tab, gated on owning Hilltop Meadow** (plot 4, LV 9). |

## Numbers (all in `data/helper.json`)

| Key | Value | Why |
|---|---|---|
| `wage` | **2,000 g** | user-specified price |
| `unlockPlot` | 4 (Hilltop Meadow) | user decision |
| `walkSpeed` | 1.65 tiles/s | brisker than villagers (≤1.3), still readable |
| `workDelay` | 0.5 s per action | one beat per water/harvest/swing |
| `scanInterval` | 0.8 s | task re-scan cadence (full-map scan, cheap) |
| `pickupRange` | 0.7 tiles | walk-over collection radius |
| `groundCap` | 150 entries | save-size bound; overflow banks into inventory (loot is never destroyed) |
| `clearKinds` | `weed`, `branch` | approved scope |

## Rules

- **No player XP, no player energy** for any helper labor. Stats, goals and
  journal still credit the work (it is your farm's output).
- Helper harvest uses the player's `harvest()` path with `opts.helper`
  (inventory, regrow cycle, stats, goals, FX — minus energy/XP/sound).
- Clears compute the same drops as a player swing (resource 1–2, 10 %/5 %
  bonus turnip seed) but push them to `state.ground` instead of auto-banking.
- Walk-over pickup routes resources → storage, forage → forage, seeds → seeds.
- Runtime actor position/path is **never saved** (like villagers); the save
  holds only `helper.hired` (default `false`) and `ground` (default `[]`),
  both sanitized on load — older saves load unchanged.
- `xp.fish`-style rule: fishing and helper both leave the 14B XP curve alone.

## Balance vs crop income (required report)

The helper **generates no cash**; it converts the 2,000 g wage into saved
energy and saved time:

| Lever | Energy saved/day | Value @ drink price (160 g / 25 e = 6.4 g/e) |
|---|---|---|
| Watering a full mid-game planting (≈80 dry tiles) | 160 e | 1,024 g |
| Harvesting ≈20–30 ripe crops | 60–90 e | 384–576 g |
| Clearing ≈10–20 weeds/branches | 20–40 e | 128–256 g |
| **Realistic total** | **≈240–330 e** | **≈1,540–2,110 g** |

- vs the wage: **roughly wage-neutral** (typically slightly under it), so the
  helper is a convenience purchase, never an income printer.
- vs stage-matched crop days (1,081–8,005 g): helper income = **0 new g**;
  it only stops energy from being the binding constraint, which is exactly the
  QoL the price buys. No crop price or XP curve changed.
- On energy-capped days the helper can indirectly fund ~100 extra planted
  tiles (≈220 e) — but seeds cost 8–18 g each, so the net stays around the
  wage. Not an auto-buy; safe at every stage.

## Verification

- `tests/helper.test.mjs` — 53 checks: data tables, save defaults/sanitize,
  hire gate, payday paid/short/idle paths, live water/harvest/clear with
  XP+energy guards, ground pickup routing, tree/rock/unowned-land scope guards.
- `npm test` — 23 suites green; contrast 48/48; readability 0; smoke 0.
- Screenshots `docs/screenshots/phase16/` — 4 viewports, 0 failures, 0
  console errors: Staff tab → Hire → live work (water/harvest/clear) →
  walk-over loot pickup → End contract.

## Bug fixed along the way

`buy-rod` / `buy-bait` (Phase 15) returned early from `handleAction`, so the
open market panel never re-rendered after a purchase. The helper's hire/fire
cases hit the same trap; all four now `break` into the shared
`refresh() + renderPanels()` tail.
