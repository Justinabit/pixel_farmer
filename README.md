# Pixel Farmer

A single-player, open-ended farming life simulation / light RPG built with **vanilla HTML, CSS and JavaScript** and a **Canvas 2D renderer**. No game engine, no build step, no external assets. Everything (accounts, saves, audio, art) runs fully client-side.

---

## 1. File structure (outline)

```
pixel-farmer/
├── index.html                  # three screens: animated auth, save menu, game
├── server.js                   # zero-dependency static file server
├── package.json                # npm start / npm test
├── README.md                   # this file
├── styles/
│   ├── theme.css               # @theme palette (ONLY place with color values)
│   └── main.css                # layout, HUD, hotbar, panels, modals
├── data/                       # ALL balance numbers + content (JSON)
│   ├── config.json             # world, time, starting cash, toggles, plots
│   ├── crops.json              # crop definitions & season preferences
│   ├── items.json              # fertilizers, tool upgrades, labels
│   ├── levels.json             # XP curve + per-action XP rewards
│   ├── rebirth.json            # prestige tiers & cash multiplier
│   └── npcs.json               # villagers, placeholder dialogue, requests
├── src/
│   ├── main.js                 # bootstrap + fixed-timestep rAF loop
│   ├── config.js               # fetch/parse JSON -> one `data` object
│   ├── util.js                 # seeded RNG, clamp, format, hash
│   ├── theme.js                # read @theme colors via getComputedStyle
│   ├── state.js                # fresh save-state factory
│   ├── save.js                 # localStorage accounts + 3 save slots
│   ├── auth.js                 # register / login / logout (Web Crypto)
│   ├── game.js                 # DOM-free core: all state mutations
│   ├── renderer.js             # Canvas 2D procedural farm sprites
│   ├── homepage.js             # animated parallax landing scene
│   ├── audio.js                # Web Audio SFX + optional ambient loop
│   ├── input.js                # keyboard, hotbar, mouse, touch D-pad
│   ├── ui.js                   # HUD, panels, modals, toasts
│   ├── screens.js              # login/register, slots, continue/new/delete
│   └── systems/                # pure, DOM-free calculations
│       ├── time.js             # clock, day/night, seasons
│       ├── growth.js           # watering, fertilizer, withering
│       ├── economy.js          # seeded daily prices, buy/sell, land
│       ├── leveling.js         # XP curve + unlock tables
│       ├── rebirth.js          # prestige reset / keeps
│       ├── compost.js          # compost jobs -> fertilizer
│       ├── requests.js         # daily NPC requests
│       └── journal.js          # crop discovery log
└── tests/
    └── loop.test.mjs           # headless end-to-end loop test (Node)
```

Build order used: **config/data + game systems first → UI second → animated homepage last → end-to-end test**.

---

## 2. The `@theme` block

Defined up front in [`styles/theme.css`](styles/theme.css), and it is the **only** place in the project that contains literal color values. Every CSS rule uses `var(--color-*)`, and the Canvas renderer reads the same tokens with `getComputedStyle()` in `src/theme.js`.

```css
@theme {
  --color-soil-dark: #4a3222;
  --color-soil: #7a5230;
  --color-soil-wet: #5b3c24;
  --color-grass: #5f9e3f;
  --color-grass-dark: #3f7a2e;
  --color-leaf: #8fcf5a;
  --color-sky-day: #8ec9e8;
  --color-sky-dusk: #e8a86b;
  --color-sky-night: #1f2f4a;
  --color-cream: #f6ecd2;
  --color-wood: #9b6a3c;
  --color-wood-dark: #6b4526;
  --color-gold: #e2b33c;
  --color-red: #c8473a;
  --color-ink: #2a2118;
  --color-white: #fffdf6;
}
```

The block also holds a handful of extra tokens for procedural sprites, seasons and alpha overlays. `theme.css` contains a commented `:root` compatibility mirror: `@theme` is a Tailwind v4 at-rule that plain browsers skip, so the mirror makes the custom properties usable with no build step.

---

## 3. Run instructions

```bash
cd pixel-farmer
node server.js          # then open http://localhost:3000
# or: npm start
# or: python3 -m http.server 3000
```

A static server is required because the game uses ES modules and `fetch()`es the JSON data files. Web Crypto (`crypto.subtle`) requires a secure context, which `localhost` and `https://` provide.

Run the headless logic test:

```bash
node tests/loop.test.mjs    # or: npm test
```

---

## 4. Controls

| Key | Action |
| --- | --- |
| `W A S D` / arrow keys | Move |
| `E` / `Space` | Interact with the faced tile (tool action, bed, stall, bin, NPC) |
| `1`–`9` | Select hotbar slot (1–5 tools, 6–9 quick seed packets) |
| `I` | Inventory |
| `J` | Crop Journal |
| `R` | Daily requests |
| `C` | Compost bin (or walk to the bin) |
| `M` | Market (or walk to the stall) |
| `B` | Rebirth screen |
| `N` | Sleep / advance a day (or walk to the farmhouse door) |
| `P` / `Escape` | Pause menu / close panel |
| Mouse | Click an adjacent tile to face + interact; click hotbar to select |
| Touch | On-screen D-pad, `ACT` and `TOOL` buttons |

`C`, `M`, `B` and `N` are shortcuts for the in-world stations (market stall, compost bin and farmhouse bed); `E` facing the building still works. The clock pauses while any panel is open.

**Full loop:** till with the Hoe → plant with the Seed Bag → water with the Can → (optional) fertilize → sleep in the farmhouse to advance a day → repeat watering until mature → harvest with the Scythe → sell at the market stall **or** compost into fertilizer → buy seeds / land / upgrades → level up → rebirth at the level cap.

---

## 5. TODO placeholders

A consolidated list is kept here; each item is also marked in the relevant source file.

- [ ] `data/config.json`: tune `startingCash`, `levelCap`, `time.minutesPerSecond`, `time.daysPerSeason`, `economy.priceFluctuation`, `expansion.costScale`, stamina costs, and the optional `growth.witherEnabled` rule.
- [ ] `data/levels.json`: tune the XP curve and per-action rewards.
- [ ] `data/rebirth.json`: tune `cashMultiplierPerTier`; add a tier-4 crop.
- [ ] `data/npcs.json`: replace all placeholder dialogue with written character dialogue.
- [ ] `data/crops.json`: add more crops / a tier-4 crop and better procedural palettes.
- [ ] JSON cannot contain `//` comments, so tuning notes live in `_TODO` arrays/fields inside each data file (and as `// TODO` comments in the JS that consumes them).
- [ ] `index.html` + `src/screens.js`: marketing-style copy / tagline / feature blurb placeholders (deliberately left empty — no invented stats, testimonials or status indicators).
- [ ] `src/save.js` / `src/auth.js`: **client-side SHA-256 + salt is NOT production-grade authentication**. A real backend, server-side password hashing (Argon2/bcrypt), rate limiting and session tokens are required for true accounts.
- [ ] `src/renderer.js` / `src/homepage.js`: every sprite is drawn procedurally; each `draw*()` function is marked where a real pixel-art spritesheet could replace it.
- [ ] `styles/theme.css`: remove the `:root` mirror if a Tailwind v4 build step is introduced.
- [ ] Touch controls are a basic stretch implementation; no pathfinding or gamepad support yet.
