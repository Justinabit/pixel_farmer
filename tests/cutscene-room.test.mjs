// Phase 22C: the farmhouse diorama renderer + its authored art.
// Headless: theme tokens from styles/theme.css, data/cutscenes.json for the
// room geometry, camera keys and look tracks. Verifies the art core (textures,
// sprites, the 64x192 sleep sheet) and that the renderer produces varied,
// lit interior frames for the four approved looks, is deterministic, and never
// throws on missing inputs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { decodePNG } from '../tools/pixel-canvas.mjs';
import {
  SLEEP_SHEET, SLEEP_POSES, sleepPalette, floorTexture, rugTexture, backWallTexture, calendarWallTexture, sideWallTexture,
  ceilingTexture, bedSprite, sleepFrame, nightstandSprite
} from '../src/cutscene/room-art.js';
import { createDiorama, createStage } from '../src/cutscene/room.js';
import { cutsceneBuffer, cutsceneScale } from '../src/cutscene/projection.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

console.log('--- sleep cutscene diorama (Phase 22C) ---------------------------');

const theme = Object.fromEntries([...read('styles/theme.css').matchAll(/(--color-[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
const C = (t) => theme[t] || theme['--color-ink'];
const files = ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'helper', 'animals', 'festivals', 'whatsnew', 'cutscenes'];
const raw = Object.fromEntries(files.map((n) => [n, JSON.parse(read(`data/${n}.json`))]));
const data = buildData(raw);
const cs = data.cutscenes;
const room = cs.room;
const P = sleepPalette(C);

// ---- 1. the precached sleep sheet ------------------------------------------
const sheetPath = join(root, SLEEP_SHEET.src.replace(/^\.\//, ''));
ok(existsSync(sheetPath), `${SLEEP_SHEET.src} exists`);
const png = readFileSync(sheetPath);
const img = decodePNG(png);
eq(img.width, SLEEP_SHEET.width, 'sleep sheet width matches SLEEP_SHEET');
eq(img.height, SLEEP_SHEET.height, 'sleep sheet height matches SLEEP_SHEET');
eq(SLEEP_SHEET.cols * SLEEP_SHEET.frameW, img.width, 'sleep sheet columns fill the width');
eq(SLEEP_SHEET.rows * SLEEP_SHEET.frameH, img.height, 'sleep sheet rows fill the height');
eq(SLEEP_SHEET.frameW, 16, 'sleep frames are 16px wide like farmer.png');
eq(SLEEP_SHEET.frameH, 32, 'sleep frames are 32px tall like farmer.png');
ok(SLEEP_SHEET.width * SLEEP_SHEET.height * 4 < 64 * 1024, 'sleep sheet stays small (8 KB-ish PNG)');
ok(png.length < 8 * 1024, `sleep sheet file is under 8 KB (${png.length} bytes)`);

// Every named pose has a distinct, non-empty 16x32 frame with transparent margins.
const poseNames = Object.keys(SLEEP_POSES).flatMap((g) => Object.keys(SLEEP_POSES[g]).map((p) => `${g}.${p}`));
const seenCells = new Set();
let totalPixels = 0;
for (const group of Object.keys(SLEEP_POSES)) {
  for (const pose of Object.keys(SLEEP_POSES[group])) {
    const [col, row] = SLEEP_POSES[group][pose];
    ok(col >= 0 && col < SLEEP_SHEET.cols && row >= 0 && row < SLEEP_SHEET.rows, `${group}.${pose} cell is inside the sheet`);
    const key = `${col},${row}`;
    ok(!seenCells.has(key), `${group}.${pose} has its own cell (${key} unused)`);
    seenCells.add(key);
    const frame = sleepFrame(P, col, row);
    eq(frame.w, 16, `${group}.${pose} frame is 16px wide`);
    eq(frame.h, 32, `${group}.${pose} frame is 32px tall`);
    let opaque = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
      const v = frame.data[y * 16 + x];
      if (v >>> 24) {
        opaque++;
        ok(!((x === 0 || x === 15) && (y === 0 || y === 31)), `${group}.${pose} leaves the corners transparent`);
      }
    }
    ok(opaque > 30, `${group}.${pose} draws a readable body (${opaque} px)`);
    totalPixels += opaque;
    // The sheet PNG's cell equals the in-memory drawing (the sheet is generated from it).
    let mismatch = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) {
      const v = frame.data[y * 16 + x];
      const si = ((row * 32 + y) * img.width + col * 16 + x) * 4;
      const a = v >>> 24;
      const pr = img.data[si], pg = img.data[si + 1], pb = img.data[si + 2], pa = img.data[si + 3];
      if (a === 0) { if (pa !== 0) mismatch++; }
      else if (pa !== 255 || pr !== (v & 255) || pg !== ((v >> 8) & 255) || pb !== ((v >> 16) & 255)) mismatch++;
    }
    eq(mismatch, 0, `${group}.${pose} PNG cell matches the pixel grid`);
  }
}
ok(poseNames.length >= 20, `sleep sheet covers all named poses (${poseNames.length})`);
ok(totalPixels > 0, 'sleep poses draw pixels');

// ---- 2. diorama textures use the room block of data/cutscenes.json --------
const backClosed = backWallTexture(P, room, false);
const backOpen = backWallTexture(P, room, true);
eq(backClosed.w, Math.round(room.width * 16), 'back wall width = room.width tiles');
eq(backClosed.h, Math.ceil(room.height * 16), 'back wall height = room.height tiles');
const countZero = (g) => g.data.reduce((n, v) => n + (v === 0 ? 1 : 0), 0);
ok(countZero(backClosed) > 0, 'closed back wall has a window sky marker');
ok(countZero(backOpen) > countZero(backClosed), 'open back wall adds the doorway marker');
const wx0 = Math.round(room.window.x0 * 16), wx1 = Math.round(room.window.x1 * 16);
const wy0 = Math.round(room.window.y0 * 16), wy1 = Math.round(room.window.y1 * 16);
eq(countZero(backClosed), (wx1 - wx0) * (wy1 - wy0), 'closed back wall has exactly the window opening as marker');
const dx0 = Math.round(room.door.x0 * 16), dx1 = Math.round(room.door.x1 * 16), dy1 = Math.round(room.door.height * 16);
eq(countZero(backOpen) - countZero(backClosed), (dx1 - dx0) * dy1, 'open back wall adds exactly the doorway opening');
const side = sideWallTexture(P, room, 'right');
eq(side.w, Math.round(room.depth * 16), 'side wall is as long as the room is deep');
eq(floorTexture(P).w, 64, 'floor texture is a 64x64 tile');
eq(ceilingTexture(P).w, 64, 'ceiling texture is a 64x64 tile');
ok(rugTexture(P).w > 10 && rugTexture(P).h > 10, 'rug texture is drawn');
const bed0 = bedSprite(P, 0);
const bedBusy = bedSprite(P, 8);
eq([bed0.w, bed0.h], [40, 26], 'bed sprite is 40x26 art pixels');
ok(bed0.data.some((v, i) => v !== bedBusy.data[i]), 'bed variants differ (empty bed vs sleeper)');

// ---- 3. renderer: real camera / look keys -> varied lit frames ------------
const type1 = cs.types.type1.segments;
const seg = (id) => type1.find((s) => s.id === id) || cs.types.type2.after.segments.find((s) => s.id === id);
const dio = createDiorama(theme, {});
// The renderer deliberately reuses one ImageData buffer, so tests snapshot
// the bytes of each frame right after it is rendered.
function render(segId, t, extra = {}) {
  const s = seg(segId);
  const img = dio.renderRoom({
    width: 320, height: 180, room, camera: s.camera, look: s.look, t, clock: 2.5,
    timelapse: s.timelapse || null, weather: 'sun', doorOpen: false, hatOnHook: false,
    bedVariant: 0, farmer: null, ...extra
  });
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data), ref: img };
}
function stats(imgData) {
  const px = imgData.data;
  let sum = 0, min = 255, max = 0;
  const colours = new Set();
  for (let i = 0; i < px.length; i += 4) {
    const lum = (px[i] + px[i + 1] + px[i + 2]) / 3;
    sum += lum; if (lum < min) min = lum; if (lum > max) max = lum;
    if (i % 16 === 0) colours.add(`${px[i]},${px[i + 1]},${px[i + 2]}`);
  }
  return { avg: sum / (px.length / 4), min, max, colours: colours.size };
}
const evening = render('wide', 0.45, { hatOnHook: true });
const eveningStats = stats(evening);
ok(eveningStats.avg > 40 && eveningStats.avg < 150, `evening wide frame is lit, not black or blown out (avg ${eveningStats.avg.toFixed(1)})`);
ok(eveningStats.colours > 40, `evening wide frame has detail (${eveningStats.colours} sampled colours)`);
const moonlit = stats(render('window', 0.5, { bedVariant: 8 }));
const lit = stats(render('bedCloseUp', 0.3, { bedVariant: 1 }));
ok(moonlit.avg < lit.avg, `moonlit window is darker than the lamp-lit bed (${moonlit.avg.toFixed(1)} < ${lit.avg.toFixed(1)})`);
const dawn = stats(render('dawn', 0.72, { bedVariant: 7, farmer: { group: 'bedhead', pose: 'stretch', x: 1.72, z: 1.72 } }));
ok(dawn.avg > moonlit.avg + 8, `dawn is clearly brighter than the moonlit window (${dawn.avg.toFixed(1)} vs ${moonlit.avg.toFixed(1)})`);
ok(dawn.avg > 50, 'dawn frame has warm daylight');
// Determinism: the same inputs give identical pixels.
const a = render('wide', 0.45, { hatOnHook: true });
const b = render('wide', 0.45, { hatOnHook: true });
ok(a.data.every((v, i) => v === b.data[i]), 'rendering is deterministic for identical inputs');
// A different look changes the frame.
const nightWide = stats(render('wide', 0.45, { look: seg('window').look }));
ok(Math.abs(nightWide.avg - eveningStats.avg) > 5, 'the look track changes the lit image');
// Sky/weather: rain and snow draw on the glass, and differ from a sunny night.
const nightSky = render('window', 0.5, { bedVariant: 8, clock: 4.2 });
const rainSky = render('window', 0.5, { bedVariant: 8, weather: 'rain', clock: 4.2 });
const snowSky = render('window', 0.5, { bedVariant: 8, weather: 'snow', clock: 4.2 });
const diffs = (x, y) => { let n = 0; for (let i = 0; i < x.data.length; i += 4) if (x.data[i] !== y.data[i] || x.data[i + 2] !== y.data[i + 2]) n++; return n; };
ok(diffs(nightSky, rainSky) > 10, 'rain weather draws streaks inside the window');
ok(diffs(nightSky, snowSky) > 10, 'snow weather draws flakes inside the window');
ok(diffs(rainSky, snowSky) > 10, 'rain and snow look different');
// Door open / closed changes the frame; the doorway reads warm when flooded.
const doorShut = render('wide', 0.45);
const doorOpen = render('wide', 0.45, { doorOpen: true });
ok(diffs(doorShut, doorOpen) > 50, 'opening the door changes the back wall');
// A missing/odd room or look never throws (defaults fill in).
const safe = dio.renderRoom({ width: 320, height: 180, room: null, camera: null, look: null, t: 0 });
ok(safe && safe.width === 320 && safe.height === 180, 'missing room / camera / look falls back to defaults');
// The farmer billboard changes the frame at its position.
const noFarmer = render('dawn', 0.72, { bedVariant: 7 });
const withFarmer = render('dawn', 0.72, { bedVariant: 7, farmer: { group: 'bedhead', pose: 'stretch', x: 1.72, z: 1.72 } });
ok(diffs(noFarmer, withFarmer) > 100, 'the farmer billboard draws into the room');

// ---- 4. buffer policy is unchanged (portrait keeps the 180px short side) ---
eq(cutsceneBuffer(1280, 720), { width: 320, height: 180 }, 'landscape buffer is 320x180');
eq(cutsceneBuffer(390, 844), { width: 180, height: 390 }, 'portrait buffer is 180x390 at 2x');
eq(cutsceneScale(180, 390, 390, 844), 2, 'portrait blits at integer 2x');
eq(cutsceneScale(320, 180, 1280, 720), 4, 'desktop blits at integer 4x');
// Portrait buffer renders too. A taller buffer must grow every per-pixel
// array with it: the bottom of a portrait frame may be the ink background,
// but it must never be the uninitialised black (0,0,0) that an undersized
// depth/surface buffer produces.
function portraitFrame(w, h) {
  const img = dio.renderRoom({ width: w, height: h, room, camera: seg('wide').camera, look: seg('wide').look, t: 0.4, clock: 2.5 });
  return { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
}
const portrait = portraitFrame(180, 390);
ok(portrait.width === 180 && portrait.height === 390, 'portrait buffer renders at 180x390');
let pOpaque = 0, pBlack = 0;
for (let i = 0; i < portrait.data.length; i += 4) {
  const r = portrait.data[i], g = portrait.data[i + 1], b = portrait.data[i + 2];
  if (portrait.data[i + 3]) pOpaque++;
  if (r === 0 && g === 0 && b === 0) pBlack++;
}
ok(pOpaque === 180 * 390, 'portrait frame is fully opaque (no unpainted pixels)');
ok(pBlack === 0, `portrait frame has no uninitialised (0,0,0) pixels (${pBlack} found)`);
// The portrait's extra height reveals the room's floor/ceiling rather than a
// black band: the bottom rows are the ink background token, not zero.
{
  const inkHex = theme['--color-outline'] || theme['--color-ink'];
  const ink = [parseInt(inkHex.slice(1, 3), 16), parseInt(inkHex.slice(3, 5), 16), parseInt(inkHex.slice(5, 7), 16)];
  const last = (390 - 1) * 180 * 4;
  ok(portrait.data[last] === ink[0] && portrait.data[last + 1] === ink[1] && portrait.data[last + 2] === ink[2],
    'portrait bottom row is the ink background token');
  // The screen centre column shows room art (not the flat background).
  let artRows = 0;
  for (let y = 0; y < 390; y++) {
    const i = (y * 180 + 90) * 4;
    if (portrait.data[i] !== ink[0] || portrait.data[i + 1] !== ink[1] || portrait.data[i + 2] !== ink[2]) artRows++;
  }
  ok(artRows > 390 * 0.6, `portrait centre column shows room art for most rows (${artRows}/390)`);
}
// The tablet buffer (180x240) is taller than landscape too.
const tablet = portraitFrame(180, 240);
{
  let tBlack = 0, tOpaque = 0;
  for (let i = 0; i < tablet.data.length; i += 4) {
    if (tablet.data[i] === 0 && tablet.data[i + 1] === 0 && tablet.data[i + 2] === 0) tBlack++;
    if (tablet.data[i + 3]) tOpaque++;
  }
  ok(tOpaque === 180 * 240, 'tablet frame is fully opaque');
  ok(tBlack === 0, `tablet frame has no uninitialised (0,0,0) pixels (${tBlack} found)`);
}
// Rendering a tall buffer first and a landscape one after (and back) stays
// correct in both directions: the shared buffers are re-sized each time.
const wideAfterPortrait = render('wide', 0.45, { hatOnHook: true });
ok(wideAfterPortrait.data.length === 320 * 180 * 4, 'landscape returns to the 320x180 buffer');
ok(wideAfterPortrait.data.every((v, i) => v === a.data[i]), 'landscape re-render after a tall buffer matches the earlier landscape frame');
const tallAgain = portraitFrame(180, 390);
ok(tallAgain.data.length === 180 * 390 * 4 && tallAgain.data.every((v, i) => v === portrait.data[i]), 'tall buffer re-render after landscape is identical');
// The reusable ImageData buffer is returned, not reallocated, per frame.
render('wide', 0.3);
const refA = dio.imageData;
render('window', 0.7);
ok(dio.imageData === refA, 'the renderer reuses one ImageData buffer across frames');

// ---- 5. choreography staging: cue timing, held shots, lamp, calendar, reduced motion ----
const lampOnArt = nightstandSprite(P, true);
const lampOffArt = nightstandSprite(P, false);
ok(lampOnArt.data.some((v, i) => v !== lampOffArt.data[i]), 'nightstand lamp art has distinct lit and unlit states');
const calBefore = backWallTexture(P, room, false, { fromDay: 7, toDay: 8, progress: 0 });
const calTurning = backWallTexture(P, room, false, { fromDay: 7, toDay: 8, progress: 0.5 });
const calAfter = backWallTexture(P, room, false, { fromDay: 7, toDay: 8, progress: 1 });
ok(calBefore.data.some((v, i) => v !== calTurning.data[i]), 'calendar page folds edge-on during the flip');
ok(calBefore.data.some((v, i) => v !== calAfter.data[i]), 'calendar art changes from the old day to the new day');
const staticWall = backWallTexture(P, room, false);
const pageLayer = calendarWallTexture(P, room, { fromDay: 7, toDay: 8, progress: 0.5 });
const composedWall = new Uint32Array(staticWall.data);
for (let y = 0; y < pageLayer.h; y++) for (let x = 0; x < pageLayer.w; x++) {
  const pixel = pageLayer.data[y * pageLayer.w + x];
  if (pixel !== 0) composedWall[(pageLayer.y0 + y) * staticWall.w + pageLayer.x0 + x] = pixel;
}
ok(composedWall.every((v, i) => v === calTurning.data[i]), 'small calendar overlay exactly matches the full wall texture while turning');

const stage = createStage({ getState: () => ({ theme, room, weather: 'sun', dayNumber: 8, season: 'Spring' }) });
function staged(id, { progress = 0.5, type = 'type1', reduced = false, tFixed = null, held = false } = {}) {
  const list = type === 'type1' ? cs.types.type1.segments : cs.types.type2.after.segments;
  const def = list.find((x) => x.id === id);
  const start = 10;
  const dur = def.dur;
  const cues = (held ? [] : (def.cues || []).map((c) => ({ cue: c.cue, at: start + dur * c.at })));
  return stage.frameFor({
    type, reduced, segmentId: id, segmentT: progress, elapsed: start + dur * progress,
    interior: {
      segmentId: id, shot: id, camera: def.camera, look: def.look, timelapse: def.timelapse || null,
      cues, timed: { start, dur, end: start + dur }, tFixed, held
    }
  }, 1 / 60);
}
const toBedStart = staged('toBed', { progress: 0 });
ok(Number.isFinite(toBedStart.farmer?.x) && Number.isFinite(toBedStart.farmer?.z), 'toBed first frame has finite farmer staging (timed descriptor is honoured)');
const lampBeforeCue = staged('bedCloseUp', { progress: 0.5 });
const lampAfterCue = staged('bedCloseUp', { progress: 0.75 });
ok(lampBeforeCue.lampLit === true && lampBeforeCue.lampDim === 0, 'type1 lamp remains lit before lampOff');
ok(lampAfterCue.lampLit === false && lampAfterCue.lampDim === 1, 'type1 lamp dims fully at lampOff');
const heldDip = stage.frameFor({
  type: 'type1', reduced: false, segmentId: 'dip', segmentT: 0.5, elapsed: 20.15,
  interior: { segmentId: 'bedCloseUp', shot: 'bedCloseUp', camera: seg('bedCloseUp').camera, look: seg('bedCloseUp').look,
    cues: [], timed: { start: 20, dur: 0.3, end: 20.3 }, tFixed: 1, held: true }
}, 1 / 60);
ok(heldDip.bedVariant === 8 && heldDip.farmer === null, 'dip holds the fully tucked bed staging rather than resetting it');
const t2LampBefore = staged('highWide', { progress: 0.5, type: 'type2' });
const t2LampAfter = staged('highWide', { progress: 0.72, type: 'type2' });
ok(t2LampBefore.lampLit === false && t2LampBefore.lampDim === 1, 'type2 lamp starts off before lampOn');
ok(t2LampAfter.lampLit === true && t2LampAfter.lampDim === 0, 'type2 lamp switches on at lampOn');
const windowFrame = staged('window', { progress: 0.5, type: 'type2' });
ok(windowFrame.calendarFlip === true, 'window frame exposes the calendarFlip cue threshold');
eq(windowFrame.calendar, { fromDay: 7, toDay: 8, progress: 0.5 }, 'calendar frame carries day N→N+1 and continuous page-turn progress');
const reducedFrame = staged('dawn', { progress: 0.3, reduced: true });
ok(reducedFrame.reduced === true, 'reduced-motion state reaches the diorama frame');
eq(reducedFrame.t, 1, 'reduced motion cuts to the final camera key instead of dollying');

// ---- 6. source hygiene: no literal colours in the new modules --------------
for (const file of ['src/cutscene/room.js', 'src/cutscene/room-art.js', 'src/cutscene/view.js', 'src/cutscene/director.js']) {
  const text = read(file);
  ok(!/#[0-9a-fA-F]{3,8}\b/.test(text), `${file} contains no literal hex colour`);
  ok(!/\b(?:rgb|rgba|hsl|hsla)\s*\(\s*\d/.test(text), `${file} contains no literal numeric colour`);
  ok(!/(?:linear|radial|conic)-gradient\s*\(/.test(text), `${file} contains no CSS gradient`);
}

console.log(`CUTSCENE ROOM: ${checks} ASSERTIONS PASSED\n`);
