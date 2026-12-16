# Phase 3 — tool poses and strike-timed actions

## What changed

- Original `farmer_tools.png`: 64x896, seven blocks (axe, pickaxe, hoe, watering can, scythe, seeds, fertilizer), each with four directions and four 16x32 poses: grip-settle, raise, strike, recover. Authored from this project's preserved standing farmer, with independent sleeves, hands, torso lean and fixed boot pixels.
- Original palette-token procedural tool art, attached to shared hand/grip metadata in every direction and pose. Up-facing tools draw behind the body. Full code-drawn action-body fallback if the sheet cannot load.
- Browser keyboard, canvas click and touch ACT routes now request an action rather than immediately applying a tool. The existing core executes synchronously at 220ms; the fast strike lasts until 270ms, recovery ends at 400ms.
- Stamina, inventory, rewards, object damage/removal, crop/soil state, SFX, particles and floating text are produced by that same core call at impact, once. Seed/fertilizer/harvest successes now also emit particle bursts. Existing object shake is driven by effect lifetime, so it freezes with those effects in a menu. Effects/text draw at integer positions.
- Movement, direction changes from new interactions, repeat interactions, tool/seed/fertilizer changes and drinking are blocked during the action. Panels can still be opened; the fixed-step loop freezes action progress and effect lifetimes while any panel is open, including panels opened by impact XP. It re-checks panel state during catch-up steps.
- Wrong-tool, no-energy, missing-inventory and invalid-target attempts finish recovery and release the lock. Exceptions also release the lock. Sleep and successful rebirth cancel pending actions.
- Reduced motion holds a static action body/tool pose, disables drift on the feedback pipeline, and preserves exactly the same gameplay impact time. There are no new wall-clock timers.
- Pending actions live on the Game instance, never in save state. Before-impact saves retain the unchanged world; after-impact saves contain the result with no recovery lock on load. Existing `interact`, `useTool`, `clearObject`, `till`, `water`, `plant`, etc. remain synchronous when no animated action is pending.
- No balance data, reward values, movement speed, control bindings, framework, dependency or build changes.

## Automated verification

`npm test` passes, including the new `tool-actions.test.mjs` suite with 1,702 assertions. Existing suites are retained.

Coverage includes all seven tools in all four directions; exact before/after state equivalence with the synchronous core; no pre-impact effects/costs; exactly-once impact; 60/120/144Hz elapsed-time stepping; large time steps; pause and resume; movement/action/selection/drink locks; invalid actions and exceptions; save/load before/after impact; sleep cancellation; immediate stations, dialogue and hand-forage; click routing; four distinct body frames; planted sole pixels; actual hand/tool pixels at grip coordinates; renderer attachment/layer ordering; reduced motion; missing images and tall-sheet load validation.

Reproduce assets/previews:

```
node tools/farmer-tools.mjs
node tools/tool-poses-preview.mjs
npm test
```

## Browser verification

Played the game through the real UI in headless Chromium using temporary Playwright tooling outside the repository. The NSS/NSPR libraries came from that temporary Chromium package. No project dependencies were added.

A disposable local save used a cleared patch and a tree at the facing tile. A browser-only observer recorded Game events and Canvas source-frame selections. It also exposed the test Game instance for assertions; no production debug hooks were added.

- Queued E and opened the actual pause panel before the next tick: timeline stayed at 0, tree HP stayed at 10, no action sounds or particles. Closing Resume resumed the same action.
- During wind-up, movement, repeat E and hotbar selection left position, direction, active tool, stamina and tree HP unchanged.
- At the first fixed step crossing 220ms (233.33ms), tree HP changed 10 -> 9, `chop` and `chip` events arrived together, and the action later completed without another hit. All four pose columns were observed; image smoothing was false.
- Triggered an actual level-up at impact: the modal kept the remaining recovery at 233.33ms for the observation period, with no further progress until closed.
- Enabled reduced motion through Settings: another hit applied at the same strike time and only pose column 0 was drawn.
- Re-enabled motion and played all seven tools through their real number hotkeys and E. Each produced successful core feedback at impact, with all four pose columns observed.
- No JavaScript page errors, console errors or failed requests in the final run. As in Phase 2, the sandbox cannot reach Google Fonts; browser routing supplied empty external font CSS so the game used its existing fallback font. Production font handling was unchanged.
- Detailed observations: `browser-check.json`.

## Screenshots and limitations

- `tool-poses.png`: **headless authored-art preview**, all tools/directions with raise, strike and recover at 3x nearest-neighbour scale. Not a browser screenshot.
- `browser-raise.png`, `browser-strike.png`: **real browser screenshots**. For inspection, the browser-only observer temporarily froze action advancement after a real tick reached the pictured phase; it was then released to verify recovery. These still images do not prove subjective animation feel.
- Actual audio output was not listened to; sound event timing was verified, not sound quality. Physical 120/144Hz monitors and physical touch devices remain unverified. All four directions are covered by automated renderer/core tests; browser functional actions used down-facing targets.

Phase 4 world physics, falling trees and visual-only flying drops are not part of this commit.
