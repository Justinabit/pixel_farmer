// =============================================================================
// Sleep cutscene director (Phase 22B). DOM-free and time-based: every duration,
// cue and rule comes from data/cutscenes.json, and the clock is the director's
// own dt accumulator (never wall-clock, never frame counts), so pausing the
// fixed-step loop (hidden tab) freezes the show and fake-clock tests are exact.
//
// States: idle · walkingHome · entering · interior · applying · waking ·
// exiting · finished · skipped
//
// It never changes how game.sleep() works: it wraps the single synchronous
// call at the blink dip (apply point), places the farmer at the wake position
// first, autosaves right after, and holds every event sleep() raises so the
// caller can replay them once control returns. 22B ships this state machine
// plus a flat 2D overlay (src/cutscene/view.js); the 3D diorama renderer
// plugs into the same viewState in 22C-22E.
// =============================================================================

import { clamp } from '../util.js';
import { findPath, planWalk, pointAlong, cumulative } from './walk.js';
import { FOOT_TRAVEL } from '../art/farmer-motion.js';

export const DIRECTOR_STATES = Object.freeze([
  'idle', 'walkingHome', 'entering', 'interior', 'applying', 'waking', 'exiting', 'finished', 'skipped'
]);

const EPS = 1e-9;

/** Fallback so tests that build their own data bundle never crash (no types -> legacy sleep). */
export const DEFAULT_CUTSCENE_DATA = Object.freeze({
  version: 1,
  settings: { shortOfferAfterSleeps: 5, fastForward: 3, holdSkipSeconds: 0.45 },
  wake: { doorApproach: [13.5, 12.5], wakePosition: [13.5, 12.5], wakeFacing: 'down' },
  triggers: { bedStationCenter: [13.5, 11.5], nearBedDistance: 2.2 },
  autoSleep: { type: 'type2', condensed: true, fadeWalkSeconds: 1.4, interiorScale: 0.6 },
  off: { fadeSeconds: 0.45, cardSeconds: 1.1, controlAt: 0.85 },
  types: null
});

export function cutsceneData(data) {
  const raw = data?.cutscenes;
  if (!raw || typeof raw !== 'object') return DEFAULT_CUTSCENE_DATA;
  return {
    ...DEFAULT_CUTSCENE_DATA,
    ...raw,
    settings: { ...DEFAULT_CUTSCENE_DATA.settings, ...(raw.settings || {}) },
    wake: { ...DEFAULT_CUTSCENE_DATA.wake, ...(raw.wake || {}) },
    triggers: { ...DEFAULT_CUTSCENE_DATA.triggers, ...(raw.triggers || {}) },
    autoSleep: { ...DEFAULT_CUTSCENE_DATA.autoSleep, ...(raw.autoSleep || {}) },
    off: { ...DEFAULT_CUTSCENE_DATA.off, ...(raw.off || raw.settings?.off || {}) }
  };
}

/**
 * Which cutscene a Sleep request should play (pure; exported for tests).
 *   fromBed (bed station Sleep button)  -> type1
 *   Menu Sleep / key N within reach of the bed -> type1, else type2
 *   forced 2:00 AM (auto)               -> type2 (condensed by the caller)
 */
export function pickTrigger(cfg, { fromBed = false, auto = false, player } = {}) {
  if (fromBed) return 'type1';
  if (auto) return 'type2';
  const [bx, by] = cfg.triggers.bedStationCenter;
  const near = !!player && Math.hypot(player.x - bx, player.y - by) <= cfg.triggers.nearBedDistance + EPS;
  return near ? 'type1' : 'type2';
}

function keyedCamera(def) {
  return !!def && !!def.camera && typeof def.camera === 'object';
}

function segDur(def, mode, scale = 1) {
  const d = mode === 'short' && def.shortDur !== undefined ? def.shortDur : def.dur;
  return Math.max(0.05, (Number(d) || 0.5) * scale);
}

