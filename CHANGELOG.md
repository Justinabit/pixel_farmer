# Changelog

All notable changes to Pixel Farmer are documented in this file.

## [1.10.0] - 2026-12-22
### Added
- **Shovel (Phase 24B):** the first way to take an unwanted crop out of the ground. Buy it under Market → Supplies & tools → Tool upgrades (200g, LV 2); the **Sturdy Shovel** (800g, LV 4, 10 wood + 5 stone) digs a 3×1 line across the way you face and the **Broad Shovel** (1,800g, LV 7, 18 wood + 12 stone) a 3×3 patch, for 2 energy per swing. The soil stays tilled; the seed and fertilizer are not returned, and digging earns no XP or goal credit. A single confirm, before the swing, covers anything ripe, regrowing, watered for more than a day or grown from a seed of 200g or more. Existing saves start without one, and their hotbar layout is left as it is.
- **Shovel art and feel (Phase 24C):** the Shovel has its own 0.45 s swing in all four directions: set the blade, step a boot onto it, press it in and lever it out, with a crunch-and-thud sound. The dug plant is tossed clear with its root ball, along with clods, a puff of soil and a few leaves (fewer per tile when more than three come up at once). With the Shovel equipped, the area it would dig is outlined, with gold corners on every plant and a red "!" on ripe ones. Reduced motion skips the flying plant and keeps the bits still; without the sprite sheet, the drawn fallback still lifts the boot.
- **Area scythe upgrades (Phase 23A):** two new tiers under Market → Supplies & tools → Tool upgrades. The **Sturdy Scythe** (1,200g, LV 4, 10 wood + 15 fiber) reaps a 3×1 line across the way you face; the **Broad Scythe** (2,800g, LV 7, 8 stone + 30 fiber) reaps a 3×3 patch. One swing harvests ripe crops, cuts weeds and clears withered crops for a single energy cost, with XP and stats counted per tile and one floating line per item. An equipped upgraded scythe outlines its reach (gold corners mark what will be cut), and the Market row pictures it. Unripe crops are never touched; an unripe regrowing plant ahead asks before removal only when the swing would otherwise do nothing.
- Curved-blade icons for all three scythes (the old one read like a pickaxe). With the Shovel's three icons the item atlas grows from 80 to 85 entries without moving any existing cell.
- **Sleep cutscene choreography (Phase 22D):** data-centred iris reveals, speed streaks, evening tint and a final walk dissolve; the moonlit calendar visibly turns from Day N to N+1, and the nightstand lamp responds to its authored on/off cues. Reduced motion cuts to the interior camera endpoint and disables dust, flicker and Zzz bobbing. Review captures: `docs/cutscenes/phase22d/`.
- **Original cutscene audio (Phase 22F):** procedural Web Audio door, lamp, fabric, bed, footsteps, dawn birds and rooster cues, plus separate Type 1 / Type 2 music-box motifs and optional weather-aware night ambience. Audio ramps to 30% while the show runs, stops the overworld arpeggio, then restores the user's volume and ambient music; loops stop on mute/background suspension. No recordings or network assets.
- Added an audio regression suite and repeatable `tools/cutscene-perf.mjs` / `tools/cutscene-soak.mjs` gates for rAF pacing and repeated sleep lifecycle checks.
### Changed
- **Accessibility:** a yes/no confirm is now described by its message, so screen readers can announce what will be lost as it opens, and its buttons are at least 44px tall on touch screens.
- The tool-pose sprite sheet is requested as `farmer_tools.png?v=2`. It grew from 64×896 to 64×1152, and browsers may keep `farmer*` sprites for 30 days; a stale copy would fail the size check and fall back to drawn poses.

### Fixed
- **Removing a Strawberry or Tomato plant with the scythe works:** the removal question opened as "Unknown panel" with no way to say yes (as shipped in 1.9.0), and a yes would have been ignored because the paused swing still counted as in progress.
- **Touch: a panel opened by a tap stays open.** ACT or a tap on the world could close its own panel again at once, because the same tap's click landed on the new panel's backdrop or buttons (as shipped in 1.9.0). A panel now ignores clicks from presses that started outside it.
- Low-quality cutscenes use an integer-scaled compact room buffer with ambient-only shading, and the host skips redundant world redraws beneath opaque room frames. Calendar fold frames now patch only the small calendar region instead of rebuilding full wall textures.
- Sleep-cutscene staging now honours `interior.timed`, held/peek segment identity and fixed camera frames, correcting the blink dip, the first `toBed` pose and cue-relative lamp timing.

