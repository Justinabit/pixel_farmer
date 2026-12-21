// Headless checks for the cutscene 3D projection module (Phase 22A).
// Pure math: camera basis, projection, pixel snapping, near plane, key tracks.
import assert from 'node:assert/strict';
import {
  createCamera, setCamera, project, toView, snapCamera, pixelsPerUnit,
  unitsPerPixel, nearestDepth, sampleCameraKeys, sampleLookKeys, ease, EASINGS
} from '../src/cutscene/projection.js';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const near = (a, b, msg, eps = 1e-6) => { assert.ok(Math.abs(a - b) <= eps, `${msg} (got ${a}, want ${b})`); checks++; };

console.log('--- cutscene projection (Phase 22A) -------------------------------');

const cam = createCamera();
setCamera(cam, 5, 2, 9, 5, 2, 0, 42);
// 1. Basis is orthonormal and right-handed for a straight-ahead camera.
near(cam.fx, 0, 'forward x'); near(cam.fy, 0, 'forward y'); near(cam.fz, -1, 'forward z');
near(cam.rx, 1, 'right x'); near(cam.rz, 0, 'right z');
near(cam.ux, 0, 'up x'); near(cam.uy, 1, 'up y'); near(cam.uz, 0, 'up z');
near(cam.rx * cam.ux + cam.ry * cam.uy + cam.rz * cam.uz, 0, 'right perpendicular to up');

// 2. A point straight ahead projects to the exact buffer centre.
const out = { x: 0, y: 0, depth: 0, scale: 0 };
ok(project(cam, 5, 2, 4, out), 'in-front point projects');
near(out.x, cam.cx, 'centre x'); near(out.y, cam.cy, 'centre y'); near(out.depth, 5, 'depth');
near(out.scale, pixelsPerUnit(cam, 5), 'scale is focal / depth');
near(out.scale * unitsPerPixel(cam, 5), 1, 'unitsPerPixel inverts pixelsPerUnit');

// 3. Focal length follows the vertical FOV: half-height at depth d is d*tan(fov/2).
const tanHalf = Math.tan((42 * Math.PI / 180) / 2);
ok(project(cam, 5, 2 + 5 * tanHalf, 4, out), 'top edge point projects');
near(out.y, 0, 'a point at depth*tan(fov/2) above the target lands on the top edge', 1e-6);

// 4. Right and up map to +x and -y on screen.
project(cam, 6, 2, 4, out); ok(out.x > cam.cx, 'world +x moves right on screen');
project(cam, 5, 3, 4, out); ok(out.y < cam.cy, 'world +y moves up on screen');

// 5. Behind the near plane returns null; toView reports negative depth.
ok(project(cam, 5, 2, 10, out) === null, 'point behind the camera is rejected');
const v = toView(cam, 5, 2, 10, {});
ok(v.vz < 0, 'toView gives negative depth for points behind the camera');

// 6. Perspective: farther points are smaller and closer to the centre.
const nearPt = { x: 0, y: 0, depth: 0, scale: 0 };
const farPt = { x: 0, y: 0, depth: 0, scale: 0 };
project(cam, 6, 3, 6, nearPt); project(cam, 6, 3, 2, farPt);
ok(nearPt.scale > farPt.scale, 'nearer objects have a larger pixels-per-unit scale');
ok(Math.abs(nearPt.x - cam.cx) > Math.abs(farPt.x - cam.cx), 'nearer offsets spread wider');

// 7. A pitched camera keeps an orthonormal, right-handed basis.
setCamera(cam, 2, 3.4, 8.6, 5.2, 1.2, 2.4, 50);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const r = [cam.rx, cam.ry, cam.rz], u = [cam.ux, cam.uy, cam.uz], f = [cam.fx, cam.fy, cam.fz];
near(dot(r, r), 1, 'right normalised'); near(dot(u, u), 1, 'up normalised'); near(dot(f, f), 1, 'forward normalised');
near(dot(r, u), 0, 'right ⟂ up'); near(dot(r, f), 0, 'right ⟂ forward'); near(dot(u, f), 0, 'up ⟂ forward');
const cross = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
near(dot(cross, r), 1, 'consistent basis (forward x up = right)');
ok(project(cam, 5.2, 1.2, 2.4, out) && Math.abs(out.x - cam.cx) < 1e-6 && Math.abs(out.y - cam.cy) < 1e-6,
  'the camera target always projects to the frame centre');

