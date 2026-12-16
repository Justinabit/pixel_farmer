# Phase 4 browser evidence

- `browser-fall.png`: original tree raster tipping to the right, with wood drop silhouettes near its base.
- `browser-landing.png`: landed tree, leaf/dust burst and resting drops.
- `browser-check.json`: Chromium smoke-test results: real E-key strike emitted chips and reduced tree HP from 10 to 9; no page errors, console errors or failed requests.

Captures use the real browser Canvas renderer, palette and original scenery. A deterministic, presentation-only fixture (seeded cosmetic random, elapsed times 0.42s and 0.80s) overlays the running farm for reproducible screenshots. These are frozen evidence frames, not recordings or proof of subjective animation feel. No production debug hooks or dependencies were added. The browser's ImageData raster path and the headless per-pixel fallback are both exercised.

External Google Fonts CSS was stubbed to empty for sandbox verification only; the application's fallback font was used. Physical high-refresh displays, touch hardware and audible speaker playback remain unverified. The automated world-FX suite covers elapsed-time equivalence at 60/120/144Hz, panel-style pause, reduced motion, caps, collision/reward/save invariance, homing, one bounce/contact sound and actual-distance dirt/path footsteps.

World drops are provisional original 16px silhouettes, with a generic fallback for crops/unknown items. They do not replace inventory icons. The full 32px item atlas and its six-sample approval gate remain Phase 7 work.
