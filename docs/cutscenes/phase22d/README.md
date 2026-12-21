# Phase 22D — sleep-cutscene choreography and effects

**Status:** implemented on the 1.9.0 line; awaiting review. Audio and the performance/soak gate remain Phase 22F.

Phase 22D completes the data-driven staging and presentation layer for the existing Type 1 / Type 2 timelines. It does not change sleep timing, the single `game.sleep()` call, or save behavior.

## What changed

- The room stage now reads the director's `interior.timed` descriptor. Held/peek frames retain their source segment and fixed camera endpoint, so the blink dip holds the tucked sleeper and the iris peek uses the next shot's opening frame. Cue-relative poses (including `lampOff`) use the authored segment timing; the first `toBed` frame has finite farmer coordinates.
- Lamp state is carried as `lampLit` and a normalized `lampDim` value. The nightstand has separate lit/unlit pixel art and the light pass respects the dim state. Existing `lampClick` sounds stay anchored to `lampOff` / `lampOn` in `data/cutscenes.json`.
- The calendar page folds through the `calendarFlip` anchor and reveals the new day. A small pixel-art day page is composited at the room calendar during the window shot so the N → N+1 change remains legible in the cinematic framing. Camera iris centres come from each segment's `effect.center`.
- Type 2 walking now draws restrained speed streaks, a data-ranged evening tint, and a final dark dissolve; condensed forced sleep keeps its quick fade-walk treatment.
- Reduced motion cuts the interior camera to its final key and removes dust, lamp/fire flicker and Zzz bobbing while preserving the interior shot.
- Fixed the missing cue-time alias and staging identity that made timing, the dip and the first `toBed` frame incorrect.

## Review captures

- `sheets/filmstrip-type1.png` and `sheets/filmstrip-type2.png` show the complete choreographed shows, including the calendar page before/after the turn.
- `sheets/filmstrip-auto.png` and `sheets/filmstrip-off.png` preserve the condensed and Off paths.
- `1-evening-wide.png`, `2-lamp-bed.png`, `3-moonlit-window.png`, `4-dawn-bed.png`, and `contact-sheet.png` are the authored-look stills.
- `e2e/` contains the four viewport screenshots from the browser run.
- `frames/` contains individual director timestamps, including mid-flip captures for the calendar turn.

## Verification

From the repository root:

```sh
npm test
node tools/contrast-audit.mjs
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/al-libs/lib:/tmp/al-libs node tools/cutscene-stills.mjs --out docs/cutscenes/phase22d
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/al-libs/lib:/tmp/al-libs node tools/cutscene-filmstrip.mjs --out docs/cutscenes/phase22d
PLAYWRIGHT_DIR=/tmp/pw LD_LIBRARY_PATH=/tmp/al-libs/lib:/tmp/al-libs node tools/cutscene-e2e.mjs --screenshots docs/cutscenes/phase22d/e2e
```

Phase 22D adds focused assertions for iris centres, held staging, cue-time poses, lamp state, calendar change, reduced-motion camera cuts and the evening tint range. The full browser run verifies all four viewports with zero console/page errors.
