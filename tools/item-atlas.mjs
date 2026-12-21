// Offline original-art exporter. No browser/build dependencies are added.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FakeCanvas, installFakeDOM, encodePNG } from './pixel-canvas.mjs';
import { buildData } from '../src/config.js';
import { createItemArt, ITEM_COLS } from '../src/art/items.js';
import { inspectPixelSprite, pixelSpriteQualityIssues } from './item-art-quality.mjs';

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)]
  .map((match) => [match[1], match[2]]));
installFakeDOM(theme);
const data = buildData(Object.fromEntries(
  ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'animals']
    .map((name) => [name, JSON.parse(read(`data/${name}.json`))])
));
const C = (token) => theme[token] || theme['--color-ink'];
const art = createItemArt(data, C);
const atlas = new FakeCanvas();
atlas.width = ITEM_COLS * 32;
atlas.height = Math.ceil(art.entries.length / ITEM_COLS) * 32;
const atlasCtx = atlas.getContext('2d');
const items = {};

const duplicateOwners = new Map();
const reports = art.entries.map((entry) => {
  const icon = art.icon(entry.id);
  const metrics = inspectPixelSprite(icon);
  const issues = pixelSpriteQualityIssues(metrics);
  const peers = duplicateOwners.get(metrics.hash) || [];
  const duplicateOf = peers.find((peer) => {
    const other = art.icon(peer.id);
    return other.data.length === icon.data.length && other.data.every((value, i) => value === icon.data[i]);
  });
  if (duplicateOf) issues.push(`duplicate-of:${duplicateOf.id}`);
  peers.push(entry);
  duplicateOwners.set(metrics.hash, peers);
  return { entry, icon, metrics, issues };
});

for (const { entry, icon } of reports) {
  atlasCtx.drawImage(icon, entry.x, entry.y);
  items[entry.id] = { x: entry.x, y: entry.y, w: 32, h: 32, name: entry.name };
}
writeFileSync(resolve(ROOT, 'assets/sprites/items.png'), encodePNG(atlas.width, atlas.height, atlas.data));
writeFileSync(resolve(ROOT, 'assets/sprites/items.json'), JSON.stringify({
  width: atlas.width, height: atlas.height, frameWidth: 32, frameHeight: 32, items
}, null, 2) + '\n');

const previewDir = resolve(ROOT, 'docs/screenshots/phase20');
mkdirSync(previewDir, { recursive: true });
const columns = 8, cardW = 178, cardH = 192, gap = 8, pad = 12, header = 44;
const preview = new FakeCanvas();
preview.width = pad * 2 + columns * cardW + (columns - 1) * gap;
preview.height = pad * 2 + header + Math.ceil(reports.length / columns) * (cardH + gap);
const ctx = preview.getContext('2d');
ctx.fillStyle = C('--color-wood-1');ctx.fillRect(0, 0, preview.width, preview.height);
ctx.fillStyle = C('--color-cream');ctx.font = '10px monospace';ctx.textBaseline = 'top';
ctx.fillText(`PHASE 20 - FULL ITEM ART REVIEW - ${reports.length} ORIGINAL ATLAS IDS`, pad, 10);
ctx.font = '7px monospace';ctx.fillText('NATIVE 1X + NEAREST-NEIGHBOUR 4X; GREEN BOX = BOUNDS, GOLD CROSS = PIXEL MASS CENTRE', pad, 27);