### Tests
- New headless suites for the area scythe and the Shovel, including loading a save written by v1.9.0. The PWA suite checks that the service worker precaches the tools sheet under the exact URL the game requests.
- `tools/cutscene-soak.mjs` no longer holds a handle to every old sleep dialog, which had read as a node leak.

## [1.9.0] - 2026-12-21
### Added
- **Sleep cutscenes (Phases 22A–22C):** going to sleep now plays a short cinematic instead of an instant fade. **Type 1 "Bedtime at home"** starts at the bed-station Sleep button — the farmer comes in, hangs the hat, climbs into bed and the lamp clicks off; **Type 2 "Long way home"** starts from Menu / `N` anywhere on the farm — the farmer walks the A* path home (speeding up when far), fumbles in, flops on the bed and kicks off the boots. Both play a window time-lapse, a dawn stir and a walk back out to the day card; control returns at the door facing down.
- **Farmhouse interior diorama:** every interior shot is a Canvas 2D HD-2D room — a raycast room box (plank floor, rug, plaster-and-beam walls, ceiling beams) in real perspective, upright pixel-art furniture and farmer billboards, blob shadows, flickering lamp, stove fire glow, a moon/dawn shaft across the wall and floor, rack-focus dim, vignette and drifting dust, with a live sky (stars, moon arc, clouds, rain/snow) through the window and the open doorway. Original art drawn in the game's palette tokens (`src/cutscene/room-art.js`); the 64×192 sleep sprite sheet (`assets/sprites/farmer_sleep.png`) is generated from the same drawers and precached offline.
- **Auto 2:00 AM sleep:** the forced midnight sleep plays a condensed Type 2 (quick fade-walk + scaled interior, ~6.5 s), then reports the day and weather once control returns.
- **Settings → Sleep cutscenes:** choose **Full**, **Short** or **Off** (default Full). After the 5th sleep a one-time offer suggests Short if you would rather keep them brief. During any cutscene: **Skip** (Esc / Space / Enter / F) finishes it, hold to fast-forward 3×; keyboard and touch both work, and the Skip button is reachable for screen readers.
- **Schedule-safe flow:** the single `sleep()` call happens at the blink dip, the game autosaves immediately after, and the day banner, toasts and sounds that `sleep()` raises are held and replayed after control returns — existing saves, timings and gameplay are unchanged. A watchdog fail-safe guarantees the cutscene can never block the game.
- **Timing data (`data/cutscenes.json`):** every duration, shot, camera key, cue and sound lives in one data file; `tools/cutscene-e2e.mjs`, `tools/cutscene-filmstrip.mjs` and `tools/cutscene-stills.mjs` re-run the browser checks and regenerate the review sheets.

### Fixed
- Portrait and tablet interiors keep the 180 px short side (180×390 / 180×240 buffers) and every per-pixel renderer buffer now grows with them, so no black band appears below the room on tall screens.

### Tests
- New headless suites: projection (58 assertions), timeline (606), director flow (225) and the diorama renderer (5353), plus a 4-viewport browser E2E, filmstrip and look-still generator. All of `npm test`, the 48/48 contrast audit, the 4-viewport smoke test, the mobile audit and the cutscene E2E pass with zero console errors.

## [1.7.1] - 2026-12-19
### Fixed
- Item-atlas mapping checks now isolate broken item IDs: valid rectangles stay on the atlas, while only bad entries use their CSS fallbacks. A single console warning and accessible in-game warning toast name the broken IDs.
- Market → Sell, Market → Animals, Animal Pens, and Inventory now use the shared item-icon component for eggs and milk; both use approved atlas art with CSS fallbacks retained for atlas failures.
- Service-worker precaching bypasses the browser HTTP cache for stable asset URLs, item atlas files explicitly revalidate, and visible sessions recheck for updates every 30 minutes. New registrations bypass cached imports and old versioned caches are still removed on activation.

