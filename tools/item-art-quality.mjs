// Deterministic pixel-level metrics shared by item-art tests and the atlas tool.
// Kept in tools/ because the audit helper is not needed by the browser game.
export function inspectPixelSprite(sprite) {
  const { width, height, data } = sprite || {};
  if (!Number.isInteger(width) || !Number.isInteger(height)
    || !data || data.length !== width * height * 4) {
    throw new TypeError('Expected a sprite with integer dimensions and RGBA pixel data');
  }
  let opaque = 0, badAlpha = 0, edgePixels = 0;
  let minX = width, minY = height, maxX = -1, maxY = -1, sumX = 0, sumY = 0;
  let hash = 2166136261;
  for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data[i], 16777619) >>> 0;
  for (let i = 3; i < data.length; i += 4) {
    const alpha = data[i];
    if (alpha !== 0 && alpha !== 255) badAlpha++;
    if (alpha !== 255) continue;
    const index = (i - 3) / 4;
    const x = index % width, y = Math.floor(index / width);
    opaque++;
    minX = Math.min(minX, x);maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);maxY = Math.max(maxY, y);
    sumX += x;sumY += y;
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edgePixels++;
  }
  return {
    width, height, opaque, badAlpha, edgePixels,
    minX, minY, maxX, maxY,
    centerX: opaque ? (minX + maxX) / 2 : null,
    centerY: opaque ? (minY + maxY) / 2 : null,
    massX: opaque ? sumX / opaque : null,
    massY: opaque ? sumY / opaque : null,
    hash: hash.toString(16).padStart(8, '0')
  };
}

export function pixelSpriteQualityIssues(metrics, {
  width = 32, height = 32, margin = 1, centerTolerance = 4, massTolerance = 4
} = {}) {
  const issues = [];
  if (metrics.width !== width || metrics.height !== height) issues.push('dimensions');
  if (!metrics.opaque) issues.push('empty');
  if (metrics.badAlpha) issues.push('soft-alpha');
  if (metrics.edgePixels) issues.push('clipped');
  if (metrics.opaque && (metrics.minX < margin || metrics.minY < margin
    || metrics.maxX > width - 1 - margin || metrics.maxY > height - 1 - margin)) issues.push('tight-margin');
  if (metrics.opaque && (Math.abs(metrics.centerX - (width - 1) / 2) > centerTolerance
    || Math.abs(metrics.centerY - (height - 1) / 2) > centerTolerance)) issues.push('off-center-bounds');
  if (metrics.opaque && (Math.abs(metrics.massX - (width - 1) / 2) > massTolerance
    || Math.abs(metrics.massY - (height - 1) / 2) > massTolerance)) issues.push('off-center-mass');
  return issues;
}
