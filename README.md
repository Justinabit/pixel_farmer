# Pixel Farmer

A single-player, open-ended farming life simulation built with **vanilla HTML, CSS, and JavaScript** and a **Canvas 2D renderer**. No game engine, no framework, no build step, and zero runtime dependencies.

Play on desktop, phone, or tablet — right in the browser or installed offline as a PWA. Start immediately with **Play as guest** (no account required), or create an optional local account to keep separate save sets on the same device.

---

## Highlights

- **Wide overgrown valley (72×44 tiles):** clear trees, stumps, branches, rocks, weeds, and bushes to gather Wood, Stone, and Fiber; expand into four unlockable fields; visit the lake, pond, market stall, and living village with Mara, Old Fen, and Pip.
- **14 seasonal crops & full farming loop:** till, plant, water, fertilize, sleep to advance days (with seeded sun, rain, and winter snow), harvest regrowing crops (strawberry and tomato), sell at fluctuating daily prices, compost into fertilizer, complete Farm Goals & daily requests, upgrade tools (two scythe tiers reap a 3×1 line or a 3×3 patch in one swing), dig unwanted crops out with a bought Shovel (it asks first when something is worth keeping), and rebirth.
- **Customizable 9-slot hotbar & 3-tier sprinklers:** drag/edit any slot, switch to empty hands (`0` / `HANDS`) to pick up or upgrade placed sprinklers in place, and inspect grouped 32×32 inventory slots with accessible keyboard navigation.
- **Fishing (side-activity):** rods and bait in the market, pond and lake spots, an original cast animation, a click-threshold **CATCH ZONE** mini-game (keyboard, mouse and touch), a 1-10 Fishing skill, Normal/Silver/Gold fish quality, four seasonal legends, and a Fish Journal with set rewards — tuned so crops stay the better earner at every stage.
- **Animals:** chickens and cows live in the coop and barn east of your fields — buy them at Market → Animals, feed them potatoes at the pens each day, and sell the eggs and milk at Market → Sell. Stock up in spring and autumn to feed the flock all year.
- **Original item art:** an 85-icon, 32×32 atlas covers every inventory ID, including Egg/Milk, distinctive rod tiers, and species-specific fish; an offline quality review checks palette, transparency, framing, centering and duplicate pixels.
- **Seasonal Festivals:** on Day 14 of each season the village-square festival booth opens — bring the season's entry (turnips, fish, potatoes or forage) for gold plus a bonus, once per festival day. The valley also expands to 96x64 with hidden lakes, exploration roads and two endgame fields that cost gold plus materials.
- **Hire Helper:** the Market's Staff tab (with Hilltop Meadow) hires a farmhand who waters, harvests and clears weeds & branches on your fields in real time for 2,000g a day — paid at each sleep, and they leave kindly if you can't pay. Their drops land on the ground for you to collect.
- **Sleep cutscenes:** going to sleep plays a short HD-2D cinematic — a real perspective farmhouse interior (raycast room in Canvas 2D, pixel-art furniture and farmer, flickering lamp, moon and dawn light, a live night sky through the window) — with Type 1 "Bedtime at home" from the bed and Type 2 "Long way home" from anywhere on the farm, a condensed 2:00 AM version, and **Full / Short / Off** in Settings. Skip with Esc / Space / Enter or the button (hold for 3x); the day still advances once and autosaves at the blink dip.
- **Mobile & tablet ready:** compact HUD, swipe/arrow-paged hotbar, `100dvh` safe-area layout, transparent floating landscape touch overlay, choice of **D-pad** or **floating thumb joystick**, left-handed layout swap, auto-hiding minimap toggle, and fullscreen button where supported.
- **Offline PWA:** installs via Web App Manifest and precaches all 114 runtime assets (including the self-hosted `Pixelify Sans` font — zero external requests). Prompts **Update ready - reload** cleanly when a new version arrives without losing saves.
- **Local saves with backup & import:** three slots stored in `localStorage`, automatic save on Pause, tab hide, sleep, and exit, JSON file download and copy/paste export/import with validation and overwrite confirmation, persistent storage request (`navigator.storage.persist()`), and clear warnings when storage is full or blocked.
- **Save safety (versioned saves):** every save carries a `saveVersion` upgraded through a migration pipeline on load; saves from a newer build are refused with a clear message instead of being overwritten; a one-slot **"last good" rollback copy** is kept automatically before any migration or import; older saves always keep loading.
- **Privacy-first diagnostics:** a local log of the last 20 errors (never save contents), a **Copy debug info** button on the crash screen (version, browser, screen size, recent errors), a prefilled **Report a bug / feedback** GitHub issue link, an **About / Privacy** panel, and a one-time **What's new** notice after updates. No analytics, no crash reporting, no third-party requests — nothing ever leaves the device.
- **Performance, robustness & accessibility:** capped `devicePixelRatio` and backing-store pixels on phones, **Normal / Low** render-quality setting, **Normal / Large / Extra large** text size, WCAG AA contrast (48/48 verified pairs), reduced motion (in-game toggle + OS `prefers-reduced-motion`), keyboard focus trap/restore in modals, and a global crash overlay (*"Something went wrong - your save is safe"*) that preserves the last clean save.

