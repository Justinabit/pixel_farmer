
# Pixel Farmer pacing simulation (BEFORE: current data)
Max days: 500 · mode: all

## Assumptions (both policies)
- Drives the real Game: energy costs, seeded weather/prices, growth rules, XP curve, level gates, requests, sprinkler coverage.
- Buys seeds only for tiles it can work soon; never buys fertilizer or compost inputs (conservative, identical in BEFORE/AFTER).
- Picks wild forage (free energy) and sells crops after filling village requests.
- Sells excess wood/stone/fiber but keeps a reserve for the next purchase's materials.
- Buys from a FIXED priority order (listed below) so BEFORE and AFTER are comparable; days are absolute in-game days (season = 28 days).
- The efficient player drinks up to 3 Energy Drinks/day to keep working; the casual player stops at 25 energy, caps ~14 heavy actions/day, picks at most 6 forage and only finishes small requests.
- Sprinklers are placed at the best tilled spot and water the rest of the night (their energy saving is included).
- Timeline runs stay at rebirth 0; a separate long-run rebirths ASAP to report income per tier.

## Purchase priority order
| #  | Event                                 |
|----|---------------------------------------|
| 1  | Sturdy Hoe (T1)                       |
| 2  | Copper Can (T1)                       |
| 3  | Iron Axe (T1)                         |
| 4  | Iron Pickaxe (T1)                     |
| 5  | East Field                            |
| 6  | Broad Hoe (T2)                        |
| 7  | Rain Can (T2)                         |
| 8  | Steel Axe (T2)                        |
| 9  | Steel Pickaxe (T2)                    |
| 10 | South Field                           |
| 11 | Basic Sprinkler (buy)                 |
| 12 | Rich Compost Bin                      |
| 13 | Sprinkler upgrade Basic > Improved    |
| 14 | Southeast Field                       |
| 15 | Improved Sprinkler (buy)              |
| 16 | Sprinkler upgrade Improved > Advanced |
| 17 | Advanced Sprinkler (buy)              |
| 18 | Hilltop Meadow                        |

## Purchase timeline — efficient player
| Item                                  | Cost | Materials                         | Lv at buy | Day bought | Season |
|---------------------------------------|------|-----------------------------------|-----------|------------|--------|
| Sturdy Hoe (T1)                       | 180  | —                                 | 5         | 1          | Spring |
| Copper Can (T1)                       | 200  | —                                 | 5         | 1          | Spring |
| Iron Axe (T1)                         | 260  | —                                 | 5         | 1          | Spring |
| Iron Pickaxe (T1)                     | 260  | —                                 | 5         | 1          | Spring |
| East Field                            | 350  | —                                 | 7         | 2          | Spring |
| Broad Hoe (T2)                        | 520  | —                                 | 7         | 2          | Spring |
| Rain Can (T2)                         | 560  | —                                 | 8         | 3          | Spring |
| Steel Axe (T2)                        | 640  | —                                 | 10        | 8          | Spring |
| Steel Pickaxe (T2)                    | 640  | —                                 | 10        | 11         | Spring |
| South Field                           | 1013 | —                                 | 10        | 11         | Spring |
| Basic Sprinkler (buy)                 | 150  | {"stone":10}                      | 9         | 5          | Spring |
| Rich Compost Bin                      | 300  | —                                 | 10        | 10         | Spring |
| Sprinkler upgrade Basic > Improved    | 250  | {"stone":10,"wood":15}            | 10        | 6          | Spring |
| Southeast Field                       | 2369 | —                                 | 10        | 18         | Spring |
| Improved Sprinkler (buy)              | 400  | {"stone":20,"wood":15}            | 10        | 11         | Spring |
| Sprinkler upgrade Improved > Advanced | 500  | {"stone":15,"wood":15,"fiber":25} | 10        | 13         | Spring |
| Advanced Sprinkler (buy)              | 900  | {"stone":35,"wood":30,"fiber":25} | 10        | 24         | Spring |
| Hilltop Meadow                        | 5413 | —                                 | 10        | 43         | Summer |
Simulated 43 days (reached day 43); 0 event(s) not reached.
End state: cash 8450g, level 10, resources {"wood":0,"stone":0,"fiber":0,"wildFlower":0,"herb":0,"berries":0}, expansions 5/5, energy 1.

