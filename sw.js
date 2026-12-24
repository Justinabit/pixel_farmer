// Offline precache service worker for Pixel Farmer.
// Keep CACHE_VERSION synced with package.json (tests/pwa.test.mjs enforces this).
const CACHE_VERSION = '1.10.0';
const CACHE_PREFIX = 'pixel-farmer-v';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/main.css',
  './styles/theme.css',
  './styles/ui-icons.css',
  './data/config.json',
  './data/crops.json',
  './data/items.json',
  './data/levels.json',
  './data/npcs.json',
  './data/animals.json',
  './data/festivals.json',
  './data/fishing.json',
  './data/helper.json',
  './data/rebirth.json',
  './data/whatsnew.json',
  './data/cutscenes.json',
  './src/art/buildings.js',
  './src/art/characters.js',
  './src/art/crop-samples.js',
  './src/art/effects.js',
  './src/art/falling-trees.js',
  './src/art/farmer-motion.js',
  './src/art/farmer-tools.js',
  './src/art/farmer-fishing.js',
  './src/art/helper.js',
  './src/art/item-atlas.js',
  './src/art/item-samples.js',
  './src/art/phase20-items.js',
  './src/art/item-tools.js',
  './src/art/items.js',
  './src/art/lighting.js',
  './src/art/npcs.js',
  './src/art/palette.js',
  './src/art/scenery.js',
  './src/art/sheets.js',
  './src/art/sprites.js',
  './src/art/surface.js',
  './src/art/terrain.js',
  './src/art/tool-actions.js',
  './src/art/view.js',
  './src/audio.js',
  './src/auth.js',
  './src/config.js',
  './src/cutscene/director.js',
  './src/cutscene/projection.js',
  './src/cutscene/view.js',
  './src/cutscene/room.js',
  './src/cutscene/room-art.js',
  './src/cutscene/walk.js',
  './src/errors.js',
  './src/game.js',
  './src/homepage.js',
  './src/input.js',
  './src/item-ui.js',
  './src/main.js',
  './src/migration.js',
  './src/pwa.js',
  './src/renderer.js',
  './src/save.js',
  './src/screens.js',
  './src/state.js',
  './src/systems/compost.js',
  './src/systems/economy.js',
  './src/systems/animals.js',
  './src/systems/festivals.js',
  './src/systems/fishing.js',
  './src/systems/helper.js',
  './src/systems/growth.js',
  './src/systems/hotbar.js',
  './src/systems/journal.js',
  './src/systems/leveling.js',
  './src/systems/progression.js',
  './src/systems/rebirth.js',
  './src/systems/requests.js',
  './src/systems/sprinklers.js',
  './src/systems/time.js',
  './src/systems/tool-action.js',
  './src/systems/villagers.js',
  './src/systems/weather.js',
  './src/systems/world-fx.js',
  './src/theme.js',
  './src/ui.js',
  './src/util.js',
  './src/version.js',
  './src/whatsnew.js',
  './src/world.js',
  './assets/fonts/pixelify-sans-latin-400-normal.woff',
  './assets/fonts/pixelify-sans-latin-400-normal.woff2',
  './assets/fonts/pixelify-sans-latin-500-normal.woff',
  './assets/fonts/pixelify-sans-latin-500-normal.woff2',
  './assets/fonts/pixelify-sans-latin-600-normal.woff',
  './assets/fonts/pixelify-sans-latin-600-normal.woff2',
  './assets/fonts/pixelify-sans-latin-700-normal.woff',
  './assets/fonts/pixelify-sans-latin-700-normal.woff2',
  './assets/fonts/pixelify-sans-latin-ext-400-normal.woff2',
  './assets/fonts/pixelify-sans-latin-ext-600-normal.woff2',
  './assets/fonts/pixelify-sans-latin-ext-700-normal.woff2',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-32.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/sprites/farmer.png',
  './assets/sprites/farmer_idle.png',
  './assets/sprites/farmer_tools.png?v=2',
  './assets/sprites/farmer_fishing.png',
  './assets/sprites/farmer_sleep.png',
  './assets/sprites/items.json',
  './assets/sprites/items.png',
  './assets/sprites/npc_fen.png',
  './assets/sprites/npc_mara.png',
  './assets/sprites/npc_pip.png'
];

self.addEventListener('install', (event) => {
  // Do NOT call skipWaiting() automatically: let the page prompt the player
  // ("Update ready - reload") and save safely before activating the new version.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(
      // Runtime URLs are stable, not content-hashed. Bypass the browser's HTTP
      // cache during installation so a new version cannot inherit stale art.
      PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))
    ))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = (await cache.match('./index.html')) || (await cache.match('./'));
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok && fresh.type === 'basic') {
            cache.put('./index.html', fresh.clone()).catch(() => {});
          }
          return fresh;
        } catch {
          return cached || new Response('Offline', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok && fresh.type === 'basic') {
          cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
      } catch {
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })
  );
});
