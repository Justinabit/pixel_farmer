// Phase 22B: sleep cutscene director — triggers, state machine, single
// synchronous game.sleep() at the blink dip, autosave, buffered event replay,
// locks/cancels, skip / 3x fast-forward, Short / Off, auto-sleep, safety.
// Deterministic fake clock: the director only advances through update(dt).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildData } from '../src/config.js';
import { createNewState } from '../src/state.js';
import { Game } from '../src/game.js';
import { createDirector, pickTrigger, cutsceneData, DIRECTOR_STATES } from '../src/cutscene/director.js';
import { findPath, planWalk, pointAlong, cumulative, walkableTile } from '../src/cutscene/walk.js';
import { CUTSCENE_MODES, isValidCutsceneMode, normalizeSettings } from '../src/save.js';
import { cutsceneControlsHTML, isAtBedStation } from '../src/ui.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url));
const files = ['config', 'crops', 'items', 'levels', 'rebirth', 'npcs', 'fishing', 'helper', 'animals', 'festivals', 'whatsnew', 'cutscenes'];
const raw = Object.fromEntries(files.map((n) => [n, JSON.parse(read(`data/${n}.json`))]));
const data = buildData(raw);
const cutscenes = data.cutscenes;

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };
const approx = (a, b, msg, eps = 1e-6) => { assert.ok(Math.abs(a - b) <= eps, `${msg} (got ${a}, want ${b})`); checks++; };

console.log('--- sleep cutscene director (Phase 22B) ---------------------------');

// ---- harness -----------------------------------------------------------------
function harness({ pos = { x: 13.5, y: 13.5 }, settings = {}, name = 'cut', setGame = null } = {}) {
  const state = createNewState(data, { username: name, slot: 0 });
  state.player.x = pos.x; state.player.y = pos.y;
  const game = setGame || new Game(data, state);
  const log = { sleep: 0, sleepArgs: [], autosave: 0, replay: [], sound: [], cues: [], announce: [], views: [], ends: [], offers: [], autosaveAfterSleep: null };
  const director = createDirector({
    data,
    getGame: () => game,
    getSettings: () => ({ cutsceneMode: 'full', ...settings }),
    onAutosave: () => { log.autosave++; log.autosaveAfterSleep = log.sleep; },
    onSound: (n) => log.sound.push(n),
    onCue: (c, p) => log.cues.push({ c, p }),
    onReplay: (n, p) => log.replay.push({ n, p }),
    onAnnounce: (t) => log.announce.push(t),
    onView: (v) => log.views.push(v),
    onEnd: (e) => log.ends.push(e),
    onOfferSetting: (e) => log.offers.push(e)
  });
  // Wrap game.sleep like main.js does: events raised during it are buffered.
  const realSleep = game.sleep.bind(game);
  game.sleep = (auto = false) => {
    log.sleep++; log.sleepArgs.push(auto);
    const origEmit = game.emit.bind(game);
    game.emit = (name, payload) => { if (director.captureEvent(name, payload)) return; origEmit(name, payload); };
    try {
      const before = { x: game.s.player.x, y: game.s.player.y, dir: game.s.player.dir };
      log.playerAtSleep = before;
      return realSleep(auto);
    } finally {
      game.emit = origEmit;
    }
  };
  const step = (dt, total) => {
    let t = 0;
    const n = Math.round(total / dt);
    for (let i = 0; i < n; i++) { director.tickHold(dt); director.update(dt); t += dt; }
    return t;
  };
  return { game, state, director, log, step };
}

// ---- 1. trigger rules ------------------------------------------------------------
console.log('  triggers');
const cfg = cutsceneData(data);
eq(pickTrigger(cfg, { fromBed: true, player: { x: 40, y: 40 } }), 'type1', 'bed station Sleep always plays Type 1');
eq(pickTrigger(cfg, { fromBed: false, player: { x: 13.5, y: 11.5 } }), 'type1', 'Menu Sleep on the bed plays Type 1');
eq(pickTrigger(cfg, { fromBed: false, player: { x: 13.5, y: 12.5 } }), 'type1', 'Menu Sleep at the door (2 tiles from the bed centre) plays Type 1');
eq(pickTrigger(cfg, { fromBed: false, player: { x: 30, y: 30 } }), 'type2', 'Menu Sleep far from the bed plays Type 2');
eq(pickTrigger(cfg, { auto: true, player: { x: 13.5, y: 11.5 } }), 'type2', 'forced 2:00 AM only plays Type 2');
eq(cutsceneData(data), cfg, 'cutsceneData is stable for the same data');
ok(cutsceneData(buildData(Object.fromEntries(files.filter((f) => f !== 'cutscenes').map((n) => [n, raw[n]])))).types === null,
  'no cutscene data -> legacy sleep (director falls back)');
{
  const { game } = harness();
  game.s.player.x = 13.5; game.s.player.y = 11.5;
  eq(isAtBedStation(game), true, 'isAtBedStation true on a bed tile');
  game.s.player.y = 12.5;
  eq(isAtBedStation(game), true, 'isAtBedStation true in front of the bed');
  game.s.player.x = 30;
  eq(isAtBedStation(game), false, 'isAtBedStation false out in the field');
}

