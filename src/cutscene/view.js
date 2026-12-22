// =============================================================================
// Sleep cutscene overlay (Phase 22B): DOM layer with a canvas for the flat 2D
// presentation (ink cover, iris wipe, day card, Zzz, caption) and the Skip
// control. The 3D diorama from 22C-22E draws into the same layer/canvas by
// replacing `drawShow`; the director's viewState is the only input.
//
// Canvas text is drawn in CSS pixels with the devicePixelRatio (and optional
// text scale) transform, so it stays crisp and respects the text-size setting.
// Every colour is read from styles/theme.css tokens at draw time (theme
// refresh included); no literal colours live in this file.
// =============================================================================

import { clamp, esc } from '../util.js';
import { readTheme, hexToRgb, alphaOf } from '../theme.js';
import { createStage } from './room.js';

export function cutsceneOverlayHTML() {
  return `<div id="cutscene-layer" class="cutscene-layer hidden" role="dialog" aria-modal="true" aria-label="Sleep cutscene" aria-live="polite">
    <canvas id="cutscene-canvas" aria-hidden="true"></canvas>
    <div id="cutscene-card" class="cutscene-card" hidden></div>
    <div class="cutscene-controls">
      <button id="cutscene-skip" class="btn cutscene-skip" type="button" data-cutscene-action="skip">Skip<small>hold for 3x</small></button>
    </div>
  </div>`;
}

