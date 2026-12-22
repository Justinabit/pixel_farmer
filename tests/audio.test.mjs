import assert from 'node:assert/strict';
import { createAudio } from '../src/audio.js';

const checks = [];
const ok = (value, message) => { assert.ok(value, message); checks.push(message); };
const eq = (a, b, message) => { assert.equal(a, b, message); checks.push(message); };

const intervals = new Map();
let nextTimer = 1;
const oldSetInterval = globalThis.setInterval;
const oldClearInterval = globalThis.clearInterval;
globalThis.setInterval = (fn, ms) => { const id = nextTimer++; intervals.set(id, { fn, ms }); return id; };
globalThis.clearInterval = (id) => intervals.delete(id);

try {
  const log = { oscillators: [], ramps: [], buffers: 0 };
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 1; this.sampleRate = 8000; this.destination = {}; }
    createGain() {
      const gain = {
        value: 0,
        setValueAtTime(v, t) { this.value = v; log.ramps.push(['set', v, t]); },
        exponentialRampToValueAtTime(v, t) { this.value = v; log.ramps.push(['exp', v, t]); },
        linearRampToValueAtTime(v, t) { this.value = v; log.ramps.push(['linear', v, t]); },
        cancelScheduledValues() {}
      };
      return { gain, connect(n) { return n; } };
    }
    createOscillator() {
      const osc = { type: '', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect(n) { return n; }, start(t) { log.oscillators.push({ type: this.type, t }); }, stop() {} };
      return osc;
    }
    createBuffer(_channels, len) { log.buffers++; return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return { connect(n) { return n; }, start() {}, stop() {} }; }
    createBiquadFilter() { return { frequency: { value: 0 }, connect(n) { return n; } }; }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
  }

  const settings = { volume: 0.8, muted: false, ambient: true };
  const audio = createAudio(settings, { AudioContext: FakeAudioContext });
  eq(audio.unlock(), true, 'running AudioContext unlocks synchronously');

  const cues = ['panelClose', 'doorOpen', 'doorClose', 'lampClick', 'cloth', 'blanket', 'paper', 'bedCreak', 'bedSpring', 'clatter', 'whoosh', 'rooster', 'birds', 'stepGrass', 'stepDirt', 'stepWood'];
  for (const cue of cues) audio.playCutscene(cue);
  ok(log.oscillators.length >= 25, 'authored cutscene cues synthesize original oscillator events');
  ok(log.buffers >= 1, 'procedural rustle and door cues synthesize filtered noise without audio assets');

  audio.duck(true);
  audio.beginCutscene('type1');
  ok([...intervals.values()].some((timer) => timer.ms === 1030), 'Type 1 starts its lullaby motif while ducked');
  const masterRamp = log.ramps.findLast((r) => r[0] === 'linear');
  eq(masterRamp?.[1], 0.8 * 0.5 * 0.3, 'duck ramps master gain to thirty percent of the selected volume');
  eq(masterRamp?.[2], 1.22, 'duck uses a smooth 220 ms gain ramp');

  audio.playCutscene('nightAmbience', { weather: 'rain' });
  ok([...intervals.values()].some((timer) => timer.ms === 2600), 'night ambience starts its own loop on the authored cue');
  const loopCount = log.oscillators.length;
  for (const timer of [...intervals.values()]) timer.fn();
  ok(log.oscillators.length > loopCount, 'night ambience and lullaby loops synthesize notes');
  ok(log.buffers > 1, 'rain ambience adds a quiet filtered noise wash');

  audio.beginCutscene('type2');
  ok([...intervals.values()].some((timer) => timer.ms === 1450), 'Type 2 uses a slower distinct motif');
  audio.setAmbient(false);
  eq(intervals.size, 0, 'ambient toggle stops cutscene motifs and weather ambience');
  audio.setAmbient(true);
  ok([...intervals.values()].some((timer) => timer.ms === 1450), 're-enabling ambient resumes the active cutscene motif');
  audio.endCutscene();
  audio.duck(false);
  ok([...intervals.values()].some((timer) => timer.ms === 900), 'the overworld arpeggio resumes after the cutscene');

  audio.suspend();
  eq(intervals.size, 0, 'background suspension stops looping audio timers');
  audio.resume();
  await Promise.resolve();
  ok([...intervals.values()].some((timer) => timer.ms === 900), 'background resume restores the overworld ambience');
  audio.setMuted(true);
  eq(intervals.size, 0, 'mute stops all looping audio');
} finally {
  globalThis.setInterval = oldSetInterval;
  globalThis.clearInterval = oldClearInterval;
}

console.log(`AUDIO: ${checks.length} ASSERTIONS PASSED`);