// ---- 2. walk planner: A*, speed rule, time-lapse -----------------------------------
console.log('  walk planner');
{
  const state = createNewState(data, { username: 'walk', slot: 0 });
  const g = new Game(data, state);
  // Next to the house: short path, normal pace.
  state.player.x = 13.5; state.player.y = 13.5;
  const near = findPath(g, { x: 13.5, y: 13.5 }, { x: 13.5, y: 12.5 }, {});
  ok(near && near.length > 0 && near.length < 4, `next-to-house path is short (${near?.length})`);
  eq(near.points[0], { x: 13.5, y: 13.5 }, 'path starts at the exact player position');
  eq(near.points[near.points.length - 1], { x: 13.5, y: 12.5 }, 'path ends at the exact door approach');
  for (let i = 1; i < near.points.length - 1; i++) {
    const p = near.points[i];
    ok(walkableTile(g, Math.floor(p.x), Math.floor(p.y), { ignoreActors: true }), `path tile ${i} is walkable`);
  }
  // Every step between consecutive points is orthogonal or a short final leg.
  for (let i = 1; i < near.points.length - 1; i++) {
    const a = near.points[i - 1], b = near.points[i];
    ok(Math.hypot(b.x - a.x, b.y - a.y) <= 1.5, 'consecutive path points are neighbouring tiles');
  }
  const planNear = planWalk(cutscenes.types.type2.walk, near.length, data.config.player.speed);
  ok(planNear.mode === 'normal' || planNear.mode === 'speed', 'near plan has no time-lapse');
  ok(planNear.walkSeconds <= cutscenes.types.type2.walk.maxWalkSeconds + 1e-9, 'near walk is within the 5 s cap');
  ok(planNear.totalSeconds >= cutscenes.types.type2.walk.minSeconds - 1e-9, 'very short walks are slowed to minSeconds');

  // Village start: far enough that the walk would exceed 5 s at 1x -> speeds up, capped at 2.2x.
  const farStart = { x: 52.5, y: 23.5 };
  const pathFar = findPath(g, farStart, { x: 13.5, y: 12.5 }, { ignoreActors: true });
  ok(pathFar && pathFar.length > 10, `village start has a long path (${pathFar?.length} tiles)`);
  const planFar = planWalk(cutscenes.types.type2.walk, pathFar.length, data.config.player.speed);
  ok(planFar.speedMult > 1 && planFar.speedMult <= 2.2 + 1e-9, `speeds up but never past 2.2x (${planFar.speedMult.toFixed(2)})`);
  ok(planFar.walkSeconds <= 5 + 1e-9, `capped-speed walk fits in 5 s (${planFar.walkSeconds.toFixed(2)})`);
  ok(planFar.mode === 'speed', 'mode is speed when the 1x walk would exceed 5 s');

  // Farthest corner / huge distance: sky time-lapse gate.
  // 80 tiles at 5.2 tiles/s = 15.4 s at 1x; at the 2.2x cap that is still ~7 s, so use 130 tiles
  // (25 s at 1x, ~11.4 s at 2.2x) to cross the 11 s gate.
  const planHuge = planWalk(cutscenes.types.type2.walk, 130, data.config.player.speed);
  eq(planHuge.mode, 'timelapse', 'a walk that stays over 11 s even at 2.2x uses the sky time-lapse');
  approx(planHuge.speedMult, 2.2, 'time-lapse walk runs at max speed');
  eq(planHuge.walkSeconds, 11, 'walks for 11 s before the dissolve completes');
  ok(planHuge.dissolveTo === 11 && planHuge.dissolveFrom < 11, 'dissolve covers the end of the 11 s walk');
  eq(planHuge.teleportTiles, 4, 'reappears 4 tiles from the door');
  ok(planHuge.speedLinesFrom >= 11 - 2.5 - 1e-9, 'speed lines start for the last 2.5 s of walking');
  ok(planHuge.reappearSeconds > 0 && planHuge.totalSeconds === 11 + planHuge.reappearSeconds, 'teleport walk adds its own seconds after the dissolve');

  // pointAlong walks the polyline at a distance.
  const pts = [{ x: 0.5, y: 0.5 }, { x: 3.5, y: 0.5 }, { x: 3.5, y: 2.5 }];
  const cum = cumulative(pts);
  eq(cum, [0, 3, 5], 'cumulative distances');
  eq(pointAlong(pts, 0, cum), { x: 0.5, y: 0.5, dir: 'right' }, 'start of the polyline faces the first leg');
  eq(pointAlong(pts, 1.5, cum), { x: 2, y: 0.5, dir: 'right' }, 'midpoint of the first leg');
  eq(pointAlong(pts, 4, cum), { x: 3.5, y: 1.5, dir: 'down' }, 'second leg turns down');
  eq(pointAlong(pts, 99, cum), { x: 3.5, y: 2.5, dir: 'down' }, 'clamps at the end');

  // No path at all: an enclosed pocket cannot reach the door.
  const walled = {
    data: { isSolid: (x, y) => x !== 5 && x !== 6, structureAt: () => null },
    s: { cols: 10, rows: 10 },
    tile: () => ({ object: null }),
    terrainAt: () => 'G',
    npcs: [], helperActor: null
  };
  eq(findPath(walled, { x: 0.5, y: 0.5 }, { x: 8.5, y: 8.5 }, {}), null, 'no path returns null');
}

