# Phase 7 — sample approval checkpoint (not the completed phase)

**Awaiting user approval. No game icons or inventory controls have been replaced.**

`item-samples.png` shows the six requested original icons: axe, watering can,
turnip seed packet, turnip, wood and stone. Each is shown at native 32x32 and a
whole-number 4x enlargement (128x128). The six individual PNGs in
`assets/samples/items/` have transparent backgrounds; the cream background belongs
only to the inspection layout. `manifest.json` is explicitly a pending sample
manifest, not the final atlas mapping.

Open `samples.html` through the running server for exact CSS-pixel 1x/4x views,
readable labels, image alternatives and a responsive layout. All art is original
pixel authoring in `tools/item-sample-art.mjs`, using the existing theme palette,
dark outlines and top-left light. The turnip packet carries a matching miniature
crop illustration, folded paper and crimped edges. Metal, wood, water/paint,
foliage and stone use the existing material ramps. No third-party images, runtime
dependencies or application imports were added. Run `node tools/item-samples.mjs`
to reproduce the samples and previews manually; this is not a build requirement.

## Verification

- `tests/item-samples.test.mjs`: 8,934 assertions for dimensions, transparency,
  hard alpha, palette membership, exact reproducibility, unique silhouettes,
  safety margins, preview sizes/labels and separation from the game UI.
- `browser-check.json`: real game registration/continue and E-key strike still
  work; the existing CSS axe icon remains installed; all twelve preview images
  load at the expected native/4x dimensions with pixelated rendering on 1000px
  desktop and 375px mobile-sized viewports. No horizontal overflow on mobile.
- `browser-samples.png` and `browser-mobile.png`: real browser preview captures.
- No page errors, console errors or failed requests occurred. External Google
  Fonts CSS was stubbed to empty for the game smoke test only; the standalone
  sample preview does not load external fonts. Physical touch/high-refresh
  hardware and subjective recognizability still need human review.

## Approval boundary

The final `assets/sprites/items.png` atlas and its complete JSON mapping,
additional item/crop/tool/upgrade/seed/fertilizer/forage/drink icons, grouped
inventory slot UI, focus/tap/keyboard/screen-reader behavior, CSS fallbacks and
reuse in world tools/drops are **not implemented at this checkpoint**. They follow
only after sample approval. This sample-only checkpoint is committed for PR
review; Phase 7 is not complete and sample approval is still pending.