const cards = reports.map(({ entry, icon, metrics, issues }, index) => {
  const x = pad + (index % columns) * (cardW + gap);
  const y = pad + header + Math.floor(index / columns) * (cardH + gap);
  ctx.fillStyle = C('--color-outline');ctx.fillRect(x, y, cardW, cardH);
  ctx.fillStyle = C('--color-cream');ctx.fillRect(x + 2, y + 2, cardW - 4, cardH - 4);
  ctx.fillStyle = C('--color-ink');ctx.font = '7px monospace';ctx.fillText(entry.name.toUpperCase().slice(0, 28), x + 5, y + 6);
  ctx.fillStyle = C('--color-white');ctx.fillRect(x + 4, y + 25, 32, 32);
  ctx.drawImage(icon, x + 4, y + 25);
  const largeX = x + 42, largeY = y + 22;
  ctx.fillStyle = C('--color-white');ctx.fillRect(largeX, largeY, 128, 128);
  ctx.drawImage(icon, 0, 0, 32, 32, largeX, largeY, 128, 128);
  ctx.strokeStyle = issues.length ? C('--color-roof-4') : C('--color-foliage-4');
  ctx.strokeRect(largeX + metrics.minX * 4, largeY + metrics.minY * 4,
    (metrics.maxX - metrics.minX + 1) * 4, (metrics.maxY - metrics.minY + 1) * 4);
  if (metrics.opaque) {
    ctx.fillStyle = C('--color-gold');
    ctx.fillRect(largeX + Math.round((metrics.massX + 0.5) * 4), largeY + 8, 1, 112);
    ctx.fillRect(largeX + 8, largeY + Math.round((metrics.massY + 0.5) * 4), 112, 1);
  }
  ctx.fillStyle = C('--color-ink');ctx.font = '7px monospace';
  ctx.fillText(entry.id.toUpperCase().slice(0, 32), x + 4, y + 164);
  ctx.fillText(`B:${metrics.minX},${metrics.minY}-${metrics.maxX},${metrics.maxY} C:${metrics.massX?.toFixed(1)},${metrics.massY?.toFixed(1)}`, x + 4, y + 174);
  ctx.fillStyle = issues.length ? C('--color-roof-4') : C('--color-foliage-4');
  ctx.fillText(issues.length ? `CHECK: ${issues.join(', ').slice(0, 31)}` : 'PASS · unique · centred · clear edge', x + 4, y + 183);
  const png = encodePNG(32, 32, icon.data).toString('base64');
  const bounds = `left:${metrics.minX * 4}px;top:${metrics.minY * 4}px;width:${(metrics.maxX - metrics.minX + 1) * 4}px;height:${(metrics.maxY - metrics.minY + 1) * 4}px`;
  const crossX = `left:${Math.round((metrics.massX + 0.5) * 4)}px`;
  const crossY = `top:${Math.round((metrics.massY + 0.5) * 4)}px`;
  return `<article class="${issues.length ? 'check' : 'pass'}" data-item-id="${entry.id}" data-issues="${issues.join(',')}">
  <header><h2>${entry.name}</h2><code>${entry.id}</code></header>
  <div class="examples"><figure><img src="data:image/png;base64,${png}" width="32" height="32" alt="${entry.name}, native size"><figcaption>1× native</figcaption></figure>
  <figure><div class="large"><img src="data:image/png;base64,${png}" width="128" height="128" alt="${entry.name}, enlarged four times"><i class="bounds" style="${bounds}"></i><i class="cross-x" style="${crossX}"></i><i class="cross-y" style="${crossY}"></i></div><figcaption>4× · bounds + mass overlay</figcaption></figure></div>
  <p class="metrics">${metrics.opaque} opaque px · bounds ${metrics.minX},${metrics.minY}–${metrics.maxX},${metrics.maxY} · mass ${metrics.massX?.toFixed(1)},${metrics.massY?.toFixed(1)}</p>
  <p class="status">${issues.length ? `CHECK · ${issues.join(', ')}` : 'PASS · unique · centred · clear edge'}</p></article>`;
}).join('\n');

const qualityHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Phase 20 full item-art quality review</title>
<link rel="stylesheet" href="../../../styles/theme.css"><style>
*{box-sizing:border-box}body{margin:0;padding:18px;background:var(--color-wood-1);color:var(--color-cream);font:12px/1.4 monospace}h1{font-size:18px;margin:0 0 5px}main{display:grid;grid-template-columns:repeat(4,minmax(220px,1fr));gap:10px;max-width:1320px;margin-top:14px}article{padding:8px;background:var(--color-cream);color:var(--color-ink);border:2px solid var(--color-foliage-4)}article.check{border-color:var(--color-roof-4)}article header{display:flex;justify-content:space-between;gap:8px;align-items:baseline}h2{font-size:12px;margin:0 0 4px}code{font-size:9px}.examples{display:flex;gap:14px;align-items:center;min-height:148px}figure{margin:3px;text-align:center}img{display:block;image-rendering:pixelated;object-fit:contain}.large{position:relative;width:128px;height:128px}.large img{position:absolute;inset:0}.bounds{position:absolute;border:1px solid var(--color-foliage-4);pointer-events:none}.check .bounds{border-color:var(--color-roof-4)}.cross-x,.cross-y{position:absolute;background:var(--color-gold);pointer-events:none}.cross-x{top:8px;height:112px;width:1px}.cross-y{left:8px;height:1px;width:112px}.metrics{font-size:9px;margin:6px 0 2px}.status{font-size:9px;margin:0;color:var(--color-foliage-4)}.check .status{color:var(--color-roof-4)}@media(max-width:800px){main{grid-template-columns:repeat(2,minmax(220px,1fr))}}@media(max-width:500px){main{grid-template-columns:1fr}}
</style></head><body><h1>Phase 20 — full item-art review (${reports.length} IDs)</h1><p>Every 32×32 atlas icon appears at native and nearest-neighbour 4×. Green outline marks opaque bounds; gold guides cross the opaque-pixel centroid. Cards also report empty, clipped, off-centre and exact-duplicate checks.</p><main>${cards}</main></body></html>\n`;
writeFileSync(resolve(previewDir, 'full-item-art-review.html'), qualityHtml);
writeFileSync(resolve(previewDir, 'full-item-art-review.png'), encodePNG(preview.width, preview.height, preview.data));

const failures = reports.filter((report) => report.issues.length);
console.log(`Exported ${art.entries.length} original item icons (${atlas.width}x${atlas.height}); wrote Phase 20 native/4x quality review.`);
console.log(`QUALITY: ${reports.length - failures.length}/${reports.length} icons pass; ${failures.length} need review.`);
for (const { entry, issues } of failures) console.log(`  ${entry.id}: ${issues.join(', ')}`);
if (failures.length) process.exitCode = 1;
