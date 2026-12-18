
# Pixel Farmer pacing simulation (BEFORE: current data)
Max days: 750 · mode: all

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
| Item                                  | Cost  | Materials                         | Lv at buy | Day bought | Season |
|---------------------------------------|-------|-----------------------------------|-----------|------------|--------|
| Sturdy Hoe (T1)                       | 1300  | {"wood":15,"fiber":10}            | 10        | 9          | Spring |
| Copper Can (T1)                       | 1050  | {"wood":10,"stone":2}             | 10        | 13         | Spring |
| Iron Axe (T1)                         | 1300  | {"stone":2,"fiber":10}            | 10        | 13         | Spring |
| Iron Pickaxe (T1)                     | 1100  | {"wood":8,"fiber":10}             | 10        | 11         | Spring |
| East Field                            | 1750  | —                                 | 10        | 9          | Spring |
| Broad Hoe (T2)                        | 3400  | {"wood":25,"fiber":25}            | 10        | 23         | Spring |
| Rain Can (T2)                         | 2400  | {"wood":22,"stone":10}            | 10        | 29         | Summer |
| Steel Axe (T2)                        | 2500  | {"stone":10,"fiber":25}           | 10        | 24         | Spring |
| Steel Pickaxe (T2)                    | 2400  | {"stone":5,"wood":12}             | 10        | 24         | Spring |
| South Field                           | 5063  | —                                 | 10        | 42         | Summer |
| Basic Sprinkler (buy)                 | 900   | {"stone":8,"wood":12}             | 10        | 13         | Spring |
| Rich Compost Bin                      | 1800  | {"wood":30,"stone":8}             | 10        | 43         | Summer |
| Sprinkler upgrade Basic > Improved    | 1700  | {"stone":8,"wood":18,"fiber":12}  | 10        | 43         | Summer |
| Southeast Field                       | 11846 | —                                 | 10        | 46         | Summer |
| Improved Sprinkler (buy)              | 2600  | {"stone":10,"wood":20,"fiber":15} | 10        | 48         | Summer |
| Sprinkler upgrade Improved > Advanced | 40000 | {"stone":12,"wood":30,"fiber":25} | 10        | 80         | Autumn |
| Advanced Sprinkler (buy)              | 42600 | {"stone":15,"wood":30,"fiber":25} | 10        | 82         | Autumn |
| Hilltop Meadow                        | 43000 | —                                 | 10        | 84         | Autumn |
Simulated 84 days (reached day 84); 0 event(s) not reached.
End state: cash 5166g, level 10, resources {"wood":0,"stone":0,"fiber":0,"wildFlower":0,"herb":0,"berries":0}, expansions 5/5, energy 0.

## Purchase timeline — casual player
| Item                                  | Cost  | Materials                         | Lv at buy | Day bought | Season |
|---------------------------------------|-------|-----------------------------------|-----------|------------|--------|
| Sturdy Hoe (T1)                       | 1300  | {"wood":15,"fiber":10}            | 9         | 14         | Spring |
| Copper Can (T1)                       | 1050  | {"wood":10,"stone":2}             | 10        | 19         | Spring |
| Iron Axe (T1)                         | 1300  | {"stone":2,"fiber":10}            | 10        | 20         | Spring |
| Iron Pickaxe (T1)                     | 1100  | {"wood":8,"fiber":10}             | 10        | 20         | Spring |
| East Field                            | 1750  | —                                 | 10        | 29         | Summer |
| Broad Hoe (T2)                        | 3400  | {"wood":25,"fiber":25}            | 10        | 69         | Autumn |
| Rain Can (T2)                         | 2400  | {"wood":22,"stone":10}            | 10        | 52         | Summer |
| Steel Axe (T2)                        | 2500  | {"stone":10,"fiber":25}           | 10        | 75         | Autumn |
| Steel Pickaxe (T2)                    | 2400  | {"stone":5,"wood":12}             | 10        | 69         | Autumn |
| South Field                           | 5063  | —                                 | 10        | 125        | Spring |
| Basic Sprinkler (buy)                 | 900   | {"stone":8,"wood":12}             | 10        | 23         | Spring |
| Rich Compost Bin                      | 1800  | {"wood":30,"stone":8}             | 10        | 41         | Summer |
| Sprinkler upgrade Basic > Improved    | 1700  | {"stone":8,"wood":18,"fiber":12}  | 10        | 81         | Autumn |
| Southeast Field                       | 11846 | —                                 | 10        | 137        | Spring |
| Improved Sprinkler (buy)              | 2600  | {"stone":10,"wood":20,"fiber":15} | 10        | 103        | Winter |
| Sprinkler upgrade Improved > Advanced | 40000 | {"stone":12,"wood":30,"fiber":25} | 10        | 280        | Summer |
| Advanced Sprinkler (buy)              | 42600 | {"stone":15,"wood":30,"fiber":25} | 10        | 505        | Autumn |
| Hilltop Meadow                        | 43000 | —                                 | 10        | 692        | Spring |
Simulated 692 days (reached day 692); 0 event(s) not reached.
End state: cash 136g, level 10, resources {"wood":0,"stone":0,"fiber":0,"wildFlower":0,"herb":0,"berries":0}, expansions 5/5, energy 85.

