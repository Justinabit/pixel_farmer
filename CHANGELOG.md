# Changelog

All notable changes to Pixel Farmer are documented in this file.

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
