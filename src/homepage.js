// =============================================================================
// Animated pixel-art farm landing scene. All sprites are procedural pixel
// rects using ONLY @theme colors read via getComputedStyle().
// TODO: each draw*() helper is a place where a real art asset (parallax
// background layers, spritesheet) could replace the procedural drawing.
// =============================================================================

import { seededRandom, clamp } from './util.js';
import { readTheme, hexToRgb, alphaOf } from './theme.js';

export function createHomepage(canvas, settings) {
  const ctx = canvas.getContext('2d');
  let theme = readTheme();
  let W = 320, H = 180;
  const STILL_SCENE_TIME = 40;
  let t = STILL_SCENE_TIME;
  let last = 0;
  let raf = 0;
  let running = false;

  const C = (k) => theme[k] || theme['--color-ink'];
  const reduced = () => !!settings.reducedMotion ||
    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function outline(x, y, w, h, color, n = 1) {
    px(x, y, w, n, color); px(x, y + h - n, w, n, color);
    px(x, y, n, h, color); px(x + w - n, y, n, h, color);
  }
  function blend3(a, b, c, wa, wb, wc) {
    const A = hexToRgb(a), B = hexToRgb(b), Cc = hexToRgb(c);
    const sum = wa + wb + wc || 1;
    const r = Math.round((A.r * wa + B.r * wb + Cc.r * wc) / sum);
    const g = Math.round((A.g * wa + B.g * wb + Cc.g * wc) / sum);
    const bl = Math.round((A.b * wa + B.b * wb + Cc.b * wc) / sum);
    return `rgb(${r},${g},${bl})`;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const cw = Math.max(320, rect.width || window.innerWidth);
    const ch = Math.max(200, rect.height || window.innerHeight);
    W = 320;
    H = clamp(Math.round(320 * ch / cw), 140, 420);
    canvas.width = W;
    canvas.height = H;
    ctx.imageSmoothingEnabled = false;
    theme = readTheme();
    draw(reduced() ? STILL_SCENE_TIME : t);
  }

  // TODO: replace with a painted sky backdrop asset.
  function drawSky(cycle) {
    // cycle 0..1: night -> dawn/dusk -> day -> dusk -> night
    const light = (Math.sin(cycle * Math.PI * 2 - Math.PI / 2) + 1) / 2; // 0 night, 1 day
    const dayW = clamp((light - 0.2) / 0.55, 0, 1);
    const nightW = 1 - clamp((light - 0.05) / 0.5, 0, 1);
    const duskW = clamp(1 - Math.abs(light - 0.42) / 0.3, 0, 1) * 0.9;
    const sky = blend3(C('--color-sky-night'), C('--color-sky-dusk'), C('--color-sky-day'),
      nightW + 0.001, duskW, dayW + 0.001);
    px(0, 0, W, H, sky);

    // Stars
    if (nightW > 0.12) {
      for (let i = 0; i < 46; i++) {
        const sx = Math.floor(seededRandom(`star-x-${i}`) * W);
        const sy = Math.floor(seededRandom(`star-y-${i}`) * H * 0.55);
        const tw = 0.55 + 0.45 * Math.sin(t * 2 + i);
        px(sx, sy, 1, 1, alphaOf(C('--color-white'), nightW * tw));
        if (i % 9 === 0) px(sx + 1, sy, 1, 1, alphaOf(C('--color-white'), nightW * 0.6));
      }
    }

    // Sun / moon travelling an arc.
    const u = (t * 0.011) % 1;
    const cx = 24 + u * (W - 48);
    const horizon = Math.floor(H * 0.62);
    const cy = Math.floor(horizon - Math.sin(u * Math.PI) * (H * 0.46));
    const isDay = light > 0.45;
    const body = isDay ? C('--color-gold') : C('--color-white');
    const glow = isDay ? C('--color-sky-dusk') : C('--color-cream');
    px(cx - 9, cy - 4, 18, 8, alphaOf(glow, 0.35));
    // Stepped round discs stay crisp at low resolution. The moon's three
    // offset sky cutouts make a clean crescent instead of a rectangular bite.
    px(cx - 4, cy - 7, 8, 2, body);
    px(cx - 6, cy - 5, 12, 10, body);
    px(cx - 7, cy - 3, 14, 6, body);
    px(cx - 4, cy + 5, 8, 2, body);
    if (!isDay) {
      px(cx + 1, cy - 7, 5, 3, sky);
      px(cx + 3, cy - 4, 6, 8, sky);
      px(cx + 1, cy + 4, 5, 3, sky);
      px(cx - 4, cy - 4, 2, 2, alphaOf(C('--color-white'), 0.55));
    } else {
      px(cx - 4, cy - 3, 2, 2, alphaOf(C('--color-white'), 0.35));
      px(cx + 2, cy + 2, 2, 1, alphaOf(C('--color-white'), 0.28));
    }
    return { light, nightW, horizon, isDay };
  }

  // TODO: replace with parallax cloud sprite layers.
  function drawClouds() {
    for (let i = 0; i < 5; i++) {
      const speed = 1.6 + i * 0.55;
      const cw = 26 + (i % 3) * 10;
      const cy = 12 + i * 13 + Math.sin(t * 0.15 + i) * 2;
      const cx = (seededRandom(`cloud-${i}`) * (W + 80) + t * speed) % (W + 80) - 40;
      const col = alphaOf(C('--color-white'), 0.82);
      const shade = alphaOf(C('--color-sky-dusk'), 0.18);
      // Stepped, rounded puffs form a softer pixel silhouette than a flat bar.
      px(cx + 4, cy + 7, cw - 8, 6, shade);
      px(cx + 4, cy + 5, cw - 8, 7, col);
      px(cx + 2, cy + 8, cw - 4, 4, col);
      px(cx + 7, cy + 3, 9, 6, col);
      px(cx + 11, cy + 1, 15, 9, col);
      px(cx + 14, cy - 1, 9, 10, col);
      px(cx + 25, cy + 3, 8, 6, col);
      px(cx + cw - 6, cy + 6, 4, 5, col);
      px(cx + 7, cy + 11, cw - 16, 2, shade);
    }
  }

  // TODO: replace with painted hill layers.
  function drawHills(horizon) {
    for (let layer = 0; layer < 2; layer++) {
      const color = layer === 0 ? C('--color-grass-dark') : C('--color-grass');
      const shift = t * (layer === 0 ? 0.5 : 1.1);
      const amp = layer === 0 ? 9 : 6;
      const base = horizon - (layer === 0 ? 16 : 7);
      for (let x = 0; x < W; x += 2) {
        const h = Math.sin((x + shift) * 0.021 + layer * 1.7) * amp +
          Math.sin((x + shift) * 0.047 + layer) * (amp * 0.4);
        px(x, base + h, 2, H - base - h + 2, color);
      }
    }
  }

  // TODO: replace with a barn sprite.
  function drawBarn(horizon) {
    const bx = Math.floor(W * 0.69);
    const by = horizon - 31;
    const outlineCol = C('--color-outline');
    px(bx, by + 12, 46, 25, C('--color-red'));
    px(bx + 2, by + 14, 42, 21, C('--color-red'));
    outline(bx, by + 12, 46, 25, outlineCol, 2);
    // Shingled stepped roof with a small cupola.
    for (let i = 0; i < 5; i++) {
      px(bx - 3 + i * 3, by + 12 - i * 3, 52 - i * 6, 4, C('--color-wood-dark'));
      px(bx + i * 3, by + 12 - i * 3, 46 - i * 6, 1, C('--color-wood'));
    }
    px(bx + 20, by - 5, 8, 7, C('--color-wood-dark'));
    px(bx + 22, by - 4, 4, 4, C('--color-sky-day'));
    // Timber cross braces and a loft window.
    px(bx + 3, by + 15, 3, 20, C('--color-wood-dark'));
    px(bx + 40, by + 15, 3, 20, C('--color-wood-dark'));
    px(bx + 4, by + 17, 38, 2, C('--color-wood-dark'));
    px(bx + 7, by + 32, 31, 2, C('--color-wood-dark'));
    px(bx + 20, by + 15, 3, 7, C('--color-wood-dark'));
    px(bx + 24, by + 15, 3, 7, C('--color-wood-dark'));
    px(bx + 19, by + 17, 10, 6, C('--color-sky-day'));
    px(bx + 23, by + 17, 2, 6, C('--color-wood-dark'));
    // Hayloft window and a bale beside the door.
    px(bx + 4, by + 16, 10, 8, C('--color-hay'));
    px(bx + 5, by + 17, 8, 6, C('--color-gold'));
    px(bx + 6, by + 17, 2, 6, C('--color-cream'));
    px(bx + 4, by + 28, 10, 6, C('--color-hay'));
    px(bx + 5, by + 29, 8, 1, C('--color-wood'));
    px(bx + 5, by + 32, 8, 1, C('--color-wood'));
    // Split doors with iron hinges and a small latch.
    px(bx + 17, by + 22, 14, 15, C('--color-cream'));
    px(bx + 23, by + 22, 2, 15, C('--color-red'));
    px(bx + 17, by + 29, 14, 2, C('--color-red'));
    px(bx + 18, by + 25, 2, 2, C('--color-wood-dark'));
    px(bx + 28, by + 25, 2, 2, C('--color-wood-dark'));
    px(bx + 22, by + 29, 2, 2, C('--color-gold'));
    // Chimney and a short smoke stack.
    px(bx + 35, by + 4, 6, 10, C('--color-wood-dark'));
    px(bx + 36, by + 5, 4, 8, C('--color-stone-3'));
    px(bx + 35, by + 3, 6, 2, C('--color-stone-1'));
  }

  // TODO: replace with a fence sprite strip.
  function drawFence(horizon) {
    for (let x = -4; x < W + 8; x += 12) {
      px(x, horizon - 6, 2, 9, C('--color-wood-dark'));
      px(x - 1, horizon - 7, 4, 2, C('--color-cream'));
    }
    px(0, horizon - 4, W, 2, C('--color-wood'));
    px(0, horizon - 1, W, 2, C('--color-wood-dark'));
  }

  // TODO: replace with a swaying crop spritesheet row.
  function drawCropRows(horizon) {
    const rows = [
      { y: horizon + 8, count: 16, size: 3, colors: ['--color-leaf', '--color-gold'] },
      { y: horizon + 20, count: 13, size: 4, colors: ['--color-sprout', '--color-hay'] },
      { y: horizon + 36, count: 10, size: 6, colors: ['--color-leaf', '--color-orange'] },
      { y: horizon + 58, count: 8, size: 8, colors: ['--color-grass-dark', '--color-gold'] }
    ];
    rows.forEach((row, r) => {
      px(0, row.y + row.size, W, 3, alphaOf(C('--color-soil'), 0.55));
      const gap = W / row.count;
      for (let i = 0; i < row.count; i++) {
        const sway = Math.round(Math.sin(t * 1.7 + i * 0.8 + r) * 1.3);
        const cx = Math.floor(i * gap + gap / 2) + sway;
        const col = C(row.colors[i % row.colors.length]);
        const s = row.size;
        px(cx - 1, row.y - s, 2, s + 2, C('--color-grass-dark'));
        px(cx - 3, row.y - s + 1, 3, 2, col);
        px(cx + 1, row.y - s + 3, 3, 2, col);
        if (s > 4) px(cx - 2, row.y - s - 2, 4, 3, col);
        px(cx - 1, row.y + 1, 3, 2, C('--color-soil-dark'));
      }
    });
  }

  // TODO: replace with a bird spritesheet / flight path asset.
  function drawBirds() {
    const phase = (t / 19) % 1;
    if (phase > 0.42) return;
    const p = phase / 0.42;
    const bx = -20 + p * (W + 50);
    const by = Math.floor(H * 0.2 + Math.sin(t * 0.8) * 6);
    for (let i = 0; i < 4; i++) {
      const x = bx + i * 9;
      const y = by + (i % 2) * 4;
      const flap = Math.sin(t * 7 + i) > 0 ? 0 : 1;
      px(x, y, 2, 1, C('--color-ink'));
      px(x + 2, y - 1 - flap, 2, 1, C('--color-ink'));
      px(x + 4, y - 2 - flap, 2, 1, C('--color-ink'));
      px(x + 4, y - 1, 2, 1, C('--color-ink'));
    }
  }

  function drawForeground(horizon) {
    px(0, horizon, W, H - horizon, C('--color-grass'));
    for (let x = 0; x < W; x += 5) {
      const h = seededRandom(`fg-${x}`);
      if (h > 0.72) px(x, horizon + 2 + h * 8, 1, 3, C('--color-grass-dark'));
    }
  }

  function draw(time) {
    t = time;
    const cycle = (t * 0.009) % 1;
    const { nightW, horizon } = drawSky(cycle);
    drawClouds();
    drawHills(horizon);
    drawBirds();
    drawForeground(horizon);
    drawBarn(horizon);
    drawFence(horizon);
    drawCropRows(horizon);
    // Subtle global day/night tint (derived from a theme color + alpha).
    if (nightW > 0.02) px(0, 0, W, H, alphaOf(C('--color-sky-night'), nightW * 0.3));
    // Bottom framing band keeps the login card legible on tall screens.
    px(0, H - 3, W, 3, C('--color-wood-dark'));
  }

  function frame(ts) {
    if (!running) return;
    if (reduced()) {
      draw(STILL_SCENE_TIME);
      raf = 0;
      return;
    }
    const dt = Math.min(0.1, (ts - last) / 1000 || 0);
    last = ts;
    draw(t + dt);
    raf = requestAnimationFrame(frame);
  }

  function setRunning(v) {
    if (v === running) { if (v) refresh(); return; }
    running = v;
    if (v) {
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    } else {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function refresh() {
    theme = readTheme();
    if (!running) { draw(reduced() ? STILL_SCENE_TIME : t); return; }
    if (reduced()) { draw(STILL_SCENE_TIME); if (raf) cancelAnimationFrame(raf); raf = 0; return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }

  window.addEventListener('resize', resize);
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  mq?.addEventListener?.('change', refresh);

  resize();
  return { resize, refresh, setRunning, isRunning: () => running };
}
