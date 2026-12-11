# Pixel Farmer

A single-player, open-ended farming life simulation / light RPG built with **vanilla HTML, CSS and JavaScript** and a **Canvas 2D renderer**. No game engine, no build step. Everything (accounts, saves, audio, art) runs fully client-side.

The player uses original walk and idle sprite sheets, [`assets/sprites/farmer.png`](assets/sprites/farmer.png) and [`farmer_idle.png`](assets/sprites/farmer_idle.png), each 64x128 (4x4 frames of 16x32), plus a 64x896 [tool-pose sheet](assets/sprites/farmer_tools.png). Villagers use original 64x128 sheets (`npc_mara.png`, `npc_fen.png`, `npc_pip.png`), with identical procedural fallbacks. Trees, crops, buildings, tools and particles are drawn procedurally in code.

Inspired by Stardew Valley: a **wide overgrown world** you must **clear before you can farm** — trees, stumps, branches, rocks, weeds and bushes cover the land until you cut them down with your tools. Gather **Wood / Stone / Fiber**, forage wild plants, weather the seasons, and grow a homestead out of the wilderness.

---

## 1. File structure (outline)

```
pixel-farmer/
├── index.html                  # three screens: animated auth, save menu, game
├── server.js                   # zero-dependency static file server
├── package.json                # npm start / npm test
├── README.md                   # this file
├── styles/
│   ├── theme.css               # @theme palette (ONLY place with color values)
│   └── main.css                # layout, HUD, hotbar, minimap, panels, modals
├── assets/
│   └── sprites/
│       ├── farmer.png          # original player walk sheet, 64x128
│       ├── farmer_idle.png     # matching breathing / blinking poses
│       └── farmer_tools.png    # seven tools x four directions x four poses
├── data/                       # ALL balance numbers + content (JSON)
│   ├── config.json             # wide world, weather, goals, tools, plots, time
│   ├── crops.json              # crop definitions & season preferences
│   ├── items.json              # tools, upgrades, resources, clearing drops
│   ├── levels.json             # XP curve + per-action XP rewards
│   ├── rebirth.json            # prestige tiers & cash multiplier
│   └── npcs.json               # villagers, placeholder dialogue, requests
├── src/
│   ├── main.js                 # bootstrap + fixed-timestep rAF loop + fx
│   ├── config.js               # fetch/parse JSON -> one `data` object
│   ├── world.js                # seeded world generator: terrain + overgrowth
│   ├── util.js                 # seeded RNG, clamp, format, hash
│   ├── theme.js                # read @theme colors via getComputedStyle
│   ├── state.js                # save-state factory (terrain, objects, goals…)
│   ├── save.js                 # localStorage accounts + 3 save slots
│   ├── auth.js                 # register / login / logout (Web Crypto)
│   ├── game.js                 # DOM-free core: all state mutations
│   ├── renderer.js             # camera-follow Canvas 2D world (sheet + procedural art)
│   ├── art/
│   │   ├── sheets.js           # farmer sheet loader, frame layout, player geometry
│   │   └── view.js             # zoom, integer pixel scale, screen <-> world projection
│   ├── homepage.js             # animated parallax landing scene
│   ├── audio.js                # Web Audio SFX + optional ambient loop
│   ├── input.js                # keyboard, hotbar, mouse, touch D-pad
│   ├── ui.js                   # HUD, panels, modals, toasts, farm goals
│   ├── screens.js              # login/register, slots, continue/new/delete
│   └── systems/                # pure, DOM-free calculations
│       ├── time.js             # clock, day/night, seasons
│       ├── weather.js          # seeded daily sun / rain / snow
│       ├── growth.js           # watering, fertilizer, withering
│       ├── economy.js          # seeded daily prices, buy/sell, land
│       ├── leveling.js         # XP curve + unlock tables
│       ├── rebirth.js          # prestige reset / keeps
│       ├── compost.js          # compost jobs -> fertilizer
│       ├── requests.js         # daily NPC requests
│       └── journal.js          # crop discovery log
└── tests/
    ├── loop.test.mjs           # headless end-to-end loop test (Node)
    ├── progression.test.mjs    # levels, energy milestones, energy drinks
    ├── time.test.mjs           # clock and day-phase maths
    ├── visual-contract.test.mjs # palette, sprites, determinism, reduced motion
    ├── sprites.test.mjs        # farmer sheet, walk frames, zoom, clicks, fallback
    └── tool-actions.test.mjs   # strike timing, locks, pause, saves, poses, grips
```