## Income per day (timeline runs, by level band / season)

### efficient
| Bucket      | Days | Cash earned / day |
|-------------|------|-------------------|
| LV 4-6      | 1    | 904g              |
| LV 7-9      | 5    | 382g              |
| LV 10 (cap) | 78   | 4472g             |
| Season | Days | Cash earned / day |
|--------|------|-------------------|
| Spring | 28   | 1081g             |
| Summer | 28   | 3473g             |
| Autumn | 28   | 8005g             |

### casual
| Bucket      | Days | Cash earned / day |
|-------------|------|-------------------|
| LV 1-3      | 1    | 88g               |
| LV 4-6      | 7    | 93g               |
| LV 7-9      | 6    | 280g              |
| LV 10 (cap) | 678  | 771g              |
| Season | Days | Cash earned / day |
|--------|------|-------------------|
| Spring | 188  | 974g              |
| Summer | 168  | 1036g             |
| Autumn | 168  | 476g              |
| Winter | 168  | 523g              |

## Long-run income by rebirth tier (efficient, rebirth ASAP)
| Rebirth tier | Days | Cash earned / day |
|--------------|------|-------------------|
| Rebirth 0    | 7    | 466g              |
| Rebirth 1    | 25   | 2689g             |
| Rebirth 2    | 43   | 5474g             |
| Rebirth 3    | 58   | 25952g            |
| Rebirth 4    | 77   | 57301g            |
| Rebirth 5    | 92   | 111844g           |
| Rebirth 6    | 119  | 154612g           |
| Rebirth 7    | 143  | 137968g           |
| Rebirth 8    | 166  | 175142g           |
| Level band (all tiers) | Days | Cash earned / day |
|------------------------|------|-------------------|
| LV 4-6                 | 9    | 2736g             |
| LV 7-9                 | 41   | 1423g             |
| LV 10 (cap)            | 680  | 122988g           |
| Season (all tiers) | Days | Cash earned / day |
|--------------------|------|-------------------|
| Spring             | 285  | 16768g            |
| Summer             | 215  | 112592g           |
| Autumn             | 137  | 184344g           |
| Winter             | 93   | 316917g           |

## Late-game seed economics (cost vs one full-grown plant)
| Seed         | Cost  | Base sell | Yield | Unlock           | Profit/plant | Payback (harvests) |
|--------------|-------|-----------|-------|------------------|--------------|--------------------|
| Pumpkin      | 175g  | 295g      | 1     | LV 7             | 120g         | 1                  |
| Blueberry    | 250g  | 140g      | 3     | LV 1 / Rebirth 1 | 170g         | 1                  |
| Ember Pepper | 225g  | 190g      | 2     | LV 4 / Rebirth 1 | 155g         | 1                  |
| Melon        | 160g  | 280g      | 1     | LV 3 / Rebirth 1 | 120g         | 1                  |
| Star Fruit   | 420g  | 420g      | 2     | LV 5 / Rebirth 2 | 420g         | 1                  |
| Moonbloom    | 560g  | 560g      | 2     | LV 7 / Rebirth 2 | 560g         | 1                  |
| Frost Pea    | 1500g | 640g      | 3     | LV 6 / Rebirth 3 | 420g         | 1                  |

Wrote /tmp/pacing-after.json