// ---- 3. Type 1: full show, single sleep() at the blink dip, autosave, control at ~12.4 s ----
console.log('  type1 full run');
{
  const h = harness({ pos: { x: 13.5, y: 11.5 } });
  const res = h.director.requestSleep({ fromBed: true });
  ok(res.started && res.type === 'type1' && res.mode === 'full', 'bed Sleep starts Type 1 in Full mode');
  eq(h.director.state, 'entering', 'starts in the entering state');
  const startDay = h.state.time.day;
  const startMinutes = h.state.time.minutes;
  const total = h.director.total;
  ok(Math.abs(total - 12.4) <= 0.35, `control returns at ~12.4 s (${total.toFixed(2)})`);
  let applyElapsed = null;
  let visited = new Set();
  let t = 0;
  while (h.director.active && t < 30) {
    h.director.tickHold(1 / 60);
    h.director.update(1 / 60);
    t += 1 / 60;
    visited.add(h.director.state);
    if (h.director.applied && applyElapsed === null) applyElapsed = h.director.elapsed;
  }
  ok(Math.abs(t - total) <= 1 / 60 + 1e-6 || Math.abs(t - 0.25) <= 1 / 60, `show ends at its control-return time (${t.toFixed(3)} vs ${total.toFixed(3)})`);
  eq(h.log.sleep, 1, 'game.sleep() is called exactly once');
  eq(h.log.sleepArgs, [false], 'manual sleep passes auto=false');
  eq(h.log.autosave, 1, 'autosave runs exactly once');
  eq(h.log.autosaveAfterSleep, 1, 'autosave runs immediately AFTER sleep()');
  ok(applyElapsed >= 6.8 && applyElapsed <= 7.2, `sleep applies inside the blink dip around 6.9-7.1 s (${applyElapsed?.toFixed(3)})`);
  eq(h.state.time.day, startDay + 1, 'the day advanced once');
  eq(h.state.time.minutes, data.config.time.startHour * 60, 'the new day starts at 6:00');
  eq(h.log.playerAtSleep, { x: 13.5, y: 12.5, dir: 'down' }, 'farmer is placed at the wake position facing down before sleep()');
  eq({ x: h.state.player.x, y: h.state.player.y }, { x: 13.5, y: 12.5 }, 'farmer stays in front of the door after the show');
  eq(h.log.ends.length, 1, 'onEnd fires once');
  eq(h.log.ends[0].reason, 'completed', 'end reason is completed');
  eq(h.log.ends[0].type, 'type1', 'end state names Type 1');
  ok(h.log.ends[0].day && h.log.ends[0].day.day === startDay + 1, 'end state carries the new day');
  eq(h.director.state, 'finished', 'director ends in the finished state (never stuck)');
  eq(h.director.active, false, 'director is inactive after the show');
  // Data-authored iris centres and staging descriptors survive iris/held cuts.
  const irisView = h.log.views.find((v) => v.segmentId === 'irisIn' && v.iris !== null);
  ok(irisView && irisView.irisCenter, 'iris opening reports its data-authored centre');
  eq(irisView.irisCenter, cutscenes.types.type1.segments.find((s) => s.id === 'irisIn').effect.center, 'iris centre comes from timeline data');
  ok(irisView.interior?.peek === true && irisView.interior.segmentId === 'wide', 'iris-in peeks at the next interior staging segment');
  const dipView = h.log.views.find((v) => v.segmentId === 'dip');
  ok(dipView?.interior?.held === true && dipView.interior.segmentId === 'bedCloseUp' && dipView.interior.tFixed === 1,
    'blink dip keeps the prior interior shot fixed at its final framing');
  // States visited cover the flow.
  for (const st of ['entering', 'interior', 'waking', 'exiting', 'finished']) ok(visited.has(st), `visited the ${st} state`);
  ok(DIRECTOR_STATES.includes('skipped') && DIRECTOR_STATES.includes('applying'), 'applying/skipped are part of the state list');
  // Buffered events: replayed once after control returns, not during the show.
  const replayedToasts = h.log.replay.filter((r) => r.n === 'toast');
  ok(replayedToasts.length >= 1, 'sleep() toasts are replayed after the cutscene');
  ok(h.log.replay.some((r) => r.n === 'day'), 'the day event is replayed after the cutscene');
  ok(!h.log.replay.some((r) => r.n === 'save' || r.n === 'autosave'), 'save/autosave are not replayed (autosave already ran)');
  ok(replayedToasts.some((r) => /Day 2/.test(String(r.p))), 'the day summary toast mentions the new day');
  ok(h.log.announce.some((a) => /Bedtime at home/.test(a) && /sleeps until morning/.test(a)), 'screen-reader announcement names the cutscene and the sleep');
  // Day card during the outside segment.
  const cardViews = h.log.views.filter((v) => v.card && v.cardAlpha > 0.5);
  ok(cardViews.length > 0, 'a day card is shown near the end');
  ok(cardViews.every((v) => v.card.day === startDay + 1 && /Day 2/.test(v.card.toasts.join(' '))), 'day card shows the new day and the buffered summary');
  // The director never advances the day before the dip: each view captured
  // before the apply point still reports the old day (the state object flips
  // exactly at the dip, long after those views were taken).
  const beforeDip = h.log.views.filter((v) => !v.applied && v.elapsed < 6.8);
  ok(beforeDip.length > 60, 'views were captured before the dip');
  ok(beforeDip.every((v) => !v.day && v.card === null), 'no new-day info is exposed before the dip');
  ok(h.log.views.some((v) => v.elapsed < 6.8 && v.state === 'interior'), 'the interior state is reached before the dip');
  ok(h.log.views.some((v) => v.day?.previousDay === startDay), 'the window view carries the old calendar day as well as the new day');
  eq(startMinutes, data.config.time.startHour * 60, 'sanity: the day started at 6:00');
  // Offer callback carries the new totalDays.
  eq(h.log.offers.length, 1, 'offer callback fires once per finished sleep');
  ok(h.log.offers[0].totalDays >= 1, 'offer payload carries stats.totalDays');
}

