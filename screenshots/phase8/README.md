# Phase 8 — crop + field samples (approved, installed)

**Step 1 (samples)** was reviewed and approved. **Step 2 (runtime
integration)** is done: the approved art now ships in the game.

- `src/art/crop-samples.js` is the single authoring module. `sprites.js`
  delegates `cropSprite` to it, `terrain.js` paints tilled tiles with its
  `drawSoilTile`, and `tools/crop-samples.mjs` renders the preview sheet from
  the same functions. There is one source of truth, so the game and the
  samples cannot drift.
- `src/renderer.js` draws crops inside the y-sorted entity pass (sorted by the
  tile bottom), so corn/tomato/starfruit rise above their tile and occlude the
  farmer correctly in both directions. Locked-field price signs are drawn after
  the entity pass so they stay readable above objects and trees.
- `styles/main.css` keeps the HUD on one row at desktop widths (the stats
  group only wraps at <=1000px, and 1001-1400px compacts the chips), so the
  bar plus the goal line stays under 90px at 1280x800 with 999,999g.

No gameplay, balance or save changes.

## What was reviewed

- `src/art/sprites.js` (`cropSprite`), `src/art/terrain.js` (tilled soil),
  `src/renderer.js`, `src/systems/growth.js`, `data/crops.json` and the tests.
- `npm test` passes on the untouched tree (loop 145, progression 57, time,
  visual contract, sprites/zoom, tool actions, world fx, villagers, village
  art, item samples, items). Baseline `screenshots/raw/before-*.png` were
  captured with `node tools/capture.mjs before` before any edit.

## Files

- `crop-samples.html` — the review page. Open this first.
- `crop-samples.png` — contact sheet: every crop at every stage on dry and wet
  tilled soil, plus a withered tile.
- `soil-samples.png` — field detail: dry/wet, basic/quality fertilizer,
  pebbles, isolated/edge/corner tiles and a connected 4x4 plot.
- `crops/<id>.png` — one 4x strip per crop (dry row above wet row + withered).
- `../../src/art/crop-samples.js` — the shared crop/soil authoring module (used
  by `sprites.js`, `terrain.js` and the preview tool).
- `../../tools/crop-samples.mjs` — regenerates everything:
  `node tools/crop-samples.mjs`.

## Sample design

Crops:

- A unique sprout silhouette for each of the 14 crops (round cotyledons,
  single shoot, pale blade, feathery fronds, leaflets, curled shoot, grass
  blade, tendril, cluster, spikes, heart leaves, woody stub, star bud, pale
  spike).
- Readable phases: sprout, young, growing, forming, ripe. Plant height and
  leaf mass scale continuously with the growth fraction, so no two stages
  of a crop render identically.
- Produce (bulb, tubers, root, berries, fruit, ears, pods, stars) is drawn
  **only on the ripe stage**. Forming stages show flowers or small green
  buds, never the ripe produce.
- Tall crops (corn, tomato, starfruit) use 28px sprites and rise above the
  16px tile. All other crops are 20px. Every sprite is bottom-aligned to the
  tile, so the plant base stays at the same world height as the current art.
- A withered version is included for each crop (drooping, desaturated stone
  tones; taller crops get a taller dead stalk).

Field:

- Dry soil is the light `soil` ramp; watered soil uses the darker `soilWet`
  ramp with a few `water` highlights. The body colours are `#7a5230` vs
  `#5b3c24` (theme tokens).
- Furrows are soft 2px troughs with a lit ridge; they continue into tilled
  neighbours and stop cleanly at plot edges.
- Exposed edges get a 1px dark rim and rounded corners; a 4x4 patch shows
  connected interior furrows.
- Small deterministic pebbles (1-2px, stone ramp) are scattered per tile.
- Fertilizer marks are subtle: `hay` for basic, `gold` for quality, 3-4 px
  per tile.

All colours come from `styles/theme.css` tokens; shading is a blend between
two palette colours (`mixColors`). No literal hex, gradients, emoji or new
dependencies. The samples are original procedural pixel art in the existing
style.

## Verification

- `npm test` passes: loop 145, progression 57, time 7, visual contract 624,
  sprites+zoom 1004, tool actions 1702, world fx 1651, villagers 27753,
  village art 2060, item samples 8934, items 700.
- New tests: every crop's sprite contains **zero** pixels of its fruit palette
  colour before the ripe stage and some at the ripe stage (the pixel form of
  `isMature()`); every crop reads differently at each of its stages, has a
  unique sprout and a unique mature silhouette, and a distinct withered sprite;
  the corn sprite is bottom-aligned, rises above its tile, and draws behind a
  farmer to its south and in front of a farmer to its north; the HUD CSS keeps
  three columns, never wraps above 1000px, and budgets under 90px for the bar
  plus goal line.
- `node tools/capture.mjs after` re-rendered the baseline scenes; the changed
  region is exactly the tilled plot (tiles 7-15 x 16-23), and the wet furrow
  row is darker than the dry row. `screenshots/field-before-after.png` is the
  contact sheet.

## Unverified

- No browser exists in this sandbox, so the HUD fix is verified from the CSS
  invariants and a height budget, not by measuring a live 1280x800 layout.
  Please confirm the top bar is one row on your display.
- Screenshots are analysed as pixels (luma/colour counts), not viewed.
  Subjective feel, sway/sparkle animation and physical mobile touch are not
  exercised here; reduced-motion is covered by the existing test hooks.
- Rain/night/snow and zoom 2x/3x/4x render without errors (rain+night and a
  new winter/snow scene are in `screenshots/raw/after-*.png`), but the zoom
  steps are verified through the zoom maths and headless renders rather than
  a device.
