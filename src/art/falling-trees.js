// Original scenery, tipped around the existing trunk base. Nearest-neighbour
// rasterisation produces whole ART pixels, unlike rotating the live canvas.
// Cached frames also work on the small headless Canvas subset (pixel copies).
import { createCanvas } from './surface.js';
import { TREE_FALL } from '../systems/world-fx.js';

export function fallMatrix(direction, frame) {
  const t = Math.max(0, Math.min(TREE_FALL.frames - 1, frame)) / (TREE_FALL.frames - 1);
  const angle = t * t * Math.PI / 2; // acceleration, not equal-angle spinning
  const cos = Math.cos(angle), sin = Math.sin(angle);
  if (direction === 'left' || direction === 'right') {
    const sign = direction === 'left' ? -1 : 1;
    return { a: cos, b: sin * sign, c: -sin * sign, d: cos };
  }
  // North/south falls foreshorten in a top-down view rather than rotating to
  // an unrelated east/west heading. South passes over the base and lies below.
  let depth = direction === 'up' ? 0.65 + 0.35 * cos : cos - 0.65 * sin;
  if (Math.abs(depth) < 0.025) depth = depth < 0 ? -0.025 : 0.025;
  return { a: 1, b: 0, c: 0, d: depth };
}

export function createFallingTreeArt(sprites) {
  const cache = new Map();
  function frame(variant, season, direction, index) {
    const key = `${variant}|${season}|${direction}|${index}`;
    if (cache.has(key)) return cache.get(key);
    const parts = sprites.objectParts('tree', variant, false, season);
    const source = createCanvas(32, 44), sc = source.getContext('2d');
    sc.drawImage(parts.base, 0, 0, 32, 44, 0, 0, 32, 44);
    if (parts.canopy) sc.drawImage(parts.canopy, 0, 0, parts.canopy.width, parts.canopy.height);
    const canvas = createCanvas(96, 96), ctx = canvas.getContext('2d');
    const m = fallMatrix(direction, index), det = m.a * m.d - m.b * m.c;
    const corners = [[-16, -44], [16, -44], [-16, 0], [16, 0]]
      .map(([x, y]) => ({ x: m.a * x + m.c * y, y: m.b * x + m.d * y }));
    const bounds = {
      x: Math.floor(Math.min(...corners.map(p => p.x))),
      y: Math.floor(Math.min(...corners.map(p => p.y))),
      right: Math.ceil(Math.max(...corners.map(p => p.x))),
      bottom: Math.ceil(Math.max(...corners.map(p => p.y)))
    };
    const fast = typeof sc.getImageData === 'function' && typeof ctx.putImageData === 'function';
    const input = fast ? sc.getImageData(0, 0, 32, 44).data : null;
    const output = fast ? ctx.createImageData(96, 96) : null;
    for (let y = Math.max(0, 48 + bounds.y); y < Math.min(96, 48 + bounds.bottom); y++) {
      for (let x = Math.max(0, 48 + bounds.x); x < Math.min(96, 48 + bounds.right); x++) {
        const px = x - 48 + 0.5, py = y - 48 + 0.5;
        const sx = Math.floor((m.d * px - m.c * py) / det + 16);
        const sy = Math.floor((-m.b * px + m.a * py) / det + 44);
        if (sx < 0 || sy < 0 || sx >= 32 || sy >= 44) continue;
        if (fast) {
          const src = (sy * 32 + sx) * 4, dst = (y * 96 + x) * 4;
          output.data[dst] = input[src]; output.data[dst + 1] = input[src + 1];
          output.data[dst + 2] = input[src + 2]; output.data[dst + 3] = input[src + 3];
        } else ctx.drawImage(source, sx, sy, 1, 1, x, y, 1, 1);
      }
    }
    if (fast) ctx.putImageData(output, 0, 0);
    const result = { canvas, bounds };
    cache.set(key, result);
    if (cache.size > 64) cache.delete(cache.keys().next().value);
    return result;
  }
  return { frame, cache };
}
