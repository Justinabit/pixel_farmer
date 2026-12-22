# Phase 22A · Throwaway cutscene prototype

Not shipped: `prototype/cutscene-22a/` is excluded in `.vercelignore` and is not in
`sw.js` `PRECACHE_URLS`. It exists to prove the "HD-2D diorama" look, the buffer policy and
the frame-time budget before any game code is touched.

## Rerun

```sh
# 1. Serve the repo (the prototype imports src/theme.js and src/cutscene/projection.js)
node server.js                       # http://127.0.0.1:3000/prototype/cutscene-22a/proto.html
# 2. Headless capture: frames, viewport checks, frame-time numbers, console errors
PLAYWRIGHT_DIR=/tmp/pw node prototype/cutscene-22a/proto-capture.mjs
# 3. Contact sheet
cd docs/cutscenes/phase22a
montage frame-1-wide.png frame-2-bed.png frame-3-window.png frame-4-window-dawn.png \
        frame-5-wide-dawn.png frame-6-wide-rain.png \
        -tile 2x3 -geometry 640x360+4+4 -background '#241b14' /tmp/cs.png
convert /tmp/cs.png -colors 256 -strip PNG8:contact-sheet.png   # ~560 KB
```

The page has buttons for the three shots (wide, bed close-up, window), three looks
(evening, night, dawn), and `?shot=wide&look=night` URL params. `window.__proto`
exposes `set`, `bench`, `benchFull`, `pace` and `frameDataURL`.

## Files

- `prototype/cutscene-22a/proto.js` — placeholder procedural art + raycast box renderer,
  billboards, shadows, lighting, dust, sky strip, page glue.
- `prototype/cutscene-22a/proto.html` — full-screen page.
- `prototype/cutscene-22a/proto-capture.mjs` — Playwright capture / benchmark script.
- `docs/cutscenes/phase22a/report.json` — latest numbers and checks.
- `docs/cutscenes/phase22a/frame-*.png` — test frames at 1280x720 (4x integer scale).
- `docs/cutscenes/phase22a/contact-sheet.png` — the six frames on one sheet.
- `docs/cutscenes/phase22a/{phone-390x844,landscape-844x390,tablet-810x1080}.png` — layout
  checks (phone uses the 180x390 portrait buffer at 2x).
