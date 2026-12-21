// =============================================================================
// Cutscene 3D projection (Phase 22): a tiny hand-written perspective camera
// used by the HD-2D farmhouse interior diorama. Pure math, DOM-free and
// allocation-free per call: every function writes into plain objects supplied
// by the caller so the render loop stays garbage-free.
//
// World units are farm tiles (1 unit = 1 tile = 16 art pixels outdoors):
//   +x right (east), +y up, +z toward the viewer (south / room front).
// The camera looks along `forward`; `focal` converts view-space units to
// buffer pixels: focal = (height / 2) / tan(fov / 2).
//
// Pixel snapping: `snapCamera` nudges the camera along its own right/up axes
// so that a chosen world anchor lands on a whole buffer pixel. The room
// renderer then rasterises every polygon with integer pixel centres, so a
// moving camera steps cleanly instead of shimmering.
// =============================================================================

export const CUTSCENE_BUFFER = Object.freeze({ width: 320, height: 180 });
export const CUTSCENE_CAMERA = Object.freeze({ near: 0.12, far: 48, fov: 42 });

const DEG = Math.PI / 180;

/**
 * Low-res buffer size for a viewport, in art pixels. Landscape uses 320x180;
 * portrait keeps the same 180 px short side (so the horizontal framing and
 * focal length are identical) and grows taller up to 400 px. An integer scale
 * then fills the viewport, so the blit is always crisp.
 */
export function cutsceneBuffer(cssW, cssH) {
  const w = Math.max(1, Number(cssW) || 1);
  const h = Math.max(1, Number(cssH) || 1);
  if (w >= h) return { width: CUTSCENE_BUFFER.width, height: CUTSCENE_BUFFER.height };
  return { width: CUTSCENE_BUFFER.height, height: Math.min(400, Math.max(CUTSCENE_BUFFER.height, Math.round((CUTSCENE_BUFFER.height * h) / w))) };
}

/** Largest integer CSS-pixel scale that fits the buffer inside the viewport. */
export function cutsceneScale(bufW, bufH, cssW, cssH) {
  return Math.max(1, Math.floor(Math.min((Number(cssW) || 1) / bufW, (Number(cssH) || 1) / bufH)));
}

export function createCamera(width = CUTSCENE_BUFFER.width, height = CUTSCENE_BUFFER.height) {
  return {
    // position and look-at target
    px: 0, py: 1.5, pz: 6, tx: 5, ty: 1.5, tz: 2,
    // orthonormal basis: right, up, forward
    rx: 1, ry: 0, rz: 0,
    ux: 0, uy: 1, uz: 0,
    fx: 0, fy: 0, fz: -1,
    fov: CUTSCENE_CAMERA.fov,
    width, height, cx: width / 2, cy: height / 2,
    // FOV is defined on the SHORT axis so portrait keeps the same horizontal
    // framing as landscape and simply reveals more above and below.
    focal: (Math.min(width, height) / 2) / Math.tan((CUTSCENE_CAMERA.fov * DEG) / 2),
    near: CUTSCENE_CAMERA.near,
    far: CUTSCENE_CAMERA.far
  };
}

/** Rebuild the camera basis and focal length for a position/target/fov. */
export function setCamera(cam, px, py, pz, tx, ty, tz, fovDeg = cam.fov, width = cam.width, height = cam.height) {
  cam.px = px; cam.py = py; cam.pz = pz;
  cam.tx = tx; cam.ty = ty; cam.tz = tz;
  let fx = tx - px, fy = ty - py, fz = tz - pz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;
  cam.fx = fx; cam.fy = fy; cam.fz = fz;
  // right = normalize(forward x worldUp) with worldUp = (0, 1, 0)
  let rx = -fz, ry = 0, rz = fx;
  let rl = Math.hypot(rx, rz);
  if (rl < 1e-6) { rx = 1; rz = 0; rl = 1; } // degenerate look straight up/down
  rx /= rl; rz /= rl;
  cam.rx = rx; cam.ry = ry; cam.rz = rz;
  // up = right x forward
  cam.ux = ry * fz - rz * fy;
  cam.uy = rz * fx - rx * fz;
  cam.uz = rx * fy - ry * fx;
  cam.fov = fovDeg;
  cam.width = width; cam.height = height;
  cam.cx = width / 2; cam.cy = height / 2;
  cam.focal = (Math.min(width, height) / 2) / Math.tan((fovDeg * DEG) / 2);
  return cam;
}

/** World point -> view space (x right, y up, z forward depth). Writes `out`. */
export function toView(cam, x, y, z, out) {
  const dx = x - cam.px, dy = y - cam.py, dz = z - cam.pz;
  out.vx = dx * cam.rx + dy * cam.ry + dz * cam.rz;
  out.vy = dx * cam.ux + dy * cam.uy + dz * cam.uz;
  out.vz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  return out;
}

/**
 * Project a world point into buffer pixels. Writes { x, y, depth, scale } to
 * `out` and returns it, or returns null when the point is behind the near
 * plane (`scale` is pixels per world unit at that depth).
 */
export function project(cam, x, y, z, out) {
  const dx = x - cam.px, dy = y - cam.py, dz = z - cam.pz;
  const vz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  if (vz <= cam.near) return null;
  const inv = cam.focal / vz;
  out.x = cam.cx + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * inv;
  out.y = cam.cy - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * inv;
  out.depth = vz;
  out.scale = inv;
  return out;
}

