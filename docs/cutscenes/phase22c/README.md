# Phase 22C — farmhouse sleep diorama (room, camera, lighting, original art)

**Status:** implemented, tested, **look approved**, FINISHed as **v1.9.0** (2026-12-21).

Where 22B drew the flat ink cover for every interior shot, 22C replaces it with a real
HD-2D interior: a hand-written perspective camera over a raycast room box, upright
billboard furniture and farmer, one integer-clamped lighting pass, and a live sky
through the window and the open doorway — all driven by the `room` block and the
per-segment camera/look keys already in `data/cutscenes.json` from 22A.

Canvas 2D only (no WebGL). No literal colour values anywhere: every colour is a palette
token read from `styles/theme.css` at runtime.

## What is in this phase

### Art (`src/cutscene/room.js`, `src/cutscene/room-art.js`, `assets/sprites/farmer_sleep.png`)

- `room-art.js` — every authored texture and sprite of the room, drawn as pixel grids in palette tokens:
  - textures: `floorTexture` (64×64 plank tile), `rugTexture` (woven rug), `backWallTexture` (plaster/beam wall, window and doorway cut out as markers), `sideWallTexture` (left/right walls, shelf + pegs), `ceilingTexture` (beams).
  - sprites: `bedSprite(P, variant)` (40×26, 9 variants: 0 empty, 1 farmer lying, 2 asleep + Zzz, 3 face-first flop, 4 bounce, 5 tucked, 6 sit-up, 7 quilt slid off, 8 asleep no Zzz), `nightstandSprite`, `tableSprite`, `chestSprite`, `stoveSprite`, `plantSprite`, plus the sleep-sheet frames (`hat on hook`, `dropped boots`, `dropped tools`, `door open`, and every farmer pose).
  - `SLEEP_SHEET` (64×192, 16×32 frames, 4 columns × 6 rows) and `sleepFrame(P, col, row)`.
- `tools/farmer-sleep-sheet.mjs` — runs the same drawers on a tiny FakeCanvas and writes
  `assets/sprites/farmer_sleep.png` (64×192, 24 frames, ~1.8 KB, precached in `sw.js`).
  The renderer reads the PNG when it loads and falls back to the identical in-memory
  grids when it does not, so the diorama never depends on the image.
- `room.js` — `createDiorama(theme, { sheet })` exposes `renderRoom(frame)`,
  `setRoom`, `buildSprites`, `ingestSheet`, the reused `imageData` buffer, `width/height`, `cam`.
  `DEFAULT_ROOM`, `DEFAULT_LOOK`, `LAYOUT` (bed, nightstand, stove, table, chest, plant),
  `SHADOWS`, `BED_SCALE`. A missing room, camera or look falls back to defaults and
  never throws.

### Renderer (`room.js`)

Per frame, into a low-res offscreen buffer (320×180 landscape; portrait keeps the 180 px
short side and grows taller up to 400 px, e.g. 180×390 on a phone or 180×240 on a tablet):

1. **Geometry** — the room box is raycast per pixel against its five interior planes
   (floor, ceiling, back / left / right walls) with the perspective camera from
   `src/cutscene/projection.js`, so the perspective is exact and seam-free. Wall texture
   markers become the window and doorway surfaces.
2. **Sky** — a 48×48 live sky strip fills the window and the open doorway: stars, moon
   arc, drifting clouds, rain / snow on the glass, and the dawn gradient as the time-lapse
   runs. The doorway floods to cream morning light at dawn.
3. **Shadows** — blob shadows baked once and blitted only onto floor pixels.
4. **Billboards** — furniture and the farmer are upright sprites, depth-tested per pixel
   against the room and each other, sorted far-to-near, quantised to quarter art-pixel
   steps so a moving camera steps cleanly instead of shimmering.
5. **Lighting** — one integer-clamped pass over every surface: ambient grade, flickering
   lamp, stove fire glow, the moon/dawn window shaft across the wall and the floor,
   rack-focus dim (the `bedCloseUp` rack focus) and vignette. A small 96×256 LUT keeps the
   inner loop cheap on a throttled phone.
6. **Dust** — 24 motes drifting in the shaft.

### Stage and integration

- `createStage({ getState, onReady })` in `room.js` — owns the buffer canvas, integer
  CSS / DPR scaling, the sheet lookup and the clock; maps a director `viewState` into the
  renderer's frame descriptor, including the staging of every interior shot from the
  segment's cues (`enter`, `toolRack`, `doorClose`, `sit`, `lieDown`, `blanketPull`,
  `lampOff`, `dropTools`, `bootsOff`, `lampOn`, `bigYawn`, `flop`, `bedBounce`, `stir`,
  `stretch`, `sitUp`, `blanketSlide`, `doorOpenBright`, `calendarFlip`, …).
- `src/cutscene/view.js` — routes interior shots to the stage through the same canvas;
  world-camera segments stay transparent with the live game frame underneath, interior
  shots get the ink letterbox (`cutscene-interior`); iris / blink dips composite over the
  diorama. A stage that throws falls back to the flat ink cover for that frame.