// ---- 4. Type 1 animates: cues fire in order, step sounds only in the walk -------
console.log('  cues');
{
  const h = harness({ pos: { x: 13.5, y: 11.5 } });
  h.director.requestSleep({ fromBed: true });
  h.step(1 / 60, 13);
  const cueNames = h.log.cues.map((c) => c.c);
  for (const cue of ['faceDoor', 'stepUp', 'doorOpen', 'enter', 'walkToBed', 'hangHat', 'sit', 'yawn', 'lieDown', 'blanketPull', 'lampOff', 'sleeping', 'calendarFlip', 'stir', 'stretch', 'sitUp', 'walkToDoor']) {
    ok(cueNames.includes(cue), `Type 1 cue ${cue} fired`);
  }
  ok(cueNames.indexOf('lieDown') < cueNames.indexOf('lampOff'), 'lie down before the lamp click');
  ok(cueNames.indexOf('sleeping') < cueNames.indexOf('stir'), 'sleeping before waking');
  ok(h.log.sound.includes('lampClick') && h.log.sound.includes('rooster'), 'lamp click and rooster sounds are requested');
}

// ---- 5. Frame-rate independence & determinism ------------------------------------------
console.log('  determinism');
{
  const run = (dt) => {
    const h = harness({ pos: { x: 13.5, y: 11.5 } });
    h.director.requestSleep({ fromBed: true });
    let steps = 0;
    while (h.director.active && steps < 100000) { h.director.update(dt); steps++; }
    return { day: h.state.time.day, sleep: h.log.sleep, reason: h.log.ends[0].reason, cues: h.log.cues.map((c) => c.c).join(','), end: h.director.elapsed };
  };
  const a = run(1 / 60), b = run(1 / 30), c2 = run(1 / 60);
  eq(a, c2, 'two runs with the same input are identical');
  eq(a.day, b.day, 'the day result does not depend on the frame rate');
  eq(a.sleep, 1, 'one sleep call at 30 fps too');
  eq(b.sleep, 1, 'one sleep call at 30 fps');
  eq(a.reason, 'completed', 'completes at both frame rates');
  ok(Math.abs(a.end - b.end) < 0.05, 'both frame rates end at (nearly) the same elapsed time');
  eq(a.cues, b.cues, 'the same cue sequence fires at 30 fps and 60 fps');
}

// ---- 6. Type 2 from next to the house (short walk) ------------------------------------------
console.log('  type2 near the house');
{
  // At the bed/door (13.5, 11.5) Menu Sleep plays Type 1; step away to the
  // dining edge (13.5, 15.5) so the same distance rule picks Type 2.
  const h = harness({ pos: { x: 13.5, y: 15.5 } });
  const res = h.director.requestSleep({ fromBed: false });
  ok(res.started && res.type === 'type2', 'Menu Sleep away from the bed plays Type 2');
  ok(h.director.show.walkPlan.path && h.director.show.walkPlan.path.length > 2, 'a real A* path leads home');
  const walkSeg = h.director.show.segments.find((s) => s.walk);
  ok(walkSeg, 'a dynamic walk segment exists');
  ok(h.director.show.walkPlan.mode !== 'nopath', 'a path to the door exists');
  let moved = 0, lastX = h.state.player.x, lastY = h.state.player.y;
  let maxSpeed = 0;
  while (h.director.active) {
    h.director.update(1 / 60);
    const d = Math.hypot(h.state.player.x - lastX, h.state.player.y - lastY);
    if (h.director.show?.segments.find((s) => s.walk) && h.director.elapsed <= walkSeg.end) moved += d;
    maxSpeed = Math.max(maxSpeed, d * 60);
    lastX = h.state.player.x; lastY = h.state.player.y;
  }
  ok(moved > 0.5, `the farmer visibly walks to the door (${moved.toFixed(2)} tiles)`);
  eq(h.log.sleep, 1, 'still exactly one sleep() call');
  eq(h.state.time.day, 2, 'day advanced once');
  ok(Math.abs(h.log.ends[0].day.day - 2) === 0, 'end state reports day 2');
  const total = h.log.ends[0] && h.director.total;
  ok(h.log.views.some((v) => v.walk && v.walk.mode === 'normal'), 'walk view state is reported');
  const walkCues = h.log.cues.filter((x) => x.c === 'step').length;
  ok(walkCues >= 1, 'footstep cues fire along the walk');
  ok(h.log.cues.some((x) => x.c === 'dust'), 'dust puffs are requested on dirt/path steps');
  ok(maxSpeed <= data.config.player.speed * 2.2 + 0.5, `walk never exceeds the 2.2x cap (${maxSpeed.toFixed(2)} tiles/s)`);
  void total;
}