Build order used: **config/data + world generator + game systems first → UI second → animated renderer → end-to-end test**.

---

## 2. The world

The map is **72×44 tiles — wide and open to explore**. A smooth camera follows
the player and a **minimap** sits in the corner of the screen. The world is
generated deterministically from a per-save seed (`src/world.js`), so every
account has its own valley but saves stay stable:

- an **overgrown farm** (your home field plus four fields you can buy),
- a **north / south / west forest** with trees, rocks, stumps and berry bushes,
- a **lake and a forest pond** with sandy shores and animated water,
- a **village** with cottages, a well, villagers and the market stall.

Every tile carries a mutable **object layer** (`tree, stump, branch, bush, weed,
rock, berryBush, flower, herb`). Objects block walking and farming — **you must
clear them first**. Trees/stumps/branches take the **Axe**, rocks the
**Pickaxe**, weeds the **Scythe**; tool upgrades reduce the number of swings.
Clearing yields Wood / Stone / Fiber (and occasionally bonus seeds); flowers
and herbs can be picked by hand and sold as forage goods.

**Weather** (seeded daily) brings sun, rain or winter snow — rain and snow
water every tilled tile overnight — and the renderer shows rain streaks,
snowfall, spring petals, autumn leaves, night fireflies, butterflies, chimney
smoke, swaying trees and crops, a day/night tint and warm lit windows at night.

---

## 3. The player sprite sheet and the pixel scale

`assets/sprites/farmer.png` is a 64x128 sheet: 16x32 frames on a transparent
background, columns 0-3 are four distinct contact/passing/opposite-contact/passing
poses and rows are `0 down, 1 left, 2 right, 3 up`. Original standing artwork
is preserved in `assets/sources/farmer-standing.png`; run
`node tools/farmer-walk.mjs` to reproduce both edited sheets. The walk keeps
the straw hat, green bib overalls and original palette. The body bounces one
pixel independently of planted boots, sleeves counter-swing and the hem lags.
`farmer_idle.png` uses columns rest, inhale, blink, and inhale+blink.

- `src/art/sheets.js` loads it with a relative URL before the first game frame.
  The optional idle sheet loads alongside it. If a file is missing, slow or not
  exactly 64x128, its loader logs **one** warning and
  the game falls back (idle to the walk sheet, walk to the procedural farmer). Nothing freezes or
  blanks out, and `drawWorldScene()` still works headlessly with no image.
- The farmer is drawn at native 16x32 with `imageSmoothingEnabled = false` at
  `x = round(x*16 - 8)`, `y = round(y*16 - 24)`, so the feet stay where they were
  and collision is untouched. Entities are still sorted by the tile under the
  feet. Held tools and swings are aligned to the sheet's hands in all four
  directions; facing up, the tool is drawn behind the body. The ground marker
  and the canopy fade remain (the fade now covers the full 32px height).
- Walk frames advance on elapsed walking time, not on the refresh rate. Cadence
  is `speed * tile / 6` (about 13.9 frames per second at the unchanged 5.2 tiles/s),
  matching six art pixels of planted-foot travel per stance frame. A 50ms grace
  bridges display frames between fixed movement updates. Idle breathing follows
  a 4.8s cycle; a 130ms blink repeats every 5.7s. Boots and collision never bob.
  Reduced motion holds the neutral pose with no breathing, blinking or arm swing.
  Animation state is renderer-only and never enters saves.

**Tool actions.** `farmer_tools.png` contains seven 128px-high blocks in the
order axe, pickaxe, hoe, watering can, scythe, seeds, fertilizer. Within each
block the usual down/left/right/up rows contain grip-settle, raise, strike,
recover columns. Run `node tools/farmer-tools.mjs` to reproduce the original
body art; the shared hand metadata attaches each procedural tool to its grip.
Missing tool art falls back to code-drawn body poses, even with no images.