function resolveSegments(defs, start, mode, scale = 1) {
  const out = [];
  let t = start;
  for (const def of defs || []) {
    const dur = segDur(def, mode, scale);
    out.push({ def, id: def.id, state: def.state || 'interior', dur, start: t, end: t + dur });
    t += dur;
  }
  return { segments: out, end: t };
}

/** Interpolate a cue offset (0..1) inside a segment to absolute time. */
const cueTime = (seg, at) => seg.start + seg.dur * clamp(Number(at) || 0, 0, 1);

/**
 * Create the director.
 * Callbacks:
 *   getGame()                -> Game instance (or null)
 *   getSettings()            -> settings object (cutsceneMode, reducedMotion)
 *   isReducedMotion()        -> boolean (optional; falls back to getSettings().reducedMotion)
 *   onAutosave()             -> persist the post-sleep state right after apply
 *   onSound(name)            -> play a cutscene sound (only known names; 22F adds the real set)
 *   onCue(cue, payload)      -> animation/logic hooks for the renderer and effects (22D-22E)
 *   onReplay(name, payload)  -> re-emit a buffered sleep() event after control returns
 *   onAnnounce(text)         -> screen-reader announcement
 *   onView(viewState)        -> called whenever the view state changes (renderer)
 *   onEnd(endState)          -> after the show finished or was skipped
 *   onOfferSetting(payload)  -> after a finished sleep (used for the 5th-sleep offer)
 */
