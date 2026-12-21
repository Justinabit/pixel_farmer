// Phase 22A sleep-cutscene timeline data: structure, numeric rules and totals.
// The cutscene module itself is not wired into the game until Phase 22B, so this
// test only guards the JSON contract the director will consume.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

console.log('--- Phase 22A sleep-cutscene timeline data --------------------------');

const raw = JSON.parse(readFileSync(new URL('../data/cutscenes.json', import.meta.url), 'utf8'));
const themes = readFileSync(new URL('../styles/theme.css', import.meta.url), 'utf8');

// 1. Top-level contract.
eq(raw.version, 1, 'cutscene data is versioned');
eq(Object.keys(raw.types).sort(), ['type1', 'type2'], 'exactly two cutscene types');
eq(Object.keys(raw.wake).sort(), ['_note', 'doorApproach', 'wakePosition', 'wakeFacing', 'exteriorDoorTile'].sort(),
  'wake contract keys');
eq(raw.wake.wakeFacing, 'down', 'the farmer wakes facing down');
eq(raw.wake.doorApproach, raw.wake.wakePosition, 'the cutscene starts and ends at the same door position');
eq(raw.triggers.bedStationCenter, [13.5, 11.5], 'bed station centre sits on the bed tiles');
ok(raw.triggers.nearBedDistance > 0 && raw.triggers.nearBedDistance < 3, 'near-bed radius is a tile-scale distance');
eq(raw.autoSleep.type, 'type2', 'forced 2:00 AM sleep uses Type 2');
eq(raw.autoSleep.condensed, true, 'forced 2:00 AM sleep is condensed');
eq(raw.settings.shortOfferAfterSleeps, 5, 'short-cutscene setting is offered once after the 5th sleep');
eq(raw.settings.fastForward, 3, 'skip offers 3x fast-forward');
eq(raw.types.type1.title, 'Bedtime at home', 'Type 1 title');
eq(raw.types.type2.title, 'Long way home', 'Type 2 title');

// 2. Every segment: unique id, positive durations, short never longer than full,
//    cues/sounds/effects inside 0..1, camera keys monotonic, state is a director state.
const STATES = new Set(['walkingHome', 'entering', 'interior', 'applying', 'waking', 'exiting', 'finished']);
function checkSegments(list, label) {
  const ids = new Set();
  for (const seg of list) {
    ok(typeof seg.id === 'string' && seg.id.length > 0, `${label}: segment has an id`);
    ok(!ids.has(seg.id), `${label}: segment id ${seg.id} is unique`);
    ids.add(seg.id);
    ok(seg.dur > 0, `${label}/${seg.id}: dur > 0`);
    if (seg.shortDur !== undefined) ok(seg.shortDur > 0 && seg.shortDur <= seg.dur, `${label}/${seg.id}: shortDur in (0, dur]`);
    ok(STATES.has(seg.state), `${label}/${seg.id}: state ${seg.state} is a director state`);
    for (const cue of seg.cues || []) {
      eq(Object.keys(cue).sort(), ['at', 'cue'], `${label}/${seg.id}: cue shape`);
      ok(cue.at >= 0 && cue.at <= 1, `${label}/${seg.id}: cue ${cue.cue} inside 0..1`);
    }
    for (const snd of seg.sounds || []) {
      ok(snd.at >= 0 && snd.at <= 1 && typeof snd.sound === 'string', `${label}/${seg.id}: sound inside 0..1`);
    }
    if (seg.camera && typeof seg.camera === 'object') {
      ok(seg.camera.fov > 20 && seg.camera.fov < 70, `${label}/${seg.id}: camera fov in range`);
      eq(seg.camera.snap.length, 3, `${label}/${seg.id}: snap anchor is a 3D point`);
      let prev = -1;
      for (const key of seg.camera.keys) {
        ok(key.t > prev, `${label}/${seg.id}: camera key t ascending`);
        prev = key.t;
        eq(key.pos.length, 3, `${label}/${seg.id}: key pos 3D`);
        eq(key.target.length, 3, `${label}/${seg.id}: key target 3D`);
        ok(key.pos[1] > 0.2 && key.pos[1] < raw.room.height + 1.2, `${label}/${seg.id}: camera stays inside the room height`);
        ok(key.pos[2] > 0 && key.pos[2] < raw.room.depth + 3.5, `${label}/${seg.id}: camera stays in front of the back wall, inside the room depth band`);
        ok(key.pos[0] > -0.5 && key.pos[0] < raw.room.width + 0.5, `${label}/${seg.id}: camera x inside the room width`);
      }
    }
    if (seg.look) {
      let prev = -1;
      for (const key of seg.look.keys) {
        ok(key.t > prev, `${label}/${seg.id}: look key t ascending`);
        prev = key.t;
        ok(key.amb.length === 3 && key.amb.every((v) => v > 0 && v <= 1.05), `${label}/${seg.id}: amb is an RGB triplet`);
        ok((key.lamp ?? 0) >= 0, `${label}/${seg.id}: lamp not negative`);
        if (key.shaftColor !== undefined) ok(['moon', 'dusk', 'gold'].includes(key.shaftColor), `${label}/${seg.id}: shaft colour is a known key`);
        if (key.sky !== undefined) ok(['dusk', 'night', 'dawn'].includes(key.sky), `${label}/${seg.id}: sky is a known key`);
      }
    }
  }
  return ids;
}