Browser input uses `requestInteract()` / `requestInteractAt()`. These create a
transient, elapsed-time action on the `Game` instance: settle/raise until 220ms,
a fast strike until 270ms, then recovery until 400ms. At impact, the existing
synchronous core applies energy, damage, drops, crops, XP, sound and feedback
exactly once. Movement, repeat interactions, tool/seed/fertilizer selection and
drinking are blocked until recovery ends. Menus/panels pause the timeline
(including a panel opened by impact XP); there are no wall-clock callbacks.
Sleep or successful rebirth cancels a pending action. Saving before impact
stores the unchanged world; saving after impact stores the result, never the
pending action or its lock. `interact`, `useTool`, `till`, `water`, `plant`, etc.
remain directly synchronous when no animated action is pending, for tests and
headless consumers. Reduced motion holds one static tool/body pose without
changing impact timing. Tool-pose, hand, and effect coordinates are integer
pixels. `node tools/tool-poses-preview.mjs` writes a headless pose inspection.

Scaling is Stardew-style: `scale = max(1, round(zoom * devicePixelRatio))`
device pixels per art pixel, so the world blits at a whole-number scale and
never stretches by a fraction. The camera, click test, minimap view box and
weather particles all read the same art-pixel viewport.

---

## 4. The `@theme` block

Defined up front in [`styles/theme.css`](styles/theme.css), and it is the **only** place in the project that contains literal color values. Every CSS rule uses `var(--color-*)`, and the Canvas renderer reads the same tokens with `getComputedStyle()` in `src/theme.js`.

The block holds the core palette (soil, grass, wood, gold, red…), season and
sprite tokens (sprout, teal, orange, berry, hay, stone, frost), water/sand
tokens for the outdoor map, and alpha overlays. A commented `:root` mirror keeps
the tokens working with no build step.

---

## 5. Run instructions

```bash
cd pixel-farmer
node server.js          # then open http://localhost:3000
# or: npm start
# or: python3 -m http.server 3000
```

A static server is required because the game uses ES modules and `fetch()`es the JSON data files. Web Crypto (`crypto.subtle`) requires a secure context, which `localhost` and `https://` provide.

Run the headless test suites:

```bash
npm test                    # loop, progression, time, visual contract, sprites
```

---

## 6. Controls

| Key | Action |
| --- | --- |
| `W A S D` / arrow keys | Move (free run across the whole map) |
| `E` / `Space` | Interact: clear, till, plant, water, harvest, forage, talk, use stations |
| `1`–`9` | Select hotbar slot (1 Axe, 2 Pickaxe, 3 Hoe, 4 Watering Can, 5 Scythe, 6 Seed Bag, 7 Fertilizer, 8–9 quick seeds) |
| `Q` | Drink an Energy Drink from your inventory |
| `G` | Farm Goals (the opening quest chain) |
| `I` | Inventory |
| `J` | Crop Journal |
| `R` | Daily requests |
| `C` | Compost bin (or walk to the bin) |
| `M` | Market (or walk to the stall) |
| `B` | Rebirth screen |
| `N` | Sleep / advance a day (or walk to the farmhouse door) |
| `P` / `Escape` | Pause menu / close panel |
| Mouse | Click an adjacent tile to face + interact; click hotbar to select |
| Touch | On-screen D-pad, `ACT`, `TOOL` and `DRINK` buttons |

**Zoom.** Pause (`P` / `Esc`) → Settings → **Zoom 2x / 3x / 4x**. It applies
immediately and is saved with the other settings. The default is 3x, or 2x below
640px wide; saves made before Zoom existed get that default too.

**Phase 1 — house, player, tools.** Every new game starts at your farmhouse with
a full toolbelt and an overgrown field. The **Farm Goals** chain (`G`) walks you
through the whole loop: clear the land → till → plant → water → harvest → sell →
chop / mine / forage → build your fortune.

**Full loop:** clear debris with Axe / Pickaxe / Scythe → till with the Hoe →
plant with the Seed Bag → water with the Can (or let rain do it) → (optional)
fertilize → sleep in the farmhouse to advance a day → harvest ripe crops with
the Scythe → sell at the market stall **or** compost into fertilizer → buy
seeds, field deeds, tool upgrades → level up → rebirth at the dynamic level cap (10 levels per rebirth tier).

