// All sound is synthesized with the Web Audio API - no audio files needed.
// SFX + optional looping ambient arpeggio share the same mute toggle.
// Handles first-tap iOS/Android unlock and clean background suspend/resume.

export function createAudio(settings, win = typeof window !== 'undefined' ? window : null) {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let ambientTimer = null;
  let cutsceneMusicTimer = null;
  let nightAmbienceTimer = null;
  let cutsceneTrack = null;
  let nightWeather = 'sun';
  let noteIndex = 0;
  let cutsceneNoteIndex = 0;
  let unlocked = false;
  let backgroundPaused = false;
  let silentPrimed = false;
  const NOTES = [220, 261.63, 293.66, 329.63, 392, 329.63, 293.66, 261.63];

  function resumeAudioLoops() {
    if (ducked) {
      startCutsceneMusic();
      if (settings.ambient) startNightAmbience();
    } else if (settings.ambient) startAmbient();
  }

  function createContext() {
    if (ctx) return ctx;
    const AC = win?.AudioContext || win?.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = settings.muted ? 0 : settings.volume * 0.5 * (ducked ? 0.3 : 1);
    master.connect(ctx.destination);
    return ctx;
  }

  function primeSilentBuffer() {
    if (!ctx || silentPrimed) return;
    try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      silentPrimed = true;
    } catch { /* ignore */ }
  }

  function ensure() {
    const c = createContext();
    if (!c) return null;
    if (!backgroundPaused && (c.state === 'suspended' || c.state === 'interrupted')) {
      c.resume().then(() => {
        unlocked = c.state === 'running';
        if (unlocked && !backgroundPaused && settings.ambient && !settings.muted) resumeAudioLoops();
      }).catch(() => {});
    } else if (c.state === 'running') {
      unlocked = true;
    }
    return c;
  }

  /** Call synchronously inside a pointerdown/touchstart/keydown handler to unlock iOS/Android audio. */
  function unlock() {
    const c = createContext();
    if (!c) return false;
    primeSilentBuffer();
    if (c.state === 'running') {
      unlocked = true;
      return true;
    }
    if (!backgroundPaused && (c.state === 'suspended' || c.state === 'interrupted')) {
      c.resume().then(() => {
        unlocked = c.state === 'running';
        if (unlocked && !backgroundPaused && settings.ambient && !settings.muted) resumeAudioLoops();
      }).catch(() => {});
    }
    return unlocked;
  }

  function suspend() {
    backgroundPaused = true;
    stopAmbient();
    stopCutsceneLoops();
    if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      ctx.suspend().catch(() => {});
    }
  }

  function resume() {
    backgroundPaused = false;
    if (!ctx) return;
    if (settings.muted || settings.volume <= 0) return;
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      ctx.resume().then(() => {
        unlocked = ctx.state === 'running';
        if (unlocked && !backgroundPaused && settings.ambient && !settings.muted) resumeAudioLoops();
      }).catch(() => {});
    } else if (ctx.state === 'running') {
      if (settings.ambient && !settings.muted) resumeAudioLoops();
    }
  }

  function tone({ freq = 440, dur = 0.12, type = 'square', vol = 0.2, slide = 0, delay = 0 }) {
    if (!ctx || backgroundPaused) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise({ dur = 0.14, vol = 0.16, filter = 1400, delay = 0 }) {
    if (!ctx || backgroundPaused) return;
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const ch = noiseBuffer.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = filter;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(lp).connect(gain).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  const sfx = {
    till: () => { noise({ dur: 0.11, vol: 0.2, filter: 700 }); tone({ freq: 130, dur: 0.09, type: 'square', vol: 0.1, slide: -40 }); },
    chop: () => { noise({ dur: 0.1, vol: 0.22, filter: 900 }); tone({ freq: 190, dur: 0.1, type: 'square', vol: 0.16, slide: -70 }); tone({ freq: 120, dur: 0.12, type: 'triangle', vol: 0.12, delay: 0.06 }); },
    mine: () => { tone({ freq: 780, dur: 0.08, type: 'square', vol: 0.12, slide: -320 }); noise({ dur: 0.12, vol: 0.16, filter: 2200 }); },
    // A dull crunch, the blade's thud, then loose soil falling back.
    dig: () => { noise({ dur: 0.16, vol: 0.22, filter: 600 }); tone({ freq: 105, dur: 0.12, type: 'triangle', vol: 0.13, slide: -45 }); noise({ dur: 0.08, vol: 0.07, filter: 1500, delay: 0.14 }); },
    scythe: () => { noise({ dur: 0.16, vol: 0.14, filter: 3200 }); tone({ freq: 520, dur: 0.1, type: 'triangle', vol: 0.08, slide: -180 }); },
    pickup: () => tone({ freq: 940, dur: 0.055, type: 'triangle', vol: 0.045, slide: 160 }),
    treeLand: () => { noise({ dur: 0.15, vol: 0.1, filter: 420 }); tone({ freq: 95, dur: 0.12, type: 'triangle', vol: 0.07, slide: -30 }); },
    forage: () => { tone({ freq: 659, dur: 0.08, type: 'triangle', vol: 0.13 }); tone({ freq: 880, dur: 0.12, type: 'triangle', vol: 0.12, delay: 0.07 }); },
    water: () => { noise({ dur: 0.28, vol: 0.1, filter: 2600 }); tone({ freq: 620, dur: 0.1, type: 'sine', vol: 0.08, slide: -220 }); },
    plant: () => { tone({ freq: 330, dur: 0.09, type: 'triangle', vol: 0.16 }); tone({ freq: 494, dur: 0.11, type: 'triangle', vol: 0.14, delay: 0.07 }); },
    harvest: () => { tone({ freq: 523, dur: 0.09, type: 'square', vol: 0.14 }); tone({ freq: 784, dur: 0.13, type: 'square', vol: 0.13, delay: 0.08 }); },
    drink: () => { tone({ freq: 392, dur: 0.1, type: 'triangle', vol: 0.12, slide: 90 }); tone({ freq: 659, dur: 0.16, type: 'triangle', vol: 0.13, delay: 0.09 }); },
    sell: () => { tone({ freq: 880, dur: 0.07, type: 'triangle', vol: 0.14 }); tone({ freq: 1175, dur: 0.12, type: 'triangle', vol: 0.13, delay: 0.07 }); },
    click: () => tone({ freq: 420, dur: 0.045, type: 'square', vol: 0.07 }),
    error: () => tone({ freq: 180, dur: 0.14, type: 'sawtooth', vol: 0.09, slide: -60 }),
    save: () => { tone({ freq: 392, dur: 0.1, type: 'triangle', vol: 0.1 }); tone({ freq: 587, dur: 0.14, type: 'triangle', vol: 0.09, delay: 0.09 }); },
    levelup: () => [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.16, type: 'square', vol: 0.11, delay: i * 0.09 })),
    rebirth: () => [261, 329, 392, 523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.28, type: 'triangle', vol: 0.11, delay: i * 0.11 }))
  };

  function play(name) {
    if (backgroundPaused || settings.muted || settings.volume <= 0) return;
    try {
      const c = ensure();
      if (!c) return;
      (sfx[name] || sfx.click)();
      if (settings.ambient && !ambientTimer && c.state === 'running') startAmbient();
    } catch (err) { console.warn('[PixelFarmer] audio unavailable', err); }
  }

  function startAmbient() {
    stopAmbient();
    if (backgroundPaused || !settings.ambient || settings.muted || !ctx || ctx.state !== 'running') return;
    ambientTimer = setInterval(() => {
      if (backgroundPaused || !ctx || ctx.state !== 'running' || settings.muted || settings.volume <= 0) return;
      const f = NOTES[noteIndex % NOTES.length];
      noteIndex++;
      tone({ freq: f, dur: 0.65, type: 'triangle', vol: 0.028 });
      if (noteIndex % 4 === 0) tone({ freq: f / 2, dur: 1.1, type: 'sine', vol: 0.025 });
    }, 900);
  }
  function stopAmbient() {
    if (ambientTimer) clearInterval(ambientTimer);
    ambientTimer = null;
  }

  // Cutscene audio is synthesized only: short, original Web Audio cues and two
  // distinct music-box motifs. Timers are stopped when the tab backgrounds.
  let ducked = false;
  const MOTIFS = {
    type1: [523.25, 659.25, 783.99, 659.25, 587.33, 523.25, 392, 523.25],
    type2: [392, 493.88, 587.33, 493.88, 440, 392, 329.63, 392]
  };
  function stopCutsceneLoops() {
    if (cutsceneMusicTimer) clearInterval(cutsceneMusicTimer);
    if (nightAmbienceTimer) clearInterval(nightAmbienceTimer);
    cutsceneMusicTimer = null;
    nightAmbienceTimer = null;
  }
  function startCutsceneMusic() {
    if (cutsceneMusicTimer) clearInterval(cutsceneMusicTimer);
    cutsceneMusicTimer = null;
    if (!cutsceneTrack || !settings.ambient || settings.muted || settings.volume <= 0 || backgroundPaused || !ctx || ctx.state !== 'running') return;
    const notes = MOTIFS[cutsceneTrack] || MOTIFS.type1;
    const period = cutsceneTrack === 'type2' ? 1450 : 1030;
    cutsceneMusicTimer = setInterval(() => {
      if (!ducked || backgroundPaused || !settings.ambient || settings.muted || !ctx || ctx.state !== 'running') return;
      const f = notes[cutsceneNoteIndex++ % notes.length];
      tone({ freq: f, dur: 0.82, type: 'triangle', vol: 0.018 });
      tone({ freq: f / 2, dur: 1.05, type: 'sine', vol: 0.011, delay: 0.025 });
    }, period);
  }
  function startNightAmbience(weather = nightWeather) {
    nightWeather = weather || 'sun';
    if (nightAmbienceTimer) clearInterval(nightAmbienceTimer);
    nightAmbienceTimer = null;
    if (!ducked || !settings.ambient || settings.muted || settings.volume <= 0 || backgroundPaused || !ctx || ctx.state !== 'running') return;
    let beat = 0;
    nightAmbienceTimer = setInterval(() => {
      if (!ducked || backgroundPaused || !settings.ambient || settings.muted || !ctx || ctx.state !== 'running') return;
      // Two soft, descending sine chirps suggest crickets; rain/snow add a very
      // quiet filtered-noise wash without loading any external audio assets.
      const f = beat++ % 2 ? 1880 : 2140;
      tone({ freq: f, dur: 0.075, type: 'sine', vol: 0.012, slide: -160 });
      tone({ freq: f - 140, dur: 0.06, type: 'sine', vol: 0.008, delay: 0.11, slide: -100 });
      if (nightWeather === 'rain' || nightWeather === 'snow') noise({ dur: 1.4, vol: 0.008, filter: nightWeather === 'rain' ? 1800 : 900 });
    }, 2600);
  }
  function applyVolume() {
    if (!master || !ctx) return;
    const target = settings.muted ? 0 : settings.volume * 0.5 * (ducked ? 0.3 : 1);
    try {
      const p = master.gain;
      p.cancelScheduledValues?.(ctx.currentTime);
      p.setValueAtTime?.(p.value, ctx.currentTime);
      if (p.linearRampToValueAtTime) p.linearRampToValueAtTime(target, ctx.currentTime + 0.22);
      else p.value = target;
    } catch { try { master.gain.value = target; } catch {} }
  }
  function setVolume(v) { settings.volume = Math.max(0, Math.min(1, v)); applyVolume(); }
  function duck(on) {
    const next = !!on;
    if (next === ducked) return;
    ducked = next;
    applyVolume();
    if (ducked) {
      stopAmbient();
      startCutsceneMusic();
      if (settings.ambient && ctx?.state === 'running') startNightAmbience();
      return;
    }
    stopCutsceneLoops();
    if (!backgroundPaused && settings.ambient && !settings.muted && settings.volume > 0) {
      try { if (ctx && ctx.state === 'running') startAmbient(); } catch { /* audio is optional */ }
    }
  }
  function beginCutscene(kind = 'type1') {
    cutsceneTrack = kind === 'type2' ? 'type2' : 'type1';
    cutsceneNoteIndex = 0;
    if (ducked) startCutsceneMusic();
  }
  function endCutscene() {
    cutsceneTrack = null;
    stopCutsceneLoops();
  }

  function playCutscene(name, options = {}) {
    if (!name || backgroundPaused || settings.muted || settings.volume <= 0) return;
    try {
      const c = ensure();
      if (!c) return;
      const sound = (freq, dur, type, vol, slide = 0, delay = 0) => tone({ freq, dur, type, vol, slide, delay });
      switch (name) {
        case 'nightAmbience': startNightAmbience(options.weather); return;
        case 'panelClose': sound(420, 0.055, 'square', 0.045); sound(300, 0.07, 'triangle', 0.035, -45, 0.035); return;
        case 'doorOpen': noise({ dur: 0.42, vol: 0.045, filter: 780 }); sound(185, 0.48, 'triangle', 0.055, 45); sound(285, 0.24, 'sine', 0.025, 0, 0.09); return;
        case 'doorClose': noise({ dur: 0.28, vol: 0.055, filter: 520 }); sound(110, 0.22, 'triangle', 0.07, -20); return;
        case 'lampClick': sound(1450, 0.035, 'square', 0.035, -350); sound(780, 0.08, 'triangle', 0.02, -120, 0.035); return;
        case 'cloth': case 'blanket': noise({ dur: name === 'blanket' ? 0.42 : 0.28, vol: 0.028, filter: 1200 }); sound(240, 0.16, 'triangle', 0.018, -55, 0.04); return;
        case 'paper': noise({ dur: 0.2, vol: 0.022, filter: 2500 }); return;
        case 'bedCreak': sound(155, 0.35, 'triangle', 0.055, -32); sound(112, 0.3, 'sine', 0.025, 18, 0.12); return;
        case 'bedSpring': sound(520, 0.12, 'sine', 0.04, -180); sound(310, 0.24, 'triangle', 0.045, -60, 0.08); return;
        case 'clatter': noise({ dur: 0.12, vol: 0.065, filter: 1900 }); sound(235, 0.14, 'square', 0.035, -110, 0.025); return;
        case 'whoosh': noise({ dur: 0.5, vol: 0.035, filter: 2200 }); return;
        case 'rooster': [392, 523, 440, 587].forEach((f, i) => sound(f, 0.13, 'triangle', 0.045, i % 2 ? 40 : -30, i * 0.13)); return;
        case 'birds': [880, 1175, 988, 1318].forEach((f, i) => sound(f, 0.08, 'sine', 0.025, 75, i * 0.105)); return;
        case 'stepGrass': noise({ dur: 0.09, vol: 0.016, filter: 850 }); sound(130, 0.07, 'triangle', 0.012); return;
        case 'stepDirt': noise({ dur: 0.07, vol: 0.02, filter: 650 }); sound(115, 0.055, 'triangle', 0.015); return;
        case 'stepWood': sound(145, 0.08, 'triangle', 0.035, -20); sound(270, 0.06, 'sine', 0.012, -30, 0.025); return;
        default: {
          const mapped = sfx[name] ? name : null;
          if (mapped) sfx[mapped]();
        }
      }
    } catch (err) { console.warn('[PixelFarmer] audio unavailable', err); }
  }
  function setMuted(m) {
    settings.muted = !!m;
    applyVolume();
    if (m) {
      stopAmbient();
      stopCutsceneLoops();
    } else if (!backgroundPaused) {
      unlock();
      resumeAudioLoops();
    }
  }
  function setAmbient(on) {
    settings.ambient = !!on;
    if (on && !backgroundPaused) {
      ensure();
      resumeAudioLoops();
    } else {
      stopAmbient();
      stopCutsceneLoops();
    }
  }

  return {
    play, setVolume, setMuted, setAmbient, startAmbient, stopAmbient, duck, playCutscene, beginCutscene, endCutscene,
    ensure, unlock, suspend, resume,
    isUnlocked: () => unlocked,
    isSuspended: () => backgroundPaused
  };
}
