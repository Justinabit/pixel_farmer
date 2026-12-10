// Reproducible original walk edits, using the project's standing art as source.
// No build step: run manually with node tools/farmer-walk.mjs after art changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { FakeCanvas, decodePNG, encodePNG } from './pixel-canvas.mjs';
import { WALK_POSES } from '../src/art/farmer-motion.js';

const root = new URL('../', import.meta.url);
const source = decodePNG(readFileSync(new URL('assets/sources/farmer-standing.png', root)));
const out = new FakeCanvas(); out.width = 64; out.height = 128;
const ctx = out.getContext('2d');
for (let row = 0; row < 4; row++) {
  for (let frame = 0; frame < 4; frame++) {
    const p = WALK_POSES[frame], x = frame * 16, y = row * 32;
    const side = row === 1 || row === 2;
    const direction = row === 1 || row === 3 ? -1 : 1;
    const copy = (sx, sy, w, h, dx, dy) =>
      ctx.drawImage(source, sx, row * 32 + sy, w, h, x + dx, y + dy, w, h);
    // Legs are behind the waist. Each stance pair retreats exactly six pixels
    // along the heading; the other boot lifts on its return stroke.
    const foot = (left) => {
      const sx = left ? 2 : 8, stride = left ? p.left : p.right;
      const lift = left ? p.leftLift : p.rightLift;
      const dx = side ? 5 + stride * direction : sx;
      const dy = side ? 26 - lift : 23 + stride * direction;
      copy(sx, 26, 6, 6, dx, dy);
    };
    foot(row !== 2); foot(row === 2);
    // Bib, seams and belt remain detailed. Body bounces without translating
    // the legs. Sleeves counter-swing; the shirt hem lags by a pixel.
    copy(4, 16, 8, 10, 4, 16 + p.bounce);
    copy(0, 17, 4, 8, 0, 17 + p.bounce + p.arm);
    copy(12, 17, 4, 8, 12, 17 + p.bounce - p.arm);
    copy(0, 0, 16, 16, 0, p.bounce);
    if (frame === 1 || frame === 3) copy(5, 24, 6, 1, 5, 25);
  }
}
writeFileSync(new URL('assets/sprites/farmer.png', root), encodePNG(out.width, out.height, out.data));
console.log('Wrote original 4-direction, 4-frame farmer walk.');

// Matching idle sheet: neutral, inhale, blink, inhale+blink. No new colors:
// eyelids use sampled face pixels, so the source palette stays authoritative.
const idle = new FakeCanvas(); idle.width = 64; idle.height = 128;
const ic = idle.getContext('2d');
const eyes = [[5, 10], [4], [11], []];
for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
  const x = col * 16, y = row * 32, bounce = col % 2 ? -1 : 0;
  ic.drawImage(source, 0, y + 24, 16, 8, x, y + 24, 16, 8);
  ic.drawImage(source, 0, y, 16, 24, x, y + bounce, 16, 24);
  if (bounce) ic.drawImage(source, 4, y + 23, 8, 1, x + 4, y + 23, 8, 1);
  if (col >= 2) for (const ex of eyes[row]) {
    const skinX = row === 1 ? 5 : row === 2 ? 10 : 7;
    ic.drawImage(source, skinX, y + 12, 1, 1, x + ex, y + 10 + bounce, 2, 2);
    // Lower eyelid is a single shaded pixel, not an opaque eye-sized patch.
    ic.drawImage(source, row === 1 ? 5 : row === 2 ? 10 : 4, y + 14,
      1, 1, x + ex, y + 11 + bounce, 2, 1);
  }
}
writeFileSync(new URL('assets/sprites/farmer_idle.png', root), encodePNG(idle.width, idle.height, idle.data));