`C`, `M`, `B`, `G` and `N` are shortcuts for the in-world stations; `E` facing
the building still works. The clock pauses while any panel is open.

---

## 7. Version 1.1.0

The version lives in `package.json` and is mirrored in `src/version.js` (the
pause menu shows it); `tests/loop.test.mjs` asserts the two stay in sync.

- **Crop balance.** Base sell prices re-tuned across the 14 crops (potato, carrot,
  strawberry, tomato, corn, pumpkin) so early crops are viable and late crops
  reward the investment.
- **Regrowing crops.** Strawberry (2 days) and tomato (3 days) keep their plant
  after harvest and regrow; the plant shows a distinct leafy look until ripe.
  Clearing one early needs a scythe + confirmation.
- **Sprinklers.** A 150g + 10 stone sprinkler (level 3) waters the four adjacent
  tilled tiles every morning. Place it from the inventory, pick it back up, and
  the farmhouse sleep report counts how many tiles your sprinklers watered.
- **Planting clarity.** Seed cards show season, regrow interval and a ready day,
  and warn when a crop cannot ripen before its season ends.

## 8. TODO placeholders

A consolidated list is kept here; each item is also marked in the relevant source file.

- [ ] `data/config.json`: tune `startingCash`, `levelCap`, `time.minutesPerSecond`, `economy.priceFluctuation`, `expansion.costScale`, stamina costs, `weather.chanceRain/chanceSnow`, `forage.perDay` and the goal rewards.
- [ ] `data/levels.json`: tune the XP curve and per-action rewards.
- [ ] `data/rebirth.json`: tune `cashMultiplierPerTier`; add a tier-4 crop.
- [ ] `data/npcs.json`: add seasonal dialogue variants and more story beats per character.
- [ ] `data/crops.json`: add more crops / a tier-4 crop and better procedural palettes.
- [ ] `data/items.json`: tune clearing drops, resource prices and upgrade costs.
- [ ] JSON cannot contain `//` comments, so tuning notes live in `_TODO` arrays/fields inside each data file (and as `// TODO` comments in the JS that consumes them).
- [ ] `index.html` + `src/screens.js`: marketing-style copy / tagline / feature blurb placeholders (deliberately left empty — no invented stats, testimonials or status indicators).
- [ ] `src/save.js` / `src/auth.js`: **client-side SHA-256 + salt is NOT production-grade authentication**. A real backend, server-side password hashing (Argon2/bcrypt), rate limiting and session tokens are required for true accounts.
- [ ] `src/renderer.js` / `src/homepage.js`: every sprite **except the player** is drawn procedurally; each `draw*()` function is marked where a real pixel-art spritesheet could replace it. The player uses `assets/sprites/farmer.png` via `src/art/sheets.js`.
- [ ] `styles/theme.css`: remove the `:root` mirror if a Tailwind v4 build step is introduced.
- [ ] Touch controls are a basic stretch implementation; no pathfinding or gamepad support yet.
- [ ] Mining cave, fishing, crafting (fences / scarecrows) and house upgrades are natural next steps on top of the resource layer.

### Phase 4 — transient world feedback

`src/systems/world-fx.js` owns cosmetic, elapsed-time animation outside save data:
ballistic particles fade out, wood/rock chips bounce once, leaves flutter more
slowly, and dust follows actual distance walked on dirt/path/tilled ground.
Blocked movement, teleports and stationary/tool use do not produce footsteps.
Hard caps bound particles (144), drops (24), falling trees (6), and total FX (192).

A final tree hit removes its gameplay obstacle and grants its normal deterministic
reward immediately. A visual snapshot then tips away from the player around its
base, accelerates, lands with leaves/dust and a soft sound, and fades. The original
scenery is rasterized into whole pixels without rotating the live Canvas.
Resource, forage and harvested-crop drops pop, bounce, pause, then fly to the
current player position with a short pickup sound. These never grant inventory:
all rewards are already credited synchronously by `Game`. World drop art is
provisional 16px art (generic crop fallback); the approved 32px inventory atlas is
still reserved for Phase 7, including its six-sample approval gate.

