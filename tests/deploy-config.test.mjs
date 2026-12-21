// Deployment, CI, license, changelog & repository hygiene checks (Phase 13).
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const has = (p) => existsSync(resolve(ROOT, p));

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

console.log('--- deployment, CI, license & changelog (Phase 13) ----------------');

const pkg = JSON.parse(read('package.json'));
const vercel = JSON.parse(read('vercel.json'));
eq(vercel.framework, null, 'vercel.json uses static hosting (no framework build)');
eq(vercel.buildCommand, null, 'vercel.json has no build command');
eq(vercel.outputDirectory, '.', 'vercel.json serves repository root');
ok(Array.isArray(vercel.headers) && vercel.headers.length >= 6, 'vercel.json defines cache & security headers');

const headerFor = (source, key) => {
  const rule = vercel.headers.find((h) => h.source === source);
  const entry = rule?.headers?.find((e) => e.key.toLowerCase() === key.toLowerCase());
  return entry?.value || '';
};

ok(headerFor('/', 'cache-control').includes('no-cache'), 'root HTML uses no-cache');
ok(headerFor('/index.html', 'cache-control').includes('no-cache'), '/index.html uses no-cache');
ok(headerFor('/sw.js', 'cache-control').includes('no-cache'), '/sw.js uses no-cache');
ok(headerFor('/sw.js', 'content-type').includes('javascript'), '/sw.js sets JS content-type');
ok(headerFor('/manifest.webmanifest', 'content-type').includes('application/manifest+json'),
  '/manifest.webmanifest sets manifest content-type');
ok(headerFor('/assets/fonts/(.*)', 'cache-control').includes('immutable'),
  'self-hosted fonts use long immutable caching');
const itemAtlasRule = vercel.headers.find((h) => h.source.includes('/assets/sprites/') && h.source.includes('items'));
ok(itemAtlasRule?.headers?.some((h) => h.key.toLowerCase() === 'cache-control'
  && h.value.includes('no-cache') && h.value.includes('must-revalidate')),
'item atlas JSON and PNG revalidate rather than serving stale HTTP-cached art');
ok(headerFor('/assets/sprites/(farmer.*|npc_.*)', 'cache-control').includes('max-age='),
  'non-atlas farmer and NPC sprites keep their long cache header');
ok(headerFor('/assets/icons/(.*)', 'cache-control').includes('max-age='),
  'app icons keep their long cache header');
eq(headerFor('/(.*)', 'x-content-type-options'), 'nosniff', 'sets X-Content-Type-Options: nosniff');

ok(has('.vercelignore'), '.vercelignore exists');
ok(read('.vercelignore').includes('tests') && read('.vercelignore').includes('docs'),
  '.vercelignore excludes tests and docs from deployment');

ok(has('.gitignore'), '.gitignore exists');
const gitignore = read('.gitignore');
ok(gitignore.includes('node_modules/') && gitignore.includes('.vercel/') && gitignore.includes('.DS_Store'),
  '.gitignore ignores common local/build artifacts');

ok(has('LICENSE'), 'LICENSE exists');
const license = read('LICENSE');
ok(license.includes('MIT License') && license.includes('Permission is hereby granted, free of charge'),
  'LICENSE is the MIT License');

ok(has('CHANGELOG.md'), 'CHANGELOG.md exists');
ok(read('CHANGELOG.md').includes(`[${pkg.version}]`), `CHANGELOG.md includes entry for v${pkg.version}`);

ok(has('.github/workflows/ci.yml'), 'CI workflow exists');
const ci = read('.github/workflows/ci.yml');
ok(ci.includes('npm test') && ci.includes('tools/contrast-audit.mjs') && ci.includes('tools/smoke-test.mjs')
  && ci.includes('tools/pwa-audit.mjs') && ci.includes('tools/item-art-audit.mjs'),
  'CI runs unit, contrast, smoke, PWA update, and item-art browser audits');

ok(has('.github/workflows/deploy.yml'), 'Vercel deploy workflow exists');
const deploy = read('.github/workflows/deploy.yml');
ok(deploy.includes('vercel deploy --prod') && deploy.includes('branches: [main]'),
  'deploy workflow targets production on push to main');

ok(has('tools/smoke-test.mjs'), 'Playwright smoke test script exists');
ok(!has('screenshots'), 'root screenshots/ directory moved into docs/screenshots/');
ok(has('docs/screenshots/phase10/overview.png') && has('docs/screenshots/phase11') && has('docs/screenshots/phase12'),
  'review screenshots live under docs/screenshots/');

const readme = read('README.md');
ok(readme.includes('Vercel') && readme.includes('Play as guest') && readme.includes('Pixelify Sans') && readme.includes('MIT'),
  'README covers Vercel deploy, guest start, font credit, and MIT license');
ok(!readme.includes('](screenshots/'), 'README has no stale screenshots/ links');

console.log(`DEPLOY & HYGIENE: ${checks} ASSERTIONS PASSED\n`);
