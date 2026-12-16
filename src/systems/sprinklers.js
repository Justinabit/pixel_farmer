// Sprinklers: a placed object that waters its orthogonal neighbours
// every morning, at no energy cost. Pure state mutation, no DOM.

export const SPRINKLER_RANGE = Object.freeze([
  [0, -1], [1, 0], [0, 1], [-1, 0]
]);

/** Raw offsets covered by a sprinkler at its origin (0, 0). */
export function rangeOffsets() {
  return SPRINKLER_RANGE;
}

/** Candidate world tiles covered by a sprinkler placed at (x, y). */
export function coverageTiles(state, data, x, y) {
  const { cols, rows } = data.config.world;
  const out = [];
  for (const [dx, dy] of rangeOffsets()) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
    out.push({ x: nx, y: ny });
  }
  return out;
}

/**
 * Water every tilled tile covered by a sprinkler. Returns the number of
 * tiles that were dry and are now watered. Already-watered tiles are left
 * alone, so rain and sprinklers never double-count.
 */
export function water(state, data) {
  const { cols, rows } = data.config.world;
  let watered = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const tile = state.tiles[y * cols + x];
      if (!tile?.object || tile.object.kind !== 'sprinkler') continue;
      for (const { x: nx, y: ny } of coverageTiles(state, data, x, y)) {
        const neighbour = state.tiles[ny * cols + nx];
        if (neighbour?.tilled && !neighbour.watered) {
          neighbour.watered = true;
          watered++;
        }
      }
    }
  }
  return watered;
}