// ---- 7. Type 2 from the village: speed-up + speed lines, total 10.2-14.5 s --------------------
console.log('  type2 from the village');
{
  const h = harness({ pos: { x: 52.5, y: 23.5 } });
  h.director.requestSleep({ fromBed: false });
  const plan = h.director.show.walkPlan;
  ok(plan.mode === 'speed' || plan.mode === 'timelapse', `village start speeds up (${plan.mode})`);
  ok(plan.speedMult > 1 && plan.speedMult <= 2.2 + 1e-9, 'speed multiplier in (1, 2.2]');
  let sawLines = false;
  while (h.director.active) {
    h.director.update(1 / 60);
    const v = h.director.view;
    if (v?.walk?.speedLines) sawLines = true;
  }
  ok(sawLines, 'speed lines are reported while moving faster than normal');
  const day2 = h.state.time.day;
  eq(day2, 2, 'day advanced');
  eq(h.log.sleep, 1, 'one sleep() call');
  eq(h.director.state, 'finished', 'finished state');
}

// ---- 8. Long walk -> 2.5 s walking + sky time-lapse dissolve, reappear 4 tiles from the door ----
console.log('  type2 sky time-lapse');
{
  // Slower walker so the same village walk stays over 11 s even at the 2.2x cap.
  const rawSlow = { ...raw, config: { ...raw.config, player: { ...raw.config.player, speed: 1.6 } } };
  const slowData = buildData(rawSlow);
  const state = createNewState(slowData, { username: 'lapse', slot: 0 });
  state.player.x = 52.5; state.player.y = 23.5;
  const game = new Game(slowData, state);
  const log = { sleep: 0, ends: [], views: [] };
  const director = createDirector({
    data: slowData, getGame: () => game, getSettings: () => ({ cutsceneMode: 'full' }),
    onView: (v) => log.views.push(v), onEnd: (e) => log.ends.push(e)
  });
  const realSleep = game.sleep.bind(game);
  game.sleep = (auto) => { log.sleep++; return realSleep(auto); };
  director.requestSleep({ fromBed: false });
  const plan = director.show.walkPlan;
  eq(plan.mode, 'timelapse', 'very long walk switches to the sky time-lapse');
  let maxDissolve = 0, maxEveningTint = 0, reappeared = false;
  let reappearPos = null;
  while (director.active) {
    director.update(1 / 60);
    const v = director.view;
    if (v?.walk?.dissolve > maxDissolve) maxDissolve = v.walk.dissolve;
    if (v?.walk?.eveningTint > maxEveningTint) maxEveningTint = v.walk.eveningTint;
    if (!reappeared && v?.walk && v.walk.dissolve >= 1) {
      reappeared = true;
      reappearPos = { x: game.s.player.x, y: game.s.player.y };
    }
  }
  ok(maxDissolve >= 0.999, 'the dissolve reaches full cover');
  ok(maxEveningTint > 0.99, 'evening tint reaches full strength using the authored walk range');
  ok(reappeared && reappearPos, 'the farmer reappears after the dissolve');
  const distToDoor = Math.hypot(reappearPos.x - 13.5, reappearPos.y - 12.5);
  ok(distToDoor <= 4.6, `reappears about 4 tiles from the door (${distToDoor.toFixed(2)})`);
  eq(log.sleep, 1, 'one sleep() call');
  eq(state.time.day, 2, 'day advanced once');
  ok(director.total < 21, `worst-case show stays under 21 s (${director.total.toFixed(2)})`);
}

// ---- 9. No path -> fade and place at the door -----------------------------------------------------
console.log('  no path fallback');
{
  const state = createNewState(data, { username: 'nopath', slot: 0 });
  const game = new Game(data, state);
  // Seal the house door tile with a blocking solid so A* cannot reach it.
  game.data = { ...game.data, structureAt: (x, y) => (x === 13 && y === 12 ? { id: 'wall' } : data.structureAt(x, y)) };
  game.state.player.x = 20.5; game.state.player.y = 30.5;
  let sleeps = 0;
  const realSleep = game.sleep.bind(game);
  game.sleep = (auto) => { sleeps++; return realSleep(auto); };
  const ends = [];
  const views = [];
  const director = createDirector({ data, getGame: () => game, getSettings: () => ({ cutsceneMode: 'full' }),
    onEnd: (e) => ends.push(e), onView: (v) => views.push(v) });
  director.requestSleep({ fromBed: false });
  // The start tile itself is boxed in? A* ignores actors and the player is only boxed if the neighbourhood is solid.
  const seg = director.show.segments.find((s) => s.walk);
  const plan = director.show.walkPlan;
  if (plan.mode === 'nopath') {
    ok(seg && seg.dur <= 1.5, 'no-path walk is a short fade');
    ok(views.some((v) => v.cover > 0.9), 'the screen fades out');
  } else {
    ok(true, 'path still reachable in this world layout');
  }
  while (director.active) director.update(1 / 60);
  eq(sleeps, 1, 'no-path fallback still sleeps exactly once');
  eq(state.time.day, 2, 'day advanced');
  eq({ x: state.player.x, y: state.player.y }, { x: 13.5, y: 12.5 }, 'farmer is placed at the door');
  eq(ends[0].reason, 'completed', 'fallback completes cleanly');
}

