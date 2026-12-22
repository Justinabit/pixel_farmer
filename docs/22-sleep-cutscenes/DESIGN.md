# Phase 22 · Sleep cutscenes — design (22A)

Status: **Phases 22A–22D and 22F implemented and validated.** The live code is wired through `src/cutscene/`, `src/main.js`, and `data/cutscenes.json`; the audio regression suite, four-viewport E2E, desktop/4× phone performance gate and 50-sleep soak pass. Review captures are under `docs/cutscenes/phase22d/`, and current Phase 22F measurements are under `docs/cutscenes/phase22f/`. The 22A prototype and its original performance report remain historical references.

## 1. What we are building

Two short, polished, 3D-looking sleep cutscenes that replace the current instant `sleep()`
fade. Both are **Canvas 2D only**: a custom perspective camera writes a low-res buffer
(320x180 landscape), which is blitted to the cutscene canvas with `imageSmoothingEnabled =
false` at an integer scale, exactly like the existing renderer blits the world.

- **Type 1 "Bedtime at home"** (12.8 s full / 7.3 s short, control back at 12.4 s) — starts
  at the bed station Sleep button; the farmer is already beside the bed.
- **Type 2 "Long way home"** (10.2–14.5 s normally, 20.5 s max with the sky time-lapse;
  short 5.5 s fixed part) — starts from the Menu Sleep / key `N` panel anywhere on the farm.

## 2. Look: "HD-2D diorama"

The interior is a real 3D box seen through a perspective camera, rendered to pixels.

| Layer | Technique | Why |
|---|---|---|
| Room shell (floor, ceiling, 3 walls) | raycast per pixel against the 5 interior planes; textures are authored in art pixels (16 px = 1 tile) and sampled nearest-neighbour | exact perspective, zero seams, cheap, no polygon clipping |
| Window + doorway | the wall texture leaves those rectangles unset; a second pass fills them from a 48x48 sky strip (moon arc, stars, clouds, rain/snow) | time-lapse lives inside the window; the open door shows real daylight |
| Furniture + farmer | upright billboards (placeholder sprites now; authored sheets in 22C), quarter-step scale quantisation, per-pixel depth test, collision-safe "paper cutout" | reads as a pop-up diorama, never distorts a sprite |
| Lighting | one pass over the buffer: ambient grade, flickering warm lamp point light, stove fire light, soft window halo on the wall, a skewed light shaft on the floor/furniture, rack-focus dim (foreground/background), vignette, additive dust motes in the shaft | mood changes between evening / moonlit / dawn without new art |
| Camera | keyed pos/target/fov tracks with easing, then **pixel snapping**: the camera shifts along its own right/up axes so a chosen world anchor lands on a whole buffer pixel | smooth dolly, crisp pixels, no sub-pixel shimmer |

Palette: every colour comes from `styles/theme.css` tokens through `src/art/palette.js`
ramps / `readTheme()` / `hexToRgb()`. No literal hex, no gradients, no alpha ramps in
authored art: lighting is applied as an integer multiply with hard-clamped channels, and
shadows use the existing dithered/hard-alpha look.

### Buffer policy

| Viewport | Buffer | Scale | Note |
|---|---|---|---|
| landscape (desktop, 844x390) | 320x180 | integer, e.g. 4x at 1280x720 | letterboxed with the outline colour |
| portrait (390x844) | 180x390 | 2x = 360x780 | same 180 px short side, so the horizontal framing and focal length are identical; simply reveals more ceiling and floor. FOV is defined on the short axis |
| 810x1080 (tablet portrait) | 180x240 | 4x = 720x960 | same rule, capped at 400 px tall |

Canvas text (captions, day card, "Zzz") is drawn after the blit in CSS pixels with the
`--text-scale` and `dpr` transform, like the renderer's labels.

## 3. Timeline data (`data/cutscenes.json`)

Everything time-related lives in the JSON; code never hard-codes a duration.

- A show is an ordered list of **segments**. Each segment has `dur` (Full) and optional
  `shortDur` (Short setting).
