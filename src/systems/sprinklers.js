// Sprinklers: a placed object that waters its four orthogonal neighbours
// every morning, at no energy cost. Pure state mutation, no DOM.

export const SPRINKLER_RANGE = Object.freeze([
  [0, -1], [1, 0], [0, 1], [-1, 0]
]);

/**
 * Water every tilled tile adjacent to a sprinkler. Returns the number of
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
      for (const [dx, dy] of SPRINKLER_RANGE) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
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