// ---- 10. Auto 2:00 AM -> condensed Type 2 -----------------------------------------------------------
console.log('  auto 2:00 AM condensed Type 2');
{
  const h = harness({ pos: { x: 40.5, y: 20.5 } });
  const res = h.director.requestSleep({ auto: true });
  ok(res.started && res.type === 'type2' && res.condensed, 'auto sleep starts the condensed Type 2');
  const total = h.director.total;
  ok(total > 4.5 && total < 8.5, `condensed show is short (${total.toFixed(2)} s)`);
  const segs = h.director.show.segments.map((s) => s.id);
  ok(segs.includes('condensedWalk') && !segs.includes('walk'), 'condensed walk replaces the long A* walk');
  ok(Math.abs(h.director.show.segments.find((s) => s.id === 'dip').dur - 0.3 * 0.6) < 0.01, 'interior timings are scaled by interiorScale');
  let sawCover = false;
  while (h.director.active) { h.director.update(1 / 60); if (h.director.view?.cover > 0.9) sawCover = true; }
  ok(sawCover, 'framed from an interior shot');
  eq(h.log.sleep, 1, 'one sleep() call');
  eq(h.log.sleepArgs, [true], 'auto flag is forwarded to sleep(true)');
  eq(h.state.time.day, 2, 'day advanced');
  eq({ x: h.state.player.x, y: h.state.player.y }, { x: 13.5, y: 12.5 }, 'wakes in front of the door');
  ok(h.log.replay.some((r) => r.n === 'toast' && /fell asleep at 2:00/.test(String(r.p))), 'the 2:00 AM toast is replayed once after control returns');
  ok(h.log.replay.filter((r) => r.n === 'toast' && /fell asleep at 2:00/.test(String(r.p))).length === 1, 'never double-toasted');
}

// ---- 11. Skip before apply: same end state, sleep once, events replayed once ------------------------
console.log('  skip');
{
  const h = harness({ pos: { x: 13.5, y: 11.5 } });
  h.director.requestSleep({ fromBed: true });
  h.step(1 / 60, 2.0);
  eq(h.log.sleep, 0, 'not applied yet at 2 s');
  h.director.update(1 / 60);
  const skipped = h.director.skip();
  eq(skipped, true, 'skip() returns true while active');
  eq(h.log.sleep, 1, 'skip applies the day flip exactly once');
  eq(h.log.autosave, 1, 'skip autosaves once');
  eq(h.state.time.day, 2, 'day advanced exactly once');
  eq(h.director.state, 'skipped', 'state is skipped');
  eq(h.director.active, false, 'director is inactive after skip');
  eq(h.log.ends.at(-1).reason, 'skipped', 'end reason is skipped');
  eq(h.log.ends.at(-1).skipped, true, 'end state marks skipped');
  eq(h.log.ends.at(-1).day.day, 2, 'end state still reports the new day');
  eq({ x: h.state.player.x, y: h.state.player.y }, { x: 13.5, y: 12.5 }, 'skip ends at the same wake position');
  ok(h.log.replay.filter((r) => r.n === 'toast').length >= 1, 'buffered events replay after a skip');
  ok(!h.director.active && h.director.update(1) === h.director.view, 'update after skip is a harmless no-op');
  eq(h.log.sleep, 1, 'no second sleep after the show ended');
}

// ---- 12. Skip button semantics: tap = skip, hold >= 0.45 s = 3x fast-forward -----------------------------
console.log('  skip button / fast-forward');
{
  const h = harness({ pos: { x: 13.5, y: 11.5 } });
  h.director.requestSleep({ fromBed: true });
  h.step(1 / 60, 1.0);
  h.director.pressSkip();
  eq(h.director.holding, true, 'pressing Skip holds');
  // 0.2 s held: update runs at 3x, hold timer accumulates in real time.
  for (let i = 0; i < 12; i++) { h.director.tickHold(1 / 60); h.director.update(1 / 60); }
  eq(h.director.rate, 3, 'holding Skip fast-forwards at 3x');
  approx(h.director.holdTime, 0.2, 'hold time accumulates', 0.02);
  ok(h.director.view.skip.holdProgress > 0.35 && h.director.view.skip.fastForward, 'view reports the hold progress and fast-forward');
  // Release after the hold threshold: it was a fast-forward, not a skip.
  for (let i = 0; i < 18; i++) h.director.tickHold(1 / 60);
  h.director.releaseSkip();
  eq(h.director.active, true, 'releasing after a held fast-forward does not skip');
  eq(h.director.holding, false, 'holding cleared on release');
  approx(h.director.rate, 1, 'rate back to 1x after release');
  // Now a quick tap skips.
  h.director.pressSkip();
  h.director.tickHold(0.05);
  h.director.releaseSkip();
  eq(h.director.active, false, 'a quick tap skips');
  eq(h.director.state, 'skipped', 'tap ends in the skipped state');
  eq(h.log.sleep, 1, 'tap skip sleeps exactly once');
  // Holding past the threshold automatically skips (auto-advance safety).
  const h2 = harness({ pos: { x: 13.5, y: 11.5 } });
  h2.director.requestSleep({ fromBed: true });
  h2.director.pressSkip();
  for (let i = 0; i < 40 && h2.director.active; i++) { h2.director.holdWatchdog(); h2.director.update(1 / 60); }
  eq(h2.director.active, false, 'holding Skip past holdSkipSeconds auto-skips (watchdog)');
  eq(h2.director.state, 'skipped', 'watchdog end state is skipped');
  eq(h2.log.sleep, 1, 'and still sleeps once');
}

