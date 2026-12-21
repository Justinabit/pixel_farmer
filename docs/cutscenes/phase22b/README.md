# Phase 22B — sleep cutscene flow, state machine and safety

**Status:** implemented, tested, approved. Continued in 22C (room/camera/lighting tech + original art), released as v1.9.0.

## What is in this phase

- `src/cutscene/director.js` — the flow state machine (`idle / walkingHome / entering / interior / applying / waking / exiting / finished / skipped`), trigger rules, single synchronous `game.sleep()` at the blink dip, autosave right after, event buffering + replay, Skip / hold-3x, Short / Off, the forced-2:00 AM condensed Type 2, and a fail-safe watchdog.
- `src/cutscene/walk.js` — A* over walkable tiles (terrain `G/D/P/S`, avoids villagers, animals, helper and solid objects), path polyline helpers, the speed rule (>5 s at 1× → speed up to 2.2× with speed lines; still >11 s → 2.5 s walking + sky time-lapse dissolve and reappear 4 tiles from the door; no path → fade and place at the door).
- `src/cutscene/view.js` — the overlay layer (`#cutscene-layer`, `#cutscene-canvas`, DOM day card, `#cutscene-skip`). 22B draws the flat 2D presentation (ink cover, iris, Zzz, caption, day card). The 3D diorama from 22C–22E replaces the cover drawing; the view state contract is already final.
- `data/cutscenes.json` — every timing, shot, camera key, cue and sound; `settings.off`, `shortDur`, `controlAt`, `dayCard` and the speed-rule constants.
- `src/save.js` / `src/state.js` / `src/config.js` — `cutsceneMode: 'full' | 'short' | 'off'` (default `full`), `flags.cutsceneOffer`, and `FILES.cutscenes` loaded into `data.cutscenes`.
- `src/ui.js` — Sleep panel passes `from-bed`, "Sleep cutscenes" row in Settings, the one-time "Short cutscenes?" offer panel after the 5th sleep, and `isAtBedStation`.
- `src/main.js` — builds the director + view, routes the bed-station Sleep button, Menu/N Sleep and the forced 2:00 AM tick (`game.onAutoSleep`) through `director.requestSleep`, pauses `game.tick` while a cutscene runs, buffers `sleep()` events during the apply, replays them after control returns, ducks audio, cancels tool/fishing/dialogue, hides the game chrome (`body.cutscene`), announces for screen readers.
- `src/input.js` — Esc / Space / Enter (and F) skip handling happens **before** the `!enabled` guard; key-up releases the hold.
- `src/audio.js` — `duck(on)` (master × 0.3) and `playCutscene(name)` (placeholder mapping onto the existing synth until 22F).
- `styles/main.css`, `index.html` — overlay markup and styles (48 px Skip button, `--hold` progress, reduced-motion), chrome hidden while `body.cutscene`.
- `tools/cutscene-e2e.mjs` — browser-level test of the whole flow at 1280×720, 390×844, 844×390, 810×1080.
- `tools/cutscene-filmstrip.mjs` — rerunnable contact sheets at fixed timestamps (`--only type1|type2|auto|off`).
- `tests/cutscene-director.test.mjs` — 225 deterministic fake-clock assertions.

## Timings (current data)

| Show | Full | Short | Notes |
|---|---|---|---|
| Type 1 Bedtime at home | 12.95 s (control 12.40 s) | 7.30 s | `game.sleep()` at ~7.06 s (blink dip 6.80–7.10 s) |
| Type 2 Long way home (near) | 10.04 s | ~6.4 s | Type 2 fixed tail 8.85 s (short 5.30 s) |
| Type 2 typical (village) | 14.24 s (control 14.24 s) | ~9.6 s | walk 5.00 s = 50 tiles at the 2.2× cap |
| Type 2 worst (time-lapse) | 20.45 s max | — | 11 s walk + 2.5 s dissolve, reappear 4 tiles from the door |
| Forced 2:00 AM | ~6.56 s | — | condensed: 1.4 s fade-walk, interior at 0.6× |
| Off | ~1.57 s (control ~1.45 s) | — | fade, `sleep()`, door, day card |

## How to re-run

```bash
npm test
node tools/contrast-audit.mjs                       # 48/48
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/nss3 node tools/smoke-test.mjs
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/nss3 node tools/cutscene-e2e.mjs --screenshots docs/cutscenes/phase22b
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/nss3 node tools/cutscene-filmstrip.mjs
```

`?e2e=1` in the URL mounts `window.__pf` (references to the live game/director only) for the two tools above; without the flag nothing is exposed.

## Artifacts in this folder

- `sheets/filmstrip-type1.png`, `sheets/filmstrip-type2.png`, `sheets/filmstrip-auto.png`, `sheets/filmstrip-off.png` — contact sheets, 12 (or 8) frames at fixed timestamps, labelled with time · segment · applied/before-apply.
- `frames/` — the raw 1280×720 frames the sheets were built from.
- `<viewport>-type1-*.png`, `<viewport>-type2-walk.png`, `<viewport>-auto-*.png` — full-screen captures from the E2E run at all four viewports.
- `filmstrip-report.json` — the exact timestamps and per-frame state.

## What each frame should show (22B)

Type 1: `panelClose`, `stepUp` — live world at the farmhouse door with the HUD hidden; `irisIn` — iris closing to ink; `wide` … `bedCloseUp` — ink cover (diorama lands in 22C–22E); `dip` — dark; `window` — ink + Zzz; `dawn`, `toDoor` — ink with the wipe; `outside` — live world, farmer in front of the door facing down, day card, Skip hidden.

Type 2: `leadIn` — the world at the start point with the caption "Time to head home"; `walk` — the farmer walking home along the A* path, camera following; `arrive` — iris closing over the door; interior segments — ink cover; `outside` — live world at the door with the day card.

Auto: world → `condensedWalk` fade → interior (ink) → `outside` at the door with the day card.

Off: fade through dark → door with the day card → the chrome and the replayed toast come back.

## What changed since the 22A design (approved)

- Type 1 totals moved from 12.0 s to 12.95 s to fit the approved 0.9–1.5 s shots and the 0.87 s day card; control returns at 12.40 s (target ~12.4 s).
- Type 2 timing was restructured into a fixed tail (8.85 s) + variable walk (0.8–5.0 s typical), so typical shows are 9.45–14.45 s and the time-lapse path tops out at 20.45 s.
- The view is transparent during world-camera segments (live game frame underneath) and opaque only for interior shots.
- While a cutscene plays, the HUD, hotbar, touch controls, minimap, toasts and day banner are hidden (`body.cutscene`).

## Not verified in this environment

- No real audio output in the headless browser (sound cues only checked by call log in the unit tests).
- No 4× CPU throttle frame-time measurement for 22B (the flat cover is trivial; the 60 fps budget is a 22C–22F gate).
- A real screen reader session (the `aria-live` text is asserted present, not spoken).
- Tab-hidden pause is wired (`frames` stop, so the director simply does not advance) but was not exercised with a real hidden tab in this run.