// 8. snapCamera puts the anchor on integer pixels without changing orientation or depth.
setCamera(cam, 1.53, 2.37, 8.63, 5.34, 1.51, 2.21, 42);
const before = project(cam, 5.3, 1.5, 2.2, { x: 0, y: 0, depth: 0, scale: 0 });
ok(Math.abs(before.x - Math.round(before.x)) > 0.01 || Math.abs(before.y - Math.round(before.y)) > 0.01,
  'unsnapped camera lands off the pixel grid');
const basis = [cam.rx, cam.fx, cam.ux, cam.focal];
const delta = snapCamera(cam, 5.3, 1.5, 2.2);
const after = project(cam, 5.3, 1.5, 2.2, { x: 0, y: 0, depth: 0, scale: 0 });
near(after.x, Math.round(after.x), 'snapped anchor x is an integer pixel', 1e-6);
near(after.y, Math.round(after.y), 'snapped anchor y is an integer pixel', 1e-6);
near(after.depth, before.depth, 'snap keeps the anchor depth', 1e-6);
near(delta.dx, Math.round(before.x) - before.x, 'snap reports the pixel delta', 1e-9);
near(cam.rx, basis[0], 'snap keeps the camera right axis'); near(cam.fx, basis[1], 'snap keeps forward');
near(cam.ux, basis[2], 'snap keeps up'); near(cam.focal, basis[3], 'snap keeps focal');
const settle = snapCamera(cam, 5.3, 1.5, 2.2);
ok(settle.dx === 0 && settle.dy === 0, 'a second snap is a no-op (idempotent)');

// 9. nearestDepth finds the closest point of a flat point list.
setCamera(cam, 5, 2, 9, 5, 2, 0, 42);
near(nearestDepth(cam, [2, 0, 1, 8, 2, 2, 5, 0, 7]), 2, 'nearestDepth picks the closest z');

// 10. Keyframe tracks: endpoints, easing and look interpolation.
const keys = [
  { t: 0, pos: [1, 2, 9], target: [5, 1, 2] },
  { t: 1, pos: [3, 2, 7], target: [5, 1, 2], ease: 'linear' }
];
const track = new Float64Array(6);
near(sampleCameraKeys(keys, 0, 42, track), 42, 'camera track returns the default fov');
near(track[0], 1, 'camera track start'); near(track[2], 9, 'camera track start z');
sampleCameraKeys(keys, 1, 42, track);
near(track[0], 3, 'camera track end'); near(track[2], 7, 'camera track end z');
sampleCameraKeys(keys, 0.5, 42, track);
near(track[0], 2, 'linear ease midpoint');
const eased = [{ t: 0, pos: [0, 0, 0], target: [0, 0, 0] }, { t: 1, pos: [1, 0, 0], target: [0, 0, 0], ease: 'outCubic' }];
sampleCameraKeys(eased, 0.5, 42, track);
near(track[0], EASINGS.outCubic(0.5), 'named easing shapes the segment');
sampleCameraKeys([{ t: 0, pos: [1, 1, 1], target: [0, 0, 0] }], 0.4, 45, track);
near(track[0], 1, 'single-key track holds its pose');
near(sampleCameraKeys([], 0.5, 44, track), 44, 'empty track falls back to the default fov');
near(ease('nope', 0.3), 0.3, 'unknown easing falls back to linear');
near(ease('inOutQuad', 2), 1, 'easing clamps above 1');
near(ease('inOutQuad', -1), 0, 'easing clamps below 0');

const look = { t: 0 };
sampleLookKeys([
  { t: 0, ambient: [0.2, 0.25, 0.4], lamp: 0, moon: 0.3 },
  { t: 1, ambient: [0.4, 0.35, 0.4], lamp: 1.2, moon: 0.1, ease: 'linear' }
], 0.5, look);
near(look.lamp, 0.6, 'look track lerps scalars');
near(look.ambient[0], 0.3, 'look track lerps array entries');
near(look.moon, 0.2, 'look track lerps downward too');
sampleLookKeys([{ t: 0, lamp: 0.8 }], 0.9, look);
near(look.lamp, 0.8, 'single-key look holds its values');

console.log(`CUTSCENE PROJECTION: ${checks} ASSERTIONS PASSED\n`);