/** Flat 2D presentation + DOM sync for a director viewState. No-ops until mounted. */
export function createCutsceneView({
  onSkipTap = () => {}, onSkipPress = () => {}, onSkipRelease = () => {}, getScene = null, getQuality = () => 'normal'
} = {}) {
  const layer = typeof document !== 'undefined' ? document.getElementById('cutscene-layer') : null;
  const canvas = typeof document !== 'undefined' ? document.getElementById('cutscene-canvas') : null;
  const cardEl = typeof document !== 'undefined' ? document.getElementById('cutscene-card') : null;
  const skipBtn = typeof document !== 'undefined' ? document.getElementById('cutscene-skip') : null;
  let ctx = canvas?.getContext ? canvas.getContext('2d') : null;
  let theme = null;
  let cssW = 320, cssH = 180, dpr = 1, textScale = 1;
  let visible = false;
  let last = null;
  let zzzT = 0;
  let bindings = [];
  // 3D diorama stage (Phase 22C): interior shots draw into the same canvas.
  // A stage that throws falls back to the flat ink cover for that frame.
  let stage = null;
  let stageFailed = false;
  function ensureStage() {
    if (stage || stageFailed) return stage;
    try {
      stage = createStage({
        getState: () => {
          const live = (typeof getScene === 'function' ? getScene() : null) || {};
          return {
            theme: theme || readTheme(),
            room: live.room || null,
            weather: live.weather || 'sun',
            dayNumber: live.dayNumber || 1,
            season: live.season || '',
            quality: getQuality() === 'low' ? 'low' : 'normal'
          };
        }
      });
    } catch (err) {
      stageFailed = true;
      console.warn('[PixelFarmer] cutscene stage unavailable, using the flat cover', err);
    }
    return stage;
  }

  const C = (token) => (theme?.[token] || theme?.['--color-ink'] || '');
  const rgb = (token) => { const c = hexToRgb(C(token)); return [c.r, c.g, c.b]; };

  function bind() {
    if (!skipBtn) return;
    const down = (e) => {
      e.preventDefault();
      onSkipPress();
      const up = () => { onSkipRelease(); unbind(); };
      const t1 = window.addEventListener('pointerup', up, { once: true });
      const t2 = window.addEventListener('pointercancel', up, { once: true });
      bindings.push(() => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); void t1; void t2; });
    };
    skipBtn.addEventListener('pointerdown', down);
    bindings.push(() => skipBtn.removeEventListener('pointerdown', down));
    // Keyboard activation (Enter/Space while the button is focused) is a tap.
    const click = (e) => { if (e.detail === 0) onSkipTap(); };
    skipBtn.addEventListener('click', click);
    bindings.push(() => skipBtn.removeEventListener('click', click));
  }
  function unbind() { for (const fn of bindings) fn(); bindings = []; }

  function resize() {
    if (!layer || !canvas) return;
    const rect = layer.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    // The diorama sizes its own backing store from the cutscene buffer + an
    // integer scale; it only needs the real layer size to fit.
    if (stage && cssW > 0 && cssH > 0) {
      try { stage.resize(canvas, cssW, cssH); } catch (err) { console.warn('[PixelFarmer] cutscene stage resize failed', err); }
    }
  }

  function show(state) {
    if (!layer) return;
    if (state && !visible) {
      visible = true;
      layer.classList.remove('hidden');
      theme = readTheme();
      stage?.refreshTheme?.(theme);
      resize();
      bind();
      try { skipBtn?.focus?.({ preventScroll: true }); } catch { /* focus is best-effort */ }
    }
  }
  function hide() {
    if (!layer || !visible) return;
    visible = false;
    unbind();
    layer.classList.add('hidden');
    layer.classList.remove('cutscene-interior');
    if (cardEl) { cardEl.hidden = true; cardEl.innerHTML = ''; }
    last = null;
  }

  function fitText(text, maxW, basePx) {
    let px = basePx;
    while (px > 8) {
      ctx.font = `600 ${px}px "Pixelify Sans", sans-serif`;
      if (ctx.measureText(text).width <= maxW) break;
      px -= 1;
    }
    return px;
  }

  function drawCard(v) {
    if (!v.card || v.cardAlpha <= 0.01) return;
    const a = v.cardAlpha;
    const scale = textScale;
    const cx = cssW / 2, cy = cssH * 0.34;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = a;
    const title = `DAY ${v.card.day}`;
    const sub = `${String(v.card.season || '').toUpperCase()}  ·  ${String(v.card.weather || '').toUpperCase()}`;
    const px = fitText(title, cssW * 0.8, 24 * scale);
    ctx.font = `700 ${px}px "Pixelify Sans", sans-serif`;
    ctx.lineWidth = 4; ctx.strokeStyle = C('--color-outline'); ctx.lineJoin = 'round';
    ctx.strokeText(title, cx, cy);
    ctx.fillStyle = C('--color-cream');
    ctx.fillText(title, cx, cy);
    const spx = fitText(sub, cssW * 0.86, 11 * scale);
    ctx.font = `600 ${spx}px "Pixelify Sans", sans-serif`;
    ctx.lineWidth = 3; ctx.strokeStyle = C('--color-outline');
    ctx.strokeText(sub, cx, cy + px * 0.95 + 6);
    ctx.fillStyle = C('--color-gold');
    ctx.fillText(sub, cx, cy + px * 0.95 + 6);
    ctx.restore();
  }

  function drawZzz(v) {
    if (!v.zzz) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 3; i++) {
      const phase = v.reduced ? (0.22 + i * 0.18) : (zzzT * 0.55 + i / 3) % 1;
      const x = cssW * 0.68 + phase * cssW * 0.08 + Math.sin(phase * 6.28 + i) * 4;
      const y = cssH * 0.42 - phase * cssH * 0.16;
      ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.9;
      const px = (8 + phase * 8) * textScale;
      ctx.font = `700 ${px}px "Pixelify Sans", sans-serif`;
      ctx.lineWidth = 3; ctx.strokeStyle = C('--color-outline'); ctx.lineJoin = 'round';
      ctx.strokeText('z', x, y);
      ctx.fillStyle = C('--color-cream');
      ctx.fillText('z', x, y);
    }
    ctx.restore();
  }

  function drawCaption(v) {
    if (!v.caption || v.captionAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = v.captionAlpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = cssH * 0.8;
    const px = fitText(v.caption, cssW * 0.8, 14 * textScale);
    ctx.font = `600 ${px}px "Pixelify Sans", sans-serif`;
    const w = ctx.measureText(v.caption).width;
    const padX = 10, padY = 6;
    ctx.fillStyle = C('--color-ink');
    ctx.fillRect(Math.round(cx0(cssW, w / 2 + padX)), Math.round(y - px / 2 - padY), Math.round(w + padX * 2), Math.round(px + padY * 2));
    ctx.strokeStyle = C('--color-gold'); ctx.lineWidth = 2;
    ctx.strokeRect(Math.round(cx0(cssW, w / 2 + padX)) + 1, Math.round(y - px / 2 - padY) + 1, Math.round(w + padX * 2) - 2, Math.round(px + padY * 2) - 2);
    ctx.fillStyle = C('--color-cream');
    ctx.fillText(v.caption, cssW / 2, y);
    ctx.restore();
  }
  const cx0 = (width, half) => width / 2 - half;

  function drawCalendarFlip(view, width, height) {
    if (view.interior?.segmentId !== 'window') return;
    const tl = view.interior.timelapse;
    if (!tl) return;
    const from = Number(tl.from) || 0;
    const to = Number(tl.to) || 1;
    const progress = clamp((view.segmentT - from) / Math.max(1e-6, to - from), 0, 1);
    const flipAt = Number(tl.calendarFlip ?? 0.5);
    const turning = view.reduced
      ? (progress >= flipAt ? 1 : 0)
      : clamp((progress - (flipAt - 0.12)) / 0.24, 0, 1);
    const bufferW = width >= height ? 320 : 180;
    const bufferH = Math.max(180, Math.round(height / Math.max(1, width / bufferW)));
    const px = width / bufferW;
    const bw = 22, bh = 28;
    const x0 = Math.round(bufferW * 0.88 - bw / 2);
    const y0 = Math.round(bufferH * 0.46 - bh / 2);
    const pageW = Math.max(1, Math.round((bw - 4) * Math.abs(turning * 2 - 1)));
    const pageX = Math.round(x0 + bw / 2 - pageW / 2);
    const fromDay = Math.max(1, Number(view.day?.previousDay) || ((Number(view.day?.day) || 2) - 1));
    const toDay = Math.max(1, Number(view.day?.day) || 2);
    const day = turning < 0.5 ? fromDay : toDay;
    const glyphs = ['111101101101111', '010110010010111', '111001111100111', '111001111001111',
      '101101111001001', '111100111001111', '111100111101111', '111001001001001',
      '111101111101111', '111101111001111'];
    ctx.save();
    ctx.globalAlpha = 0.98;
    ctx.fillStyle = C('--color-outline');
    ctx.fillRect(x0 * px, y0 * px, bw * px, bh * px);
    ctx.fillStyle = C('--color-wood-3');
    ctx.fillRect((x0 + 1) * px, (y0 + 1) * px, (bw - 2) * px, (bh - 2) * px);
    ctx.fillStyle = C('--color-cream');
    ctx.fillRect((x0 + 2) * px, (y0 + 2) * px, (bw - 4) * px, (bh - 4) * px);
    ctx.fillStyle = C('--color-red');
    ctx.fillRect((x0 + 2) * px, (y0 + 2) * px, (bw - 4) * px, 5 * px);
    // The paper narrows to its spine at the turning point, then opens on N+1.
    ctx.fillStyle = C('--color-wood-2');
    ctx.fillRect(pageX * px, (y0 + 8) * px, pageW * px, (bh - 10) * px);
    ctx.fillStyle = C('--color-white');
    ctx.fillRect((pageX + 1) * px, (y0 + 9) * px, Math.max(1, pageW - 2) * px, (bh - 12) * px);
    if (pageW >= 11) {
      const chars = String(day).padStart(2, '0').slice(-2);
      const glyphH = 5, glyphW = 3, gap = 2;
      const startX = x0 + Math.floor((bw - (glyphW * 2 + gap)) / 2);
      const startY = y0 + 12;
      ctx.fillStyle = C('--color-ink');
      for (let n = 0; n < chars.length; n++) {
        const bits = glyphs[Number(chars[n])] || glyphs[0];
        for (let yy = 0; yy < glyphH; yy++) for (let xx = 0; xx < glyphW; xx++) {
          if (bits[yy * glyphW + xx] === '1') ctx.fillRect((startX + n * (glyphW + gap) + xx) * px, (startY + yy) * px, px, px);
        }
      }
    }
    ctx.restore();
  }

  function drawWalkEffects(view, width, height) {
    const walk = view.walk;
    if (!walk || view.reduced) return;
    ctx.save();
    if (walk.eveningTint > 0.001) {
      ctx.globalAlpha = clamp(walk.eveningTint, 0, 1) * 0.18;
      ctx.fillStyle = C('--color-sky-dusk');
      ctx.fillRect(0, 0, width, height);
    }
    if (walk.speedLines) {
      const phase = (Number(walk.local) || 0) * (3 + Math.min(5, Number(walk.speedMult) || 1));
      ctx.fillStyle = C('--color-white');
      for (let i = 0; i < 18; i++) {
        const y = Math.round(((i * 47 + phase * 29) % (height + 18)) - 9);
        const len = 8 + ((i * 13) % Math.max(10, Math.round(width * 0.16)));
        const x = Math.round((width - ((phase * (7 + i % 5) + i * 31) % (width + len))));
        ctx.globalAlpha = 0.12 + (i % 4) * 0.035;
        ctx.fillRect(x, y, len, 1);
      }
    }
    if (walk.dissolve > 0.001) {
      ctx.globalAlpha = clamp(walk.dissolve, 0, 1);
      ctx.fillStyle = C('--color-outline');
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }

  /**
   * Draw one frame of the flat 2D presentation and sync the DOM.
   * Returns nothing; the 3D diorama (22C+) will call this for the card/caption
   * layer or replace the cover drawing entirely.
   */
  function render(view, realDt = 0) {
    if (!view) return;
    if (!view.active && view.internal) { hide(); return; }
    if (view.active) show(view);
    if (!visible || !canvas || !ctx) return;
    if (!theme) theme = readTheme();
    if (!view.reduced) zzzT += realDt;
    if (view.card && view.cardAlpha > 0.01) {
      // The day card is real DOM text so screen readers and text zoom get it.
      if (cardEl) {
        const html = `<b>DAY ${esc(view.card.day)}</b><span>${esc(String(view.card.season).toUpperCase())} · ${esc(String(view.card.weather).toUpperCase())}</span>`;
        if (cardEl.dataset.html !== html) { cardEl.dataset.html = html; cardEl.innerHTML = html; }
        cardEl.hidden = false;
        cardEl.style.opacity = String(clamp(view.cardAlpha, 0, 1));
      }
    } else if (cardEl && !cardEl.hidden) {
      cardEl.hidden = true;
    }
    const skip = skipBtn;
    if (skip) {
      const visibleSkip = !!(view.skip && view.skip.visible);
      skip.classList.toggle('hidden', !visibleSkip);
      skip.classList.toggle('fast-forward', !!(view.skip && view.skip.fastForward));
      skip.setAttribute('aria-label', view.skip?.fastForward ? `Fast-forwarding ${view.skip.rate}x, release to skip` : 'Skip cutscene (hold to fast-forward)');
      skip.style.setProperty('--hold', String((view.skip?.holdProgress || 0).toFixed(3)));
    }
    // Canvas: interior shots are drawn by the 3D diorama stage; the flat ink
    // cover handles the blink dip, the opening iris and every fallback.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cover = clamp(view.cover || 0, 0, 1);
    let drewInterior = false;
    const interiorOn = !!(view.interior && view.mode !== 'off' && cover > 0.002);
    layer.classList.toggle('cutscene-interior', interiorOn);
    if (interiorOn) {
      const st = ensureStage();
      if (st) {
        // Layout size: the canvas backing store is sized in device pixels at
        // the device ratio; the stage lays out in CSS pixels.
        const cssDim = canvas.getBoundingClientRect();
        const cssW = Math.max(1, Math.round(cssDim.width || cssW));
        const cssH = Math.max(1, Math.round(cssDim.height || cssH));
        try {
          drewInterior = st.draw(view, realDt, canvas, cssW, cssH);
        } catch (err) {
          console.error('[PixelFarmer] cutscene diorama failed', err);
          drewInterior = false;
        }
      }
    }
    if (!drewInterior) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (cover > 0.002) {
        if (view.iris !== null && view.iris !== undefined) {
          // Opening iris: the circle grows from the door-side centre.
          const p = clamp(view.iris, 0, 1);
          const maxR = Math.hypot(cssW / 2, cssH / 2) + 4;
          const r = Math.max(0.001, maxR * p);
          ctx.fillStyle = C('--color-outline');
          ctx.beginPath();
          ctx.rect(0, 0, cssW, cssH);
          const center = view.irisCenter || [0.5, 0.55];
          ctx.arc(cssW * clamp(center[0], 0, 1), cssH * clamp(center[1], 0, 1), r, 0, Math.PI * 2, true);
          ctx.fill('evenodd');
        } else {
          ctx.globalAlpha = cover;
          ctx.fillStyle = C('--color-outline');
          ctx.fillRect(0, 0, cssW, cssH);
          ctx.globalAlpha = 1;
        }
      }
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // Blink dip + opening iris still composite over the diorama at partial cover.
    if (drewInterior && cover > 0.002 && cover < 0.999) {
      if (view.iris !== null && view.iris !== undefined) {
        const p = clamp(view.iris, 0, 1);
        const maxR = Math.hypot(cssW / 2, cssH / 2) + 4;
        const r = Math.max(0.001, maxR * p);
        ctx.fillStyle = C('--color-outline');
        ctx.beginPath();
        ctx.rect(0, 0, cssW, cssH);
        ctx.arc(cssW * 0.5, cssH * 0.56, r, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
      } else {
        ctx.globalAlpha = cover;
        ctx.fillStyle = C('--color-outline');
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.globalAlpha = 1;
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWalkEffects(view, cssW, cssH);
    drawCalendarFlip(view, cssW, cssH);
    drawZzz(view);
    drawCaption(view);
    if (view.card && view.cardAlpha > 0.01) drawCard(view);
    last = view;
    return last;
  }

  function refreshTheme() { theme = readTheme(); }
  function setTextScale(scale) { textScale = Math.max(0.5, Number(scale) || 1); }
  function destroy() { unbind(); hide(); }

  return { render, hide, show, refreshTheme, setTextScale, resize, destroy,
    get visible() { return visible; }, get canvas() { return canvas; }, get ctx() { return ctx; },
    get performance() { return stage?.performance || null; } };
}