---

## Controls

### Desktop (keyboard & mouse)

| Input | Action |
| --- | --- |
| `W A S D` / Arrow keys | Move |
| `E` / `Space` / Click adjacent tile | Interact (clear, till, plant, water, harvest, forage, talk, use station, place/upgrade sprinkler) · with a rod: cast at the water, **HOOK** on the bite, **CATCH** inside the CATCH ZONE |
| `1`–`9` | Select hotbar slot |
| `0` | Empty hands (`Hands`) |
| `Q` | Drink an Energy Drink |
| `G` | Farm Goals |
| `I` | Inventory |
| `J` | Crop & Fish Journal |
| `R` | Daily Requests |
| `C` / `M` / `B` | Compost Bin / Market / Rebirth |
| `N` | Sleep / advance a day |
| `P` / `Escape` | Pause menu / close dialog |

### Phone & tablet (touch)

- **Move:** on-screen D-pad, or enable **Floating joystick** in **Menu → Settings** (drag anywhere on the movement side; quick taps still interact with tiles). Enable **Left-handed touch layout** to mirror movement and action buttons.
- **Actions:** `HANDS` (unequip), `TOOL` (cycle hotbar), `ACT` (interact), `DRINK` (energy drink), or tap an adjacent tile directly. Fishing uses the same `ACT` button: cast at the water, tap **HOOK** on the bite, tap **CATCH** inside the zone.
- **Hotbar:** tap a slot to equip, swipe or tap `<` / `>` to page slots, and tap **Edit** to customize slots.
- **HUD buttons:** speaker icon (mute/unmute — audio unlocks automatically on the first tap), map icon (toggle minimap), fullscreen icon (where supported), and **Menu** (Pause, Save slots, Backup / Import, Settings).

---

## Running locally

Requires **Node.js 18+** (or any static HTTP server — ES modules, `fetch()`, Service Workers, and Web Crypto require `http://localhost` or `https://`, not `file://`).

```bash
npm start
# serves http://localhost:3000 on 0.0.0.0
```

Set `PORT` to change the port (for example, `PORT=8080 npm start`).

---

## Testing & verification

```bash
npm test                          # 34 headless Node test suites (zero dependencies)
node tools/contrast-audit.mjs     # verifies 48 WCAG AA palette pairs
node tools/phase20-item-samples.mjs # regenerate the approved native/4x master-sample preview
node tools/item-atlas.mjs         # rebuild the 85-icon atlas and Phase 20 quality review
```

Browser checks (Playwright is kept outside `package.json` to preserve zero dependencies; point `PLAYWRIGHT_DIR` to a directory where `playwright` is installed):

