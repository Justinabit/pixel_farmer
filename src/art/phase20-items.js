// Approved Phase 20 original sample pixels. This is a code-only authoring source;
// the offline atlas generator bakes these 32x32 sprites into items.png.
import { createSpriteCache } from './surface.js';
import { OUTLINE_TOKEN, ramp } from './palette.js';

export const PHASE20_SAMPLES = Object.freeze([
  { id: 'fish:bluegill', name: 'Bluegill', file: 'bluegill.png', brief: 'Common pond fish' },
  { id: 'fish:goldenKoi', name: 'Golden Koi', file: 'golden-koi.png', brief: 'Legendary spring fish' },
  { id: 'rod:bamboo', name: 'Bamboo Rod', file: 'bamboo-rod.png', brief: 'Starter fishing rod' },
  { id: 'bait:lure', name: 'Spark Lure', file: 'spark-lure.png', brief: 'Legend-weighted bait' },
  { id: 'upgrade:axe:2', name: 'Steel Axe', file: 'steel-axe.png', brief: 'Axe tier 2' },
  { id: 'sprinkler:advanced', name: 'Advanced Sprinkler', file: 'advanced-sprinkler.png', brief: 'Tier 3 sprinkler' },
  { id: 'fiber', name: 'Fiber', file: 'fiber.png', brief: 'Gathered material' },
  { id: 'milk', name: 'Milk', file: 'milk.png', brief: 'Cow product' }
]);

