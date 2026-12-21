// Phase 20 approved samples: authoring PNGs, runtime atlas and public preview stay synchronized.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { createItemArt, itemCatalog } from '../src/art/items.js';
import { createPhase20SampleArt, PHASE20_SAMPLES } from '../tools/phase20-item-samples.mjs';
import { decodePNG, installFakeDOM } from '../tools/pixel-canvas.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path));
const themeCss = read('styles/theme.css').toString();
const theme = Object.fromEntries([...themeCss.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
  .map((match) => [match[1], match[2]]));
installFakeDOM(theme);
const C = (token) => theme[token] || theme['--color-ink'];
const art = createPhase20SampleArt(C);
const manifest = JSON.parse(read('assets/samples/phase20/manifest.json'));
const page = read('docs/screenshots/phase20/sample-preview.html').toString();
const preview = decodePNG(read('docs/screenshots/phase20/sample-preview.png'));
const files = ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'helper', 'animals', 'festivals', 'whatsnew'];
const data = buildData(Object.fromEntries(files.map((name) => [name, JSON.parse(read(`data/${name}.json`))])));
const validIds = new Set([
  ...itemCatalog(data).map((item) => item.id),
  ...data.animals.animals.map((animal) => animal.product.id)
]);
const runtimeArt = createItemArt(data, C);
let checks = 0;
const ok = (condition, message) => { assert.ok(condition, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const hash = (data) => {
  let value = 2166136261;
  for (const byte of data) value = Math.imul(value ^ byte, 16777619) >>> 0;
  return value;
};

console.log('--- Phase 20 approved eight-icon runtime samples -------------------');
eq(manifest.status, 'approved-integrated', 'approved sample art is installed in the runtime atlas');
eq(manifest.runtimeAtlas, 'assets/sprites/items.png', 'manifest names the runtime atlas that uses the samples');
eq(manifest.frameWidth, 32, 'manifest frame width');
eq(manifest.frameHeight, 32, 'manifest frame height');
eq(manifest.items.map((item) => item.id), PHASE20_SAMPLES.map((item) => item.id), 'exactly the selected eight stable item IDs');
eq(new Set(manifest.items.map((item) => item.id)).size, 8, 'sample item IDs are unique');

const palette = new Set(Object.values(theme).map((value) => value.toLowerCase()));
const hashes = [];
for (const sample of PHASE20_SAMPLES) {
  ok(validIds.has(sample.id), `${sample.id}: existing item ID resolves in game data`);
  const png = decodePNG(read(`assets/samples/phase20/${sample.file}`));
  eq([png.width, png.height], [32, 32], `${sample.id}: transparent native 32x32 PNG`);
  eq(png.data, art.icon(sample.id).data, `${sample.id}: deterministic original raster source`);
  eq(png.data, runtimeArt.icon(sample.id).data, `${sample.id}: approved source is the exact runtime icon`);
  let opaque = 0, minX = 32, minY = 32, maxX = -1, maxY = -1, sumX = 0, sumY = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const alpha = png.data[i + 3];
    ok(alpha === 0 || alpha === 255, `${sample.id}: hard alpha only`);
    if (!alpha) continue;
    opaque++;
    const x = (i / 4) % 32, y = Math.floor(i / 4 / 32);
    minX = Math.min(minX, x);maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);maxY = Math.max(maxY, y);
    sumX += x;sumY += y;
    const hex = [...png.data.slice(i, i + 3)].map((part) => part.toString(16).padStart(2, '0')).join('');
    ok(palette.has(`#${hex}`), `${sample.id}: every drawn color comes from theme.css`);
  }
  ok(opaque > 45 && opaque < 700, `${sample.id}: nonempty, readable silhouette (${opaque} pixels)`);
  ok(minX >= 1 && minY >= 1 && maxX <= 30 && maxY <= 30, `${sample.id}: no edge clipping; one-pixel transparent margin`);
  ok(Math.abs((minX + maxX) / 2 - 15.5) <= 4 && Math.abs((minY + maxY) / 2 - 15.5) <= 4,
    `${sample.id}: bounding box remains visually centered`);
  ok(Math.abs(sumX / opaque - 15.5) <= 4 && Math.abs(sumY / opaque - 15.5) <= 4,
    `${sample.id}: opaque-pixel mass remains visually centered`);
  for (let edge = 0; edge < 32; edge++) {
    eq([png.data[(edge) * 4 + 3], png.data[(31 * 32 + edge) * 4 + 3],
      png.data[(edge * 32) * 4 + 3], png.data[(edge * 32 + 31) * 4 + 3]],
    [0, 0, 0, 0], `${sample.id}: all outer frame edges stay transparent`);
  }
  hashes.push(hash(png.data));
}
eq(new Set(hashes).size, 8, 'all eight sample pixel maps are distinct');
eq(art.icon('not-an-item'), null, 'unknown IDs do not receive invented artwork');
eq((page.match(/width="32" height="32"/g) || []).length, 8, 'HTML preview includes eight native-size images');
eq((page.match(/width="128" height="128"/g) || []).length, 8, 'HTML preview includes eight nearest-neighbour 4x images');
eq((page.match(/alt="[^"]+"/g) || []).length, 16, 'each preview image has an accessible label');
ok(page.includes('approved sample set is now used by the runtime atlas'), 'preview page documents the approved runtime integration');
ok(preview.width >= 1000 && preview.height >= 500, 'visual comparison sheet contains room for native and enlarged samples');
const runtimeSource = read('src/art/items.js').toString();
ok(runtimeSource.includes("'./phase20-items.js'") && !runtimeSource.includes('tools/phase20-item-samples'),
  'runtime imports the shared source module, never the preview tool');
console.log(`PHASE 20 SAMPLES: ${checks} ASSERTIONS PASSED\n`);
