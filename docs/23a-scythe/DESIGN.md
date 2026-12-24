# Phase 23A — Scythe upgrades: design

**Status: approved 2026-12-22 and implemented as written. The pacing figures
below are re-measured with the shipped sweep code.**

Baseline at `50e72e4`: `npm test` (32 test files) passes, contrast audit 48/48,
smoke test 0 failures at all 4 viewports.

## Where the code disagrees with the plan

1. **Hoe and can rows do not turn with you.** Their 3×1 is always horizontal
   (`aoeTiles` ignores facing). A scythe that sweeps *across* your facing will
   not match a row tilled while facing left or right. Proposal: leave hoe/can alone.
2. **Hoe and can have no area diagram or in-world preview** to copy. Only
   sprinklers draw one.
3. **"Confirm before removing a plant at tier 0 only"** plus no downgrade means an
   upgraded scythe could never remove a regrowing plant (for example a tomato
   stuck out of season). See [Removing a regrowing plant](#removing-a-regrowing-plant).
4. **Withered crops cannot occur** in the shipped game
   (`growth.witherEnabled: false`).
5. **The current scythe icon reads like a pickaxe** at hotbar size.

## Upgrade table

| Tier | Name | Gold | Level | Materials | One swing covers |
|---|---|---|---|---|---|
| 0 | Scythe (today) | — | 1 | — | 1 tile |
| 1 | Sturdy Scythe | 1,200 | 4 | wood 10, fiber 15 | 3×1, across your facing |
| 2 | Broad Scythe | 2,800 | 7 | stone 8, fiber 30 | 3×3 |

For comparison: hoe 1,300 / 3,400, can 1,050 / 2,400, axe 1,300 / 2,500,
pickaxe 1,100 / 2,400, all at levels 4 / 7.

## Swing shape

The shape is centred on the tile ahead of you. `F` = farmer, `#` = swung,
`@` = farmer standing on a swung tile.

```
Tier 1, facing down    Tier 1, facing right    Tier 2, facing down
   . F .                  . #                     # @ #
   # # #                  F #                     # # #
                          . #                     # # #
```

Tier 2 is the same footprint as the Broad Hoe and Rain Can, so you harvest what
you tilled and watered. It includes your own tile.

## Swing rules

**The tile ahead decides whether there is a sweep.** Station, villager,
sprinkler, wild forage, tree, stump, branch, bush or rock ahead: exactly what
happens today (talk, open, pick up, "You need the Pickaxe for that."), no sweep.
Empty, soil, crop or weed ahead: sweep.

**Inside the area**

| Tile has | Sweep does |
|---|---|
| Ripe crop | Harvests it. Regrowing plants stay and regrow. |
| Weed | Cuts it (fiber and seed chance as today). |
| Withered crop | Clears it. |
| Anything else | Leaves it alone, including unripe crops. |

**Nothing to do:** today's messages ("Turnip: 1/4 watered days. Keep watering!"
for an unripe crop ahead, otherwise "Nothing to harvest here.").

## Decisions

| Topic | Proposal | Why |
|---|---|---|
| Energy | **Once per swing**: 3 if it harvests anything, 2 if it only cuts weeds, 0 if it only clears withered. Too tired: nothing happens. | Matches hoe and can. A full 3×3 costs 3 instead of 27. |
| XP | Per tile, unchanged: 8 per harvest, 2 per weed, 0 withered. | Upgrading never costs progression. |
| Stats and goals | Every plant and weed counts. | Same as doing them one at a time. |
| Sound | One per swing (harvest, or swish if weeds only). | |
| Floating text | Summed per item ("+6 Turnip", "+3 Fiber"). Drop effects stay per tile (already capped). | Nine stacked lines are unreadable. |
| Toasts | One regrow toast per crop type ("Tomato ×6 harvested. Regrows in 3 watered days."). "Cleared a withered crop." only if that is all the swing did. | |
| Preview | Outline the swing tiles while an upgraded scythe is equipped (sprinkler style); small area diagram on the Market row. | |
| Action hint | Says what the swing will do ("E  Scythe: harvest 5"). | |

### Removing a regrowing plant

- Tier 0: unchanged.
- Tiers 1 and 2: the same confirm appears **only when the sweep would otherwise
  do nothing** and the tile ahead is an unripe regrowing plant. It removes that
  one plant. A productive sweep never removes anything.

## Edge cases

| Case | Behaviour |
|---|---|
| Empty tile ahead, ripe crops beside it | Sweeps them (hoe and can also act on neighbours). |
| Rock ahead, ripe crops beside it | "You need the Pickaxe for that." Nothing harvested. |
| Unripe crop ahead, ripe crops beside it | Harvests the ripe ones, no confirm. |
| Area overlaps wild land | Weeds there are cut, as they can be today. Weeds do not respawn, so no fiber farm. |
| Tap on your own tile | Swings toward your current facing, as today. |
| Old save | `upgrades.scythe: 0` is filled by the existing merge; no save version bump. Without it a purchase would write `NaN`. |
| Rebirth | Resets like the other tools. |
| Helper (Rowan) | Unchanged: one tile at a time, free. |