/** Pixels per world unit at a given view depth. */
export function pixelsPerUnit(cam, depth) {
  return cam.focal / Math.max(cam.near, depth);
}

/** World units covered by one buffer pixel at a given view depth. */
export function unitsPerPixel(cam, depth) {
  return Math.max(cam.near, depth) / cam.focal;
}

/**
 * Shift the camera (position and target together) along its own right/up axes
 * so that the world anchor projects onto an exact integer buffer pixel. The
 * camera keeps its orientation and depth, so only the raster alignment moves.
 * Returns the pixel delta that was applied (for tests/diagnostics).
 */
export function snapCamera(cam, ax, ay, az) {
  const dx = ax - cam.px, dy = ay - cam.py, dz = az - cam.pz;
  const vz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
  if (vz <= cam.near) return { dx: 0, dy: 0 };
  const sx = cam.cx + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * (cam.focal / vz);
  const sy = cam.cy - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * (cam.focal / vz);
  const rdx = Math.round(sx) - sx;
  const rdy = Math.round(sy) - sy;
  if (Math.abs(rdx) < 1e-9 && Math.abs(rdy) < 1e-9) return { dx: 0, dy: 0 };
  // Moving the camera +right by d moves the anchor -d*focal/vz pixels in x;
  // moving the camera +up by d moves the anchor +d*focal/vz pixels in y.
  const moveRight = (-rdx * vz) / cam.focal;
  const moveUp = (rdy * vz) / cam.focal;
  const mx = cam.rx * moveRight + cam.ux * moveUp;
  const my = cam.ry * moveRight + cam.uy * moveUp;
  const mz = cam.rz * moveRight + cam.uz * moveUp;
  cam.px += mx; cam.py += my; cam.pz += mz;
  cam.tx += mx; cam.ty += my; cam.tz += mz;
  return { dx: rdx, dy: rdy };
}

/** Distance from the camera position to a world point (tile units). */
export function cameraDistance(cam, x, y, z) {
  return Math.hypot(x - cam.px, y - cam.py, z - cam.pz);
}

/** Smallest view-space depth among a flat [x,y,z, x,y,z, ...] point list. */
export function nearestDepth(cam, points) {
  let best = Infinity;
  for (let i = 0; i + 2 < points.length; i += 3) {
    const dx = points[i] - cam.px, dy = points[i + 1] - cam.py, dz = points[i + 2] - cam.pz;
    const vz = dx * cam.fx + dy * cam.fy + dz * cam.fz;
    if (vz < best) best = vz;
  }
  return best;
}

// ---- small easing helpers shared by the camera director --------------------

export const EASINGS = Object.freeze({
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2
});

export function ease(name, t) {
  const fn = EASINGS[name] || EASINGS.linear;
  return fn(Math.max(0, Math.min(1, t)));
}

/**
 * Sample a keyframed camera track at progress p (0..1).
 * Keys: [{ t, pos:[x,y,z], target:[x,y,z], fov?, ease? }]. The ease of the
 * key at the END of a segment shapes that segment. Writes [px,py,pz,tx,ty,tz]
 * into `out` (length 6) and returns the fov.
 */
export function sampleCameraKeys(keys, p, defaultFov, out) {
  if (!Array.isArray(keys) || !keys.length) return defaultFov;
  if (keys.length === 1) {
    const k = keys[0];
    for (let i = 0; i < 3; i++) { out[i] = k.pos[i]; out[i + 3] = k.target[i]; }
    return k.fov ?? defaultFov;
  }
  const t = Math.max(0, Math.min(1, p));
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const span = Math.max(1e-9, b.t - a.t);
  const k = ease(b.ease || 'inOutSine', (t - a.t) / span);
  for (let j = 0; j < 3; j++) {
    out[j] = a.pos[j] + (b.pos[j] - a.pos[j]) * k;
    out[j + 3] = a.target[j] + (b.target[j] - a.target[j]) * k;
  }
  const fa = a.fov ?? defaultFov, fb = b.fov ?? defaultFov;
  return fa + (fb - fa) * k;
}

/** Sample a keyframed light/look track (numeric fields lerped, arrays by index). */
export function sampleLookKeys(keys, p, out) {
  if (!Array.isArray(keys) || !keys.length) return out;
  if (keys.length === 1) return Object.assign(out, keys[0]);
  const t = Math.max(0, Math.min(1, p));
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const span = Math.max(1e-9, b.t - a.t);
  const k = ease(b.ease || 'inOutSine', (t - a.t) / span);
  for (const key of Object.keys(b)) {
    if (key === 't' || key === 'ease') continue;
    const va = a[key], vb = b[key];
    if (typeof vb === 'number' && typeof va === 'number') out[key] = va + (vb - va) * k;
    else if (Array.isArray(vb) && Array.isArray(va)) {
      const arr = out[key] || (out[key] = []);
      for (let j = 0; j < vb.length; j++) arr[j] = (va[j] ?? 0) + ((vb[j] ?? 0) - (va[j] ?? 0)) * k;
    } else out[key] = vb;
  }
  return out;
}
