# Phase 5 browser evidence

- `browser-wandering.png`: live village at 2x zoom, original procedural villagers; Mara is on her first rightward step.
- `browser-dialogue.png`: real E-key interaction with Mara at her current position, facing the player.
- `browser-check.json`: live positions and assertions from Chromium verification.

Verification used the normal registration/continue, keyboard pause/resume,
dialogue/Escape, zoom settings and reduced-motion checkbox paths. The player was
placed in the village through a verification-only saved fixture, then north of
Mara's current position to exercise normal E-key routing. A temporary wrapper
exposed the Game instance for assertions; no production debug API or dependency
was added. The checks confirmed all position/walk/idle/wait clocks freeze with
the pause menu; dialogue stops/faces Mara, Escape clears the dialogue hold, and
the actual reduced-motion settings callback stops autonomous movement. No page
errors, console errors or failed requests occurred.

The images are ordinary live browser screenshots, not a recording or proof of
subjective animation feel. External Google Fonts CSS was stubbed to empty for
sandbox verification only; the application used its fallback font. Physical
high-refresh displays and touch hardware remain unverified. Headless tests cover
60/120/144Hz equivalence and mouse/touch live-tile routing. The detailed NPC
sheets, tree and farmhouse art remain reserved for Phase 6.