- `cues`, `sounds`, `dayCard` and `effect` ranges are anchored to a **relative position
  (0..1) inside a segment**, not absolute seconds, so changing a duration moves everything
  after it.
- `camera`: `"world"` (normal overworld camera), `"hold"`, `"interior-in"`, or
  `{ fov, snap:[x,y,z], keys:[{t,pos,target,ease}] }`.
- `look`: keyed lighting (`amb`, `lamp`, `shaft`, `shaftColor`, `sky`, `fire`, `flood`,
  `focusFrom`, `focusTo`, `dim`, `vignette`); the sky/weather comes from the NEW day.
- `state` per segment names the director state (`walkingHome`, `entering`, `interior`,
  `applying`, `waking`, `exiting`, `finished`).
- `apply: 0.5` marks the single frame in the `dip` segment where `game.sleep()` runs.
- Type 2's walk is the only dynamic part: `walk` holds the speed rule numbers
  (`maxWalkSeconds: 5`, `maxSpeedMult: 2.2`, `timelapseAfterSeconds: 11`,
  `timelapseWalkSeconds: 2.5`, `teleportTiles: 4`, `minSeconds: 0.8`).
- `wake` holds `doorApproach` / `wakePosition` `[13.5, 12.5]` (the tile in front of the
  house door), `autoSleep` (condensed Type 2, `interiorScale: 0.6`), `triggers` (bed
  station → Type 1; Menu Sleep within 2.2 tiles of the bed → Type 1, else Type 2).

Totals (checked by the 22A data test):

| Show | Full | Short | Control back |
|---|---|---|---|
| Type 1 | 12.8 s | 7.3 s | 12.4 s (start of `outside` + 0.67) |
| Type 2 | 0.6 + walk + 8.85 s | 0.4 + walk + 5.3 s | 0.6 + walk + 85% of the last segment |
| Type 2, typical village start | 14.45 s (walk capped at 5.0 s, sleep applied at 9.0 s) | — | 14.24 s |
| Type 2, farthest corner | 20.45 s (walk gate at 11 s, then the sky time-lapse dissolves the last part) | — | — |
| Auto 2:00 AM (condensed) | walk replaced by 1.4 s fade-walk, interior x0.6 | — | — |

Clocks are advanced by the director's own `dt` accumulator (never wall-clock, never frame
counts), so the existing `Time.advanceClock` pause and the hidden-tab `stopLoop()` already
freeze the cutscene.

## 4. Director (22B)

A small state machine module, `src/cutscene/director.js`, owns the screen while a show runs.
States: `idle · walkingHome · entering · interior · applying · waking · exiting · finished ·
skipped`. `finished` and `skipped` both run the same teardown; `skipped` jumps the clock to
the moment right after `apply`+autosave, so the end state is always identical.

Contract with the game (nothing in `game.js` changes semantics):

1. **Lock**: `input.setEnabled(false)` (plus a hard guard), director sets a `paused` flag
   that `main.js` checks instead of calling `game.tick(dt)`; clock and world time are frozen.
   Tool swing, fishing and dialogue are cancelled through their existing cancel paths.
2. **Trigger**: `bed station Sleep` → Type 1. `Menu Sleep` / key `N` → Type 1 if the
   farmer is within `nearBedDistance` of the bed, else Type 2. `tick()` end-of-day
   (`game.sleep(true)`) → condensed Type 2.
3. **Apply**: at the `dip` segment (`apply: 0.5`) the director sets
   `game.player.x/y`, `facing = 'down'` and calls the **existing synchronous**
   `game.sleep(auto)` **exactly once**. `sleep()` keeps its current return value and
   effects. `day` banner/toasts and `fx` bursts raised during `sleep()` are captured and
   replayed after control returns (the day card shows the summary meanwhile), so the player
   sees them once, not twice. Autosave runs immediately after the call.
4. **Skip**: Skip button (48 px target, inside the cutscene layer), and `Esc` / `Space` /
   `Enter` handled in `input.js` *before* the `!enabled` early return. Holding Skip for
   0.45 s (or pressing it while `Short cutscenes = Off`) zeroes the remaining time to the
   end of `dip`. `3x` fast-forward is available on the skip control while it is held.