## Days to afford (pacing simulation)

Method: `tools/pacing-sim.mjs`, which now buys T1 just after the Copper Can and
T2 just after the Rain Can, and harvests with the game's own `sweep`. It swings
at the first ripe tile it finds (about 2.6 crops per swing; a player lining up
swings gets more). "Before" is the previous simulator on the same 15 seeds.
Figures are the day of purchase, median (min–max), rebirth 0. `[n/15]` = bought
in only n runs within 750 days.

| Purchase | Efficient before | Efficient after | Casual before | Casual after |
|---|---|---|---|---|
| **Sturdy Scythe (T1)** | — | 11 (6–22) | — | 22 (14–44) |
| **Broad Scythe (T2)** | — | 23 (15–28) | — | 64 (48–107) |
| Sturdy Hoe | 11 (9–14) | 11 (9–14) | 17 (12–26) | 17 (12–26) |
| Copper Can | 12 (10–17) | 12 (10–17) | 18 (13–39) | 18 (13–39) |
| Iron Axe | 14 (11–19) | 14 (11–22) | 21 (17–29) | 23 (18–38) |
| Iron Pickaxe | 6 (6–12) | 12 (6–20) | 23 (14–37) | 27 (14–42) |
| Broad Hoe | 22 (17–48) | 24 (17–45) | 69 (37–147) | 56 (45–120) |
| Rain Can | 26 (15–41) | 24 (17–42) | 55 (24–75) | 56 (47–94) |
| Steel Axe | 22 (15–27) | 23 (15–29) | 53 (26–122) | 69 (26–116) |
| Steel Pickaxe | 29 (17–42) | 28 (16–47) | 67 (50–105) | 80 (53–117) |
| East Field | 11 (9–15) | 12 (9–15) | 27 (20–49) | 28 (20–49) |
| South Field | 26 (18–40) | 26 (14–38) | 77 (54–123) | 95 (54–131) |
| Southeast Field | 46 (39–51) | 44 (28–68) | 140 (124–227) | 135 (125–193) |
| Hilltop Meadow | 84 (52–142) | 53 (48–125) | 376 (268–512) | 273 (167–472) |
| Basic Sprinkler | 21 (11–40) | 21 (13–28) | 27 (16–36) | 26 (16–46) |
| Rich Compost Bin | 38 (31–88) | 36 (24–49) | 67 (42–130) | 55 (40–133) |
| Sprinkler Basic→Improved | 39 (16–51) | 36 (22–55) | 72 (30–101) | 71 (42–108) |
| Improved Sprinkler | 44 (37–53) | 42 (35–59) | 101 (75–190) | 111 (92–133) |
| Sprinkler Improved→Advanced | 80 (52–134) | 51 (47–90) | 257 (168–390) | 205 (162–269) [14/15] |
| Advanced Sprinkler | 112 (82–220) | 79 (54–233) | 374 (264–693) [14/15] | 320 (270–476) [10/15] |

Median cash earned: efficient +11% over the first 40 days; casual −2% over the
first 40 days and +7% over the first 60.

**Efficient players gain more later:** +22% over the first 54 days and +33% over
the first 60, with wide variation between seeds (−30% to +74% per seed at 60).
The 60-day figure is a floor: two runs had bought everything by day 54.

The main cost: a casual player who buys both gets the Steel Axe and Steel
Pickaxe about two weeks later, and South Field about two and a half weeks later.
Broad Hoe and Hilltop Meadow arrive earlier.

**About the `[10/15]`.** Those runs are a few wood or stone short of the
Advanced Sprinkler while about 800 trees are still standing. The simulated
casual player has 30 actions a day; once the fields are large, field work uses
all of them and it stops gathering (checked on one of those seeds: no actions
left for it on any day from 400 to 750). The same happens without the scythe
(1/15). It is a limit of the simulator's policy, not of the game.

## Implementation

- `data/items.json`: the two tiers. `src/state.js`: `upgrades.scythe: 0`.
- `src/game.js`: `scytheSweepPlan` (what a swing reaches) and `sweep`, used by
  both scythe paths, plus the hint and confirm rules.
- In-world preview in `src/renderer.js`: the swing tiles are outlined, and tiles
  that will be cut also get gold corners. Market diagram in `src/item-ui.js`.
- Curved-blade icons for all three scythes. The two new ones are appended to
  the item catalog, so no existing atlas cell moved (80 → 82).
- `tests/scythe.test.mjs`.

## Answers at approval

All proposals accepted: names, prices and materials; the remove-plant rule;
preview for the scythe only; hoe and can rows stay horizontal; base icon
redrawn.
