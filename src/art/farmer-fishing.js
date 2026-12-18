// Phase 15 cast-animation sheet: layout, poses and offline authoring for
// assets/sprites/farmer_fishing.png (original art, 16x32 frames).
//
// Columns: 0 hold (rod out over the water) · 1 windup · 2 cast forward · 3 reel
// Rows:    0 down · 1 left · 2 right · 3 up  (same order as the walking sheet)
//
// The body is composed from the approved farmer-standing source exactly like
// the tool sheet; only the arm grip and lean change per pose. The rod itself
// is the 32px inventory icon drawn at the grip by the renderer.

export const FISHING_SHEET = Object.freeze({
  src: './assets/sprites/farmer_fishing.png',
  width: 64, height: 128,
  frameW: 16, frameH: 32,
  cols: 4, rows: 4
});

export const FISHING_COLS = Object.freeze({ hold: 0, windup: 1, cast: 2, reel: 3 });

/** Grip coordinates inside the 16x32 frame for each pose and direction. */
export function fishingPose(dir, phase) {
  const p = Math.max(0, Math.min(3, Math.floor(phase)));
  const hands = {
    down: [[13, 20], [12, 13], [13, 24], [13, 19]],
    left: [[5, 20], [4, 12], [2, 23], [5, 19]],
    right: [[11, 20], [12, 13], [14, 23], [11, 19]],
    up: [[13, 18], [14, 11], [13, 22], [13, 17]]
  };
  const d = hands[dir] ? dir : 'down';
  return { hand: { x: hands[d][p][0], y: hands[d][p][1] }, lean: [0, -1, 1, 0][p] };
}

/** Source rect of a frame inside the sheet. */
export function fishingBodyFrame(dir, phase) {
  const rows = { down: 0, left: 1, right: 2, up: 3 };
  const row = rows[dir] ?? 0;
  const col = Math.max(0, Math.min(3, Math.floor(phase)));
  return { sx: col * 16, sy: row * 32, sw: 16, sh: 32 };
}

/**
 * Compose one 16x32 fishing pose from the standing source at `sy`.
 * Every pixel is copied from the approved source; arms are stepped lines.
 */
export function composeFishingBody(ctx, source, sy, dir, phase, dx = 0, dy = 0) {
  const pose = fishingPose(dir, phase);
  const copy = (x, y, w, h, tx, ty) => ctx.drawImage(source, x, sy + y, w, h,
    dx + tx, dy + ty, w, h);
  copy(2, 26, 12, 6, 2, 26); // boots stay fixed
  copy(4, 16, 8, 10, 4, 16 + pose.lean);
  copy(0, 0, 16, 16, 0, pose.lean);
  const arm = (sx, sy0, hx, hy) => {
    const n = Math.max(Math.abs(hx - sx), Math.abs(hy - sy0), 1);
    for (let i = 0; i <= n; i++) {
      const x = Math.round(sx + (hx - sx) * i / n);
      const y = Math.round(sy0 + (hy - sy0) * i / n);
      ctx.drawImage(source, 0, 19, 1, 1, dx + x - 1, dy + y - 1, 3, 3);
      ctx.drawImage(source, 2, 19, 1, 1, dx + x, dy + y, 1, 1);
    }
    ctx.drawImage(source, 7, 12, 1, 1, dx + hx - 1, dy + hy, 3, 2);
  };
  const h = pose.hand;
  arm(dir === 'left' ? 4 : 11, 18 + pose.lean, h.x, h.y);
  // Second hand meets the grip (two hands on a casting rod).
  arm(dir === 'left' ? 10 : 4, 19 + pose.lean,
    Math.max(2, h.x + (dir === 'left' ? 2 : -2)), Math.min(30, h.y + 2));
  return pose;
}
