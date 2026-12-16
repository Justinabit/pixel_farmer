// Saves, guest start flow, export/import validation, storage errors,
// persistent storage request, local-save reminder, and audio unlock/suspend (Phase 11).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData } from '../src/config.js';
import { createNewState, sanitizeState } from '../src/state.js';
import * as Save from '../src/save.js';
import * as Auth from '../src/auth.js';
import { createAudio } from '../src/audio.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const data = buildData(Object.fromEntries(['config', 'crops', 'items', 'levels', 'rebirth', 'npcs']
  .map((n) => [n, JSON.parse(read(`data/${n}.json`))])));

let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

function makeStorage({ throwOnSet = null, throwOnGet = null } = {}) {
  const m = new Map();
  return {
    getItem(k) {
      if (throwOnGet) throw throwOnGet;
      return m.has(k) ? m.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnSet) throw throwOnSet;
      m.set(k, String(v));
    },
    removeItem(k) { m.delete(k); },
    clear() { m.clear(); }
  };
}

const prevStorage = globalThis.localStorage;
globalThis.localStorage = makeStorage();

console.log('--- saves, guest flow, backup & audio lifecycle (Phase 11) --------');

try {
  // 1. Guest flow cannot collide with registered usernames.
  ok(!Auth.USERNAME_RE.test(Auth.GUEST_USER), 'GUEST_USER cannot match USERNAME_RE');
  eq(Auth.displayName(Auth.GUEST_USER), 'Guest', 'guest displays as Guest');
  eq(Auth.displayName('alice'), 'alice', 'regular username displays unchanged');
  const gRes = Auth.playAsGuest();
  eq(gRes, { ok: true, username: Auth.GUEST_USER }, 'playAsGuest creates guest session');
  eq(Auth.isGuest(), true, 'isGuest is true for guest session');
  eq(Save.getLastUser(), Auth.GUEST_USER, 'guest stored as lastUser');
  Auth.logout();
  eq(Auth.isGuest(), false, 'logout clears guest session');

  // 2. Export/import serialization & validation.
  const state = createNewState(data, { username: Auth.GUEST_USER, slot: 0 });
  state.cash = 987;
  state.level = 4;
  state.time.day = 9;
  const serialized = Save.serializeSave(state);
  const envelope = JSON.parse(serialized);
  eq(envelope.format, Save.SAVE_EXPORT_FORMAT, 'export envelope carries format identifier');
  eq(envelope.schemaVersion, Save.SAVE_EXPORT_VERSION, 'export envelope carries schemaVersion');
  ok(typeof envelope.exportedAt === 'number', 'export envelope carries timestamp');
  eq(Save.saveExportFilename(Auth.GUEST_USER, 0, state), 'pixel-farmer-guest-slot1-day9.json', 'export filename strips @ and uses 1-based slot + day');

  const valid = Save.validateSaveText(serialized, data, sanitizeState);
  eq(valid.ok, true, 'valid exported save passes validation');
  eq(valid.summary, { day: 9, season: 0, level: 4, cash: 987 }, 'validation summary matches state');

  // Raw (unwrapped) legacy state object is also accepted for migration.
  const rawValid = Save.validateSaveText(JSON.stringify(state), data, sanitizeState);
  eq(rawValid.ok, true, 'unwrapped legacy state JSON passes validation');

  // Invalid inputs are rejected cleanly.
  const badCases = [
    ['', 'empty string'],
    ['{not json', 'broken JSON'],
    ['[]', 'JSON array'],
    ['"hello"', 'JSON primitive'],
    [JSON.stringify({ format: 'other-game', state: {} }), 'wrong format'],
    [JSON.stringify({ format: Save.SAVE_EXPORT_FORMAT, state: null }), 'missing state'],
    [JSON.stringify({ hello: 'world' }), 'unrelated object'],
    [JSON.stringify({ ...state, time: { day: 0 } }), 'invalid day 0'],
    [JSON.stringify({ ...state, cash: -50 }), 'negative cash'],
    [JSON.stringify({ ...state, level: 0 }), 'level 0'],
    [JSON.stringify({ ...state, inventory: null }), 'missing inventory'],
    [JSON.stringify({ ...state, terrain: '', tiles: [] }), 'missing map'],
    [JSON.stringify({ ...state, tiles: [{ tilled: false }] }), 'wrong tile count']
  ];
  for (const [input, label] of badCases) {
    const r = Save.validateSaveText(input, data, sanitizeState);
    eq(r.ok, false, `rejects ${label}`);
    ok(typeof r.error === 'string' && r.error.length > 5, `${label} includes helpful error message`);
  }
  const huge = Save.validateSaveText('x'.repeat(Save.MAX_IMPORT_BYTES + 10), data, sanitizeState);
  eq(huge.ok, false, 'rejects oversized import (> 2 MB)');

  // 3. Storage error classification & non-silent writeSlotResult.
  const quotaErr = Object.assign(new Error('QuotaExceededError'), { name: 'QuotaExceededError', code: 22 });
  const secErr = Object.assign(new Error('SecurityError'), { name: 'SecurityError' });
  eq(Save.classifyStorageError(quotaErr).code, 'quota', 'classifies QuotaExceededError');
  eq(Save.classifyStorageError(secErr).code, 'unavailable', 'classifies SecurityError');

  const okAvail = Save.isStorageAvailable();
  eq(okAvail.ok, true, 'isStorageAvailable true on working storage');

  const prevWarn = console.warn;
  console.warn = () => {};
  try {
    globalThis.localStorage = makeStorage({ throwOnSet: quotaErr });
    const qRes = Save.writeSlotResult(Auth.GUEST_USER, 0, state);
    eq(qRes.ok, false, 'writeSlotResult reports failure on full storage');
    eq(qRes.code, 'quota', 'writeSlotResult exposes quota code');
    ok(qRes.message.toLowerCase().includes('full'), 'quota message mentions storage is full');
    eq(Save.getLastStorageError()?.code, 'quota', 'lastStorageError records quota failure');

    globalThis.localStorage = makeStorage({ throwOnSet: secErr, throwOnGet: secErr });
    const uRes = Save.isStorageAvailable();
    eq(uRes.ok, false, 'isStorageAvailable false in private/blocked mode');
    eq(uRes.code, 'unavailable', 'isStorageAvailable classifies SecurityError');
    ok(uRes.message.toLowerCase().includes('private') || uRes.message.toLowerCase().includes('unavailable'),
      'unavailable message explains private mode / blocked storage');

    globalThis.localStorage = makeStorage();
    const okWrite = Save.writeSlotResult(Auth.GUEST_USER, 0, state);
    eq(okWrite.ok, true, 'writeSlotResult succeeds once storage works again');
    eq(Save.getLastStorageError(), null, 'successful write clears lastStorageError');
  } finally {
    console.warn = prevWarn;
  }

  // 4. Persistent storage helper.
  eq(await Save.requestPersistentStorage({}), { supported: false, persisted: false }, 'handles unsupported navigator.storage');
  eq(await Save.requestPersistentStorage({ storage: { persisted: async () => true, persist: async () => false } }),
    { supported: true, persisted: true }, 'returns persisted immediately when already granted');
  eq(await Save.requestPersistentStorage({ storage: { persisted: async () => false, persist: async () => true } }),
    { supported: true, persisted: true }, 'calls persist() and returns true');
  eq(await Save.requestPersistentStorage({ storage: { persisted: async () => { throw new Error('boom'); }, persist: async () => false } }),
    { supported: true, persisted: false }, 'handles storage.persist rejection safely');

  // 5. One-time local save reminder.
  eq(Save.hasSeenLocalSaveReminder(), false, 'reminder starts unseen');
  Save.markLocalSaveReminderSeen();
  eq(Save.hasSeenLocalSaveReminder(), true, 'reminder stays seen once dismissed');

  // 6. Audio unlock, suspend, and resume lifecycle (incl. iOS 'interrupted' state).
  {
    const log = [];
    class FakeAudioContext {
      constructor() {
        this.state = 'suspended';
        this.sampleRate = 44100;
        this.currentTime = 0;
        this.destination = {};
      }
      createGain() {
        return {
          gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect(n) { return n; }
        };
      }
      createOscillator() {
        return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect(n) { return n; }, start() {}, stop() {} };
      }
      createBuffer(ch, len, sr) { return { getChannelData: () => new Float32Array(len) }; }
      createBufferSource() { return { buffer: null, connect(n) { return n; }, start() { log.push('buf:start'); }, stop() {} }; }
      createBiquadFilter() { return { type: 'lowpass', frequency: { value: 0 }, connect(n) { return n; } }; }
      async resume() { log.push(`resume:${this.state}`); this.state = 'running'; }
      async suspend() { log.push(`suspend:${this.state}`); this.state = 'suspended'; }
    }
    const settings = { volume: 0.5, muted: false, ambient: true };
    const audio = createAudio(settings, { AudioContext: FakeAudioContext });
    eq(audio.isUnlocked(), false, 'audio starts locked before first gesture');
    audio.unlock();
    await Promise.resolve();
    ok(log.includes('buf:start'), 'unlock primes a silent buffer for mobile WebKit');
    ok(log.includes('resume:suspended'), 'unlock resumes suspended AudioContext');
    eq(audio.isUnlocked(), true, 'audio reports unlocked once running');

    audio.suspend();
    eq(audio.isSuspended(), true, 'suspend marks audio background-paused');
    ok(log.includes('suspend:running'), 'suspend calls ctx.suspend()');

    // Simulate iOS interrupting audio while in background, then resuming.
    audio.ensure().state = 'interrupted';
    audio.resume();
    await Promise.resolve();
    eq(audio.isSuspended(), false, 'resume clears background-paused flag');
    ok(log.includes('resume:interrupted'), 'resume recovers from iOS interrupted state');
    audio.stopAmbient();
  }

  // 7. HTML/CSS/source contracts for Phase 11.
  const html = read('index.html');
  const mainJs = read('src/main.js');
  const uiJs = read('src/ui.js');
  const iconsCss = read('styles/ui-icons.css');
  ok(html.includes('id="btn-play-guest"') && html.includes('Play as guest'), 'first screen has Play as guest button');
  ok(html.includes('id="hud-sound-btn"') && html.includes('data-action="toggle-mute"'), 'HUD includes visible sound toggle');
  ok(iconsCss.includes('.icon-sound-on') && iconsCss.includes('.icon-sound-off'), 'ui-icons.css defines sound on/off icons');
  ok(mainJs.includes("'pagehide'") && mainJs.includes("'beforeunload'") && mainJs.includes("'visibilitychange'"),
    'main.js hooks pause/save/resume on visibilitychange, pagehide, and beforeunload');
  ok(mainJs.includes('audio?.unlock') && mainJs.includes('audio?.suspend') && mainJs.includes('audio?.resume'),
    'main.js unlocks audio on first gesture and suspends/resumes on background');
  ok(uiJs.includes("if (name === 'pause') onSave?.(true)"), 'opening Pause autosaves progress');
  ok(!uiJs.includes("case 'save': onSave?.(false); toast('Game saved.')"), 'no double-toast or fake success toast on manual save');
} finally {
  globalThis.localStorage = prevStorage;
}

console.log(`SAVES & START FLOW: ${checks} ASSERTIONS PASSED\n`);