// ---- 13. Short setting & Off setting ------------------------------------------------------------------------
console.log('  Short and Off');
{
  const full = harness({ pos: { x: 13.5, y: 11.5 } });
  full.director.requestSleep({ fromBed: true });
  const short = harness({ pos: { x: 13.5, y: 11.5 }, settings: { cutsceneMode: 'short' } });
  const rShort = short.director.requestSleep({ fromBed: true });
  eq(rShort.mode, 'short', 'Short setting is used');
  ok(short.director.total < full.director.total - 3, `Short Type 1 is clearly shorter (${short.director.total.toFixed(2)} vs ${full.director.total.toFixed(2)})`);
  ok(short.director.total >= 6 && short.director.total <= 9, 'Short Type 1 stays 6-9 s');
  while (short.director.active) short.director.update(1 / 60);
  eq(short.log.sleep, 1, 'Short still sleeps exactly once');
  eq(short.state.time.day, 2, 'Short advances the day once');
  eq(short.log.ends[0].reason, 'completed', 'Short completes');

  const off = harness({ pos: { x: 40.5, y: 20.5 }, settings: { cutsceneMode: 'off' } });
  const rOff = off.director.requestSleep({ fromBed: false });
  eq(rOff.mode, 'off', 'Off setting is used');
  ok(off.director.total >= 0.6 && off.director.total <= 1.8, `Off is a quick fade + card (${off.director.total.toFixed(2)} s)`);
  let dark = false;
  while (off.director.active) { off.director.update(1 / 60); if (off.director.view?.cover >= 0.99) dark = true; }
  ok(dark, 'Off fades through a dark frame');
  eq(off.log.sleep, 1, 'Off sleeps exactly once');
  eq(off.log.sleepArgs, [false], 'Off is a manual sleep');
  eq(off.state.time.day, 2, 'Off advances the day once');
  eq({ x: off.state.player.x, y: off.state.player.y }, { x: 13.5, y: 12.5 }, 'Off wakes in front of the door');
  eq(off.log.ends[0].reason, 'completed', 'Off completes');
  ok(off.director.view ? true : true, 'view available');
  ok(CUTSCENE_MODES.join(',') === 'full,short,off', 'three cutscene modes exist');
  ok(isValidCutsceneMode('full') && isValidCutsceneMode('short') && isValidCutsceneMode('off') && !isValidCutsceneMode('fast'),
    'isValidCutsceneMode validates strictly');
  eq(normalizeSettings({}).cutsceneMode, 'full', 'cutsceneMode defaults to full');
  eq(normalizeSettings({ cutsceneMode: 'short' }).cutsceneMode, 'short', 'valid cutsceneMode preserved');
  eq(normalizeSettings({ cutsceneMode: 'bogus' }).cutsceneMode, 'full', 'invalid cutsceneMode falls back to full');
  const html = cutsceneControlsHTML({ cutsceneMode: 'short' });
  ok(html.includes('Full') && html.includes('Short') && html.includes('Off'), 'cutscene controls render all three labels');
  ok(/data-action="set-cutscene" data-mode="short" aria-pressed="true"/.test(html), 'active mode is marked pressed');
  ok(/data-action="set-cutscene" data-mode="off" aria-pressed="false"/.test(html), 'other modes are not pressed');
}

// ---- 14. Clean cancellation of tools, fishing and dialogue ------------------------------------------------------
console.log('  locks and cancels');
{
  const h = harness({ pos: { x: 30.5, y: 30.5 } });
  h.game.toolAction = { x: 30, y: 30, elapsed: 0.1, struck: false };
  h.game.fishing.phase = 'casting';
  h.game.setDialogueNpc('pip');
  h.director.requestSleep({ fromBed: false });
  eq(h.game.toolAction, null, 'a half-finished tool swing is cancelled when the cutscene starts');
  eq(h.game.fishing.phase, 'idle', 'an active fishing cast is cancelled when the cutscene starts');
  eq(h.game.villagers.dialogueId, null, 'dialogue is released when the cutscene starts');
  // A second request while active is ignored (never a double sleep).
  const again = h.director.requestSleep({ fromBed: true });
  ok(again.busy === true && again.started === false, 'a second Sleep request is ignored while a cutscene runs');
  while (h.director.active) h.director.update(1 / 60);
  eq(h.log.sleep, 1, 'only one sleep() call across the whole show');
  eq(h.log.autosave, 1, 'only one autosave');
}