### Added
- Phase 20 approved original artwork is now integrated: the 8 selected master samples, species-specific fish and fishing rods, distinct fertilizer art, and Egg/Milk fill an 80-entry runtime atlas without changing the original 78 IDs, rectangles, or save format. The two animal goods use the atlas in all shared item-icon contexts.
- Full-catalog item-art quality gate and native/4× review sheets check every icon for theme palette, hard alpha, clear frame, centered mass, empty/clipped pixels, and exact duplicates.
- Browser item-art audit covers fresh and deliberately stale cache profiles, item-list contexts, atlas-per-ID fallback behavior, and console errors; CI runs it with the four-viewport smoke test and real offline/service-worker update audit.
- Headless coverage now includes every catalog ID and every item ID the UI can display, including animal goods. The offline precache audit verifies exact runtime-asset coverage and a 2 MiB uncompressed budget.
- README includes force-refresh steps that warn players to export local saves before clearing site data.

## [1.7.0] - 2026-12-18
### Added
- **Animals:** buy chickens (LV 4, 450 g, cap 4) and cows (LV 7, 1,500 g, cap 2) from the new Market → Animals tab. They live in two new map buildings — a coop and a barn on the path east of East Field — with original procedural art.
- **Daily care:** feed Potatoes to unfed animals at the pens (1 per chicken, 2 per cow, per day). Fed animals produce Egg / Milk into storage at each sleep; unfed animals simply produce nothing. Stock up in Spring and Autumn — stored potatoes feed the flock all year.
- **Goods economy:** eggs (40 g) and milk (95 g) sell at the Market → Sell tab at a fixed price × rebirth multiplier. No XP from the care loop (approved).
- Save schema v4: migration clears wild ground exactly where the new buildings stand; every farm cell is kept.

## [1.6.0] - 2026-12-18
### Added
- **Seasonal festivals:** Day 14 of every season the village-square festival booth opens — Spring Seedling Fair (8 Turnips), Summer Fishing Derby (3 fish), Autumn Harvest Potluck (10 potatoes) and Winter Lantern Fair (5 forage). Deliver once per festival day for gold plus bonus items; villagers have festival lines and bunting hangs over the square.
- **Bigger valley:** the world grows from 72x44 to 96x64 with hidden east/south waters (new fishing spots), exploration roads, and two endgame land plots — Eastwood Glade (LV 11) and Southmere Farm (LV 13), both costing gold plus wood/stone/fiber materials.
- Festival booth interact hint, morning-of toast, and a closed-booth message that names the next festival.

### Changed
- Save schema v3: existing saves migrate automatically on load — the farm is kept cell-for-cell, new land is generated from the save's own seed, and roads are overlaid to match a fresh save. Old saves import/backup exactly as before.

## [1.5.0] - 2026-12-18

Hire Helper (Phase 16) — an NPC farmhand that works the fields alongside you.

### Added
- **Market → Staff tab:** hire **Rowan the farmhand** (unlocked by owning Hilltop Meadow). They work live during the day: water dry crops, harvest ripe ones into your inventory, and clear weeds & branches on fields you own — pausing with menus and hidden tabs like every other clock in the game.
- **Wage model:** 2,000 g is taken at each sleep for the coming day; if cash runs short the contract ends with **no work and no charge**. End the contract any time from the Staff tab.
- **Ground loot:** the farmhand's clearing drops wood, fiber and bonus seeds onto the ground — walk over them to collect (new bounded `ground` save field, defaulting empty for older saves).
- Helper labor costs no player energy and grants no player XP; goals and stats still credit the work. All helper numbers live in `data/helper.json`.
- Original procedural farmhand art (`src/art/helper.js`), generated from palette tokens like the village NPCs.



Fishing (Phase 15) — a full side-activity that never out-earns the farm.