```bash
PLAYWRIGHT_DIR=/tmp/pw node tools/smoke-test.mjs      # 4 viewports (desktop, phone portrait/landscape, tablet)
PLAYWRIGHT_DIR=/tmp/pw node tools/mobile-audit.mjs    # mobile layout, touch & rotate checks
PLAYWRIGHT_DIR=/tmp/pw node tools/pwa-audit.mjs       # manifest, SW cache, offline & live update
PLAYWRIGHT_DIR=/tmp/pw node tools/item-art-audit.mjs  # fresh/stale cache and item-list icon coverage
PLAYWRIGHT_DIR=/tmp/pw node tools/phase11-audit.mjs   # guest flow, backup/import, autosave & quota errors
PLAYWRIGHT_DIR=/tmp/pw node tools/phase12-audit.mjs   # 4x CPU throttle perf, DPR cap, crash screen & a11y
PLAYWRIGHT_DIR=/tmp/pw node tools/phase14-audit.mjs   # save migration & rollback, what's new, About/Privacy, feedback link, crash debug info (5 viewports)
PLAYWRIGHT_DIR=/tmp/pw node tools/soak-test.mjs       # 10-minute memory/DOM/listener soak test
PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-e2e.mjs --screenshots docs/cutscenes/phase22c/e2e  # sleep cutscene flow at 4 viewports
PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-filmstrip.mjs   # regenerate the cutscene contact sheets
PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-stills.mjs      # render the 4 interior look stills (1280x720)
PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-perf.mjs --out /tmp/perf.json  # frame pacing, 58 fps floor
PLAYWRIGHT_DIR=/tmp/pw node tools/cutscene-soak.mjs         # 50 real sleeps: heap, DOM and listener growth
```

### If item art looks stale

The game offers **Update ready - reload** when a new service worker is installed; choose **Reload** to save the active farm and switch to the new cache. If item art still appears old, close every game tab/PWA window first.

- **Chrome / Edge desktop:** open DevTools → **Application** → **Cache Storage**, delete the `pixel-farmer-v…` cache, then **Service Workers → Unregister** and reload the game URL. Delete only the service-worker cache if you want to keep the local save; do **not** use “Clear site data” unless you have a backup.
- **Android Chrome:** Settings → Site settings → All sites → select the game’s site → **Clear & reset**. This also deletes local saves.
- **iPhone / iPad Safari:** Settings → Apps → Safari → Advanced → Website Data → select the game’s site → **Delete**. This also deletes local saves; remove/reopen an installed web app after clearing.

Farms live only in this browser. Before clearing site data, export a backup from **Menu → Backup / Import** and keep the downloaded/copied JSON somewhere safe. A hard reload alone may continue to be controlled by the existing service worker.

---

## Deploying to Vercel

Pixel Farmer is preconfigured for static hosting on **Vercel** via [`vercel.json`](vercel.json) and [`.vercelignore`](.vercelignore):

- Automatic **HTTPS** and **gzip/brotli** compression (provided by Vercel Edge Network).
- `Cache-Control: no-cache` on `/` and `/index.html`, and `no-cache, no-store, must-revalidate` on `/sw.js` so players always receive updates promptly.
- `application/manifest+json; charset=utf-8` on `/manifest.webmanifest`.
- Long-lived caching on self-hosted fonts (`immutable`, 1 year) and non-atlas sprites/icons (30 days with `stale-while-revalidate`); the stable-name item atlas JSON/PNG explicitly revalidate. Service-worker precaching also bypasses the browser HTTP cache during install.

### Option A — Vercel Git integration (recommended)