export function createPhase20Art(C) {
  const ink = C(OUTLINE_TOKEN);
  const R = (material, shade) => ramp(C, material, shade);
  const cache = createSpriteCache(16);

  function make(id, draw) {
    return cache.get(`phase20|${id}`, 32, 32, (paint) => {
      const px = (x, y, color) => {
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 31 || y < 0 || y > 31) {
          throw new RangeError(`sample pixel clipped at ${x},${y} (${id})`);
        }
        paint(x, y, 1, 1, color);
      };
      const rect = (x, y, w, h, color) => {
        if (x < 0 || y < 0 || x + w > 32 || y + h > 32) throw new RangeError(`sample rectangle clipped (${id})`);
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px(xx, yy, color);
      };
      const line = (x0, y0, x1, y1, color) => {
        let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
        let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
        let error = dx + dy;
        for (;;) {
          px(x0, y0, color);
          if (x0 === x1 && y0 === y1) break;
          const twice = error * 2;
          if (twice >= dy) { error += dy; x0 += sx; }
          if (twice <= dx) { error += dx; y0 += sy; }
        }
      };
      const poly = (points, color) => {
        const minX = Math.min(...points.map(([x]) => x));
        const maxX = Math.max(...points.map(([x]) => x));
        const minY = Math.min(...points.map(([, y]) => y));
        const maxY = Math.max(...points.map(([, y]) => y));
        for (let y = minY; y < maxY; y++) for (let x = minX; x < maxX; x++) {
          let inside = false;
          for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
            const [xi, yi] = points[i], [xj, yj] = points[j];
            if ((yi > y + 0.5) !== (yj > y + 0.5)
              && x + 0.5 < (xj - xi) * (y + 0.5 - yi) / (yj - yi) + xi) inside = !inside;
          }
          if (inside) px(x, y, color);
        }
      };
      draw({ px, rect, line, poly });
    });
  }

  const drawBluegill = ({ px, poly, line }) => {
    // Compact sunfish profile, fan tail and a warm, barred belly.
    poly([[8, 14], [4, 10], [4, 15], [3, 18], [8, 17]], ink);
    poly([[7, 14], [5, 12], [5, 15], [4, 17], [7, 16]], R('roof', 3));
    poly([[9, 13], [11, 8], [14, 11], [17, 5], [20, 10], [24, 9], [27, 13], [23, 15]], ink);
    poly([[11, 12], [13, 9], [15, 12], [17, 7], [19, 11], [23, 10], [25, 13], [21, 14]], R('roof', 3));
    poly([[8, 13], [11, 10], [17, 9], [23, 10], [28, 13], [30, 15], [28, 18], [24, 21], [17, 22], [11, 20], [8, 17]], ink);
    poly([[9, 14], [12, 11], [17, 10], [23, 11], [27, 14], [29, 15], [27, 17], [23, 20], [17, 21], [12, 19], [9, 17]], R('water', 2));
    poly([[11, 13], [13, 11], [18, 11], [23, 12], [20, 14], [14, 15], [11, 15]], R('water', 4));
    poly([[12, 17], [17, 18], [23, 17], [25, 18], [22, 20], [17, 21], [12, 19]], R('roof', 3));
    poly([[18, 16], [21, 16], [23, 19], [21, 20], [19, 18]], ink);
    poly([[19, 16], [21, 17], [22, 19], [20, 18]], R('roof', 4));
    for (const [x, y] of [[15, 12], [18, 12], [21, 13]]) line(x, y, x - 1, 17, R('water', 1));
    line(25, 12, 25, 17, R('water', 1));
    px(27, 13, R('water', 0));px(28, 13, C('--color-white'));
    line(29, 16, 30, 16, R('water', 4));
    poly([[11, 19], [14, 19], [13, 23], [11, 22]], ink);
    poly([[12, 20], [13, 20], [12, 22]], R('roof', 4));
  };

  const drawGoldenKoi = ({ px, poly, line }) => {
    // Long ornamental body, split flowing tail, barbels and white/gold patches.
    poly([[9, 14], [5, 9], [3, 7], [4, 13], [2, 16], [4, 19], [3, 25], [7, 21], [10, 18]], ink);
    poly([[8, 15], [5, 11], [4, 9], [5, 14], [3, 16], [5, 18], [4, 22], [7, 19], [9, 17]], R('roof', 3));
    poly([[10, 14], [14, 10], [20, 8], [26, 9], [29, 12], [30, 15], [28, 18], [24, 21], [18, 22], [12, 20], [9, 17]], ink);
    poly([[11, 14], [15, 11], [20, 9], [26, 10], [28, 13], [29, 15], [27, 17], [23, 20], [18, 21], [13, 19], [10, 17]], C('--color-gold'));
    poly([[12, 14], [15, 12], [20, 10], [23, 11], [20, 13], [15, 15], [12, 15]], C('--color-hay'));
    poly([[22, 11], [26, 10], [28, 13], [27, 15], [23, 14]], C('--color-white'));
    poly([[14, 17], [18, 17], [21, 18], [20, 20], [16, 20], [13, 19]], R('roof', 4));
    poly([[16, 11], [18, 5], [20, 10], [23, 7], [24, 11]], ink);
    poly([[18, 9], [19, 7], [21, 10], [23, 9], [23, 11]], R('roof', 3));
    poly([[14, 19], [18, 21], [17, 25], [14, 23]], ink);
    poly([[15, 20], [17, 21], [16, 23]], R('roof', 3));
    px(27, 13, ink);px(28, 13, C('--color-white'));
    line(29, 17, 30, 18, ink);line(30, 18, 29, 19, R('wood', 1));
    px(21, 14, C('--color-white'));px(23, 17, C('--color-white'));px(25, 14, C('--color-white'));
  };

  const drawBambooRod = ({ px, rect, line, poly }) => {
    line(4, 28, 24, 5, ink);line(5, 28, 25, 5, ink);
    line(5, 27, 24, 6, R('wood', 2));line(6, 27, 24, 6, R('wood', 4));
    poly([[3, 27], [5, 25], [10, 22], [12, 24], [7, 29], [4, 30]], ink);
    poly([[4, 27], [6, 26], [9, 23], [10, 24], [6, 28], [4, 29]], R('wood', 1));
    line(8, 24, 10, 26, R('wood', 4));
    for (const [x, y] of [[11, 20], [15, 16], [19, 11], [22, 8]]) {
      rect(x, y, 2, 1, R('wood', 0));px(x, y, R('wood', 4));
    }
    px(18, 14, ink);px(19, 13, ink);px(20, 14, ink);px(19, 15, R('stone', 4));
    px(22, 9, ink);px(23, 8, ink);px(24, 9, ink);px(23, 10, R('stone', 4));
    line(25, 5, 27, 12, R('water', 1));line(27, 12, 27, 19, R('water', 1));
    line(27, 19, 26, 22, ink);line(26, 22, 24, 23, ink);line(24, 23, 23, 22, ink);
    px(25, 20, R('stone', 4));
  };

  const drawSparkLure = ({ px, rect, line, poly }) => {
    px(5, 14, ink);px(6, 13, ink);px(6, 15, ink);
    poly([[7, 11], [12, 9], [18, 12], [20, 15], [18, 18], [12, 20], [7, 17]], ink);
    poly([[8, 12], [12, 10], [17, 13], [18, 15], [17, 17], [12, 19], [8, 16]], R('roof', 3));
    poly([[9, 12], [12, 11], [15, 13], [12, 14], [9, 14]], C('--color-gold'));
    poly([[12, 15], [17, 15], [17, 17], [12, 18], [10, 16]], R('water', 3));
    px(10, 12, C('--color-white'));px(11, 12, C('--color-white'));
    px(14, 15, ink);px(15, 15, C('--color-white'));
    line(19, 14, 22, 11, ink);line(20, 14, 22, 12, R('stone', 4));
    poly([[22, 10], [25, 8], [28, 9], [27, 12], [24, 13]], ink);
    poly([[23, 10], [25, 9], [27, 10], [26, 12], [24, 12]], C('--color-gold'));
    px(25, 10, C('--color-white'));
    line(18, 18, 20, 21, ink);line(20, 21, 22, 24, ink);line(22, 24, 21, 27, ink);
    line(22, 24, 25, 24, ink);line(25, 24, 27, 26, ink);
    line(20, 22, 19, 24, R('stone', 4));line(22, 26, 20, 27, R('stone', 4));
    px(26, 4, C('--color-gold'));px(26, 6, C('--color-gold'));px(25, 5, C('--color-gold'));px(27, 5, C('--color-gold'));
    px(29, 14, C('--color-white'));
  };

  const drawSteelAxe = ({ px, rect, line, poly }) => {
    poly([[6, 23], [8, 21], [19, 6], [22, 7], [23, 9], [11, 26], [8, 28], [5, 27]], ink);
    poly([[8, 23], [10, 22], [19, 8], [21, 8], [21, 10], [10, 25], [7, 26]], R('wood', 2));
    line(8, 24, 19, 10, R('wood', 4));rect(9, 22, 3, 2, R('stone', 4));rect(10, 22, 1, 2, C('--color-white'));
    poly([[13, 8], [17, 4], [23, 4], [26, 6], [29, 6], [30, 10], [28, 13], [25, 15], [23, 13], [21, 10], [17, 9], [14, 12]], ink);
    poly([[15, 8], [18, 5], [23, 5], [26, 7], [28, 7], [29, 10], [27, 12], [25, 13], [23, 11], [21, 9], [17, 8], [15, 10]], R('stone', 3));
    poly([[17, 6], [22, 6], [25, 7], [22, 8], [18, 8]], R('stone', 5));
    poly([[26, 8], [28, 8], [29, 10], [27, 11], [26, 10]], R('water', 4));
    rect(16, 8, 2, 3, ink);rect(17, 8, 1, 2, R('wood', 3));line(27, 11, 25, 13, R('stone', 5));
  };

  const drawAdvancedSprinkler = ({ px, rect, line, poly }) => {
    poly([[14, 14], [18, 14], [19, 24], [23, 28], [21, 29], [16, 26], [11, 29], [9, 28], [13, 23]], ink);
    poly([[15, 16], [17, 16], [18, 23], [21, 27], [20, 27], [16, 24], [12, 27], [11, 27], [14, 23]], R('stone', 3));
    line(16, 17, 16, 24, R('stone', 5));
    poly([[8, 9], [8, 6], [11, 6], [11, 8], [14, 8], [14, 5], [18, 5], [18, 8], [21, 8], [21, 6], [24, 6], [24, 9], [26, 9], [26, 13], [23, 15], [9, 15], [6, 13], [6, 10]], ink);
    poly([[9, 10], [9, 8], [11, 8], [11, 10], [14, 10], [14, 7], [18, 7], [18, 10], [21, 10], [21, 8], [23, 8], [23, 10], [25, 10], [25, 12], [22, 14], [10, 14], [8, 12]], C('--color-gold'));
    rect(12, 10, 9, 3, R('water', 3));rect(13, 10, 7, 1, R('water', 5));
    poly([[4, 7], [6, 8], [5, 10], [3, 9]], ink);px(4, 8, R('water', 4));
    poly([[26, 7], [28, 6], [29, 8], [27, 10]], ink);px(28, 7, R('water', 4));
    poly([[4, 15], [6, 14], [7, 16], [5, 18]], ink);px(5, 15, R('water', 4));
    poly([[26, 15], [28, 14], [29, 16], [27, 18]], ink);px(28, 15, R('water', 4));
    rect(14, 14, 5, 2, R('wood', 1));rect(15, 14, 3, 1, C('--color-gold'));
  };

  const drawFiber = ({ px, rect, line, poly }) => {
    line(8, 27, 10, 8, ink);line(9, 27, 11, 8, R('foliage', 2));line(10, 25, 11, 9, R('foliage', 4));
    line(12, 27, 13, 4, ink);line(13, 27, 14, 5, R('foliage', 3));line(14, 25, 14, 6, R('foliage', 5));
    line(16, 27, 16, 7, ink);line(17, 27, 17, 8, R('foliage', 2));line(18, 24, 17, 9, R('foliage', 4));
    line(20, 27, 21, 6, ink);line(21, 27, 22, 7, R('foliage', 3));line(22, 24, 22, 8, R('foliage', 5));
    line(24, 27, 25, 11, ink);line(25, 27, 25, 12, R('foliage', 2));
    poly([[10, 12], [8, 8], [5, 7], [4, 9], [7, 12], [10, 14]], ink);
    poly([[9, 11], [7, 9], [5, 8], [6, 10], [9, 13]], R('foliage', 4));
    poly([[20, 15], [23, 10], [27, 9], [27, 12], [23, 16], [20, 18]], ink);
    poly([[21, 15], [24, 11], [26, 10], [25, 12], [22, 16]], R('foliage', 5));
    poly([[13, 19], [11, 16], [8, 16], [8, 18], [12, 21]], ink);
    poly([[12, 19], [10, 17], [9, 17], [12, 20]], R('foliage', 3));
    rect(9, 24, 17, 3, ink);rect(10, 24, 15, 2, C('--color-hay'));rect(11, 24, 12, 1, C('--color-cream'));
    px(16, 25, R('roof', 2));px(17, 25, R('roof', 2));
  };

  const drawMilk = ({ px, rect, line, poly }) => {
    poly([[12, 5], [20, 5], [20, 8], [23, 10], [26, 13], [27, 24], [25, 28], [7, 28], [5, 25], [6, 13], [9, 10], [12, 8]], ink);
    poly([[13, 7], [19, 7], [19, 9], [22, 11], [25, 14], [25, 24], [23, 26], [8, 26], [7, 24], [8, 14], [10, 11], [13, 9]], C('--color-white'));
    poly([[8, 14], [10, 12], [12, 12], [11, 24], [9, 24], [8, 22]], R('water', 4));
    poly([[20, 12], [23, 14], [24, 23], [22, 25], [20, 24]], R('water', 2));
    rect(12, 4, 8, 2, ink);rect(13, 3, 6, 3, R('water', 3));rect(14, 3, 4, 1, R('water', 5));
    rect(12, 9, 8, 2, ink);rect(13, 9, 6, 1, R('water', 4));
    rect(10, 16, 12, 6, ink);rect(11, 17, 10, 4, C('--color-cream'));
    poly([[12, 18], [14, 17], [16, 18], [15, 20], [12, 20]], R('wood', 1));
    px(19, 18, R('water', 3));px(19, 19, R('water', 3));rect(14, 24, 4, 1, C('--color-white'));
  };

  const drawEgg = ({ px, rect, line, poly }) => {
    // Cream-shelled egg with a tapered crown, warm speckles and a small glint.
    poly([[14, 3], [18, 3], [21, 6], [24, 11], [26, 17], [25, 23], [22, 27], [18, 29], [13, 29], [9, 27], [6, 23], [5, 18], [7, 12], [10, 7]], ink);
    poly([[14, 5], [18, 5], [20, 8], [23, 12], [24, 17], [23, 22], [21, 25], [18, 27], [13, 27], [10, 25], [8, 22], [7, 18], [9, 13], [11, 8]], C('--color-cream'));
    poly([[10, 13], [12, 9], [15, 8], [13, 18], [10, 22], [8, 20]], C('--color-white'));
    poly([[17, 10], [20, 12], [22, 17], [21, 21], [18, 23], [17, 18]], C('--color-hay'));
    px(14, 14, R('wood', 2));px(18, 16, R('wood', 3));px(14, 20, R('wood', 1));px(19, 23, R('wood', 2));
    px(12, 13, C('--color-white'));px(13, 13, C('--color-white'));
  };

  const draws = new Map([
    ['fish:bluegill', drawBluegill], ['fish:goldenKoi', drawGoldenKoi],
    ['rod:bamboo', drawBambooRod], ['bait:lure', drawSparkLure],
    ['upgrade:axe:2', drawSteelAxe], ['sprinkler:advanced', drawAdvancedSprinkler],
    ['fiber', drawFiber], ['milk', drawMilk], ['egg', drawEgg]
  ]);
  const entries = [...PHASE20_SAMPLES, { id: 'egg', name: 'Egg' }];
  const icons = new Map(entries.map((item) => [item.id, make(item.id, draws.get(item.id))]));
  return { icon: (id) => icons.get(id) || null, icons };
}