- `src/cutscene/director.js` — resolves each interior segment's camera keys into a
  concrete keyed camera and look for the stage (`view.interior`), plus the segment's
  relative cue times.
- `src/main.js` — `getScene` supplies the live room / weather / day / theme to the stage.
- `styles/main.css` — `#cutscene-layer.cutscene-interior` ink letterbox.
- `sw.js` — precaches `farmer_sleep.png`, `src/cutscene/room.js`, `src/cutscene/room-art.js`.
- `src/art/sheets.js` — `sheetWarning()` no longer warns about the built-in sleep sheet.

## The look stills (1280×720, 4× integer scale of the 320×180 buffer)

Rendered through the shipped stage with the real `data/cutscenes.json` room, camera keys
and look tracks (`node tools/cutscene-stills.mjs`):

| File | Shot |
|---|---|
| `1-evening-wide.png` | Evening · wide shot from the doorway side, warm lamp, dusk sky in the window |
| `2-lamp-bed.png` | Lamp-lit · bed close-up before the lamp click |
| `3-moonlit-window.png` | Moonlit · window time-lapse, cold blue ambience, moon shaft on the floor |
| `4-dawn-bed.png` | Dawn · gold shaft on the bed, farmer stirring |

`contact-sheet.png` is the 2×2 montage of the four; `stills-report.json` records the
files, labels and zero console errors.

## Filmstrip sheets

`docs/cutscenes/phase22c/sheets/` (and the raw frames in `frames/`, timestamps in
`filmstrip-report.json`):

- `filmstrip-type1.png` — Type 1 Bedtime at home: world approach → **interior** (`wide`, `toBed`, `bedCloseUp`, `window` time-lapse, `dawn`, `toDoor`) → `outside` with the day card.
- `filmstrip-type2.png` — Type 2 Long way home: lead-in, walk, arrival iris, then **interior** (`highWide`, `flop`, `window`, `dawn`, `toDoor`) → `outside`.
- `filmstrip-auto.png` — forced 2:00 AM condensed Type 2: world → fade-walk → **interior** → day card.
- `filmstrip-off.png` — Off mode: fade → door → day card → chrome back with the replayed toast.

## E2E screenshots (`e2e/`)

24 full-screen captures from `tools/cutscene-e2e.mjs` at the four viewports
(`desktop-1280x720`, `phone-portrait-390x844`, `phone-landscape-844x390`,
`tablet-810x1080`) × 6 states (`type1-early`, `type1-interior`, `type1-after-dip`,
`type2-walk`, `auto-condensed`, `auto-after`).

The diorama renders in all of them: landscape fills the frame at 4× / 2×; portrait keeps
the 180 px short side and shows more room above and below (the ink letterbox is the
`--color-outline` token); tablet fills at 3×. The Skip chip stays inside the frame.

## Tests

- `tests/cutscene-room.test.mjs` — **5353 assertions** in the `npm test` chain:
  - sheet cell validity (every pose cell has the 1 px transparent margin, is within
    palette bounds) and PNG-vs-grid byte match against `assets/sprites/farmer_sleep.png`;
  - texture geometry vs the `room` block: window / doorway marker counts on the closed
    and open back wall, side wall depth, floor / ceiling tile size, rug size, bed sprite
    size and variant differences;
  - renderer: frames are lit (not black, not blown out) and detailed, moonlit is darker
    than lamp-lit, dawn is clearly brighter, deterministic for identical inputs, a
    different look changes the frame, rain / snow draw on the glass and differ, opening
    the door changes the back wall, the farmer billboard draws, missing room / camera /
    look fall back to defaults;
  - buffer policy: landscape 320×180, portrait 180×390 at integer 2×, tablet 180×240 —
    and a taller buffer grows every per-pixel array with it, so a portrait / tablet frame
    is fully opaque and has **no uninitialised (0,0,0) pixels** (regression for the
    undersized depth / surface buffers that left a black band below the room in portrait);
    rendering tall → wide → tall stays pixel-identical;
  - the renderer reuses one `ImageData` buffer across frames;
  - source hygiene: no literal hex / rgb / hsl colours and no CSS gradients in `room.js`
    or `room-art.js`.
- Phase 22 totals: projection 58, timeline 606, director 225, room 5353 assertions; all of `npm test`
  (31 suites) passes.

## How to re-run

```bash
node tools/farmer-sleep-sheet.mjs                     # rewrite assets/sprites/farmer_sleep.png
npm test                                              # all suites, incl. cutscene-room
node tools/contrast-audit.mjs                         # 48/48

# Browser tools need Playwright outside package.json (zero runtime deps):
#   PLAYWRIGHT_DIR=/tmp/pw with playwright-core + @sparticuz/chromium,
#   libraries in /tmp/al-libs (LD_LIBRARY_PATH=/tmp/al-libs/lib:/tmp/al-libs)
node tools/cutscene-stills.mjs                        # 4 look stills + contact sheet (~2 s)
node tools/cutscene-filmstrip.mjs                     # --only type1|type2|auto|off [--out dir]
node tools/cutscene-e2e.mjs --screenshots docs/cutscenes/phase22c/e2e
node tools/smoke-test.mjs                             # 4 viewports, 0 failures
node tools/mobile-audit.mjs                           # mobile layout, touch & rotate, 0 failures
```