1. Import `Justinabit/pixel_farmer` in the [Vercel Dashboard](https://vercel.com/new).
2. Keep **Framework Preset** as **Other** and **Build Command** empty (`vercel.json` sets `outputDirectory: "."`).
3. Click **Deploy**. Every push to `main` deploys to production; pull requests receive preview URLs automatically.

### Option B — GitHub Actions deploy

Add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` to your GitHub repository secrets (**Settings → Secrets and variables → Actions**). [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) automatically runs `npm test` and deploys to production on pushes to `main` (it skips cleanly when secrets are unset).

### Releasing a new version

1. Update the version string in **all three** files (`tests/loop.test.mjs` and `tests/pwa.test.mjs` enforce parity):
   - `package.json` (`version`)
   - `src/version.js` (`APP_VERSION`)
   - `sw.js` (`CACHE_VERSION`)
2. If you added or renamed any runtime file under `src/`, `styles/`, `data/`, or `assets/`, update `PRECACHE_URLS` in `sw.js`. If `farmer_tools.png` changed size or layout, also bump the `?v=` revision on its URL in `src/art/farmer-tools.js` and `sw.js` (browsers may keep `farmer*` sprites for 30 days).
3. Add a section to [`CHANGELOG.md`](CHANGELOG.md).
4. **Social preview note:** once your production domain is live, update `<meta property="og:image">` in `index.html` from `./assets/icons/og-preview.png` to the full HTTPS URL (for example `https://your-domain.vercel.app/assets/icons/og-preview.png`) so social unfurlers (Discord, iMessage, X, Slack) resolve it reliably.

---

## Project structure

```text
pixel_farmer/
├── index.html                 # Auth/guest start, save-slot menu, game screen, crash overlay
├── manifest.webmanifest       # PWA manifest
├── sw.js                      # Root service worker (offline cache + deferred update)
├── server.js                  # Zero-dependency local static server
├── vercel.json / .vercelignore # Vercel static hosting & cache headers
├── CHANGELOG.md / LICENSE     # Version history (shown in Pause menu) & MIT license
├── .github/workflows/         # ci.yml (tests, contrast, smoke, PWA & item-art audits) & deploy.yml (Vercel)
├── styles/
│   ├── theme.css              # @theme + :root palette (ONLY file with literal colors) & font scale
│   ├── ui-icons.css           # Token-only pixel UI icons & 32px item sprite sheet helpers
│   └── main.css               # Responsive desktop/mobile/tablet layout & accessibility styles
├── data/                      # All gameplay balance & content (config, crops, items, levels, npcs, rebirth, cutscenes)
├── assets/
│   ├── fonts/                 # Self-hosted Pixelify Sans (.woff2/.woff) + OFL-LICENSE.txt
│   ├── icons/                 # Favicon, Apple touch icon, 192/512/maskable PWA icons, OG preview
│   └── sprites/               # farmer*.png (incl. sleep sheet), npc_*.png, items.png & items.json (85 32x32 item-atlas entries)
├── src/
│   ├── main.js                # Bootstrap, fixed-timestep loop, lifecycle hooks & crash handler
│   ├── game.js / state.js     # DOM-free simulation core & state migration/sanitization
│   ├── save.js / auth.js      # localStorage slots, guest flow, backup/import & storage errors
│   ├── pwa.js / audio.js      # Install/update flow & Web Audio SFX/ambient with unlock/suspend
│   ├── ui.js / screens.js     # HUD, 9-slot hotbar, modals, focus trap & start/slot screens
│   ├── input.js / renderer.js # Keyboard/mouse/touch input & integer-scaled Canvas 2D renderer
│   ├── art/                   # Procedural & sprite-sheet art modules, view scaling & DPR cap
│   ├── cutscene/              # Sleep cutscene: projection, director, walk planner, view overlay & HD-2D room diorama
│   └── systems/               # Pure DOM-free gameplay systems (15 modules)
├── tests/                     # 34 headless Node assertion suites
├── tools/                     # Smoke, item-art, mobile, PWA, contrast, readability, soak & art generators
├── docs/screenshots/          # Historical phase verification screenshots & sample sheets
└── docs/cutscenes/            # Phase 22 cutscene design, look stills, filmstrips & E2E captures
```

### Architecture notes

- **Single palette source:** every literal color lives in [`styles/theme.css`](styles/theme.css). Canvas code reads the same tokens at runtime via `src/theme.js` (no CSS gradients or `backdrop-filter`).
- **Saves & accounts:** saves are stored solely in the user's browser (`localStorage`). Optional local accounts use salted Web Crypto SHA-256 strictly to separate saves on a shared device — this is **not** a backend authentication system. Export backups from **Menu → Backup / Import** before clearing site data or changing devices.
- **Historical phase notes:** review screenshots and sample sheets live in [`docs/screenshots/`](docs/screenshots/).

---

## Credits & license

- **Code & original pixel art:** authored for Pixel Farmer (player walk/idle/tool sheets, villager sheets, 85-entry item atlas, PWA icons, and procedural world/building/crop art). No third-party game art was used.
- **Font:** [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans) by The Pixelify Sans Project Authors, self-hosted in `assets/fonts/` under the **SIL Open Font License 1.1** (see [`assets/fonts/OFL-LICENSE.txt`](assets/fonts/OFL-LICENSE.txt)).
- **License:** MIT — see [`LICENSE`](LICENSE).