## Purchase timeline — casual player
| Item                                  | Cost | Materials                         | Lv at buy | Day bought | Season |
|---------------------------------------|------|-----------------------------------|-----------|------------|--------|
| Sturdy Hoe (T1)                       | 180  | —                                 | 3         | 2          | Spring |
| Copper Can (T1)                       | 200  | —                                 | 4         | 3          | Spring |
| Iron Axe (T1)                         | 260  | —                                 | 6         | 5          | Spring |
| Iron Pickaxe (T1)                     | 260  | —                                 | 8         | 8          | Spring |
| East Field                            | 350  | —                                 | 8         | 8          | Spring |
| Broad Hoe (T2)                        | 520  | —                                 | 10        | 20         | Spring |
| Rain Can (T2)                         | 560  | —                                 | 10        | 22         | Spring |
| Steel Axe (T2)                        | 640  | —                                 | 10        | 22         | Spring |
| Steel Pickaxe (T2)                    | 640  | —                                 | 10        | 26         | Spring |
| South Field                           | 1013 | —                                 | 10        | 29         | Summer |
| Basic Sprinkler (buy)                 | 150  | {"stone":10}                      | 7         | 7          | Spring |
| Rich Compost Bin                      | 300  | —                                 | 8         | 9          | Spring |
| Sprinkler upgrade Basic > Improved    | 250  | {"stone":10,"wood":15}            | 9         | 12         | Spring |
| Southeast Field                       | 2369 | —                                 | 10        | 39         | Summer |
| Improved Sprinkler (buy)              | 400  | {"stone":20,"wood":15}            | 10        | 18         | Spring |
| Sprinkler upgrade Improved > Advanced | 500  | {"stone":15,"wood":15,"fiber":25} | 10        | 38         | Summer |
| Advanced Sprinkler (buy)              | 900  | {"stone":35,"wood":30,"fiber":25} | 10        | 52         | Summer |
| Hilltop Meadow                        | 5413 | —                                 | 10        | 50         | Summer |
Simulated 52 days (reached day 52); 0 event(s) not reached.
End state: cash 1647g, level 10, resources {"wood":5,"stone":5,"fiber":5,"wildFlower":0,"herb":0,"berries":0}, expansions 5/5, energy 89.

## Income per day (timeline runs, by level band / season)

### efficient
| Bucket      | Days | Cash earned / day |
|-------------|------|-------------------|
| LV 4-6      | 1    | 904g              |
| LV 7-9      | 4    | 429g              |
| LV 10 (cap) | 38   | 1799g             |
| Season | Days | Cash earned / day |
|--------|------|-------------------|
| Spring | 28   | 1028g             |
| Summer | 15   | 2811g             |

### casual
| Bucket      | Days | Cash earned / day |
|-------------|------|-------------------|
| LV 1-3      | 2    | 92g               |
| LV 4-6      | 4    | 95g               |
| LV 7-9      | 9    | 122g              |
| LV 10 (cap) | 37   | 644g              |
| Season | Days | Cash earned / day |
|--------|------|-------------------|
| Spring | 28   | 210g              |
| Summer | 24   | 818g              |

## Long-run income by rebirth tier (efficient, rebirth ASAP)
| Rebirth tier | Days | Cash earned / day |
|--------------|------|-------------------|
| Rebirth 0    | 6    | 528g              |
| Rebirth 1    | 22   | 2010g             |
| Rebirth 2    | 34   | 6133g             |
| Rebirth 3    | 50   | 42920g            |
| Rebirth 4    | 69   | 74209g            |
| Rebirth 5    | 90   | 95496g            |
| Rebirth 6    | 110  | 179203g           |
| Rebirth 7    | 119  | 161106g           |
| Level band (all tiers) | Days | Cash earned / day |
|------------------------|------|-------------------|
| LV 4-6                 | 8    | 2508g             |
| LV 7-9                 | 28   | 1676g             |
| LV 10 (cap)            | 464  | 118392g           |
| Season (all tiers) | Days | Cash earned / day |
|--------------------|------|-------------------|
| Spring             | 198  | 8655g             |
| Summer             | 142  | 116639g           |
| Autumn             | 98   | 182188g           |
| Winter             | 62   | 304357g           |

## Late-game seed economics (cost vs one full-grown plant)
| Seed         | Cost | Base sell | Yield | Unlock           | Profit/plant | Payback (harvests) |
|--------------|------|-----------|-------|------------------|--------------|--------------------|
| Pumpkin      | 95g  | 295g      | 1     | LV 7             | 200g         | 1                  |
| Blueberry    | 60g  | 140g      | 3     | LV 1 / Rebirth 1 | 360g         | 1                  |
| Ember Pepper | 90g  | 190g      | 2     | LV 4 / Rebirth 1 | 290g         | 1                  |
| Melon        | 120g | 280g      | 1     | LV 3 / Rebirth 1 | 160g         | 1                  |
| Star Fruit   | 180g | 420g      | 2     | LV 5 / Rebirth 2 | 660g         | 1                  |
| Moonbloom    | 240g | 560g      | 2     | LV 7 / Rebirth 2 | 880g         | 1                  |
| Frost Pea    | 300g | 640g      | 3     | LV 6 / Rebirth 3 | 1620g        | 1                  |

Wrote /tmp/pacing-before.json