5. **Short cutscenes** setting: `Full / Short / Off` in settings (new `save.js` field +
   `isValid*` + default; `tests/sprites.test.mjs` literal updated), offered once after the
   5th sleep via a `settingsKey`-style toast/card. `Off` never locks the screen: a 0.4 s
   fade, `sleep()` once, wake in front of the door, day banner.
6. **Safety**: a `timeout` guard per segment (duration + 1 s) forces the next transition; a
   thrown error in render skips to the post-apply end state; the overlay is `aria-live`
   with one announcement ("Bedtime at home. The farmer sleeps until morning. Day N.").
   The director is deterministic under a fake clock for tests and only touches
   `render(ctx, t)` — no per-frame allocations in steady state.

## 5. Rendering tech (22C)

- `src/cutscene/projection.js` — camera, projection, pixel snapping, key tracks, easings,
  `cutsceneBuffer/cutsceneScale` (shipped, tested).
- `src/cutscene/room.js` — the raycast box renderer of the prototype with authored textures
  (floor planks, rug, back/side walls, window, door closed/open, tool rack, calendar,
  clock, hat hook, picture), per-pixel world-position buffers, billboard pass, shadow pass,
  lighting pass with integer-clamped output, dust motes, stars/snow/rain on the glass.
- `assets/sprites/farmer_sleep.png` — authored sheet: sleep poses (sit, lie + blanket,
  yawn, stretch, sit-up, bedhead, flop, bounce) at 16x32 frames like `farmer.png`, plus the
  hat-on-hook, dropped-boots, door-open frames. `sheetWarning` in `src/art/sheets.js` gets
  a case for it; `PRECACHE_URLS` and `vercel.json` (unchanged header rules) updated.
- Four still frames rendered for approval: day (evening interior), lamp-lit, moonlit,
  dawn. The prototype already produces these looks from `LOOKS`.
- **Fallback**: if the sheet fails to load, the diorama still renders with the fallback
  farmer shapes from `characters.js`, and the lighting pass never depends on the image.

Budget: the prototype's all-procedural room is ~0 extra asset bytes; 22C adds one sheet
plus optional short SFX/music, well under the 150 KB cap.

### 5.1 Choreography and effects (22D)

- `src/cutscene/director.js` passes the segment's authored iris centre, timed cues and
  staging identity into the view descriptor. The room stage uses `interior.timed` for
  cue-relative poses and keeps held/peek framing pinned to the source shot's endpoint.
- `src/cutscene/room-art.js` draws lit/unlit lamp art and a folding calendar page. The
  calendar turns at the timeline's `calendarFlip` anchor and changes from Day N to N+1;
  a small pixel-art page overlay keeps the two dates legible in the window composition.
- `src/cutscene/view.js` draws walk speed streaks, the data-ranged evening tint and the
  final dissolve. Reduced motion snaps the interior camera instead of dollying and
  disables dust, lamp/fire flicker and Zzz bobbing without removing the room shot.
- The `interior.timed` alias and `segmentId`/`tFixed` staging bugs found during review
  are covered by `tests/cutscene-room.test.mjs` and `tests/cutscene-director.test.mjs`.

Phase 22D review captures live in `docs/cutscenes/phase22d/`; audio and the 22F browser frame-pacing / 50-sleep soak gates are complete. Current verification results are in `docs/cutscenes/phase22f/`.

## 6. Audio (22F)

Implemented in `src/audio.js`, with no recordings or external assets: authored Web Audio
synths create the door creak/close, lamp click, blanket/rustle, bed creak/spring, footsteps,
rooster and bird chirps. Night ambience adds soft cricket chirps and optional filtered
rain/snow hiss from the weather at the cue. Type 1 and Type 2 have distinct music-box
motifs. The master gain ramps to 30% while the cutscene plays, and the overworld arpeggio
stops; on exit, the selected volume and ambient arpeggio are restored. Ambient loops stop
when Ambient is disabled, sound is muted, or the page backgrounds. A failed/blocked
AudioContext never blocks the cutscene. `tests/audio.test.mjs` covers cue synthesis, motif
selection, weather ambience, volume ramping, mute, and background suspend/resume.

