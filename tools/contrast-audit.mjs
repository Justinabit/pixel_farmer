#!/usr/bin/env node
// WCAG AA contrast auditor for Pixel Farmer's styles/theme.css token pairs.
// Usage: node tools/contrast-audit.mjs
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function loadThemeTokens(cssPath = resolve(ROOT, 'styles/theme.css')) {
  const css = readFileSync(cssPath, 'utf8');
  return Object.fromEntries(
    [...css.matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{6,8})/g)].map((m) => [m[1], m[2].toLowerCase()])
  );
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function relLum([r, g, b]) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(fgHex, bgHex) {
  const l1 = relLum(hexToRgb(fgHex));
  const l2 = relLum(hexToRgb(bgHex));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// Every foreground/background text pair rendered across Pixel Farmer's UI.
export const UI_PAIRS = [
  ['body / parchment', '--color-ink', '--color-parchment', 4.5],
  ['body / cream', '--color-ink', '--color-cream', 4.5],
  ['body / white', '--color-ink', '--color-white', 4.5],
  ['muted / parchment', '--color-wood-dark', '--color-parchment', 4.5],
  ['muted / cream', '--color-wood-dark', '--color-cream', 4.5],
  ['muted / white', '--color-wood-dark', '--color-white', 4.5],
  ['primary btn / gold', '--color-ink', '--color-gold', 4.5],
  ['primary btn hover / hay', '--color-ink', '--color-hay', 4.5],
  ['danger btn & warning', '--color-white', '--color-roof-2', 4.5],
  ['danger btn hover', '--color-white', '--color-roof-1', 4.5],
  ['danger-card btn', '--color-ink', '--color-cream', 4.5],
  ['disabled btn / stone-5', '--color-wood-1', '--color-stone-5', 4.5],
  ['panel-head h2', '--color-white', '--color-wood-2', 3.0],
  ['panel-sub / wood-2', '--color-cream', '--color-wood-2', 4.5],
  ['tab / wood-2', '--color-cream', '--color-wood-2', 4.5],
  ['tab active / gold', '--color-ink', '--color-gold', 4.5],
  ['hud-logo / wood-2', '--color-white', '--color-wood-2', 4.5],
  ['hud-chip / cream', '--color-ink', '--color-cream', 4.5],
  ['hud-chip gold', '--color-ink', '--color-gold', 4.5],
  ['hud-equipped hands-empty', '--color-ink', '--color-hay', 4.5],
  ['hud-sub / wood-1', '--color-cream', '--color-wood-1', 4.5],
  ['hud-hint / wood-1', '--color-gold', '--color-wood-1', 4.5],
  ['hud-goal / wood-1', '--color-white', '--color-wood-1', 4.5],
  ['hotbar-edit-bar', '--color-cream', '--color-wood-1', 4.5],
  ['hotbar slot / parchment', '--color-ink', '--color-parchment', 4.5],
  ['hotbar slot active / gold', '--color-ink', '--color-gold', 4.5],
  ['hotbar slot empty / shade', '--color-ink', '--color-parchment-shade', 4.5],
  ['hotbar slot depleted', '--color-wood-1', '--color-stone-5', 4.5],
  ['hotbar slot depleted count', '--color-roof-1', '--color-stone-5', 4.5],
  ['hotbar drop-target', '--color-ink', '--color-water-5', 4.5],
  ['field-error / parchment', '--color-roof-2', '--color-parchment', 4.5],
  ['req & trend.down / cream', '--color-roof-2', '--color-cream', 4.5],
  ['req / white', '--color-roof-2', '--color-white', 4.5],
  ['done & trend.up / cream', '--color-grass-1', '--color-cream', 4.5],
  ['done / white', '--color-grass-1', '--color-white', 4.5],
  ['inventory-equipped / parchment', '--color-grass-1', '--color-parchment', 4.5],
  ['inventory-hotbar-badge', '--color-ink', '--color-gold', 4.5],
  ['picker-clear / roof-2', '--color-white', '--color-roof-2', 4.5],
  ['toast / ink', '--color-cream', '--color-ink', 4.5],
  ['day-banner / cream', '--color-ink', '--color-cream', 4.5],
  ['canvas sign / wood-1', '--color-cream', '--color-wood-1', 4.5],
  ['canvas float default / outline', '--color-cream', '--color-outline', 4.5],
  ['canvas float cash / outline', '--color-gold', '--color-outline', 4.5],
  ['canvas float energy / outline', '--color-sprout', '--color-outline', 4.5],
  ['canvas float xp / outline', '--color-white', '--color-outline', 4.5],
  ['canvas preview ok / grass-1', '--color-white', '--color-grass-1', 4.5],
  ['canvas preview bad / roof-1', '--color-white', '--color-roof-1', 4.5],
  ['sprinkler-detail small / white', '--color-wood-1', '--color-white', 4.5]
];

export function runAudit() {
  const tokens = loadThemeTokens();
  const results = UI_PAIRS.map(([label, fg, bg, min]) => {
    const fgHex = tokens[fg];
    const bgHex = tokens[bg];
    if (!fgHex || !bgHex) throw new Error(`Missing token in ${label}: ${fg}=${fgHex}, ${bg}=${bgHex}`);
    const ratio = contrastRatio(fgHex, bgHex);
    return { label, fg, bg, fgHex, bgHex, min, ratio, pass: ratio >= min };
  });
  return results;
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const results = runAudit();
  const fails = results.filter((r) => !r.pass);
  for (const r of results) {
    const mark = r.pass ? 'PASS' : 'FAIL';
    console.log(`${mark}  ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min.toFixed(1)})  ${r.label.padEnd(32)}  ${r.fg} (${r.fgHex}) on ${r.bg} (${r.bgHex})`);
  }
  console.log(`\n${results.length - fails.length}/${results.length} pairs passed WCAG AA.`);
  if (fails.length) process.exit(1);
}