Panels pause FX through the existing fixed-step gate. Reduced motion omits tree
falls and footstep dust, and uses stationary particles/drop feedback. Enabling it
cancels in-flight decorations; sleep, rebirth and logout clear them. Effects do
not affect collision, rewards, gameplay RNG or save compatibility. Headless
rendering needs no images and has a pixel-copy tree raster fallback.

`npm test` includes `tests/world-fx.test.mjs` (1,650 assertions): 60/120/144Hz and
large-step equivalence, contact/bounce/arrival timing, pause, reduced motion,
actual-distance footsteps, caps, original/fallback art and reward/save safety.
Browser evidence and verification limitations: [`screenshots/phase4`](screenshots/phase4/README.md).

### Phase 5 — living village

`src/systems/villagers.js` constructs a runtime actor per NPC, using its existing
village definition position as a home-area anchor (the data does not assign
individual homes). Mara, Old Fen and Pip wander up to three tiles from those
anchors with short pauses and distinct walking speeds. Small swept steps test
their footprint against terrain, objects, crops, buildings, station access tiles,
other NPCs and the player. Boxed-in actors wait and retry rather than teleport.
The existing procedural art supplies four-direction walk/idle poses; replacement
16x32 NPC sheets remain Phase 6 work.

Within two tiles of the player, villagers cancel their route, stop and face the
player. Dialogue holds its actor explicitly; every panel-stack close/replace
route synchronizes that hold, including Escape and backdrop clicks. The normal
panel gate freezes all villagers and their walk/idle/wait clocks. Reduced motion
keeps villagers stationary while still allowing them to face the player. Turning
it off lets wandering resume.

`game.npcs` and `game.npcAt()` expose live positions for rendering, collision,
keyboard/mouse/touch targeting and HUD hints; `data.npcs` stays unchanged as the
content/home definitions. NPC collision also prevents the player walking through
a villager. The normal movement speed, interaction controls, dialogue content,
requests and rewards are unchanged. NPC runtime positions, decisions and dialogue
holds are not serialized; reload reconstructs them at their home anchors.

The simulation carries elapsed-time residuals through a 60Hz internal cadence,
independent of render rate. Rendering reads rounded whole-pixel positions and
runtime pose clocks without advancing simulation, including without image files.
`tests/villagers.test.mjs` checks 60/120/144Hz equivalence, actual wandering/pauses,
home bounds, generated terrain, live targeting/collision, changing obstacles,
head-on NPC routes, pause/dialogue/reduced motion and save isolation. Browser
evidence: [`screenshots/phase5`](screenshots/phase5/README.md).

### Phase 6 — original village and scenery art

Each villager now has an original transparent 64x128 PNG sheet in
`assets/sprites/npc_{mara,fen,pip}.png`: four columns of 16x32 poses, with rows
**down, left, right, up**. Mara retains her cream baker's cap, dark hair, red
clothing and apron, with a bread roll; Old Fen keeps his brown gardening hat,
white beard and teal coat, with a walking stick; Pip keeps a teal cap, blond hair
and green shirt, with a small satchel. Opposing arms/legs and one-pixel upper-body
bounce distinguish the four walk frames. Column zero is the resting stance.
Idle breathing moves the upper body only, leaving boots grounded.

`src/art/npcs.js` is the original pixel-authoring source and fallback. The optional
manual command `node tools/npc-sheets.mjs` exports the checked-in PNGs; **there is
no runtime build step or new dependency**. The fallback matches the sheet pixels
exactly, not a lower-detail substitute. NPC sheets use the existing dimension-
validated, timeout-safe loader and relative asset URLs. Missing or malformed
sheets warn once per NPC and do not disable other sheets or block gameplay.

Tree crowns now have bounded leaf clusters, top-left light and shaded undersides,
with distinct oak/fir/birch silhouettes, bark furrows, knots, roots and seasonal
blossoms/snow. Farmhouse art now includes staggered terracotta shingles, a front
gable, masonry chimney/footing, timber joinery, shutters, porch boards and paneled
door. Scenery remains procedural, so no scenery image can fail to load. Palette
values still come only from `styles/theme.css`; no third-party art was used.