### Added
- **Fishing spots** at the forest pond and the north-east lake (existing water, no new terrain). Equip a rod, stand at the shore, press E to cast; walking away reels the line in (bait and energy stay spent).
- **Click-threshold catch mini-game:** a bite opens a 1.5 s HOOK window (E / Space / tap), then a marker sweeps the CATCH ZONE bar - tap inside the zone to land the fish (three missed sweeps and it escapes).
- **`assets/sprites/farmer_fishing.png`** - original cast-animation sheet (hold / windup / cast / reel, four directions), authored from the approved farmer source; bobber, line and bite cue are drawn in-canvas and pause with menus or a hidden tab.
- **Fishing skill LV 1-10** (separate XP curve in `data/fishing.json`): +1.2% catch zone, -2% bite time, +1.6% Silver / +0.5% Gold odds per level; lake unlocks at 3, Carbon Rod and legendary fish at 7.
- **12 regular fish + 4 seasonal legends** (Golden Koi, Thunder Pike, Ember Eel, Frost Sturgeon), with Normal/Silver/Gold quality tiers (x1 / x1.6 / x2.4) kept per-stack in `inventory.fish`.
- **Market → Fishing tab:** Bamboo 500g, Fiberglass 3,400g, Carbon 15,000g rods (gold + wood/stone/fiber, LV + Fishing gates) and Worm 5g / Cricket 10g / Spark Lure 20g baits (one spent per cast; no-bait fishing works at +40% bite time).
- **Fish Journal** (Crop Journal → Fish tab) with per-species counts, best quality and one-time set rewards: Pond 600g + 20 Crickets, Lake 1,500g + 8 Lures, all legends 5,000g + "Master Angler" badge.
- **Income guardrail:** every full-energy fishing day lands at ≤62% of the stage-matched crop-only day (proof in `docs/15-fishing/DESIGN.md`); g/energy never exceeds the sprinklered-crop median.

### Changed
- Market Sell tab gained a **Fresh catch** section; Inventory gained **Fishing rods**, **Bait** (selected per cast) and **Fresh catch** groups.
- Controls line extended with the rod / HOOK / CATCH ZONE flow.

## [1.3.1] - 2026-12-18

Progression re-pricing (Phase 14B) — slower, rewarding mid/late game.

### Changed
- **Full re-price of progression** (data-driven, approved from simulator results): tool upgrades T1/T2 now cost 1,050–3,400g (was 180–640g) **and** require wood/stone/fiber garnish materials; land plots cost 5–7.6x more (East 1,750 → Hilltop base 17,477, final 43,000g); sprinklers re-priced with invariants preserved (basic 900 + up1 1,700 = improved 2,600; improved + up2 40,000 = advanced 42,600) with material costs on every tier; compost bin 1,800g + materials; fertilizer 90/240g; energy drink 160g; late-game seeds 1.3–5x (corn 120 … frost pea 1,500) — every seed still pays back within one harvest.
- **Required levels raised by +1** across gated purchases (tools L4/L7, sprinklers L4/L6/L9, land L3/L5/L7/L9, compost L6).
- **Crop sell prices, XP curve and rebirth rewards unchanged** — pacing comes from upgrade costs, verified against `tools/pacing-sim.mjs`.
- Market rows now show the **full price (gold + materials)**, disable when unaffordable, and shortfall toasts say exactly *Need X more gold (have Y)* / *Need N more Stone (have M)* for tools, compost, seeds, fertilizer, drinks, land and sprinklers.
- Tool upgrades and the compost bin now **check and consume material costs** in-game (previously cash-only), matching the sprinkler purchase rules.

### Added
- **`tools/pacing-sim.mjs`** — deterministic simulator that plays the real game rules with efficient + casual policies and reports days-to-afford per progression event, cash/day by level band, season and rebirth tier, plus seed payback; proposal artifacts in `docs/14b/`.

## [1.3.0] - 2026-12-18

Save safety and public-site basics (Phase 14).