const t1 = raw.types.type1.segments;
const ids1 = checkSegments(t1, 'type1');
for (const req of ['panelClose', 'stepUp', 'irisIn', 'wide', 'toBed', 'bedCloseUp', 'dip', 'window', 'dawn', 'toDoor', 'outside']) {
  ok(ids1.has(req), `type1 has segment ${req}`);
}
const t2 = raw.types.type2;
const ids2 = checkSegments([t2.leadIn, ...t2.after.segments], 'type2');
for (const req of ['leadIn', 'arrive', 'highWide', 'flop', 'dip', 'window', 'dawn', 'toDoor', 'outside']) {
  ok(ids2.has(req), `type2 has segment ${req}`);
}

// 3. Exactly one apply point per show, inside the dip segment, and sleep is not called elsewhere.
for (const [label, list] of [['type1', t1], ['type2', t2.after.segments]]) {
  const applies = list.filter((s) => s.apply !== undefined);
  eq(applies.length, 1, `${label}: exactly one segment applies sleep()`);
  eq(applies[0].id, 'dip', `${label}: sleep() is applied in the blink dip`);
  eq(applies[0].state, 'applying', `${label}: dip is the applying state`);
  ok(applies[0].apply > 0 && applies[0].apply < 1, `${label}: apply point inside the dip`);
  ok(applies[0].dur >= 0.2 && applies[0].dur <= 0.45, `${label}: blink dip is 0.2-0.45 s`);
  const flips = list.filter((s) => s.timelapse && s.timelapse.calendarFlip !== undefined);
  eq(flips.length, 1, `${label}: one calendar flip in the window time-lapse`);
  ok(applies.indexOf(applies[0]) < list.indexOf(flips[0]) + 1, `${label}: dip comes before/at the window shot`);
  const cards = list.filter((s) => s.dayCard);
  eq(cards.length, 1, `${label}: exactly one day card`);
  ok(cards[0].dayCard.from < cards[0].dayCard.to, `${label}: day card range valid`);
  const ctrl = list.filter((s) => s.controlAt !== undefined);
  eq(ctrl.length, 1, `${label}: exactly one control-return point`);
  ok(ctrl[0].controlAt > 0 && ctrl[0].controlAt < 1, `${label}: control returns before the last segment ends`);
  ok(ctrl[0].dayCard.from < ctrl[0].controlAt, `${label}: the day card is showing when control returns`);
}

// 4. Durations and totals against the brief.
const sum = (list, key = 'dur') => list.reduce((a, s) => a + (s[key] ?? s.dur), 0);
const r3 = (v) => Math.round(v * 1000) / 1000;
const t1Full = r3(sum(t1));
const t1Short = r3(sum(t1, 'shortDur'));
ok(t1Full >= 11 && t1Full <= 13, `type1 full is 11-13 s (${t1Full})`);
ok(t1Short >= 6 && t1Short <= 9, `type1 short is 6-9 s (${t1Short})`);
const outside1 = t1.find((s) => s.id === 'outside');
const t1Control = r3(t1Full - outside1.dur + outside1.dur * outside1.controlAt);
ok(Math.abs(t1Control - 12.4) <= 0.35, `type1 control returns ~12.4 s (${t1Control})`);
const dip1 = t1.find((s) => s.id === 'dip');
ok(dip1.dur === 0.3, 'type1 blink dip is the planned 0.3 s window');
const t2AfterFull = r3(sum(t2.after.segments));
const t2AfterShort = r3(sum(t2.after.segments, 'shortDur'));
const walk = t2.walk;
ok(walk.maxWalkSeconds === 5 && walk.maxSpeedMult === 2.2, 'type2 speed rule: >5 s walk speeds up to max 2.2x');
ok(walk.timelapseAfterSeconds === 11 && walk.timelapseWalkSeconds === 2.5 && walk.teleportTiles === 4,
  'type2 long-walk rule: >11 s -> 2.5 s walk + sky time-lapse, reappear 4 tiles from the door');
