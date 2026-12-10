# Phase 2 — farmer walk and idle

## Changes

- Four distinct poses per direction in the original 16x32, 4x4 farmer walk sheet, preserving the existing straw-hat / mustard-shirt / green-overall identity and palette.
- Separate legs, torso, arms and head during authoring: one-pixel torso bounce, sleeves counter-swinging against the legs, and a delayed shirt hem. Each planted stance retreats six art pixels along the heading per frame, cancelling six pixels of world travel at full speed. Only the returning foot lifts.
- Default cadence is approximately 13.87 frames/s at the unchanged 5.2 tiles/s. It follows speed * tile size / six pixels, not display refresh rate.
- Matching optional idle sheet: normal, one-pixel inhale, blink, inhale+blink. Idle boots stay fixed. Breathing repeats over 4.8 seconds; blinks last 130ms in a 5.7-second cycle.
- Held tools follow the hand's walk/breath offsets. No tool-action timing or gameplay changes in this phase.
- Reduced motion disables walk, breathing, blink and hand offsets. Missing idle art falls back to the walk sheet; missing walk art retains the procedural character.
- Standing source art is preserved at assets/sources/farmer-standing.png. `node tools/farmer-walk.mjs` regenerates both sheets; repeated generation was verified byte-identical.
- No save schema, movement speed, controls, balance, dependency or build changes. Animation state remains outside save data.

## Automated checks

`npm test` passes: loop 145 assertions, progression 57, time suite, visual contract 493, sprite/zoom suite 998.

Coverage includes all four distinct poses in every direction, 60/120/144Hz rendering with fixed 60Hz movement, stance geometry, grounded idle pixels, actual closed-eye pixels, breathing, renderer idle-frame selection, reduced motion, missing images and unchanged save state.

## Browser checks

Playwright with temporary Chromium tooling installed outside the repository. Its bundled NSS/NSPR libraries allowed Chromium to launch via LD_LIBRARY_PATH; no project dependencies were added.

- Created a disposable local account and loaded a test save through the real UI. An object-free grass patch around the player was prepared in this browser-only save to observe walking without terrain obstruction. Production world generation was not modified.
- Played using D, S, A and W. Instrumented actual Canvas drawImage calls confirmed columns 0,1,2,3 on the correct direction row in each case and smoothing disabled throughout.
- Observed idle breathing and blink columns, enabled reduced motion through Settings, and confirmed only column 0 while moving.
- No JavaScript page errors. An unmodified browser run reported one network error for Google Fonts, which this sandbox cannot reach. The final run supplied empty Google Fonts CSS through a browser-only route to exercise the existing local font fallback: no console errors or failed requests on that run. No production font changes were made.
- Detailed final browser observations: browser-check.json.

## Images and limitations

- walk-frames-4x.png: **headless authored-art frame sheet**, nearest-neighbour 4x; not a browser screenshot.
- browser-walk-right/down/left/up.png: real browser screenshots captured immediately after releasing the corresponding movement key (so a screenshot may already show the standing pose).
- browser-idle.png and browser-reduced-motion.png: real browser screenshots.
- Physical 120/144Hz monitors, mobile touch input and subjective audio were not verified. High-refresh coverage is simulated, not a physical-display claim. This phase adds no audio.