export function createDirector({
  data = null, getGame = () => null, getSettings = () => ({}), isReducedMotion = null,
  onAutosave = () => {}, onSound = () => {}, onCue = () => {}, onReplay = () => {},
  onAnnounce = () => {}, onView = () => {}, onEnd = null, onOfferSetting = null
} = {}) {
  let active = false;
  let show = null;
  let state = 'idle';
  let elapsed = 0;
  let applied = false;
  let appliedInfo = null;
  let previousDayInfo = null;
  let captured = [];
  let capturing = false;
  let holding = false;
  let holdTime = 0;
  let endReason = null;
  let lastStepFoot = 0;
  let teleported = false;
  let bufferedView = null;
  let lastCue = null;

  const cfg = () => cutsceneData(data);
  const settings = () => getSettings() || {};
  function reducedNow() {
    if (typeof isReducedMotion === 'function') return !!isReducedMotion();
    return !!settings().reducedMotion;
  }
  function currentMode() {
    const m = settings().cutsceneMode;
    return ['full', 'short', 'off'].includes(m) ? m : 'full';
  }

  // ---- show construction -----------------------------------------------------
  function buildOffShow() {
    const off = cfg().off;
    const fade = Math.max(0.1, Number(off.fadeSeconds) || 0.45);
    const card = Math.max(0.2, Number(off.cardSeconds) || 1.1);
    const defs = [
      { id: 'offFade', dur: fade, state: 'entering', camera: 'dark', effect: { kind: 'fade', peak: 1, hold: true }, apply: 0.5 },
      { id: 'offCard', dur: card, state: 'finished', camera: 'world', dayCard: { from: 0.1, to: 0.95 }, controlAt: off.controlAt ?? 0.85 }
    ];
    const { segments, end } = resolveSegments(defs, 0, 'full');
    return finalizeShow({ kind: 'type2', mode: 'off', condensed: false, auto: false, segments, total: end, walkPlan: null, path: null });
  }

  function buildShow(kind, { auto = false, condensed = false } = {}) {
    const c = cfg();
    const mode = currentMode();
    if (mode === 'off') return buildOffShow();
    const typeDef = c.types?.[kind];
    if (!typeDef) return null;
    const g = getGame();
    const wake = c.wake;
    const segments = [];
    let seqStart = 0;
    const push = (list, scale = 1, extra = {}) => {
      const res = resolveSegments(list, seqStart, mode, scale);
      for (const s of res.segments) segments.push({ ...s, ...extra, walk: !!s.def._walk, condensedWalk: !!s.def.condensedWalk });
      seqStart = res.end;
    };
    let walkPlan = null;
    let path = null;
    let cond = !!condensed && kind === 'type2';

    if (kind === 'type1' || (kind === 'type2' && !cond)) {
      if (kind === 'type2') {
        const t2 = typeDef;
        if (t2.leadIn) push([t2.leadIn]);
        // Dynamic walk: A* over walkable tiles to the door.
        const walkCfg = t2.walk || {};
        const p = g?.s.player;
        const to = { x: wake.doorApproach[0], y: wake.doorApproach[1] };
        path = p && g ? findPath(g, { x: p.x, y: p.y }, to, {}) : null;
        const speed = Math.max(0.5, Number(g?.config?.player?.speed ?? 5.2));
        if (path) {
          const plan = planWalk(walkCfg, path.length, speed);
          plan.cum = cumulative(path.points);
          plan.path = path;
          walkPlan = plan;
        } else {
          walkPlan = { mode: 'nopath', speedMult: 1, walkSeconds: 1.2, totalSeconds: 1.2, reappearSeconds: 0,
            speedLinesFrom: Infinity, dissolveFrom: Infinity, dissolveTo: Infinity, teleportAt: Infinity,
            teleportTiles: 0, capped: false, cumulative: null, path: null };
        }
        if (mode === 'short') {
          const k = clamp(Number(walkCfg.shortWalkMult) || 0.6, 0.25, 1);
          const w = walkPlan;
          walkPlan = { ...w, speedMult: w.speedMult / k, walkSeconds: w.walkSeconds * k, totalSeconds: w.totalSeconds * k,
            reappearSeconds: w.reappearSeconds * k, speedLinesFrom: w.speedLinesFrom * k, dissolveFrom: w.dissolveFrom * k,
            dissolveTo: w.dissolveTo * k, teleportAt: w.teleportAt * k };
        }
        // `_def` keeps the raw definition reachable: { ...s, ...extra } below copies
        // enumerable props only, so the walk flag must survive the spread.
        push([{ id: 'walk', dur: Math.max(0.05, walkPlan.totalSeconds), state: 'walkingHome', camera: 'world', _walk: true }]);
        push(t2.after.segments);
      } else {
        push(typeDef.segments);
      }
    } else {
      // Condensed forced 2:00 AM sleep: quick fade-walk to the door, interior scaled.
      const t2 = typeDef;
      const dur = Math.max(0.4, Number(c.autoSleep.fadeWalkSeconds) || 1.4);
      push([{ id: 'condensedWalk', dur, state: 'walkingHome', camera: 'world',
        caption: t2.walk?.caption || t2.leadIn?.caption || '', condensedWalk: true }]);
      push(t2.after.segments, clamp(Number(c.autoSleep.interiorScale) || 0.6, 0.25, 1));
    }
    return finalizeShow({ kind, mode, condensed: cond, auto, segments, total: seqStart, walkPlan, path });
  }

  function finalizeShow(info) {
    let applyTime = null;
    let controlTime = null;
    for (const s of info.segments) {
      s.cues = (s.def.cues || []).map((c) => ({ at: cueTime(s, c.at), cue: c.cue })).sort((a, b) => a.at - b.at);
      s.sounds = (s.def.sounds || []).map((c) => ({ at: cueTime(s, c.at), sound: c.sound })).sort((a, b) => a.at - b.at);
      if (s.def.apply !== undefined) {
        s.applyAt = s.start + s.dur * clamp(Number(s.def.apply) || 0, 0, 1);
        if (applyTime === null || s.applyAt < applyTime) applyTime = s.applyAt;
      }
      if (s.def.controlAt !== undefined) {
        s.controlAt = s.start + s.dur * clamp(Number(s.def.controlAt) || 0, 0, 1);
        if (controlTime === null || s.controlAt < controlTime) controlTime = s.controlAt;
      }
    }
    info.applyTime = applyTime;
    info.controlTime = controlTime !== null ? controlTime : info.total;
    // The show never runs longer than its control-return point.
    info.total = info.controlTime;
    return info;
  }

  function segmentAt(t) {
    if (!show) return null;
    for (const s of show.segments) if (t < s.end - EPS) return s;
    return show.segments[show.segments.length - 1] || null;
  }
  function segmentById(id) { return show?.segments.find((s) => s.id === id) || null; }

  // ---- apply: the ONE synchronous game.sleep() call -----------------------------
  function applySleep() {
    if (applied) return;
    applied = true;
    const g = getGame();
    if (!g) return;
    previousDayInfo = { day: g.s.time.day, season: g.seasonName ? g.seasonName() : '' };
    try {
      const p = g.s.player;
      const [wx, wy] = cfg().wake.wakePosition;
      p.x = wx; p.y = wy;
      p.dir = cfg().wake.wakeFacing || 'down';
      // Cancel transient actions before the day flips (never a half-finished swing).
      g.toolAction = null;
      if (g.fishing && g.fishing.phase !== 'idle' && typeof g.cancelFishing === 'function') g.cancelFishing();
      captured = [];
      capturing = true;
      let info = null;
      try {
        info = g.sleep(!!show?.auto);
      } finally {
        capturing = false;
      }
      if (info) appliedInfo = info;
    } catch (err) {
      capturing = false;
      console.error('[PixelFarmer] cutscene sleep failed', err);
    }
    try { onAutosave(); } catch (err) { console.error('[PixelFarmer] cutscene autosave failed', err); }
  }

  /** Called by the host for every game event: returns true when buffered for replay. */
  function captureEvent(name, payload) {
    if (!capturing) return false;
    captured.push({ name, payload });
    return true;
  }

  function replayCaptured() {
    const list = captured;
    captured = [];
    for (const ev of list) {
      if (ev.name === 'save' || ev.name === 'autosave') continue; // autosave already ran right after sleep()
      try { onReplay(ev.name, ev.payload); } catch (err) { console.error('[PixelFarmer] cutscene replay failed', err); }
    }
  }

  // ---- walk simulation -------------------------------------------------------------
  const STRIDE = (FOOT_TRAVEL * 2) / 16; // tiles walked per step (16px tiles)

  function walkDistanceAt(local) {
    const plan = show.walkPlan;
    const seg = segmentById('walk');
    if (!plan?.path || !seg) return 0;
    const g = getGame();
    const speed = Math.max(0.5, Number(g?.config?.player?.speed ?? 5.2));
    const v = speed * plan.speedMult;
    const len = plan.path.length;
    if (plan.mode === 'timelapse' && local >= plan.dissolveTo - EPS) {
      const start = Math.max(len - plan.teleportTiles, v * plan.dissolveTo);
      return Math.min(len, start + v * Math.max(0, local - plan.dissolveTo));
    }
    return Math.min(len, v * local);
  }

  function walkPositionAt(local) {
    const plan = show.walkPlan;
    if (!plan) return null;
    if (plan.mode === 'nopath' || !plan.path) return null;
    const d = walkDistanceAt(local);
    const pos = pointAlong(plan.path.points, d, plan.cumulative);
    return { x: pos.x, y: pos.y, dir: pos.dir, d };
  }

  function surfaceAt(g, x, y) {
    const tile = g.tile(Math.floor(x), Math.floor(y));
    if (tile?.tilled) return 'soil';
    const t = g.terrainAt(Math.floor(x), Math.floor(y));
    return t === 'D' ? 'dirt' : t === 'P' ? 'path' : t === 'S' ? 'sand' : 'grass';
  }

  function advanceWalk(local) {
    const g = getGame();
    if (!g) return;
    const pos = walkPositionAt(local);
    if (!pos) return;
    const p = g.s.player;
    p.x = pos.x; p.y = pos.y;
    if (pos.dir) p.dir = pos.dir;
    // Footstep cues: every stride emits a step sound for the surface + a dust puff.
    const foot = Math.floor(pos.d / STRIDE);
    if (foot > lastStepFoot) {
      lastStepFoot = foot;
      const surface = surfaceAt(g, p.x, p.y);
      onCue('step', { x: p.x, y: p.y, dir: p.dir, surface, foot });
      onSound(surface === 'grass' ? 'stepGrass' : surface === 'dirt' || surface === 'soil' ? 'stepDirt' : 'stepWood');
      if (cfg().types?.type2?.walk?.stepDust !== false) onCue('dust', { x: p.x, y: p.y + 0.28, surface });
    }
  }

  // ---- view state (pure function of show + elapsed) ---------------------------------
  function computeView() {
    const c = cfg();
    const seg = segmentAt(elapsed);
    const view = {
      active, type: show?.kind || null, mode: show?.mode || null, condensed: !!show?.condensed, auto: !!show?.auto,
      state: active ? state : (show ? state : 'idle'),
      segmentId: seg?.id || null,
      segmentT: seg ? clamp((elapsed - seg.start) / seg.dur, 0, 1) : 0,
      elapsed, total: show?.total || 0, applied,
      cover: 0, iris: null, irisCenter: null,
      caption: '', captionAlpha: 0, card: null, cardAlpha: 0,
      cue: lastCue,
      sleeping: false, zzz: false,
      reduced: reducedNow(),
      skip: { visible: active && !!show && show.mode !== 'off', holdProgress: 0, fastForward: !!holding, rate: rate() },
      walk: null, day: null, interior: null
    };
    if (!show || !seg) return view;
    const def = seg.def;
    const t = view.segmentT;
    const camWorld = def.camera === 'world';
    // Cover: 0 = live world (top-down camera), 1 = interior presentation.
    if (def.condensedWalk) {
      view.cover = clamp((t - 0.2) / 0.3, 0, 1); // fade out, teleport at 0.5, stay dark
    } else {
      view.cover = camWorld ? 0 : 1;
      const eff = def.effect;
      if (eff) {
        if (Array.isArray(eff.center)) view.irisCenter = eff.center.slice(0, 2);
        const from = eff.from ?? 0, to = eff.to ?? 1;
        const p = clamp((t - from) / Math.max(EPS, to - from), 0, 1);
        if (eff.kind === 'irisIn' && t >= from) { view.cover = 1 - p; view.iris = p; }
        else if (eff.kind === 'wipeOut' && t >= from) { view.cover = p; view.iris = null; }
        else if (eff.kind === 'blink') {
          const peak = Number(eff.peak) || 0.5;
          view.cover = Math.max(view.cover, peak * (eff.hold ? clamp(t / 0.5, 0, 1) : 1 - Math.abs(t * 2 - 1)));
        } else if (eff.kind === 'fade') {
          view.cover = Math.max(view.cover, (Number(eff.peak) || 1) * (eff.hold ? clamp(t / 0.5, 0, 1) : 1 - Math.abs(t * 2 - 1)));
        }
      }
      if (def.dayCard || def.id === 'outside' || def.id === 'offCard') { view.cover = 0; view.iris = null; }
    }
    if (def.caption) {
      view.caption = def.caption;
      view.captionAlpha = clamp(t / 0.12, 0, 1) * clamp((1 - t) / 0.2, 0, 1);
    }
    if (def.dayCard && applied) {
      const from = def.dayCard.from ?? 0.1, to = def.dayCard.to ?? 0.95;
      if (t >= from && t <= to) {
        const g = getGame();
        const a = clamp((t - from) / 0.1, 0, 1) * clamp((to - t) / 0.12, 0, 1);
        view.card = {
          day: appliedInfo?.day ?? g?.s.time.day ?? 0,
          season: appliedInfo?.season ?? (g?.seasonName ? g.seasonName() : ''),
          weather: appliedInfo?.weather ?? (g?.weatherLabel ? g.weatherLabel() : (g?.s.weather || 'sun')),
          toasts: captured.filter((ev) => ev.name === 'toast').map((ev) => String(ev.payload))
        };
        view.cardAlpha = a;
      }
    }
    if (seg.walk && show.walkPlan) {
      const plan = show.walkPlan;
      const local = clamp(elapsed - seg.start, 0, seg.dur);
      view.walk = {
        mode: plan.mode, local, duration: seg.dur, progress: clamp(local / seg.dur, 0, 1),
        speedMult: plan.speedMult,
        speedLines: plan.mode === 'speed' && plan.speedMult > 1.15 || (plan.mode === 'timelapse' && local >= plan.speedLinesFrom),
        dissolve: plan.mode === 'timelapse' ? clamp((local - plan.dissolveFrom) / Math.max(EPS, plan.dissolveTo - plan.dissolveFrom), 0, 1) : 0,
        eveningTint: (() => {
          const tint = cfg().types?.type2?.walk?.eveningTint || {};
          return clamp((clamp(local / Math.max(EPS, plan.totalSeconds), 0, 1) - (Number(tint.start) || 0)) / Math.max(EPS, (Number(tint.end) || 0.55) - (Number(tint.start) || 0)), 0, 1);
        })()
      };
    } else if (def.condensedWalk) {
      view.walk = { mode: 'condensed', local: clamp(elapsed - seg.start, 0, seg.dur), duration: seg.dur,
        progress: t, speedMult: 1, speedLines: false, dissolve: 0, eveningTint: 0 };
    }
    if (applied) {
      const g = getGame();
      if (g) view.day = { day: g.s.time.day, previousDay: previousDayInfo?.day ?? Math.max(1, g.s.time.day - 1),
        season: g.seasonName ? g.seasonName() : '', previousSeason: previousDayInfo?.season || '',
        weather: g.weatherLabel ? g.weatherLabel() : g.s.weather };
      view.sleeping = seg.id === 'window';
      view.zzz = seg.id === 'window';
    }
    view.skip.holdProgress = holding ? clamp(holdTime / Math.max(0.1, Number(c.settings.holdSkipSeconds) || 0.45), 0, 1) : 0;
    // Interior staging descriptor for the 3D diorama (22C+): resolve the
    // segment's camera into a concrete keyed camera + look so the room stage
    // can draw it. 'hold' keeps the previous interior framing (the blink dip);
    // 'interior-in' and the iris-open at the end of the world-camera arrival
    // peek at the next interior shot at t=0.
    const camOf = def.camera;
    const desc = (srcSeg, tFixed, extra) => ({
      shot: srcSeg.def.shot || null,
      segmentId: srcSeg.id,
      camera: srcSeg.def.camera,
      look: srcSeg.def.look || null,
      timelapse: srcSeg.def.timelapse || null,
      cues: srcSeg.cues.map((x) => ({ at: x.at, cue: x.cue })),
      timed: { start: srcSeg.start, dur: srcSeg.dur, end: srcSeg.end },
      tFixed, ...extra
    });
    let interior = null;
    if (show.mode !== 'off') {
      if (camOf && typeof camOf === 'object') {
        interior = desc(seg, null, {});
      } else if (camOf === 'hold') {
        const prev = [...show.segments].reverse().find((x) => x.start < seg.start && keyedCamera(x.def));
        if (prev) interior = desc(prev, 1, { held: true, cues: [], timed: { start: seg.start, dur: seg.dur, end: seg.end } });
      } else if (camOf === 'interior-in' || (camOf === 'world' && view.iris !== null)) {
        const next = show.segments.find((x) => x.start >= seg.end - EPS && keyedCamera(x.def));
        if (next) interior = desc(next, 0, { peek: true, cues: [], timed: { start: seg.start, dur: seg.dur, end: seg.end } });
      }
    }
    view.interior = interior;
    view.segmentStart = seg.start;
    view.segmentEnd = seg.end;
    view.segmentDur = seg.dur;
    return view;
  }

  // ---- lifecycle -------------------------------------------------------------------
  function fireCues(seg, from, to) {
    for (const c of seg.cues) {
      if (c.at > from + EPS && c.at <= to + EPS) {
        lastCue = { cue: c.cue, at: c.at, age: 0, segmentId: seg.id };
        onCue(c.cue, { at: c.at, segmentId: seg.id, x: getGame()?.s.player.x, y: getGame()?.s.player.y });
      }
    }
    for (const s of seg.sounds) {
      if (s.at > from + EPS && s.at <= to + EPS) onSound(s.sound);
    }
  }

  function begin(kind, opts = {}) {
    const built = buildShow(kind, opts);
    if (!built) return false;
    show = built;
    active = true;
    elapsed = 0;
    applied = false;
    appliedInfo = null;
    previousDayInfo = null;
    captured = [];
    capturing = false;
    holding = false;
    holdTime = 0;
    endReason = null;
    lastStepFoot = 0;
    teleported = false;
    lastCue = null;
    state = segmentAt(0)?.state || 'entering';
    const g = getGame();
    if (g) {
      g.toolAction = null;
      if (g.fishing && g.fishing.phase !== 'idle' && typeof g.cancelFishing === 'function') g.cancelFishing();
      if (g.setDialogueNpc) g.setDialogueNpc(null);
      // Reset the step counter to the current walked distance (0 at the start).
      lastStepFoot = 0;
    }
    const label = kind === 'type1' ? 'Bedtime at home' : 'Long way home';
    onAnnounce(show.mode === 'off' ? 'Sleeping until morning.' : `${label}. The farmer sleeps until morning.`);
    // Cues at offset 0 of the first segment (e.g. faceDoor) fire on start.
    const first = segmentAt(0);
    if (first) fireCues(first, -(2 * EPS), 1e-12);
    const view = computeView();
    bufferedView = view;
    onView(view);
    return true;
  }

  /**
   * Request a sleep. Returns { started, type, mode, condensed, fallback, busy }.
   * When no cutscene data is loaded `fallback` is true and the caller applies
   * the day flip the legacy way.
   */
  function requestSleep({ fromBed = false, auto = false } = {}) {
    if (active) return { started: false, type: null, mode: null, fallback: false, busy: true };
    const c = cfg();
    if (!c.types) return { started: false, type: null, mode: null, fallback: true };
    const g = getGame();
    const kind = pickTrigger(c, { fromBed, auto, player: g?.s.player });
    const condensed = !!auto && kind === 'type2' && !!c.autoSleep.condensed;
    const ok = begin(kind, { auto, condensed });
    if (!ok) return { started: false, type: null, mode: null, fallback: true };
    return { started: true, type: kind, mode: show.mode, condensed, fallback: false, busy: false };
  }

  function rate() {
    return holding ? Math.max(1, Number(cfg().settings.fastForward) || 3) : 1;
  }

  /** Advance the show by dt seconds (already scaled game time). */
  function update(dtRaw) {
    if (!active || !show) return bufferedView;
    let dt = Number(dtRaw);
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(0.25, dt) * rate();
    const prev = elapsed;
    elapsed += dt;
    try {
      // 1. Walk movement inside the dynamic walk segment.
      const walkSeg = segmentById('walk');
      if (walkSeg && elapsed > walkSeg.start && elapsed <= walkSeg.end + EPS) {
        const local = Math.min(walkSeg.dur, elapsed - walkSeg.start);
        const plan = show.walkPlan;
        if (plan?.mode === 'timelapse' && !teleported && local >= plan.dissolveTo - EPS) teleported = true;
        advanceWalk(local);
      }
      // 2. Cues and sounds crossed in (prev, elapsed].
      for (const s of show.segments) {
        if (s.end < prev - EPS || s.start > elapsed + EPS) continue;
        fireCues(s, Math.max(prev, s.start), Math.min(elapsed, s.end));
      }
      // 3. Apply sleep() at the blink dip, exactly once.
      if (!applied && show.applyTime !== null && elapsed + EPS >= show.applyTime) applySleep();
      // 4. Segment state label.
      const cur = segmentAt(elapsed);
      if (cur) state = cur.state || state;
      // 5. Control returns at the control-return time; a 1.5 s watchdog guards against stuck states.
      if (show.controlTime !== null && elapsed + EPS >= show.controlTime) {
        if (!applied) applySleep();
        finish('completed');
        return bufferedView;
      }
      if (elapsed > show.total + 1.5) { finish('timeout'); return bufferedView; }
      // 6. Per-frame view state.
      const view = computeView();
      bufferedView = view;
      onView(view);
      return view;
    } catch (err) {
      console.error('[PixelFarmer] cutscene update failed', err);
      failSafe();
      return bufferedView;
    }
  }

  /** Skip to the end state: apply the day flip if needed, then finish. */
  function skip() {
    if (!active || !show) return false;
    if (!applied) {
      elapsed = Math.max(elapsed, (show.applyTime ?? 0) + EPS);
      applySleep();
    }
    finish('skipped');
    return true;
  }

  function failSafe() {
    try { if (!applied) applySleep(); } catch (err) { console.error('[PixelFarmer] cutscene fail-safe failed', err); }
    finish('error');
  }

  function finish(reason) {
    if (!active) return;
    endReason = reason;
    const skipped = reason === 'skipped';
    const finishedShow = show;
    active = false;
    holding = false;
    holdTime = 0;
    state = skipped ? 'skipped' : 'finished';
    elapsed = finishedShow.controlTime ?? finishedShow.total;
    const g = getGame();
    const endState = {
      reason, skipped, type: finishedShow.kind, mode: finishedShow.mode, auto: !!finishedShow.auto, applied,
      day: applied && g ? { day: g.s.time.day, season: g.seasonName ? g.seasonName() : '', weather: g.weatherLabel ? g.weatherLabel() : g.s.weather } : null,
      totalDays: g?.s?.stats?.totalDays ?? 0
    };
    // Replay buffered sleep() events after control returns, then hide the overlay.
    replayCaptured();
    if (g && typeof g.restoreDialogue === 'function') g.restoreDialogue();
    const finalView = computeView();
    finalView.active = false;
    finalView.cover = 0;
    finalView.iris = null;
    finalView.card = null;
    finalView.cardAlpha = 0;
    finalView.caption = '';
    finalView.captionAlpha = 0;
    finalView.skip.visible = false;
    finalView.internal = true; // view.js uses this to turn the overlay off
    bufferedView = finalView;
    show = null;
    onView(finalView);
    try { onEnd?.(endState); } catch (err) { console.error('[PixelFarmer] cutscene onEnd failed', err); }
    try { onOfferSetting?.(endState); } catch (err) { console.error('[PixelFarmer] cutscene offer failed', err); }
  }

  // ---- Skip control: tap = skip, press-and-hold >= holdSkipSeconds = 3x fast-forward ----
  function pressSkip() {
    if (!active) return;
    if (show?.mode === 'off') { skip(); return; }
    holding = true;
    holdTime = 0;
  }
  function releaseSkip() {
    if (!active) return;
    const held = holdTime;
    holding = false;
    holdTime = 0;
    const threshold = Math.max(0.1, Number(cfg().settings.holdSkipSeconds) || 0.45);
    if (held < threshold - EPS) skip(); // a tap skips; a held press was fast-forward
  }
  /** Real-time hold timer (never multiplied by the fast-forward rate). */
  function tickHold(realDt) {
    if (!active || !holding) return;
    holdTime += Math.max(0, Number(realDt) || 0);
  }
  /** Hold-to-skip watchdog: called by the host every real step (also while paused). */
  function holdWatchdog() {
    tickHold(STEP_REAL);
    if (active && holding && holdTime >= Math.max(0.1, Number(cfg().settings.holdSkipSeconds) || 0.45)) skip();
  }
  const STEP_REAL = 1 / 60;
  function cancel() {
    if (!active) return;
    if (!applied) { elapsed = Math.max(elapsed, (show.applyTime ?? 0) + EPS); applySleep(); }
    finish('cancelled');
  }

  return {
    get active() { return active; },
    get state() { return state; },
    get show() { return show; },
    get elapsed() { return elapsed; },
    get total() { return show?.controlTime ?? show?.total ?? 0; },
    get applied() { return applied; },
    get appliedInfo() { return appliedInfo; },
    get lastEndReason() { return endReason; },
    get holding() { return holding; },
    get holdTime() { return holdTime; },
    get rate() { return rate(); },
    get view() { return bufferedView; },
    get captured() { return captured; },
    requestSleep, update, skip, cancel, captureEvent, pressSkip, releaseSkip, tickHold, holdWatchdog,
    buildShow, pickTrigger: (opts) => pickTrigger(cfg(), opts)
  };
}