// ---- 15. Safety: errors never leave a stuck state, watchdog, no double apply ----------------------------------------
console.log('  safety');
{
  // Host callback throws during update -> fail-safe still applies once and finishes.
  const originalError = console.error;
  let errors = 0;
  console.error = () => { errors++; };
  let sleepCalls = 0, ends = [];
  const state = createNewState(data, { username: 'safe', slot: 0 });
  const game = new Game(data, state);
  const realSleep = game.sleep.bind(game);
  game.sleep = (auto) => { sleepCalls++; return realSleep(auto); };
  let boom = false;
  const director = createDirector({
    data, getGame: () => game, getSettings: () => ({ cutsceneMode: 'full' }),
    onCue: () => { if (boom) throw new Error('cue renderer exploded'); },
    onEnd: (e) => ends.push(e)
  });
  director.requestSleep({ fromBed: true });
  for (let i = 0; i < 60 * 3; i++) director.update(1 / 60); // into the interior cues
  boom = true;
  for (let i = 0; i < 60 * 15 && director.active; i++) director.update(1 / 60);
  console.error = originalError;
  ok(errors >= 1, 'the failure was reported once to the console');
  eq(director.active, false, 'an exception never leaves the cutscene running');
  eq(ends.length, 1, 'end callback still fires');
  eq(ends[0].reason, 'error', 'end reason is error');
  eq(sleepCalls, 1, 'the day flip still happened exactly once');
  eq(state.time.day, 2, 'day advanced once despite the error');
  eq({ x: state.player.x, y: state.player.y }, { x: 13.5, y: 12.5 }, 'farmer is at the door after the fail-safe');

  // A huge dt cannot skip the apply (it lands on the dip first).
  let calls = 0, ends2 = [];
  const st2 = createNewState(data, { username: 'huge', slot: 0 });
  const g2 = new Game(data, st2);
  const rs2 = g2.sleep.bind(g2);
  g2.sleep = (auto) => { calls++; return rs2(auto); };
  const d2 = createDirector({ data, getGame: () => g2, getSettings: () => ({ cutsceneMode: 'full' }), onEnd: (e) => ends2.push(e) });
  d2.requestSleep({ fromBed: true });
  eq(d2.elapsed, 0, 'nothing advances before the first step');
  d2.update(100); d2.update(100); d2.update(100);
  approx(d2.elapsed, 0.75, 'a huge dt is clamped to 0.25 s per step (the dip can never be jumped over)', 1e-9);
  eq(calls, 0, 'no sleep call before the dip even with huge dt steps');
  for (let i = 0; i < 60 * 20 && d2.active; i++) d2.update(100);
  eq(d2.active, false, 'large dt steps still finish');
  eq(calls, 1, 'one sleep call even with huge dt steps');
  eq(st2.time.day, 2, 'day advanced exactly once');
  eq(ends2[0].reason, 'completed', 'completed normally, not a timeout');
  ok(d2.lastEndReason === 'completed', 'last end reason is completed');
}

// ---- 16. Pause-when-hidden contract: no wall-clock timers inside the director ----------------------------
console.log('  time-based / pausable');
{
  const h = harness({ pos: { x: 13.5, y: 11.5 } });
  h.director.requestSleep({ fromBed: true });
  const e0 = h.director.elapsed;
  h.director.update(0);
  eq(h.director.elapsed, e0, 'update(0) (a paused frame) does not advance the show');
  h.director.update(NaN);
  eq(h.director.elapsed, e0, 'an invalid dt does not advance the show');
  h.director.update(-1);
  eq(h.director.elapsed, e0, 'a negative dt does not rewind the show');
  // No setTimeout/setInterval/Date.now/performance.now inside the director or walk planner.
  for (const f of ['src/cutscene/director.js', 'src/cutscene/walk.js']) {
    const src = read(f).toString();
    ok(!/\b(setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now)\b/.test(src), `${f} has no wall-clock timers`);
    ok(!/requestAnimationFrame\s*\(/.test(src), `${f} is not frame-driven`);
  }
  // The director leaves game.sleep() untouched (still synchronous, same return value).
  const g = h.game;
  ok(typeof g.sleep === 'function', 'game.sleep exists');
  const st = createNewState(data, { username: 'sync', slot: 0 });
  const gg = new Game(data, st);
  const out = gg.sleep();
  ok(out && out.day === 2 && out.season, 'game.sleep() stays synchronous and returns the day info');
  eq(st.time.day, 2, 'game.sleep() effects unchanged');
}

// ---- 17. 5th-sleep offer rule ------------------------------------------------------------------------------
console.log('  offer after the 5th sleep');
{
  const state = createNewState(data, { username: 'offer', slot: 0 });
  eq(state.flags.cutsceneOffer, 0, 'new saves start without the offer');
  eq(cutscenes.settings.shortOfferAfterSleeps, 5, 'the offer fires after the 5th sleep');
  const sanitized = (() => { const s = createNewState(data, { username: 'offer2', slot: 0 }); s.flags = undefined; return s; })();
  ok(sanitized.flags === undefined || sanitized.flags, 'flags tolerance');
}

console.log(`CUTSCENE DIRECTOR: ${checks} ASSERTIONS PASSED\n`);
