# Phase 7 — approved atlas and inventory

The user approved the six sample styles before replacement. The final atlas is
`assets/sprites/items.png`, with an explicit 32x32 rectangle mapping in
`assets/sprites/items.json`. It contains 53 original icons: tools, upgrades,
compost upgrade, all fourteen crops and their individual seed packets,
fertilizers, resources, forage and the energy drink. The six approved PNG
samples in `assets/samples/items/` retain their exact original pixels.

## Current evidence

- `full-atlas.png`: complete catalog at 2x integer enlargement, labeled by name/ID.
- `item-samples.png`, `samples.html`: approved six at native 32x32 and 4x (128x128).
  Backgrounds belong to the preview, not the transparent PNG files.
- `inventory-desktop.png`: grouped square inventory with native 32px icons,
  bottom-right quantities, selected/equipped indicators and live details/actions.
- `inventory-mobile.png`: responsive 56px slots, native icons and sticky details.
- `inventory-touch.png`: actual touch-event selection in a mobile Chromium context
  (`hasTouch` / `isMobile`), not just a resized desktop viewport.
- `inventory-fallback.png`: functional inventory after deliberately malformed
  atlas image data; CSS symbols remain visible and seed selection still works.
- `market-items.png`: shop tools/supplies using the shared catalog.
- `world-shared-items.png`: original final-hit tree/FX plus full native item drops
  and shared tool art. Frozen action timing is verification-only for this image.
- `inventory-browser-check.json`: desktop/keyboard/mobile-size behavior and shop,
  compost, journal and strike checks; no warnings/errors/failed requests.
- `inventory-touch-check.json`: touch-event selection passed without errors.
- `inventory-fallback-check.json`: exactly one expected fallback warning, no page
  or console errors, no failed requests (malformed response was HTTP 200).

The browser fixture gives the inventory crops/seeds/resources and puts a tree in
front of the player; these are verification-only saved-state edits, not balance
changes. Normal register/continue, I/E/Escape, arrow/Tab keys and UI buttons were
used. Checks cover seed/fertilizer selection, last-item removal and focus safety,
compost/drink actions, keyboard focus containment, pinned-action safety after hover previews, a named dialog, native icon
sizes, mobile overflow/touch targets, all shop tabs and discovered journal art.
Temporary assertions exposed Game through a test wrapper; no production debug
API or browser dependency was installed in the project.

## Automated verification and reproduction

`tests/items.test.mjs` covers all 53 rects and original/fallback PNG equality,
unique crops/packets/upgrades, exact approved sample retention, stale/malformed
mapping rejection, image/HTTP/JSON/timeout failures, inventory metadata/actions,
safe depleted selection, world IDs, all tool directions/phases touching the same
hand grip, bounded caches and identical image-free drop rendering. The existing
sample suite continues to check transparency, theme-only palette and hard alpha.

Run `node tools/item-atlas.mjs` for the atlas and complete preview, or
`node tools/item-samples.mjs` for the approved six previews. These are optional
manual authoring commands; no runtime build step or dependencies were added.
Atlas source/fallback art shares the exact same authoring. All colors still come
only from `styles/theme.css`. Save format, rewards, collision and strike timing
are unchanged. The only new core event is visual feedback for an existing bonus
seed reward. Tool poses rasterize shared art at whole pixels around the existing
hand location; reduced motion and menu timing remain under their existing gates.

## Limitations and historical checkpoint evidence

Screenshots are inspection frames, not a recording or proof of subjective feel.
Physical touch/high-refresh hardware, audible playback and an actual screen-reader
listening session remain unverified. ARIA naming/selection, focus navigation,
keyboard behavior and emulated touch were exercised programmatically. External
Google Fonts CSS was stubbed only during sandbox game verification; fallback fonts
were exercised. The standalone sample page has no external font request.

`browser-check.json`, `browser-samples.png` and `browser-mobile.png` are retained
from the earlier **sample-only approval checkpoint**. Their “game icons unchanged”
claim describes that earlier checkpoint, not the current completed implementation.
The newer `inventory-*` reports describe the final atlas/UI work.