### Added
- **Save versioning & migration pipeline:** every save (and exported backup) now carries a `saveVersion`; older saves are upgraded in memory through a tested v1 → v2 pipeline and sanitized on load, while saves from a **newer** build are refused with a clear message instead of being overwritten.
- **One-slot "last good" rollback copy** per slot, written automatically before a migration runs on load and before an import replaces a slot, so a bad upgrade or wrong paste is always recoverable.
- **Local error log & debug info:** the last 20 errors are kept locally (message, time, context — never save contents), and the crash screen gained a **Copy debug info** button (app version, browser, screen size, recent errors; nothing personal, nothing sent anywhere).
- **Report a bug / send feedback** menu link that opens a prefilled GitHub issue draft with the debug info — only on click; nothing is submitted automatically.
- **About / Privacy panel** explaining that saves stay on this device, what is (and is not) collected, and that the game makes zero external requests.
- **"What's new" notice** shown once after an update, driven by curated highlights in `data/whatsnew.json` (also readable anytime from Menu → What's new).
- `tests/migration.test.mjs` covering the fixture migration, newer-version refusal, rollback copy, error log, debug info and the update notice.

### Changed
- `sanitizeState()` runs the migration pipeline before merging, and `validateSaveText()` refuses newer-version imports before validation proceeds.

## [1.2.0] - 2026-12-16

Mobile, offline PWA, guest saves, performance, accessibility, and deployment release.

### Added
- **Mobile & tablet layout (Phase 9):** responsive `100dvh` / `viewport-fit=cover` safe-area layout, compact single-row phone HUD, 9-slot swipe/arrow-paged hotbar with smart short labels, transparent floating touch overlay in phone landscape (`>= 70%` unobstructed playfield), optional floating thumb joystick, left-handed layout swap, auto-hiding minimap toggle, fullscreen button where supported, and dismissible cramped-screen rotate hint.
- **Installable PWA & offline play (Phase 10):** `manifest.webmanifest`, six original pixel-art icons (`assets/icons/`), root service worker (`sw.js`) precaching all 90 runtime assets for full offline play, deferred `"Update ready - reload"` banner preserving active saves, install button when `beforeinstallprompt` fires, and dismissible iOS Safari `Add to Home Screen` tip.
- **Guest play & save backup (Phase 11):** one-tap **Play as guest** CTA on the title screen (keeping optional local accounts in an isolated namespace), JSON file and copy/paste save export/import with strict validation and overwrite confirmation, one-time local-save reminder, `navigator.storage.persist()` request, non-silent warnings when `localStorage` is full or unavailable, visible HUD sound toggle, first-gesture Web Audio unlock, and automatic pause/autosave/audio suspend & resume on Pause, `visibilitychange`, `pagehide`, and `beforeunload`.
- **Performance, robustness & accessibility (Phase 12):** phone `devicePixelRatio` and backing-store pixel budget cap (`effectiveDpr`), `Normal` / `Low` render-quality setting (fewer ambient/FX particles and lower scaling), cached minimap terrain layer, memoized `alphaOf` / `hexToRgb`, single-rect locked-field tint, viewport-culled lighting, global error handler showing `"Something went wrong - your save is safe"` with reload button (preserving the last clean save), modal keyboard focus trap & trigger focus restore, expanded `:focus-visible` outlines, toast DOM cap with ARIA live roles, and automatic OS `prefers-reduced-motion` syncing.
- **Gameplay & readability upgrades (Parts A–D):** customizable 9-slot hotbar, empty-hands (`Hands`) mode and equippable sprinklers, 3-tier sprinkler upgrades, self-hosted `Pixelify Sans` font (`assets/fonts/`, zero external requests), `Normal` / `Large` / `Extra large` text size setting, WCAG AA contrast across 48 checked pairs, and crisp post-blit canvas text.
- **Deployment & CI (Phase 13):** `vercel.json` (HTTPS/gzip/brotli, `no-cache` for HTML/SW, long cache for fonts/static assets, `.webmanifest` MIME type), `.vercelignore`, `.gitignore`, MIT `LICENSE`, GitHub Actions CI (`npm test`, contrast audit, and 4-viewport Playwright smoke test), optional Vercel production deploy workflow, `tools/soak-test.mjs`, and `tools/smoke-test.mjs`.

### Changed
- Moved historical review screenshots from `screenshots/` into `docs/screenshots/`.
- Refreshed `README.md` with current desktop/mobile controls, testing, Vercel deployment, and font/art credits.

## [1.1.0]

- Re-tuned crop balance across 14 crops.
- Added regrowing crops (strawberry and tomato) with leafy regrowth visuals and scythe confirmation.
- Added basic sprinkler (waters four adjacent tilled tiles each morning).
- Added planting-time season, regrow interval, and ready-day warnings on seed cards.