The tree base/canopy dimensions and offsets, farmhouse draw bounds, structure
collision, station access, window/lantern light anchors, canopy fade logic and
falling-tree snapshot API are unchanged. Actor positions/collision and saved data
are also unchanged. Sheet and fallback poses use the Phase 5 elapsed clocks, so
panels and reduced motion retain their behavior; destinations are rounded and
image smoothing remains disabled.

`tests/village-art.test.mjs` covers exact asset/fallback pixels, transparency,
distinct poses/identities, loader failures, native source/destination rectangles,
scenery determinism and geometry/light invariants. The existing villager renderer
assertion was intentionally updated from the old 20x22 fallback to the requested
16x32 frame and matching player anchor. No behavioral tests were removed.

`node tools/village-art-preview.mjs` creates an integer-scale inspection preview.
Browser screenshots, normal/missing-sheet results, and limitations are documented
in [`screenshots/phase6`](screenshots/phase6/README.md). Phase 7 subsequently completed the six-sample approval gate and item-icon work,
documented below.

### Phase 7 — approved item atlas and accessible inventory

The six sample styles were approved before replacement. The checked-in
`assets/sprites/items.png` contains **53 original transparent 32x32 icons**, with
an explicit pixel-rectangle mapping in `assets/sprites/items.json`: seven tools,
eight tool upgrades, a compost-bin upgrade, fourteen crops and their individual
seed packets, two fertilizers, six resources/forage goods and an energy drink.
The original six sample pixels are preserved exactly. All colors resolve from
`styles/theme.css`; each material uses the shared ramps, dark outlines and
top-left highlights. No third-party artwork or runtime dependency was added.

`src/art/items.js` defines the catalog and original art; `item-samples.js` retains
the approved six designs. `node tools/item-atlas.mjs` is an optional manual export
command, not a required build step. `node tools/item-samples.mjs` reproduces the
approved sample previews. PNG and procedural pixels are tested for equivalence.

Inventory now has grouped square slots for tools, seeds, crops, resources,
forage, fertilizer and drinks. Counts sit at the lower right. Hover previews an item; click, focus or tap pins its name, quantity, description
and applicable equip/select,
sell, compost or drink actions. The dialog is named; buttons carry item/quantity
labels, pressed state and a details association. Tab/Shift+Tab stays in inventory;
arrow keys and Home/End navigate slots. Actions retain focus/scroll, including
when the last crop is sold. Hovering across other slots cannot redirect a pinned action. Inspected selection
is UI-only, never saved. Mobile
slots are 56px square, action buttons are at least 44px high, and selected details
stay visible while scrolling. Icons remain native 32px at every responsive size.

The same catalog/atlas is used in the HUD, hotbar, shops, compost, journal and
inventory. World drops use native item pixels too, including crop identity and
bonus seed packets. Held and action tools are nearest-neighbor raster poses of
the shared icon, attached at the existing body-sheet hand grip and sorted behind
the up-facing body. Selected crop/fertilizer and owned upgrade tiers determine
the icon. Rendering never grants items, changes collision or advances actions.

Atlas loading validates the mapping and image dimensions and is timeout-bounded.
Missing, malformed or stale assets leave CSS fallback symbols visible; world
items retain their identical procedural art with no images. Existing saves,
rewards, controls, tool strike timing, panel pause and reduced motion remain
compatible. The only new core event is cosmetic feedback for an already-awarded
bonus seed. Native icons require more HUD space, so stat chips wrap rather than
clip off-screen.

`tests/items.test.mjs` covers catalog completeness, approved pixels, distinct
crop/seed/upgrade art, rect validation, load failures/timeouts, inventory actions
and safe empty selection, exact shared tool grips/cache limits, and image-free
world rendering. Phase 3's rendered-grip test now uses the shared tool raster's
32px pivot rather than the old 12px pivot, preserving the same hand attachment
invariant. The separate original tool-art assertions remain intact.

Browser evidence, full-atlas preview and verification limitations are in
[`screenshots/phase7`](screenshots/phase7/README.md).
