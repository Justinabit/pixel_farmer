// Full-catalog Phase 20 art quality gate: exact atlas pixels, palette, spacing,
// centering and uniqueness. Deliberately separate from the game/browser tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { createItemArt, itemCatalog } from '../src/art/items.js';
import { inspectPixelSprite, pixelSpriteQualityIssues } from '../tools/item-art-quality.mjs';
import { decodePNG, installFakeDOM } from '../tools/pixel-canvas.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const files = ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'animals'];
const data = buildData(Object.fromEntries(files.map((name) => [name, JSON.parse(read(`data/${name}.json`))])));
const themeCss = read('styles/theme.css').toString();
const theme = Object.fromEntries([...themeCss.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
  .map((match) => [match[1], match[2]]));
installFakeDOM(theme);
const art = createItemArt(data, (token) => theme[token] || theme['--color-ink']);
const entries = itemCatalog(data);
const map = JSON.parse(read('assets/sprites/items.json'));
const atlas = decodePNG(read('assets/sprites/items.png'));
const reviewHtml = read('docs/screenshots/phase20/full-item-art-review.html').toString();
const reviewPng = decodePNG(read('docs/screenshots/phase20/full-item-art-review.png'));
const colors = new Set(Object.values(theme).map((value) => value.toLowerCase()));
let checks = 0;
const ok = (condition, message) => { assert.ok(condition, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const same = (left, right) => left.length === right.length && left.every((value, index) => value === right[index]);

console.log('--- Phase 20 full-catalog item-art quality -------------------------');
eq(entries.length, 85, 'catalog is the 80 earlier IDs, the two scythe tiers and the three Shovel icons');
eq([map.width, map.height, map.frameWidth, map.frameHeight], [256, 352, 32, 32], 'atlas is an eleven-row 32px sheet');
eq(Object.keys(map.items).length, 85, 'every catalog entry is mapped exactly once');
eq(Object.keys(map.items), entries.map((entry) => entry.id), 'atlas map follows catalog order');
eq(entries.map(({ id }) => [map.items[id]?.x, map.items[id]?.y]), entries.map(({ x, y }) => [x, y]),
  'every mapped rectangle matches its catalog cell');
// Saved atlases are positional, so anything new must be added after index 79.
eq([entries[0].id, entries[77].id, entries[78].id, entries[79].id], ['axe', 'fish:frostSturgeon', 'egg', 'milk'],
  'earlier IDs keep their order');
eq([map.items.egg.x, map.items.egg.y, map.items.milk.x, map.items.milk.y], [192, 288, 224, 288],
  'animal goods keep the last two cells of the tenth row');
eq(entries.slice(80).map((entry) => entry.id),
  ['upgrade:scythe:1', 'upgrade:scythe:2', 'upgrade:shovel:1', 'upgrade:shovel:2', 'shovel'], 'newer icons are appended');
eq([atlas.width, atlas.height], [256, 352], 'generated PNG matches the catalog dimensions');
eq((reviewHtml.match(/<article class="pass"/g) || []).length, 85, 'quality HTML reports all 85 reviewed icons as passing');
eq((reviewHtml.match(/data-issues=""/g) || []).length, 85, 'quality HTML records no clipping, centering or duplicate issues');
ok(reviewHtml.includes('bounds + mass overlay') && reviewHtml.includes('pixel centroid'), 'HTML includes bounding-box and centroid overlays');
ok(reviewPng.width > 1000 && reviewPng.height > 1000, 'image sheet shows native and enlarged full-catalog art');

const hashes = new Map();
for (const entry of entries) {
  const icon = art.icon(entry.id);
  const metrics = inspectPixelSprite(icon);
  eq([metrics.width, metrics.height], [32, 32], `${entry.id}: native sprite dimensions`);
  eq(pixelSpriteQualityIssues(metrics), [], `${entry.id}: nonempty, unclipped, centred, crisp silhouette`);
  ok(metrics.opaque > 0, `${entry.id}: visible pixels`);
  ok(metrics.badAlpha === 0, `${entry.id}: only transparent or fully opaque pixels`);
  ok([...icon.data].every((value, i) => i % 4 !== 3 || value === 0 || value === 255), `${entry.id}: hard alpha`);
  for (let i = 0; i < icon.data.length; i += 4) {
    if (icon.data[i + 3] === 0) continue;
    const hex = `#${[icon.data[i], icon.data[i + 1], icon.data[i + 2]]
      .map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    ok(colors.has(hex), `${entry.id}: opaque color ${hex} comes from theme.css`);
  }
  const rect = map.items[entry.id];
  const slice = atlas;
  const pixels = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    const start = ((rect.y + y) * slice.width + rect.x) * 4;
    pixels.set(slice.data.subarray(start, start + 32 * 4), y * 32 * 4);
  }
  eq(pixels, icon.data, `${entry.id}: atlas pixel source matches runtime authoring`);
  const peers = hashes.get(metrics.hash) || [];
  ok(!peers.some((peer) => same(peer.pixels, icon.data)), `${entry.id}: no exact duplicate pixel map`);
  peers.push({ id: entry.id, pixels: icon.data });
  hashes.set(metrics.hash, peers);
}

eq(new Set(entries.filter((entry) => entry.kind === 'fish').map((entry) => inspectPixelSprite(art.icon(entry.id)).hash)).size,
  16, 'all 16 fish species have distinct silhouettes and pixel maps');
eq(new Set(entries.filter((entry) => entry.kind === 'rod').map((entry) => inspectPixelSprite(art.icon(entry.id)).hash)).size,
  3, 'bamboo, fiberglass and carbon rods have distinct pixels');
eq(new Set(['fertilizer', 'fertilizer:basic', 'fertilizer:quality']
  .map((id) => inspectPixelSprite(art.icon(id)).hash)).size, 3, 'fertilizer tool and two supply tiers are distinct');
console.log(`ITEM ART QUALITY: ${checks} ASSERTIONS PASSED (${entries.length} unique, centred, in-bounds icons)\n`);