`cutscene-stills.mjs` defaults to `docs/cutscenes/phase22c` (override with `--out` or
`--viewport WxH`); `cutscene-filmstrip.mjs` also defaults to `phase22c` so re-running it
never touches the frozen 22B artifacts.

## Verification run for this phase

- `npm test` — all 31 suites pass (projection 58, timeline 606, director 225, room 5353).
- `tools/contrast-audit.mjs` — 48/48 pairs pass WCAG AA.
- `tools/smoke-test.mjs` — 0 failures across the 4 viewports.
- `tools/mobile-audit.mjs` — 0 failures (incl. phone-compact-360x640).
- `tools/cutscene-e2e.mjs --screenshots docs/cutscenes/phase22c/e2e` — 0 failures;
  all four viewports; zero console / page / network errors.
- `tools/cutscene-filmstrip.mjs` — 4 sheets, errors: 0.
- `tools/cutscene-stills.mjs` — 4 stills 1280×720, `STILLS: 0 failures`.
- Viewed: all 4 look stills + contact sheet, all 4 filmstrip sheets, and the e2e interior
  captures at desktop, phone portrait, phone landscape and tablet.

## FINISH checklist (v1.9.0)

- Version bumped to **1.9.0** in all three parity-checked files: `package.json`, `src/version.js`, `sw.js` (`CACHE_VERSION`).
- `CHANGELOG.md` — new `[1.9.0] - 2026-12-21` section covering the cutscenes, the diorama, the settings, the 2:00 AM sleep, the flow guarantees, the portrait fix and the tests.
- `data/whatsnew.json` — new `1.9.0` "Sleep cutscenes" entry (the migration/What's-new test now expects `… 1.7.1, 1.9.0`); `1.8.0` was never released.
- `README.md` — Sleep cutscenes highlight, precache count 114, 31 test suites, cutscene browser commands, `src/cutscene/` and `docs/cutscenes/` in the project tree.
- `sw.js` `PRECACHE_URLS` — already lists `data/cutscenes.json`, `src/cutscene/{projection,director,walk,view,room,room-art}.js` and `assets/sprites/farmer_sleep.png` (114 entries total, under the 2 MiB budget).

### Manual QA checklist (real hardware)

- [ ] Play a Type 1 sleep on a desktop at 1280×720: the room fills the frame, the farmer climbs in, the lamp clicks off, the window time-lapse plays, dawn wakes him and the day card appears.
- [ ] Play a Type 2 sleep from the far side of the farm: the walk speeds up / time-lapses the sky, arrives at the door, flops on the bed, then dawns.
- [ ] Phone portrait (390×844): the room fills the tall buffer with no black band below the floor; the Skip chip stays inside the frame.
- [ ] Phone landscape (844×390) and tablet (810×1080): same framing, integer-scaled pixels, no blur.
- [ ] Settings → Sleep cutscenes: Full / Short / Off take effect on the next sleep; the Short offer appears once after the 5th sleep.
- [ ] Skip (tap / Esc / Space / Enter) returns control at the door with the day advanced once; hold Skip fast-forwards; no double `sleep()`.
- [ ] Forced 2:00 AM sleep plays the condensed Type 2 and replays the 2:00 AM toast once after control returns.
- [ ] Rain and snow nights show streaks / flakes inside the window; open doors show daylight at dawn.
- [ ] Reduced motion: static interior frame, cuts instead of dollies, outside end fades.
- [ ] Screen reader: the cutscene dialog is announced once and focus moves to Skip, then back to the game.
- [ ] A 10-minute soak of repeated sleeps shows no memory growth (extend `tools/soak-test.mjs` with 50 sleeps, planned for the 22F pass).

## Known limits / not verified in this environment

- No real audio output in the headless browser (sound cues are only checked by call log
  in the unit tests; cutscene audio synthesis is 22F).
- No 4× CPU-throttle frame-time measurement for the diorama yet (the 60 fps budget gate
  is tracked for the perf pass; the lighting inner loop is LUT-based and allocation-free
  per frame).
- Beat-by-beat staging of some cues (the exact pose at every single frame of a segment)
  is by design a readable approximation from the segment progress, not a frame-accurate
  animatic; the cue anchors in `data/cutscenes.json` are authoritative.
- A real screen reader session was not run (the `aria-live` text is asserted present).
- The sleep sheet palette is token-faithful and therefore a touch more muted than the
  overworld `farmer.png` literal hexes — accepted to honour the no-literal-colours rule.
