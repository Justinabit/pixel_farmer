// All sound is synthesized with the Web Audio API - no audio files needed.
// SFX + optional looping ambient arpeggio share the same mute toggle.

export function createAudio(settings) {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let ambientTimer = null;
  let noteIndex = 0;
  const NOTES = [220, 261.63, 293.66, 329.63, 392, 329.63, 293.66, 261.63];

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = settings.muted ? 0 : settings.volume * 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone({ freq = 440, dur = 0.12, type = 'square', vol = 0.2, slide = 0, delay = 0 }) {
    if (!ctx) return;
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
    if (!ctx) return;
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
    if (settings.muted || settings.volume <= 0) return;
    try {
      if (!ensure()) return;
      (sfx[name] || sfx.click)();
      if (settings.ambient && !ambientTimer) startAmbient();
    } catch (err) { console.warn('[PixelFarmer] audio unavailable', err); }
  }

  function startAmbient() {
    stopAmbient();
    if (!settings.ambient || settings.muted) return;
    ambientTimer = setInterval(() => {
      if (!ctx || settings.muted || settings.volume <= 0) return;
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

  function applyVolume() {
    if (master) master.gain.value = settings.muted ? 0 : settings.volume * 0.5;
  }
  function setVolume(v) { settings.volume = Math.max(0, Math.min(1, v)); applyVolume(); }
  function setMuted(m) {
    settings.muted = !!m;
    applyVolume();
    if (m) stopAmbient(); else startAmbient();
  }
  function setAmbient(on) { settings.ambient = !!on; if (on) startAmbient(); else stopAmbient(); }

  return { play, setVolume, setMuted, setAmbient, startAmbient, stopAmbient, ensure };
}
