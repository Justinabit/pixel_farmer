# Phase 20 — item-art palette and style guide

## Aim

Hand-authored, original 32×32 pixel icons that remain recognizable in the inventory at native size and feel like part of Pixel Farmer’s warm, handmade world. Existing item IDs, save data, gameplay and the approved Phase 7 samples stay unchanged.

## Palette and light

Use **only** the color tokens in `styles/theme.css`, resolved through the existing material ramps in `src/art/palette.js`. Keep outlines in `--color-outline` / the darkest material shade. Prefer five-step wood, stone, water, soil, foliage and roof ramps; do not add new literal colors or use gradients. Light comes from the **upper left**: lit planes face up/left, shadows fall down/right, with highlights used sparingly.

## Pixel construction

- Each source icon is exactly **32×32**, RGBA, with a transparent background and at least a one-pixel clear edge. Keep the important silhouette centered and inside the frame.
- Use whole-pixel raster shapes, hard edges and alpha values of only 0 or 255. No antialiasing, fractional coordinates, blur or semitransparent paint.
- Favor one readable silhouette, a dark contour, a small number of material planes and one or two identifying details. Avoid texture that disappears at 1×.
- Preview at native **32×32** and integer **4× (128×128)** with nearest-neighbour scaling. Judge identity at 1×; enlargement is for inspecting pixel craft.

## Recognition and consistency

Give each fish species its own body, tail, fin or marking cues; color alone is not enough. Rods need a clear shaft, grip and line/tip cue; bait needs a readable worm, cricket or lure silhouette. Tool tiers should preserve the base tool’s identity while making the upgraded head/material visibly distinct. Sprinkler tiers should read as the same family with progressively richer head/base silhouettes. Resources and animal goods should be recognizable without relying on labels.

Use the same logical item ID and art source wherever an item appears—in the world, inventory, hotbar and lists—so the picture never changes meaning between contexts. The approved eight-icon sample pixels are authored in `src/art/phase20-items.js` and are shared by the runtime atlas and previews under `assets/samples/phase20/` and `docs/screenshots/phase20/`. The atlas generator bakes all 80 catalog IDs into `assets/sprites/items.png` and `items.json`.

## Quality gate

Run `npm test` for exact dimensions, transparent margins, theme-token colors, hard alpha, clipping, off-center mass, empty sprites, duplicate pixels, and atlas-to-source equality. `node tools/item-atlas.mjs` regenerates the atlas plus a full native/4× review with bounding-box and pixel-centroid overlays. Passing pixel checks does not replace visual review.