## 7. Accessibility & performance

- **Reduced motion**: the existing CSS kill rule cannot stop JS animation, so the director
  switches to a flat 2D presentation: static interior frame (no dolly, no shaft shimmer,
  no dust, no flashes), cuts instead of dollies, and the outside end fades instead of
  wiping. Cues, timing, skip and the day card are unchanged.
- **Screen reader**: the cutscene layer has `role="dialog"` `aria-modal="true"`,
  `aria-label`, focus moved to Skip, and a single polite announcement; focus returns to the
  game canvas afterwards.
- **Performance** (prototype, see `docs/cutscenes/phase22a/report.json`):

| Profile | Buffer | Render only p50 | Full pipeline (render + putImageData + blit) p50 / p95 | rAF pacing |
|---|---|---|---|---|
| Desktop 1280x720 | 320x180 | 2.4 ms | 2.5 / 3.1 ms | 61 fps, p95 gap 16.7 ms |
| Phone 390x844, **4x CPU throttle** | 180x390 (2x blit) | — | 19.6 / 24.5 ms (worst shot 25.3 / 34.5 ms) | 46 fps avg, p95 gap 33.4 ms |

  The live renderer now reuses its packed `ImageData` and light LUT. Low render quality uses a
  compact ~40 px short-side portrait buffer and ambient-only shading; while the opaque room
  covers the world, the host also skips its redundant overworld redraw. `tools/cutscene-perf.mjs` measures
  the actual page rAF intervals plus render/upload/present cost at desktop and 4x phone CPU.
  The latest sandbox run passes the harness gate on desktop and 4x-throttled phone (average
  at least 58 fps, p95 frame interval at most 20 ms); details live in
  `docs/cutscenes/phase22f/performance.json`. `tools/cutscene-soak.mjs` passed 50 short-mode
  sleeps with no leaks, errors or duplicate day applications.
- **Lazy preload / SW**: the cutscene module + sheet are precached (small) and only
  evaluated on the first cutscene start; `tools/cutscene-soak.mjs` exercises 50 sleep cycles.

## 8. Conflicts and decisions to confirm

1. **Auto 2:00 AM sleep → condensed Type 2?** (open question from the brief; assumed yes,
   `autoSleep.condensed` in the JSON.)
2. `data/cutscenes.json` will be added to `FILES` in `src/config.js` in 22B (with a default
   so tests that build their own data bundles keep working). `PREcache_URLS` must list it.
3. **Existing sleep artefacts**: `Game.sleep()` today raises `toast`s, the `day` banner and
   `sound 'save'` synchronously. The director will let them fire and hold them in a queue
   for replay after the cutscene (the alternative — suppressing them inside `sleep()` —
   would change its observable behavior, which the brief forbids).
4. **Wake position**: `[13.5, 12.5]` in front of the door, facing down. The current
   `sleep()` already resets there; the director will set it explicitly before calling
   `sleep()` so Type 1 and Type 2 end identically regardless of where the farmer was.
5. New setting key (`cutsceneMode`: `full|short|off`) plus a one-time "offered" flag:
   `tests/sprites.test.mjs` `normalizeSettings` literal and `tools/contrast-audit.mjs`
   `UI_PAIRS` will be updated in the same phase as the UI.
6. Version bump 1.9.0 at FINISH (1.7.1 → 1.8.0 was never released). **Done — v1.9.0 (2026-12-21).**

## 9. Prototype verdict & recommendation

- The Canvas 2D raycast + billboard + lighting pipeline reproduces the HD-2D look in the
  game's own palette and holds 60 fps at 1280x720 with ~2.5 ms per frame (p95 3.1 ms).
- The portrait buffer policy (180 px short side) keeps one framing for every screen.
- An optional WebGL path is **not** proposed: there is no visual gain at 320x180 and it
  would add a second renderer to keep in sync with the SW/palette/style rules.
- Recommend proceeding with 22B (director + safety, no visuals) and 22C (art + room) on
  Canvas 2D, with the 22F perf gate above.