ok(walk.minSeconds < 1, 'short walks still play at least minSeconds');
const t2Typical = r3(t2.leadIn.dur + walk.maxWalkSeconds + t2AfterFull);
ok(t2Typical >= 13 && t2Typical <= 15, `type2 typical total ~14.2 s (${t2Typical})`);
const t2Min = r3(t2.leadIn.dur + walk.minSeconds + t2AfterFull);
ok(t2Min >= 9 && t2Min <= 11, `type2 shortest total inside 9-11 s (${t2Min})`);
// Worst case: the walk phase lasts timelapseAfterSeconds (its last timelapseWalkSeconds
// are at max speed and the dissolve covers the final part of them), then the fixed interior.
ok(walk.timelapseDissolveSeconds <= walk.timelapseWalkSeconds, 'the sky dissolve fits inside the last 2.5 s of walking');
const t2Max = r3(t2.leadIn.dur + walk.timelapseAfterSeconds + t2AfterFull);
ok(t2Max <= 20.5, `type2 worst total (farthest corner, time-lapse gate) stays under ~20.5 s (${t2Max})`);
const outside2 = t2.after.segments.find((s) => s.id === 'outside');
const t2Control = r3(t2Typical - outside2.dur + outside2.dur * outside2.controlAt);
ok(Math.abs(t2Control - 14.2) <= 0.35, `type2 typical control returns ~14.2 s (${t2Control})`);
const dip2 = t2.after.segments.find((s) => s.id === 'dip');
eq(dip2.dur, 0.3, 'type2 blink dip is the planned 0.3 s window');
const t2DipAt = r3(t2.leadIn.dur + walk.maxWalkSeconds + sum(t2.after.segments.slice(0, t2.after.segments.indexOf(dip2))) + dip2.dur * dip2.apply);
ok(t2DipAt >= 8.8 && t2DipAt <= 9.5, `type2 sleep applies around 9.0-9.3 s for a capped walk (${t2DipAt})`);
ok(t2.leadIn.caption === 'Time to head home', 'type2 yawn caption text');
ok(/Time to head home/.test(raw.types.type2.walk._note) || /Time to head home/.test(t2.leadIn.sunken), 'the walk during caption is documented');
for (const [label, s] of [['type1', t1.find((x) => x.id === 'window')], ['type2', t2.after.segments.find((x) => x.id === 'window')]]) {
  ok(s.timelapse.to === 1 && s.timelapse.from === 0, `${label}: window time-lapse spans the shot`);
  ok(/weather/i.test(s.sunken), `${label}: window time-lapse uses the new day's weather`);
}
ok(t1.find((s) => s.id === 'bedCloseUp').sunken.includes('lamp off') && t1.find((s) => s.id === 'bedCloseUp').sunken.includes('moonlit'), 'type1 lamp click + dim to moonlit');
ok(/SHOT 1/.test(t1.find((s) => s.id === 'wide').sunken) && /SHOT 2/.test(t1.find((s) => s.id === 'toBed').sunken)
  && /SHOT 3/.test(t1.find((s) => s.id === 'bedCloseUp').sunken) && /SHOT 4/.test(t1.find((s) => s.id === 'window').sunken)
  && /SHOT 5/.test(t1.find((s) => s.id === 'dawn').sunken) && /SHOT 6/.test(t1.find((s) => s.id === 'toDoor').sunken),
  'type1 carries all six numbered shots');
ok(/flop/i.test(t2.after.segments.find((s) => s.id === 'flop').sunken) && /bounce/i.test(t2.after.segments.find((s) => s.id === 'flop').sunken),
  'type2 face-first flop with bed bounce');
ok(/bedhead/i.test(t2.after.segments.find((s) => s.id === 'dawn').sunken), 'type2 dawn shows bedhead');

// 5. Room geometry is inside the room box and uses named theme tokens.
const room = raw.room;
for (const k of ['door', 'window', 'bed', 'rug', 'toolRack', 'calendar', 'clock']) {
  const r = room[k];
  ok(r.x0 >= 0 && r.x1 <= room.width && r.x1 > r.x0, `room.${k} x-range inside the room`);
}
ok(room.window.y1 <= room.height && room.door.height < room.height, 'openings fit under the ceiling');
ok(room.lamp[1] > 0.5 && room.lamp[1] < room.height, 'lamp hangs inside the room');
eq(room.lamp.length, 3, 'lamp position is 3D');
ok(raw.types.type1.segments.some((s) => /hat/i.test(s.sunken)), 'type1 mentions the hat on the hook');
ok(themes.includes('--color-outline'), 'theme exposes the outline colour the diorama letterboxes with');

// 6. One JSON, no NaN, round-trips cleanly.
const text = readFileSync(new URL('../data/cutscenes.json', import.meta.url), 'utf8');
ok(!/NaN|Infinity/.test(text), 'no NaN/Infinity in the timeline data');
eq(JSON.parse(JSON.stringify(raw)), raw, 'timeline data round-trips');

console.log(`CUTSCENE TIMELINE: ${checks} ASSERTIONS PASSED\n`);
