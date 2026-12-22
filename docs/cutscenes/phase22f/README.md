# Phase 22F — procedural audio and final runtime gates

## Audio implementation

`src/audio.js` now synthesizes the cutscene score and effects with Web Audio. It uses no recordings or network assets. Authored cue families cover the panel/door, lamp, paper and fabric, bed springs, footsteps, dawn birds and rooster. Type 1 and Type 2 have distinct music-box motifs; the night ambience adds cricket chirps and optional filtered rain/snow noise from the weather at the cue.

The master gain ramps to 30% for the cutscene. The overworld arpeggio stops during the show and is restored afterward. Ambient/mute settings and background suspend/resume stop and restore the appropriate loops. If audio is unavailable or browser-blocked, the visuals and sleep flow continue normally. `tests/audio.test.mjs` covers cue generation, motif selection, weather ambience, gain ramping, mute, and suspension.

## Repeatable browser gates

```sh
PLAYWRIGHT_DIR=/tmp/pf-pw LD_LIBRARY_PATH=/tmp/al2023/lib node tools/cutscene-perf.mjs
PLAYWRIGHT_DIR=/tmp/pf-pw LD_LIBRARY_PATH=/tmp/al2023/lib node tools/cutscene-soak.mjs
```

The performance runner warms the lazy room, then samples real `requestAnimationFrame` intervals at 1280×720 / Normal and 390×844 / 4× CPU throttle / Low quality. It also reports room render, image upload, and presentation costs in `performance.json`. The 50-sleep soak uses Short mode and a real UI-triggered show/Skip per cycle, checking day-count, heap, DOM, listeners, crashes and browser errors.

## Current measurement

The latest run is recorded in `performance.json`. Desktop (59.6 fps) and the 4×-throttled phone (58.2 fps) both pass the harness gate (average ≥58 fps; p95 frame interval ≤20 ms). Low-quality phone performance required skipping redundant world redraws under an opaque cutscene, a compact integer-scaled room buffer, and ambient-only shading; Normal quality keeps the authored 180 px short-side buffer and full lighting. The 50-sleep soak passed: 50 sleep calls and day transitions, +0.38 MB collected-heap delta, +4 live DOM nodes, unchanged listeners, zero browser errors, no crash.
