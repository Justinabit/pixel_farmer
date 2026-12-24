// =============================================================================
// HUD, hotbar, shop/inventory/compost/journal panels and modals.
// Renders HTML from game state and delegates all clicks through data-action.
// =============================================================================

import { esc, clamp, formatMoney, formatClock } from './util.js';

/**
 * True when the farmer is standing at the farmhouse bed station (the panel was
 * opened by interacting with the bed), so Sleep plays the "Bedtime at home"
 * cutscene instead of the walk-home one. Works with or without cutscene data.
 */
export function isAtBedStation(game, nearBedDistance = 2.2) {
  if (!game?.s?.player) return false;
  const bed = (game.data?.stations || []).find((st) => st.id === 'bed');
  if (!bed) return false;
  const p = game.s.player;
  const px = Math.floor(p.x), py = Math.floor(p.y);
  if (bed.tiles.some(([tx, ty]) => tx === px && ty === py)) return true;
  const bedCfg = game.data?.cutscenes?.triggers?.bedStationCenter;
  const [bx, by] = bedCfg || [bed.tiles.reduce((a, [x]) => a + x, 0) / bed.tiles.length + 0.5, bed.tiles[0][1] + 0.5];
  const r = Number.isFinite(nearBedDistance) ? nearBedDistance : 2.2;
  if (Math.hypot(p.x - bx, p.y - by) <= r) return true;
  // Standing in the house doorway row also counts as "at the bed".
  return bed.tiles.some(([tx, ty]) => tx === px && Math.abs(ty - py) === 1);
}
import { THEME_TOKENS } from './theme.js';
import * as Time from './systems/time.js';
import * as Leveling from './systems/leveling.js';
import * as Economy from './systems/economy.js';
import * as Growth from './systems/growth.js';
import * as Journal from './systems/journal.js';
import * as Requests from './systems/requests.js';
import * as Sprinklers from './systems/sprinklers.js';
import {itemSpriteHTML,inventoryGridHTML,inventoryGroups,inventoryDetailsHTML,sprinklerGridHTML,swingGridHTML} from './item-ui.js';
import * as Fishing from './systems/fishing.js';
import * as Festivals from './systems/festivals.js';
import * as Animals from './systems/animals.js';
import {worldItemId} from './art/items.js';
import { APP_VERSION } from './version.js';
import { ZOOM_STEPS, isValidZoom } from './art/view.js';
import {
  isValidTextSize, isValidTouchMode, isValidMinimapMode, isValidRenderQuality, isValidCutsceneMode, resolveMinimapVisible,
  getLastStorageError, hasSeenLocalSaveReminder, markLocalSaveReminderSeen,
  serializeSave, validateSaveText, saveExportFilename, downloadTextFile, copyTextToClipboard
} from './save.js';
import { sanitizeState } from './state.js';
import { buildDebugInfo } from './errors.js';

const TOKEN_SET = new Set(THEME_TOKENS);

// Repo used by the prefilled "Report a bug" GitHub issue link (Phase 14).
const FEEDBACK_ISSUE_URL = 'https://github.com/Justinabit/pixel_farmer/issues/new';

const TEXT_SIZE_OPTIONS = [
  ['normal', 'Normal'],
  ['large', 'Large'],
  ['xlarge', 'Extra large']
];

const TOUCH_MODE_OPTIONS = [
  ['dpad', 'D-pad'],
  ['joystick', 'Floating joystick']
];

const MINIMAP_OPTIONS = [
  ['auto', 'Auto'],
  ['on', 'Show'],
  ['off', 'Hide']
];
const QUALITY_OPTIONS = [
  ['normal', 'Normal'],
  ['low', 'Low']
];
const CUTSCENE_OPTIONS = [
  ['full', 'Full'],
  ['short', 'Short'],
  ['off', 'Off']
];

export function isFullscreenSupported() {
  return typeof document !== 'undefined' && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}
export function isFullscreenActive() {
  return typeof document !== 'undefined' && !!(document.fullscreenElement || document.webkitFullscreenElement);
}

/** Touch movement mode buttons for settings (exported so it can be tested). */
export function touchModeControlsHTML(settings = {}) {
  const current = isValidTouchMode(settings.touchMode) ? settings.touchMode : 'dpad';
  return `<div class="zoom-group" role="group" aria-label="Touch controls">${TOUCH_MODE_OPTIONS.map(([id, label]) => {
    const active = current === id;
    return `<button class="btn small${active ? ' primary' : ''}" type="button" data-action="set-touch-mode" data-mode="${id}" aria-pressed="${active ? 'true' : 'false'}">${label}</button>`;
  }).join('')}</div>`;
}

/** Minimap visibility mode buttons for settings. */
export function minimapControlsHTML(settings = {}) {
  const current = isValidMinimapMode(settings.minimap) ? settings.minimap : 'auto';
  return `<div class="zoom-group" role="group" aria-label="Minimap">${MINIMAP_OPTIONS.map(([id, label]) => {
    const active = current === id;
    return `<button class="btn small${active ? ' primary' : ''}" type="button" data-action="set-minimap" data-mode="${id}" aria-pressed="${active ? 'true' : 'false'}">${label}</button>`;
  }).join('')}</div>`;
}

/** Render quality buttons for settings (Normal vs Low FX/DPR). */
export function qualityControlsHTML(settings = {}) {
  const current = isValidRenderQuality(settings.renderQuality) ? settings.renderQuality : 'normal';
  return `<div class="zoom-group" role="group" aria-label="Render quality">${QUALITY_OPTIONS.map(([id, label]) => {
    const active = current === id;
    return `<button class="btn small${active ? ' primary' : ''}" type="button" data-action="set-quality" data-quality="${id}" aria-pressed="${active ? 'true' : 'false'}">${label}</button>`;
  }).join('')}</div>`;
}

/** Sleep cutscene length buttons for settings (Full / Short / Off). */
export function cutsceneControlsHTML(settings = {}) {
  const current = isValidCutsceneMode(settings.cutsceneMode) ? settings.cutsceneMode : 'full';
  return `<div class="zoom-group" role="group" aria-label="Short cutscenes">${CUTSCENE_OPTIONS.map(([id, label]) => {
    const active = current === id;
    return `<button class="btn small${active ? ' primary' : ''}" type="button" data-action="set-cutscene" data-mode="${id}" aria-pressed="${active ? 'true' : 'false'}">${label}</button>`;
  }).join('')}</div>`;
}

/** Text size buttons for pause menu & settings (exported so it can be tested). */
export function textSizeControlsHTML(settings = {}) {
  const current = isValidTextSize(settings.textSize) ? settings.textSize : 'normal';
  return `<div class="zoom-group text-size-group" role="group" aria-label="Text size">${TEXT_SIZE_OPTIONS.map(([id, label]) => {
    const active = current === id;
    return `<button class="btn small${active ? ' primary' : ''}" type="button" data-action="set-text-size" data-size="${id}" aria-pressed="${active ? 'true' : 'false'}">${label}</button>`;
  }).join('')}</div>`;
}

/** Zoom buttons for the settings panel (exported so it can be tested). */
export function zoomControlsHTML(settings = {}) {
  return `<div class="zoom-group" role="group" aria-label="Zoom">${ZOOM_STEPS.map((z) => {
    const active = Number(settings.zoom) === z;
    return `<button class="btn small${active ? ' primary' : ''}" data-action="set-zoom" data-zoom="${z}" aria-pressed="${active ? 'true' : 'false'}">${z}x</button>`;
  }).join('')}</div>`;
}
const token = (t) => (TOKEN_SET.has(t) ? t : '--color-ink');
const swatch = (t) => `<span class="swatch" style="background:var(${token(t)})"></span>`;

export function createUI({
  getGame, settings, audio, pwa, onSave, onLogout, onOpenSlots, onImportSave,
  getSlotInfo, isGuest, onSettingsChange, setInputEnabled, onSleepRequest, onCutsceneOffer, onCutsceneNotice
}) {
  const $ = (id) => document.getElementById(id);
  const panelLayer = $('panel-layer');
  const toastLayer = $('toast-layer');
  const hotbar = $('hotbar');
  const hotbarBar = $('hotbar-bar') || hotbar;
  const hotbarEditBar = $('hotbar-edit-bar');
  const hotbarEditStatus = $('hotbar-edit-status');
  const hotbarEditClear = $('hotbar-edit-clear');
  const hotbarEditBtn = $('hotbar-edit-btn');
  const hotbarPrevBtn = $('hotbar-prev');
  const hotbarNextBtn = $('hotbar-next');
  const minimapEl = $('minimap');
  const hudSoundBtn = $('hud-sound-btn');
  const hudMapBtn = $('hud-map-btn');
  const hudFsBtn = $('hud-fs-btn');
  const rotateHint = $('rotate-hint');
  const saveReminderFloat = $('save-reminder-toast');
  const touchHandsBtn = $('touch-hands');
  const hud = {
    date: $('hud-date'), time: $('hud-time'), cash: $('hud-cash'),
    level: $('hud-level'), xpFill: $('hud-xp-fill'), xpText: $('hud-xp-text'),
    stamina: $('hud-stamina'), multiplier: $('hud-multiplier'),
    hint: $('hud-hint'), trend: $('hud-trend'),
    banner: $('day-banner'),
    weather: $('hud-weather'), resources: $('hud-resources'), goal: $('hud-goal'),
    equipped: $('hud-equipped')
  };

  let stack = [];
  let tab = 'sell';
  let journalTab = 'crops';
  let inventorySelection = null;
  let panelOpener = null;
  let lastPanelName = '';
  let hotbarPickItem = null;
  let inventorySwapSource = null;
  let hotbarEditMode = false;
  let hotbarEditSource = null;
  let longPressTimer = null;
  let longPressStart = null;
  let suppressNextHotbarClick = false;
  let dragPayload = null;
  let rebirthStep = 0;
  let dialogueLine = 0;
  let backupStatus = { text: '', error: false };
  let pendingImport = null;
  let confirmState = null;
  let bannerTimer = null;
  let lastHotbarActive = null;

  // ---- generic pieces -----------------------------------------------------
  const head = (title, sub = '') => `
    <div class="panel-head">
      <div><h2 id="active-panel-title">${esc(title)}</h2>${sub ? `<p class="panel-sub">${esc(sub)}</p>` : ''}</div>
      <button class="btn-icon" data-action="close-panel" aria-label="Close">X</button>
    </div>`;

  const foot = (html) => `<div class="panel-foot">${html}</div>`;

  function trendHtml(t) {
    return `<span class="trend ${t.up ? 'up' : 'down'}">${t.text} ${t.up ? 'high' : 'low'}</span>`;
  }

  function swatchForCrop(crop) {
    return itemSpriteHTML(getGame().data, `crop:${crop.id}`);
  }

  function iconClass(value) {
    return String(value || 'empty').toLowerCase().replace(/[^a-z0-9-]/g, '-');
  }

  function pixelIcon(kind, label = '') {
    const g=getGame();
    const item=g && itemSpriteHTML(g.data,kind);
    if(item)return item+(label?`<span>${esc(label)}</span>`:'');
    return `<span class="pixel-icon icon-${iconClass(kind)}" aria-hidden="true"></span>${label ? `<span>${esc(label)}</span>` : ''}`;
  }

  function itemIcon(kind) {
    return `<span class="item-icon">${pixelIcon(kind)}</span>`;
  }

  function tabsHtml(list, active) {
    return `<div class="tabs">${list.map(([id, label]) => `
      <button class="tab ${id === active ? 'active' : ''}" data-action="tab" data-tab="${id}">${esc(label)}</button>`).join('')}</div>`;
  }

  // ---- HUD ----------------------------------------------------------------
  function refreshClock() {
    const g = getGame();
    if (!g) return;
    const s = g.s;
    const clock = formatClock(s.time.minutes);
    hud.date.innerHTML = `${pixelIcon('calendar')}<span class="hud-date-full">Day ${s.time.day} · ${esc(g.seasonName())} · ${Time.dayPhase(s).name}</span><span class="hud-date-short">D${s.time.day} ${clock}</span>`;
    hud.time.innerHTML = `${pixelIcon('clock')}<span>${clock}</span>`;
    hud.hint.textContent = g.hint();
    hud.trend.textContent = `Market today: ${g.trendText()}  |  prices shift each day`;
    if (hud.weather) {
      const weather = s.weather || 'sun';
      const weatherIcon = weather === 'rain' ? 'rain' : weather === 'snow' ? 'snow' : 'sun';
      hud.weather.innerHTML = `${pixelIcon(weatherIcon)}<span>${esc(g.weatherLabel())}</span>`;
    }
    if (hud.goal) {
      const gv = g.goalView();
      hud.goal.textContent = gv.current
        ? `Goal: ${gv.current.desc} (${gv.current.have}/${gv.current.target})`
        : 'All Farm Goals complete!';
    }
  }

  function refresh() {
    const g = getGame();
    if (!g) return;
    const s = g.s;
    const data = g.data;
    refreshClock();
    hud.cash.innerHTML = `${pixelIcon('gold')}<span>${formatMoney(s.cash)}</span>`;
    hud.level.innerHTML = `${pixelIcon('xp')}<span>LV ${s.level}${s.level >= g.levelCap() ? ' MAX' : ''}</span>`;
    const need = Leveling.xpToNext(data, s.level);
    hud.xpFill.style.width = `${clamp((s.xp / need) * 100, 0, 100)}%`;
    hud.xpText.textContent = `${Math.floor(s.xp)} / ${need} XP`;
    if (data.config.stamina.enabled) {
      const maximum = g.maxEnergy();
      hud.stamina.innerHTML = `${pixelIcon('energy')}<span class="bar-label" aria-label="Energy">${Math.round(s.stamina)}/${maximum}</span>
        <span class="bar small"><span style="width:${clamp(s.stamina / maximum * 100, 0, 100)}%"></span></span>`;
    } else {
      hud.stamina.textContent = 'Energy: unlimited';
    }
    hud.multiplier.textContent = `Sales x${g.multiplier().toFixed(2)}`;
    if (hud.equipped) {
      const emptyHands = g.isEmptyHands();
      const label = g.equippedLabel();
      hud.equipped.classList.toggle('hands-empty', emptyHands);
      const resolved = g.resolveTool();
      const equipSprite = pixelIcon(emptyHands ? 'hands' : hotbarIconKind(resolved));
      hud.equipped.innerHTML = `${equipSprite}<span>${esc(label)}</span>`;
      hud.equipped.title = emptyHands ? 'Empty hands (no tool equipped)' : `${label} equipped — click or press 0 for Hands`;
      hud.equipped.setAttribute('aria-label', emptyHands ? 'Equipped: Hands' : `Equipped: ${label}. Activate to switch to Hands.`);
      hud.equipped.setAttribute('aria-pressed', String(emptyHands));
    }
    if (hud.resources) {
      hud.resources.innerHTML = [
        ['wood', s.resources.wood || 0], ['stone', s.resources.stone || 0], ['fiber', s.resources.fiber || 0],
        ['energy-drink', s.inventory.energyDrinks || 0]
      ].map(([kind, count]) => `${pixelIcon(kind)}<span>${count}</span>`).join('');
    }
    const soundButton = panelLayer.querySelector('[data-action="toggle-mute"]');
    if (soundButton) soundButton.textContent = settings.muted ? 'Sound: Off' : 'Sound: On';
    renderHotbar();
    syncLayoutUI();
  }

  function updateHotbarArrows() {
    if (!hotbar || !hotbarPrevBtn || !hotbarNextBtn) return;
    const maxScroll = Math.max(0, hotbar.scrollWidth - hotbar.clientWidth);
    const hasOverflow = maxScroll > 2;
    hotbarBar?.classList?.toggle('has-overflow', hasOverflow);
    hotbarPrevBtn.disabled = !hasOverflow || hotbar.scrollLeft <= 2;
    hotbarNextBtn.disabled = !hasOverflow || hotbar.scrollLeft >= maxScroll - 2;
  }

  function pageHotbar(dir) {
    if (!hotbar) return;
    const first = hotbar.querySelector('.slot');
    const gap = parseFloat(getComputedStyle(hotbar).columnGap || getComputedStyle(hotbar).gap || '4') || 4;
    const step = first ? (first.getBoundingClientRect().width + gap) * 4 : Math.max(160, hotbar.clientWidth * 0.75);
    const behavior = settings.reducedMotion ? 'auto' : 'smooth';
    hotbar.scrollBy?.({ left: dir * step, behavior });
    if (!hotbar.scrollBy) hotbar.scrollLeft += dir * step;
    setTimeout(updateHotbarArrows, settings.reducedMotion ? 0 : 260);
    updateHotbarArrows();
  }

  function syncLayoutUI() {
    const visible = resolveMinimapVisible(settings.minimap);
    if (minimapEl) minimapEl.classList.toggle('hidden', !visible);
    if (hudSoundBtn) {
      const muted = !!settings.muted;
      hudSoundBtn.setAttribute('aria-pressed', String(!muted));
      hudSoundBtn.classList.toggle('primary', false);
      hudSoundBtn.title = muted ? 'Unmute sound' : 'Mute sound';
      hudSoundBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
      const icon = hudSoundBtn.querySelector('.pixel-icon');
      if (icon) {
        icon.classList.toggle('icon-sound-on', !muted);
        icon.classList.toggle('icon-sound-off', muted);
      }
    }
    if (hudMapBtn) {
      hudMapBtn.setAttribute('aria-pressed', String(visible));
      hudMapBtn.classList.toggle('primary', visible);
      hudMapBtn.title = visible ? 'Hide minimap' : 'Show minimap';
      hudMapBtn.setAttribute('aria-label', visible ? 'Hide minimap' : 'Show minimap');
    }
    if (hudFsBtn) {
      const supported = isFullscreenSupported();
      hudFsBtn.classList.toggle('hidden', !supported);
      const active = supported && isFullscreenActive();
      hudFsBtn.setAttribute('aria-pressed', String(active));
      hudFsBtn.classList.toggle('primary', active);
      hudFsBtn.title = active ? 'Exit fullscreen' : 'Enter fullscreen';
      hudFsBtn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen');
    }
    updateHotbarArrows();
  }

  function iconToken(slot, data) {
    if (slot.tool === 'hoe') return '--color-soil';
    if (slot.tool === 'wateringCan') return '--color-sky-day';
    if (slot.tool === 'fertilizer') return '--color-hay';
    if (slot.tool === 'scythe') return '--color-frost';
    if (slot.tool === 'shovel') return '--color-stone';
    if (slot.tool === 'axe') return '--color-wood';
    if (slot.tool === 'pickaxe') return '--color-stone';
    if (slot.seedId && data.cropsById[slot.seedId]) return data.cropsById[slot.seedId].palette.fruit;
    return '--color-wood-dark';
  }

  function hotbarIconKind(slot) {
    if (!slot.tool) return 'empty';
    if (slot.tool === 'wateringCan') return 'watering-can';
    if (slot.tool === 'energyDrink') return 'energy-drink';
    if (slot.tool === 'sprinkler') {
      return slot.sprinklerTier && slot.sprinklerTier !== 'basic' ? `sprinkler-${slot.sprinklerTier}` : 'sprinkler';
    }
    if (slot.tool === 'fertilizer') return 'fertilizer';
    if (slot.tool === 'pickaxe') return 'pickaxe';
    if (slot.tool === 'seed') return 'seed';
    return slot.tool;
  }

  function renderHotbar() {
    const g = getGame();
    if (!g) return;
    const slots = g.getHotbar();
    const activeIndex = g.s.activeTool;
    const savedScrollLeft = hotbar.scrollLeft;
    if (hotbarEditSource !== null && !slots[hotbarEditSource]) hotbarEditSource = null;
    hotbar.classList.toggle('editing', hotbarEditMode);
    if (hotbarEditBar) hotbarEditBar.classList.toggle('hidden', !hotbarEditMode);
    if (hotbarEditBtn) {
      hotbarEditBtn.setAttribute('aria-pressed', String(hotbarEditMode));
      hotbarEditBtn.classList.toggle('primary', hotbarEditMode);
      hotbarEditBtn.textContent = hotbarEditMode ? 'Done' : 'Edit';
    }
    if (hotbarEditStatus) {
      if (hotbarEditSource !== null) {
        const src = slots[hotbarEditSource];
        hotbarEditStatus.textContent = `Slot ${hotbarEditSource + 1} (${src?.empty ? 'Empty' : src?.fullLabel}) selected — tap another slot to move or swap.`;
      } else {
        hotbarEditStatus.textContent = 'Edit hotbar: tap two slots to move or swap.';
      }
    }
    if (hotbarEditClear) {
      const src = hotbarEditSource !== null ? slots[hotbarEditSource] : null;
      hotbarEditClear.disabled = !src || src.empty;
    }
    if (touchHandsBtn) {
      const isEmptyHands = activeIndex === null || activeIndex === undefined;
      touchHandsBtn.classList.toggle('active', isEmptyHands);
      touchHandsBtn.setAttribute('aria-pressed', String(isEmptyHands));
    }
    hotbar.innerHTML = slots.map((slot) => {
      const isActive = slot.index === activeIndex && !slot.empty;
      const isEditSel = hotbarEditMode && hotbarEditSource === slot.index;
      const cls = ['slot', isActive ? 'active' : '', slot.empty ? 'empty' : '', slot.depleted ? 'depleted' : '', isEditSel ? 'edit-selected' : ''].filter(Boolean).join(' ');
      const title = `${slot.index + 1}: ${slot.fullLabel}${slot.depleted ? ' (0 left)' : ''}${isActive ? ' — click again to unequip' : ''}`;
      const aria = `Slot ${slot.index + 1}, ${slot.fullLabel}${slot.count !== null ? `, ${slot.count} left` : ''}${slot.depleted ? ', out of stock' : ''}${isActive ? ', equipped' : ''}`;
      const icon = (slot.iconId && itemSpriteHTML(g.data, slot.iconId)) || pixelIcon(hotbarIconKind(slot));
      return `
      <button class="${cls}" type="button"
              data-action="hotbar-slot" data-index="${slot.index}" data-drop-slot="${slot.index}"
              ${slot.empty ? '' : 'draggable="true"'}
              title="${esc(title)}" aria-label="${esc(aria)}" aria-pressed="${isActive ? 'true' : 'false'}">
        <span class="slot-num">${slot.index + 1}</span>
        ${icon}
        <span class="slot-label"><span class="slot-label-full">${esc(slot.label)}</span><span class="slot-label-compact">${esc(slot.compactLabel || slot.label)}</span></span>
        ${slot.count !== null ? `<span class="slot-count">${slot.count}</span>` : ''}
      </button>`;
    }).join('');
    hotbar.scrollLeft = savedScrollLeft;
    if (lastHotbarActive !== activeIndex && !hotbarEditMode) {
      const active = hotbar.querySelector('.slot.active');
      if (active) {
        const barRect = hotbar.getBoundingClientRect();
        const activeRect = active.getBoundingClientRect();
        const left = activeRect.left - barRect.left + hotbar.scrollLeft;
        const right = left + activeRect.width;
        if (left < hotbar.scrollLeft) hotbar.scrollLeft = Math.max(0, left - 5);
        else if (right > hotbar.scrollLeft + hotbar.clientWidth) {
          hotbar.scrollLeft = right - hotbar.clientWidth + 5;
        }
      }
      lastHotbarActive = activeIndex;
    }
    updateHotbarArrows();
  }

  function toast(text, kind = '') {
    if (!text) return;
    while (toastLayer.children.length >= 4) toastLayer.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.setAttribute('role', kind === 'warn' ? 'alert' : 'status');
    el.textContent = text;
    toastLayer.appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }

  function showBanner(text) {
    if (!hud.banner) return;
    hud.banner.textContent = text;
    hud.banner.classList.remove('show');
    // Force a reflow so the CSS animation restarts.
    void hud.banner.offsetWidth;
    hud.banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => hud.banner.classList.remove('show'), 1900);
  }

  // ---- panel rendering ----------------------------------------------------
  function panelHTML(p) {
    const g = getGame();
    const s = g.s;
    const data = g.data;
    switch (p.name) {
      case 'inventory': return inventoryHTML(g);
      case 'market': return marketHTML(g);
      case 'compost': return compostHTML(g);
      case 'journal': return journalHTML(g);
      case 'requests': return requestsHTML(g);
      case 'goals': return goalsHTML(g);
      case 'dialogue': return dialogueHTML(g, p.npc);
      case 'pause': return pauseHTML(g);
      case 'backup': return backupHTML(g);
      case 'settings': return settingsHTML();
      case 'about': return aboutHTML();
      case 'whatsnew': return whatsnewHTML(p.entries);
      case 'levelup': return levelupHTML(p.info);
      case 'rebirth': return rebirthHTML(g);
      case 'sleep': return sleepHTML(g, !!p.fromBed);
      case 'cutscene-offer': return cutsceneOfferHTML(p);
      case 'logout': return logoutHTML();
      case 'confirm': return confirmHTML(p);
      case 'sprinklerPrompt': return sprinklerPromptHTML(g, p);
      case 'festival': return festivalHTML(g);
      case 'animals': return animalsPanelHTML(g);
      default: return head('Panel') + '<p>Unknown panel.</p>';
    }
  }

  function inventoryHTML(g) {
    const view=inventoryGridHTML(g,inventorySelection,{pickingFor:hotbarPickItem,swapSource:inventorySwapSource});inventorySelection=view.selectedKey;
    return head('Inventory',`Day ${g.s.time.day}, ${g.seasonName()} · ${formatMoney(g.s.cash)} in your pocket`)+
      `<div class="panel-body inventory-body">${view.html}</div>`+foot(`<button class="btn" data-action="open-panel" data-panel="market">Market</button><button class="btn" data-action="open-panel" data-panel="compost">Compost bin</button><button class="btn" data-action="open-panel" data-panel="journal">Crop Journal</button>`);
  }
  function inspectItem(key,preview=false){
    const g=getGame(),item=g&&inventoryGroups(g).flatMap(group=>group.items).find(i=>i.key===key);
    if(!item)return;
    const prevPick=hotbarPickItem;
    if(!preview){inventorySelection=key;if(hotbarPickItem&&hotbarPickItem!==item.hotbarId){hotbarPickItem=null;}}
    if(!preview&&prevPick!==hotbarPickItem){renderPanels();return;}
    const details=panelLayer.querySelector('.inventory-details');if(details)details.innerHTML=inventoryDetailsHTML(g,item,{pickingFor:hotbarPickItem,swapSource:inventorySwapSource});
    for(const slot of panelLayer.querySelectorAll('.inventory-slot')){
      slot.classList.toggle('inspected',slot.dataset.inventoryKey===key);slot.setAttribute('aria-pressed',String(slot.dataset.inventoryKey===inventorySelection));
    }
  }

  function marketHTML(g) {
    const s = g.s;
    const data = g.data;
    let body = '';
    if (tab === 'sell') {
      const entries = Object.entries(s.inventory.crops).filter(([, n]) => n > 0);
      body = `<p class="hint-line">Prices move each day from a seeded random roll. The trend and today's price are shown for every crop. Sale multiplier x${g.multiplier().toFixed(2)} is already applied to what you receive.</p>`;
      body += entries.length ? entries.map(([id, n]) => {
        const c = data.cropsById[id];
        const q = g.getSellQuote(id);
        return `<div class="row">${swatchForCrop(c)}<div class="row-main"><b>${esc(c.name)}</b>
          <small>base ${c.baseSellPrice}g → today ${q.today}g ${trendHtml(q.trend)} · you get <b>${q.unit}g</b> each</small></div>
          <span class="row-num">x${n}</span>
          <button class="btn small" data-action="sell" data-id="${id}" data-qty="1">Sell 1</button>
          <button class="btn small" data-action="sell" data-id="${id}" data-qty="${n}">Sell all</button></div>`;
      }).join('') : '<p class="empty">Your basket is empty. Harvest some crops first.</p>';
      body += `<div class="row total"><div class="row-main"><b>Basket total</b></div>
        <span class="row-num">${formatMoney(entries.reduce((t, [id, n]) => t + g.getSellQuote(id).unit * n, 0))}</span>
        <button class="btn small" data-action="sell-all">Sell everything</button></div>`;
      // Resources & forage goods (from clearing the land and exploring).
      const goods = [
        ...['wood', 'stone', 'fiber'].map((id) => [id, s.resources[id] || 0]),
        ...Object.entries(s.inventory.forage).map(([id, n]) => [id, n])
      ].filter(([, n]) => n > 0);
      if (goods.length) {
        body += `<h3>Resources & forage</h3>` + goods.map(([id, n]) => {
          const r = data.items.resources[id];
          if (!r) return '';
          return `<div class="row">${itemSpriteHTML(data,id)}<div class="row-main"><b>${esc(r.name)}</b>
            <small>${r.price}g each · you get <b>${Math.round(r.price * g.multiplier())}g</b></small></div>
            <span class="row-num">x${n}</span>
            <button class="btn small" data-action="sell-resource" data-id="${id}" data-qty="1">Sell 1</button>
            <button class="btn small" data-action="sell-resource" data-id="${id}" data-qty="${n}">Sell all</button></div>`;
        }).join('');
      }
      // Phase 18: animal goods (egg / milk) — fixed price x multiplier.
      const animalGoods = Object.entries(s.inventory.goods || {})
        .filter(([id, n]) => n > 0 && Animals.goodDef(data, id));
      if (animalGoods.length) {
        body += `<h3>Animal goods</h3>` + animalGoods.map(([id, n]) => {
          const a = Animals.goodDef(data, id);
          const unit = Animals.goodUnitValue(data, s, id, g.multiplier());
          return `<div class="row">${itemSpriteHTML(data,a.product.id)}<div class="row-main"><b>${esc(a.product.name)}</b>
            <small>base ${a.product.sell}g each · you get <b>${unit}g</b> (sale multiplier x${g.multiplier().toFixed(2)})</small></div>
            <span class="row-num">x${n}</span>
            <button class="btn small" data-action="sell-good" data-id="${id}" data-qty="1">Sell 1</button>
            <button class="btn small" data-action="sell-good" data-id="${id}" data-qty="${n}">Sell all</button></div>`;
        }).join('');
      }
      // Phase 15: quality-bucketed fish (normal / silver / gold).
      const fishRows = Object.entries(s.inventory.fish || {}).filter(([id, st]) =>
        Fishing.fishById(data, id) && ((st.n || 0) + (st.s || 0) + (st.g || 0) > 0));
      if (fishRows.length) {
        body += `<h3>Fresh catch <span class="muted">quality multiplies the price</span></h3>` + fishRows.map(([id, st]) => {
          const q = g.getFishQuote(id);
          if (!q) return '';
          const counts = [`${st.n || 0} normal`, st.s ? `${st.s} silver` : '', st.g ? `${st.g} gold` : '']
            .filter(Boolean).join(' · ');
          return `<div class="row">${itemSpriteHTML(data, `fish:${id}`)}<div class="row-main"><b>${esc(q.fish.name)}</b>
            <small>${counts} · you get <b>${q.normal}g</b> / ${q.silver}g silver / ${q.gold}g gold each</small>
            <small class="muted">${esc(q.fish.blurb)}</small></div>
            <span class="row-num">${formatMoney(q.total)}</span>
            <button class="btn small" data-action="sell-fish" data-id="${id}" data-qty="all">Sell</button></div>`;
        }).join('');
      }
    } else if (tab === 'seeds') {
      body = `<p class="hint-line">Seeds are bought here and planted from the inventory (right pane) or the seed hotbar slot. Water daily. Season, regrow and ripening info is shown for every seed below.</p>`;
      body += `<div class="card-grid">${data.crops.map((c) => {
        const unlocked = Economy.isCropUnlocked(data, s, c);
        if (!unlocked) {
          return `<div class="shop-card locked">
            <span class="silhouette"></span>
            <b>???</b>
            <small>${esc(c.seasons.join(' / '))}</small>
            <small class="req">Locked: ${esc(Economy.unlockRequirement(data, c))}</small>
            <button class="btn small" data-action="locked-seed" data-id="${c.id}">Locked</button></div>`;
        }
        const status = Growth.seasonStatus(s, data, c, s.selectedFertilizer);
        const regrow = c.regrow ? ` · regrows every ${c.regrow} days` : '';
        const readyLine = !status.inSeason
          ? `Out of season (${esc(c.seasons.join(' / '))})`
          : status.fits
            ? `Ready day ${status.ready} of ${data.config.time.daysPerSeason}`
            : `Won't ripen before the ${esc(status.season)} ends (ready day ${status.ready})`;
        return `<div class="shop-card">${itemSpriteHTML(data,`seed:${c.id}`)}
          <b>${esc(c.name)}</b><small>${esc(c.seasons.join(' / '))} · ${c.daysToMature} days${regrow}</small>
          <small>base ${c.baseSellPrice}g · compost ${c.compostYield}</small>
          <small class="${status.fits ? 'muted' : 'req'}">${readyLine}</small>
          <small class="price">${c.seedCost}g per seed · have ${s.inventory.seeds[c.id] || 0}</small>
          <div class="card-actions">
            <button class="btn small" data-action="buy-seed" data-id="${c.id}" data-qty="1">Buy 1</button>
            <button class="btn small" data-action="buy-seed" data-id="${c.id}" data-qty="5">Buy 5</button>
          </div></div>`;
      }).join('')}</div>`;
    } else if (tab === 'supplies') {
      const drink = data.items.energyDrink;
      const boughtDrinks = s.energyDrinkPurchases || 0;
      const drinkRoom = Math.max(0, drink.maxPerDay - boughtDrinks);
      body = `<h3>Energy</h3>
        <div class="row energy-row">${pixelIcon('energy-drink')}
          <div class="row-main"><b>${esc(drink.name)}</b><small>${esc(drink.note)} · ${drink.energy} energy · ${boughtDrinks}/${drink.maxPerDay} bought today</small></div>
          <span class="row-num">${drink.cost}g</span>
          <button class="btn small" data-action="buy-energy-drink" data-qty="1" ${drinkRoom < 1 ? 'disabled' : ''}>Buy 1</button>
          <button class="btn small" data-action="buy-energy-drink" data-qty="${drinkRoom}" ${drinkRoom < 1 ? 'disabled' : ''}>Buy ${drinkRoom || 'max'}</button></div>
        <h3>Fertilizer</h3>` + Object.entries(data.items.fertilizers).map(([tier, f]) => `
        <div class="row">${itemSpriteHTML(data,`fertilizer:${tier}`)}<div class="row-main"><b>${esc(f.name)}</b><small>${esc(f.note)} · have ${s.inventory.fertilizer[tier] || 0}</small></div>
          <span class="row-num">${f.cost}g</span>
          <button class="btn small" data-action="buy-fert" data-tier="${tier}" data-qty="1">Buy 1</button>
          <button class="btn small" data-action="buy-fert" data-tier="${tier}" data-qty="5">Buy 5</button></div>`).join('');
      const totalSprinklers = Sprinklers.totalOwned(data, s);
      body += `<h3>Sprinklers <span class="muted">buy new tiers or upgrade owned ones</span></h3>`;
      for (const tierId of Sprinklers.tierOrder(data)) {
        const sp = Sprinklers.getTierDef(data, tierId);
        if (!sp) continue;
        const iconId = tierId === 'basic' ? 'sprinkler' : `sprinkler:${tierId}`;
        const owned = Sprinklers.countOwned(s, tierId);
        const locked = s.level < sp.requiredLevel;
        const missingBuy = Sprinklers.missingMaterials(s, data, sp.materials);
        const canBuy = !locked && s.cash >= sp.cost && !missingBuy.length;
        const buyCost = Sprinklers.formatCost(data, sp.cost, sp.materials);
        let upgradeBtn = '';
        let upgradeLine = '';
        if (sp.upgradeFrom) {
          const prevDef = Sprinklers.getTierDef(data, sp.upgradeFrom);
          const havePrev = Sprinklers.countOwned(s, sp.upgradeFrom);
          const upCost = Sprinklers.formatCost(data, sp.upgradeCost, sp.upgradeMaterials);
          const missingUp = Sprinklers.missingMaterials(s, data, sp.upgradeMaterials);
          const canUp = havePrev > 0 && !locked && s.cash >= sp.upgradeCost && !missingUp.length;
          upgradeLine = ` · Upgrade from ${prevDef.shortName}: ${upCost}`;
          if (havePrev > 0) {
            upgradeBtn = `<button class="btn small ${canUp ? 'primary' : ''}" data-action="upgrade-sprinkler-inv" data-tier="${sp.upgradeFrom}" ${canUp ? '' : 'disabled'}>Upgrade 1</button>`;
          }
        }
        body += `<div class="row sprinkler-row">
          ${itemSpriteHTML(data, iconId)}
          ${sprinklerGridHTML(data, tierId)}
          <div class="row-main">
            <b>Tier ${sp.tier}: ${esc(sp.name)}</b>
            <small>${esc(sp.patternLabel)} · LV ${sp.requiredLevel} · owned ${owned}${esc(upgradeLine)}</small>
            <small>${esc(sp.note)}</small>
          </div>
          <span class="row-num">${esc(buyCost)}</span>
          <div class="row-actions">
            <button class="btn small" data-action="buy-sprinkler" data-tier="${tierId}" ${canBuy ? '' : 'disabled'}>${locked ? `Needs LV ${sp.requiredLevel}` : 'Buy'}</button>
            ${upgradeBtn}
          </div>
        </div>`;
      }
      body += `<p class="hint-line">You have ${totalSprinklers} sprinkler${totalSprinklers === 1 ? '' : 's'} in your bag. Equip one from your hotbar to preview its reach and press E to place it. With empty hands, press E on a placed sprinkler to pick it up or upgrade it in place.</p>`;
      body += `<h3>Tool upgrades <span class="muted">bigger areas, faster clearing</span></h3>`;
      for (const tool of Object.keys(data.items.toolUpgrades)) {
        // The Shovel is bought first; its tiers are offered once it is owned.
        if (tool === 'shovel' && !s.shovelOwned) {
          const def = data.items.shovel;
          const locked = s.level < def.requiredLevel;
          body += `<div class="row">${itemSpriteHTML(data, 'shovel')}
          <div class="row-main"><b>${esc(def.name)}</b><small>${esc(def.note)}</small></div>
          <span class="row-num">${esc(Sprinklers.formatCost(data, def.cost, def.materials))}</span>
          <button class="btn small ${!locked && s.cash >= def.cost ? '' : 'disabled'}" data-action="buy-shovel">${locked ? `Needs LV ${def.requiredLevel}` : 'Buy'}</button></div>`;
          continue;
        }
        const info = g.upgradeInfo(tool);
        const label = data.items.toolLabels[tool];
        const next = info.next;
        const missing = next ? Sprinklers.missingMaterials(s, data, next.materials) : [];
        const canUp = !!next && !info.gated && s.cash >= next.cost && !missing.length;
        const missNote = missing.length ? ` · Missing ${missing.map((m) => `${m.need - m.have} ${m.name}`).join(', ')}` : '';
        // Scythe and Shovel rows also picture their swing: the next tier's, or the owned one.
        const swing = tool === 'scythe' || tool === 'shovel' ? next || data.items.toolUpgrades[tool][info.level - 1] : null;
        body += `<div class="row${swing ? ' swing-row' : ''}">${itemSpriteHTML(data,next?`upgrade:${tool}:${info.level+1}`:worldItemId(g,tool))}${swing ? swingGridHTML(swing) : ''}
          <div class="row-main"><b>${esc(label)}</b><small>Tier ${info.level}${next ? ` → ${esc(next.name)}: ${esc(next.note)}${missNote}` : ' · fully upgraded'}</small></div>
          <span class="row-num">${next ? esc(Sprinklers.formatCost(data, next.cost, next.materials)) : 'MAX'}</span>
          ${next ? `<button class="btn small ${canUp ? '' : 'disabled'}" data-action="buy-upgrade" data-tool="${tool}">${info.gated ? `Needs LV ${next.requiredLevel}` : missing.length ? 'Missing materials' : 'Upgrade'}</button>` : ''}</div>`;
      }
      const up = data.items.compostUpgrade;
      const upMissing = Sprinklers.missingMaterials(s, data, up.materials);
      const upLocked = s.level < up.requiredLevel;
      const upCanBuy = !s.compostUpgraded && !upLocked && s.cash >= up.cost && !upMissing.length;
      body += `<div class="row">${itemSpriteHTML(data,'compostUpgrade')}<div class="row-main"><b>${esc(up.name)}</b><small>${esc(up.note)}${upMissing.length ? ` · Missing ${upMissing.map((m) => `${m.need - m.have} ${m.name}`).join(', ')}` : ''}</small></div>
        <span class="row-num">${esc(Sprinklers.formatCost(data, up.cost, up.materials))}</span>
        <button class="btn small ${s.compostUpgraded || !upCanBuy ? 'disabled' : ''}" data-action="buy-compost-upgrade">${s.compostUpgraded ? 'Owned' : upLocked ? `Needs LV ${up.requiredLevel}` : `Buy (LV ${up.requiredLevel})`}</button></div>`;
    } else if (tab === 'fishing') {
      const fs = s.fishing || { skill: 1, xp: 0, rods: [] };
      const need = Fishing.skillXpToNext(data, fs.skill);
      const skillLine = fs.skill >= Fishing.skillMax(data)
        ? `Fishing LV ${fs.skill} · MAX`
        : `Fishing LV ${fs.skill} · ${fs.xp}/${need} XP`;
      body = `<p class="hint-line">Equip a rod from your hotbar, stand at the shore and press E to cast. On a bite press E (or tap HOOK), then tap CATCH when the marker is inside the CATCH ZONE. Walking away reels the line in — bait and energy stay spent. Pond spots work at LV 1; the big lake needs Fishing ${data.fishing?.skill?.unlocks?.lake ?? 3}.</p>
        <div class="pill-row"><span class="pill">${skillLine}</span><span class="pill">Casts ${fs.casts || 0}</span><span class="pill">Caught ${Object.values(fs.caught || {}).reduce((a, b) => a + b, 0)}</span></div>`;
      body += `<h3>Rods <span class="muted">one-time · equipped like sprinklers</span></h3>`;
      for (const rod of data.fishing?.rods || []) {
        const owned = (fs.rods || []).includes(rod.id);
        const gate = Fishing.rodGate(data, s, rod);
        const missing = Sprinklers.missingMaterials(s, data, rod.materials || {});
        const canBuy = !owned && gate.ok && s.cash >= rod.cost && !missing.length;
        const costStr = Sprinklers.formatCost(data, rod.cost, rod.materials || {});
        const missNote = !owned && missing.length ? ` · Missing ${missing.map((m) => `${m.need - m.have} ${m.name}`).join(', ')}` : '';
        body += `<div class="row">${itemSpriteHTML(data, `rod:${rod.id}`)}
          <div class="row-main"><b>${esc(rod.name)}</b>
            <small>LV ${rod.requiredLevel} · Fishing ${rod.requiredSkill} · zone +${Math.round(rod.zoneBonus * 100)}% · bites ${Math.round((1 - rod.biteMult) * 100)}% sooner${rod.legendMult > 1 ? ` · legends ×${rod.legendMult}` : ''}</small>
            <small>${esc(rod.note)}${missNote}</small></div>
          <span class="row-num">${owned ? 'Owned' : esc(costStr)}</span>
          ${owned
            ? `<span class="muted">In bag</span>`
            : `<button class="btn small ${canBuy ? 'primary' : ''}" data-action="buy-rod" data-id="${rod.id}" ${canBuy ? '' : 'disabled'}>${!gate.ok ? esc(gate.reason) : missing.length ? 'Missing materials' : s.cash < rod.cost ? `Need ${rod.cost - s.cash}g` : 'Buy'}</button>`}
        </div>`;
      }
      body += `<h3>Bait <span class="muted">one consumed per cast · optional</span></h3>`;
      for (const bait of data.fishing?.baits || []) {
        const have = s.inventory.bait?.[bait.id] || 0;
        body += `<div class="row">${itemSpriteHTML(data, `bait:${bait.id}`)}
          <div class="row-main"><b>${esc(bait.name)}</b><small>${esc(bait.note)} · have ${have} · next cast: ${s.selectedBait === bait.id ? '<b>selected</b>' : 'not selected'}</small></div>
          <span class="row-num">${bait.cost}g</span>
          <button class="btn small" data-action="buy-bait" data-id="${bait.id}" data-qty="1" ${s.cash >= bait.cost ? '' : 'disabled'}>Buy 1</button>
          <button class="btn small" data-action="buy-bait" data-id="${bait.id}" data-qty="5" ${s.cash >= bait.cost * 5 ? '' : 'disabled'}>Buy 5</button>
        </div>`;
      }
      body += `<p class="hint-line">Select which bait the next cast spends from Inventory → Bait. No bait still works — bites just take longer (+40%). Selling fish happens in the Sell tab; catches fill the Fish Journal.</p>`;
    } else if (tab === 'staff') {
      const h = s.helper || { hired: false };
      const cfgH = data.helper || {};
      const name = cfgH.name || 'Rowan';
      const role = cfgH.role || 'Farmhand';
      const wage = cfgH.wage ?? 2000;
      const locked = !(s.expansions || []).includes(cfgH.unlockPlot ?? 4);
      body = `<p class="hint-line">${esc(name)} works your fields while you play: waters dry crops, harvests ripe ones, and clears weeds and branches on land you own — the loot lands on the ground for you to walk over. The ${wage}g wage is taken at each sleep for the coming day; if you can't pay it, the contract ends with no work and no charge.</p>
        <div class="pill-row"><span class="pill">${h.hired ? 'On the job' : 'Not hired'}</span><span class="pill">${wage}g / day</span>${locked ? `<span class="pill">Needs Hilltop Meadow</span>` : ''}</div>
        <div class="row">${swatch('--color-hay')}
          <div class="row-main"><b>${esc(name)} — ${esc(role)}</b>
            <small>Waters · harvests · clears weeds &amp; branches on owned fields</small>
            <small>${h.hired
              ? `Working now; the next ${wage}g wage is taken at tonight's sleep.`
              : locked ? 'Own Hilltop Meadow to bring a farmhand on board.'
              : 'Hire any time — the first wage is taken at tonight\'s sleep.'}</small></div>
          <span class="row-num">${locked ? 'Locked' : h.hired ? 'Hired' : `${wage}g/day`}</span>
          ${locked
            ? `<button class="btn small" disabled>Needs Hilltop Meadow</button>`
            : h.hired
              ? `<button class="btn small" data-action="fire-helper">End contract</button>`
              : `<button class="btn small primary" data-action="hire-helper">Hire</button>`}
        </div>`;
    } else if (tab === 'animals') {
      body = `<p class="hint-line">Animals live in the coop and barn east of your fields (follow the path from the village road). Feed them <b>Potatoes</b> at the pens each day — a fed animal produces its goods while you sleep. Stock up in Spring and Autumn; potatoes keep all year in your barn.</p>`;
      body += Animals.list(data).map((a) => {
        const owned = Animals.countOf(s, a.id);
        const gate = Animals.buyGate(data, s, a.id);
        const afford = s.cash >= a.cost;
        const feedName = data.cropsById?.[Animals.feedCropId(data)]?.name || 'crop';
        const state = !gate.ok && /Level/.test(gate.reason || '')
          ? `Locked · needs LV ${a.requiredLevel}`
          : owned >= a.maxOwned ? `Full · ${owned}/${a.maxOwned}`
          : `${owned}/${a.maxOwned} owned`;
        return `<div class="row">${itemSpriteHTML(data,a.product.id)}
          <div class="row-main"><b>${esc(a.name)}</b>
            <small>${esc(a.blurb)}</small>
            <small class="muted">${a.feedQty} ${esc(feedName)}${a.feedQty === 1 ? '' : 's'} per day · produces ${esc(a.product.name)} · sells ${a.product.sell}g</small></div>
          <span class="row-num">${state}</span>
          <button class="btn small ${gate.ok && afford ? 'primary' : ''}" ${gate.ok && afford ? '' : 'disabled'}
            data-action="buy-animal" data-id="${a.id}">${!gate.ok ? esc(gate.reason) : afford ? `Buy ${a.cost}g` : `Need ${a.cost}g`}</button>
        </div>`;
      }).join('');
    } else {
      body = `<p class="hint-line">Every field you buy arrives overgrown: trees, rocks, weeds and branches cover it. Clear the land with your tools before you can till and plant. Prices scale with how many fields you already own.</p>`;
      body += data.plots.filter((p) => !p.startOwned).map((plot) => {
        const owned = s.expansions.includes(plot.id);
        const cost = Economy.expansionCost(data, s, plot);
        const mats = plot.materials
          ? ` + ${Sprinklers.formatMaterials(data, plot.materials).join(', ')}`
          : '';
        return `<div class="row">${swatch('--color-grass-dark')}
          <div class="row-main"><b>${esc(plot.name)}</b><small>${plot.w * plot.h} tiles · needs LV ${plot.requiredLevel}${mats}</small></div>
          <span class="row-num">${owned ? 'Owned' : `${cost}g`}</span>
          ${owned ? '' : `<button class="btn small ${s.level < plot.requiredLevel ? 'disabled' : ''}" data-action="buy-expansion" data-id="${plot.id}">${s.level < plot.requiredLevel ? 'Locked' : 'Buy land'}</button>`}</div>`;
      }).join('');
    }
    return head('Market Stall', `Day ${s.time.day}, ${g.seasonName()} · ${formatMoney(s.cash)}`) +
      tabsHtml([['sell', 'Sell'], ['seeds', 'Seeds'], ['supplies', 'Supplies & tools'], ['fishing', 'Fishing'], ['staff', 'Staff'], ['animals', 'Animals'], ['land', 'Land']], tab) +
      `<div class="panel-body">${body}</div>` +
      foot(`<span class="muted">Daily fluctuation: +/-${Math.round(data.config.economy.priceFluctuation * 100)}% (seeded by day)</span>
        <button class="btn" data-action="close-panel">Leave stall</button>`);
  }

  function goalsHTML(g) {
    const gv = g.goalView();
    const goals = g.config.goals || [];
    const doneCount = gv.doneCount;
    const rows = goals.map((goal, i) => {
      const done = i < doneCount;
      const current = i === doneCount;
      const have = current ? gv.current?.have || 0 : done ? goal.target : 0;
      const reward = [];
      if (goal.reward?.cash) reward.push(`${goal.reward.cash}g`);
      if (goal.reward?.xp) reward.push(`${goal.reward.xp} XP`);
      if (goal.reward?.seeds) reward.push(`${Object.values(goal.reward.seeds).reduce((a, b) => a + b, 0)} seeds`);
      return `<div class="row ${done ? 'done' : ''} ${current ? 'selected' : ''}">
        <div class="row-main"><b>${done ? '[x]' : current ? '[>]' : '[ ]'} ${esc(goal.desc)}</b>
          <small>${esc(goal.hint || '')}</small>
          ${current ? `<span class="bar small"><span style="width:${Math.round((have / goal.target) * 100)}%"></span></span>` : ''}</div>
        <span class="row-num">${done ? 'DONE' : `${have}/${goal.target}`}</span>
        <span class="row-num">${reward.join(' · ') || '—'}</span></div>`;
    }).join('');
    return head('Farm Goals', `Phase ${Math.min(doneCount + 1, goals.length)} of ${goals.length} · from overgrown field to thriving farm`) + `
      <div class="panel-body">
        <p class="hint-line">Your farmhouse and tools are all you start with. Clear the overgrown land first, then till, plant and grow your way to a full valley farm.</p>
        <p class="hint-line goals-tip"><b>Sprinkler upgrades:</b> Unlock Basic (4 tiles, LV 3), Improved (3x3, LV 5), and Advanced (5x5, LV 8) sprinklers at the Market. Upgrade owned sprinklers from Inventory, the Market, or directly in place with empty hands.</p>
        ${rows}
      </div>` + foot(`<button class="btn primary" data-action="close-panel">Back to work</button>`);
  }

  function compostHTML(g) {
    const s = g.s;
    const data = g.data;
    const jobs = g.compostJobView();
    const crops = Object.entries(s.inventory.crops).filter(([, n]) => n > 0);
    const jobRows = jobs.length ? jobs.map((j) => `
      <div class="row">${itemSpriteHTML(data,`fertilizer:${j.tier}`)}
        <div class="row-main"><b>${esc(j.cropName)} x${j.qty}</b>
          <small>${j.daysLeft ? `Ready in ${j.daysLeft} day${j.daysLeft === 1 ? '' : 's'}` : 'Ready to collect'} → ${esc(data.items.fertilizers[j.tier].name)}</small></div>
        <span class="row-num">${j.daysLeft ? `${j.daysLeft}d` : 'READY'}</span></div>`).join('') : '<p class="empty">The bin is empty. Add harvested crops below.</p>';
    const cropRows = crops.length ? crops.map(([id, n]) => {
      const c = data.cropsById[id];
      const tier = c.baseSellPrice >= data.config.compost.qualityThreshold ? 'quality' : 'basic';
      return `<div class="row">${swatchForCrop(c)}<div class="row-main"><b>${esc(c.name)}</b>
        <small>compost yield ${c.compostYield} → ${esc(data.items.fertilizers[tier].name)}</small></div>
        <span class="row-num">x${n}</span>
        <button class="btn small" data-action="compost" data-id="${id}" data-qty="1">Add 1</button>
        <button class="btn small" data-action="compost" data-id="${id}" data-qty="${n}">Add all</button></div>`;
    }).join('') : '<p class="empty">No harvested crops to compost.</p>';
    return head('Compost Bin', `Turns harvest into fertilizer after ${data.config.compost.delayDays} days`) + `
      <div class="panel-body">
        <h3>Fertilizer in inventory</h3>
        <div class="pill-row">
          ${Object.entries(data.items.fertilizers).map(([tier, f]) => `<span class="pill">${itemSpriteHTML(data,`fertilizer:${tier}`)} ${esc(f.name)} x${s.inventory.fertilizer[tier] || 0}</span>`).join('')}
          ${s.compostUpgraded ? '<span class="pill">Bin upgraded: double yield</span>' : ''}
        </div>
        <h3>Active bins</h3>${jobRows}
        <h3>Add harvested crops</h3>${cropRows}
      </div>` + foot(`
        <span class="muted">Sleep advances compost timers.</span>
        <button class="btn primary" data-action="collect-compost">Collect ready</button>`);
  }

  function journalHTML(g) {
    const s = g.s;
    const data = g.data;
    if (journalTab === 'fish') return fishJournalHTML(g);
    const p = Journal.progress(data, s);
    const cards = data.crops.map((c) => {
      const found = Journal.isDiscovered(s, c.id);
      const harvested = s.journal.harvested.includes(c.id);
      if (!found) {
        return `<div class="journal-card locked"><span class="silhouette"></span><b>???</b>
          <small>${esc(Economy.unlockRequirement(data, c))}</small><small>Not discovered</small></div>`;
      }
      return `<div class="journal-card">${swatchForCrop(c)}<b>${esc(c.name)}</b>
        <small>${esc(c.seasons.join(' / '))} · ${c.daysToMature} days${c.regrow ? ` · regrows every ${c.regrow} days` : ''}</small>
        <small>base ${c.baseSellPrice}g · compost ${c.compostYield}</small>
        <small class="${harvested ? 'done' : 'req'}">${harvested ? 'Harvested' : 'Not harvested yet'}</small>
        <small class="muted">${esc(c.blurb)}</small></div>`;
    }).join('');
    return head('Crop Journal', `Discovered ${p.discovered} / ${p.total} · Harvested ${p.harvested} / ${p.total}`) + `
      <div class="panel-body">${journalTabsHtml()}
      <p class="hint-line">Plant a crop to discover it; harvest it once to complete the entry. This log is kept through rebirth. Tip: save daily stamina by upgrading sprinklers (Basic, Improved, Advanced) as you level up.</p>
      <div class="card-grid">${cards}</div></div>` + foot(`<span class="muted">The journal grows with every new seed you discover.</span><button class="btn" data-action="close-panel">Close</button>`);
  }

  function journalTabsHtml() {
    return `<div class="tabs">${[['crops', 'Crops'], ['fish', 'Fish']].map(([id, label]) =>
      `<button class="tab ${journalTab === id ? 'active' : ''}" data-action="journal-tab" data-tab="${id}" aria-pressed="${journalTab === id}">${label}</button>`).join('')}</div>`;
  }

  function fishJournalHTML(g) {
    const s = g.s;
    const data = g.data;
    const fs = s.fishing || { caught: {}, best: {}, rewards: [] };
    const progress = Fishing.journalProgress(data, fs);
    const caught = fs.caught || {};
    const best = fs.best || {};
    const claimed = fs.rewards || [];
    const cards = (data.fishing?.fish || []).map((f) => {
      const count = caught[f.id] || 0;
      const spotLabel = f.spot === 'lake' ? 'North-East Lake' : 'Forest Pond';
      if (!count) {
        return `<div class="journal-card locked"><span class="silhouette"></span><b>???</b>
          <small>${esc(spotLabel)} · ${esc(f.seasons.join(' / '))}</small>
          <small class="req">Not caught yet</small></div>`;
      }
      const bestQ = best[f.id] === 'gold' ? 'Gold' : best[f.id] === 'silver' ? 'Silver' : 'Normal';
      const legendLine = f.rarity === 'legend' ? '<small class="done">LEGENDARY</small>' : '';
      return `<div class="journal-card">${itemSpriteHTML(data, `fish:${f.id}`)}<b>${esc(f.name)}</b>
        <small>${esc(spotLabel)} · ${esc(f.seasons.join(' / '))} · ${f.sell}g</small>
        <small class="done">Caught ${count} · best ${bestQ}</small>
        ${legendLine}
        <small class="muted">${esc(f.blurb)}</small></div>`;
    }).join('');
    const rewardLines = (data.fishing?.journalRewards || []).map((r) => {
      const done = claimed.includes(r.id);
      const set = progress.find((p) => p.key === r.set);
      const bits = [r.cash ? `${r.cash}g` : '', ...(r.baits ? Object.entries(r.baits).map(([id, n]) => {
        const b = Fishing.baitById(data, id);
        return `${b ? b.name : id} ×${n}`;
      }) : [])].filter(Boolean).join(' + ');
      return `<li class="${done ? 'done' : ''}">${done ? 'Claimed' : 'Pending'} · ${esc(r.desc)} → ${bits}${r.badge ? ` · badge “${esc(r.badge)}”` : ''} (${set ? set.have : 0}/${set ? set.total : 0})</li>`;
    }).join('');
    const totals = progress.map((p) => `${esc(p.title)} ${p.have}/${p.total}`).join(' · ');
    return head('Fish Journal', totals) + `
      <div class="panel-body">${journalTabsHtml()}
      <p class="hint-line">Catch each species to log it. One-time set rewards pay out automatically when a set completes. Quality (Normal / Silver / Gold) improves with Fishing level; legends need LV ${data.fishing?.skill?.unlocks?.legend ?? 7} and their own season.</p>
      <div class="card-grid">${cards}</div>
      <h3>Set rewards</h3><ul class="fish-rewards">${rewardLines}</ul></div>` +
      foot(`<span class="muted">Kept through rebirth.</span><button class="btn" data-action="close-panel">Close</button>`);
  }

  function requestsHTML(g) {
    const s = g.s;
    const data = g.data;
    const rows = s.requests.length ? s.requests.map((r) => {
      const have = s.inventory.crops[r.cropId] || 0;
      const npc = data.npcs.find((n) => n.id === r.npcId);
      const line = Requests.requestLine(s, data, r);
      return `<div class="request-card ${r.completed ? 'done' : ''}">
        <div class="request-head">${swatch(npc?.palette.shirt || '--color-wood')}<b>${esc(r.npcName)}</b><span class="muted">${esc(npc?.role || '')}</span></div>
        <p class="request-line">"${esc(line)}"</p>
        <div class="row">${swatchForCrop(data.cropsById[r.cropId])}
          <div class="row-main"><b>Deliver ${r.qty} ${esc(r.cropName)}</b><small>You have ${have} · Reward ${formatMoney(r.rewardCash)} + ${r.rewardXp} XP</small></div>
          <button class="btn small ${r.completed || have < r.qty ? 'disabled' : ''}" data-action="deliver-request" data-id="${esc(r.id)}">${r.completed ? 'Delivered' : 'Deliver'}</button></div>
      </div>`;
    }).join('') : '<p class="empty">No requests today.</p>';
    return head('Village Requests', `Day ${s.time.day}, ${g.seasonName()} · refresh each morning`) + `
      <div class="panel-body"><p class="hint-line">Talk to villagers near the market, or deliver straight from here. Rewards give cash and XP.</p>${rows}</div>` +
      foot(`<span class="muted">Requests refresh with the morning bell.</span><button class="btn" data-action="close-panel">Close</button>`);
  }

  function dialogueHTML(g, npc) {
    const s = g.s;
    const data = g.data;
    const fest = Festivals.activeToday(data, s);
    const festLine = fest?.lines?.[npc.id];
    const lines = festLine
      ? [festLine, ...(npc.dialogue || ['The valley feels peaceful today.'])]
      : (npc.dialogue || ['The valley feels peaceful today.']);
    const line = lines[dialogueLine % lines.length];
    const req = s.requests.find((r) => r.npcId === npc.id && !r.completed);
    const have = req ? (s.inventory.crops[req.cropId] || 0) : 0;
    return head(`${npc.name}  ·  ${npc.role}`, 'Villager') + `
      <div class="panel-body dialogue">
        <div class="portrait">${swatch(npc.palette.hat)}<div class="portrait-face">${swatch(npc.palette.hair)}<div class="portrait-shirt">${swatch(npc.palette.shirt)}</div></div></div>
        <blockquote>"${esc(line)}"</blockquote>
        ${req ? `<div class="row">${swatchForCrop(data.cropsById[req.cropId])}
          <div class="row-main"><b>${esc(Requests.requestLine(s, data, req))}</b>
          <small>${req.qty} ${esc(req.cropName)} (have ${have}) · ${formatMoney(req.rewardCash)} + ${req.rewardXp} XP</small></div>
          <button class="btn small ${have < req.qty ? 'disabled' : ''}" data-action="deliver-request" data-id="${esc(req.id)}">Deliver</button></div>` : ''}
      </div>` + foot(`
        <button class="btn" data-action="dialogue-next">More talk</button>
        <button class="btn" data-action="close-panel">Goodbye</button>`);
  }

  function festivalHTML(g) {
    const s = g.s;
    const data = g.data;
    const view = Festivals.boothView(s, data);
    if (!view.active) {
      const next = view.next;
      return head('Festival Booth', 'Village square') + `
        <div class="panel-body">
          <p class="hint-line">${next
            ? `The booth is closed today. <b>${esc(next.name)}</b> returns on Day ${next.day} of the season — bring ${esc(next.entryLabel)}.`
            : 'The festival booth is quiet today.'}</p>
          <p class="hint-line muted">Festivals fall on Day ${data.festivals.dayOfMonth} of every season. One claim per festival day.</p>
        </div>` + foot(`<button class="btn" data-action="close-panel">Close</button>`);
    }
    const f = view.festival;
    const rewardBits = [`${f.rewardCash} g`];
    for (const r of f.rewardItems || []) {
      if (r.kind === 'seed') rewardBits.push(`${r.qty} ${esc((data.cropsById[r.cropId]?.name || r.cropId))} Seed${r.qty === 1 ? '' : 's'}`);
      else if (r.kind === 'energyDrink') rewardBits.push(`${r.qty} Energy Drink${r.qty === 1 ? '' : 's'}`);
    }
    const status = view.claimed
      ? `<p class="hint-line">You claimed today's reward. See you at the next festival!</p>`
      : `<div class="row"><div class="row-main"><b>${esc(f.entryLabel)}</b>
            <small>Bring your ${esc(f.entryLabel)} — you have ${view.have}.</small></div>
          <span class="row-num">${view.have}/${view.need}</span></div>`;
    return head(esc(f.name), `Day ${s.time.day} · Village square booth`) + `
      <div class="panel-body">
        ${status}
        <div class="row"><div class="row-main"><b>Reward</b>
          <small>No entry is taken — you keep what you bring. One claim per festival day.</small></div>
          <span class="row-num">${rewardBits.join(' + ')}</span></div>
      </div>` + foot(view.claimed
        ? `<button class="btn" data-action="close-panel">Close</button>`
        : `<button class="btn primary ${view.ready ? '' : 'disabled'}" ${view.ready ? '' : 'disabled'} data-action="claim-festival">Claim reward</button>
           <button class="btn" data-action="close-panel">Close</button>`);
  }

  function animalsPanelHTML(g) {
    const s = g.s;
    const data = g.data;
    const view = Animals.penView(data, s);
    const rows = view.types.map((t) => {
      const pills = [
        `<span class="pill">${t.count}/${t.maxOwned} owned</span>`,
        `<span class="pill">${t.fed}/${t.count} fed today</span>`,
        `<span class="pill">${t.product.sell}g ${esc(t.product.name)}</span>`
      ];
      if (t.locked) pills.push(`<span class="pill">Needs LV ${t.requiredLevel}</span>`);
      let button;
      if (t.count === 0) button = `<button class="btn small" disabled>Buy at Market</button>`;
      else if (t.locked) button = `<button class="btn small" disabled>Needs LV ${t.requiredLevel}</button>`;
      else if (t.unfed === 0) button = `<button class="btn small" disabled>All fed</button>`;
      else button = `<button class="btn small primary" data-action="feed-animal" data-id="${t.id}">Feed ${t.unfed} (${esc(Animals.plural(view.feedCropName, t.unfed * t.feedQty))})</button>`;
      return `<div class="row">${itemSpriteHTML(data,t.product.id)}
        <div class="row-main"><b>${esc(t.name)} ×${t.count}</b>
          <small>${t.unfed > 0 ? `${t.unfed} hungry — feed now for tomorrow's ${esc(t.product.name.toLowerCase())}.` : `Fed for today — ${esc(t.product.name.toLowerCase())} arrives with the morning.`}</small>
          <small class="muted">${t.feedQty} ${esc(view.feedCropName)}${t.feedQty === 1 ? '' : 's'} per animal per day</small></div>
        <span class="row-num">${t.fed}/${t.count}</span>${button}</div>`;
    }).join('');
    const goods = view.types
      .filter((t) => (view.goods[t.product.id] || 0) > 0)
      .map((t) => `${t.product.name} ×${view.goods[t.product.id]}`).join(' · ');
    return head('Animal Pens', `Day ${s.time.day}, ${g.seasonName()} · feed: ${esc(view.feedCropName)} ×${view.feedHave}`) + `
      <div class="panel-body">
        <p class="hint-line">Feed today = produce tomorrow morning. Unfed animals rest for the day — they never run away. Sell goods from the Market's Sell tab.</p>
        ${rows || '<p class="empty">No animals yet — visit the Market\'s Animals tab.</p>'}
        <div class="row"><div class="row-main"><b>In storage</b>
          <small>${goods || 'Nothing yet — fed animals fill this overnight.'}</small></div>
          <span class="row-num">${esc(view.feedCropName)} ×${view.feedHave}</span></div>
      </div>` + foot(`<button class="btn" data-action="close-panel">Close</button>`);
  }

  function pauseHTML(g) {
    const s = g.s;
    const need = Leveling.xpToNext(g.data, s.level);
    const gv = g.goalView();
    const mapVisible = resolveMinimapVisible(settings.minimap);
    const fsBtn = isFullscreenSupported()
      ? `<button class="btn" type="button" data-action="toggle-fullscreen">${isFullscreenActive() ? 'Exit fullscreen' : 'Fullscreen'}</button>`
      : '';
    const installBtn = `<button class="btn ${pwa?.canInstall?.() ? '' : 'hidden'}" type="button" data-pwa-install data-action="install-app">Install app</button>`;
    const iosHint = `<div class="install-hint ${pwa?.shouldShowIosHint?.() ? '' : 'hidden'}" data-ios-install-hint><p>Install: tap Share, then Add to Home Screen.</p><button class="btn small" type="button" data-action="dismiss-ios-install" aria-label="Dismiss install tip">Hide</button></div>`;
    const storageErr = getLastStorageError();
    const storageWarn = storageErr ? `<div class="storage-warn" role="alert">${esc(storageErr.message)}</div>` : '';
    const saveReminder = !hasSeenLocalSaveReminder()
      ? `<div class="save-reminder" role="note" data-save-reminder><p>Saves live only in this browser on this device. Use Backup / Import anytime to keep a copy.</p><button class="btn small" type="button" data-action="dismiss-save-reminder">Got it</button></div>`
      : '';
    const guest = !!isGuest?.();
    const info = getSlotInfo?.() || { slot: 0 };
    return head('Paused', `Day ${s.time.day}, ${g.seasonName()} · Slot ${info.slot + 1} · ${formatClock(s.time.minutes)}`) + `
      <div class="panel-body">
        ${storageWarn}
        ${saveReminder}
        <div class="pause-summary" aria-label="Farm summary">
          <div class="pill-row">
            <span class="pill">${pixelIcon('gold')} ${formatMoney(s.cash)}</span>
            <span class="pill">${pixelIcon('xp')} LV ${s.level} (${Math.floor(s.xp)}/${need})</span>
            <span class="pill">${esc(g.weatherLabel())}</span>
            <span class="pill">Sales x${g.multiplier().toFixed(2)}</span>
            <span class="pill">Equipped: ${esc(g.equippedLabel())}</span>
          </div>
          <div class="pill-row">
            <span class="pill">Wood ${s.resources.wood || 0}</span>
            <span class="pill">Stone ${s.resources.stone || 0}</span>
            <span class="pill">Fiber ${s.resources.fiber || 0}</span>
            <span class="pill">Drinks ${s.inventory.energyDrinks || 0}</span>
          </div>
          ${gv.current ? `<p class="hint-line pause-goal"><b>Goal:</b> ${esc(gv.current.desc)} (${gv.current.have}/${gv.current.target})</p>` : ''}
        </div>
        <div class="menu-buttons">
          <button class="btn primary" type="button" data-action="close-panel">Resume</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="inventory">Inventory</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="goals">Goals</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="sleep">Sleep</button>
          <button class="btn" type="button" data-action="save">Save now</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="backup">Backup / Import</button>
          <button class="btn" type="button" data-action="open-slots">Save slots</button>
          <button class="btn" type="button" data-action="toggle-mute">Sound: ${settings.muted ? 'Off' : 'On'}</button>
          <button class="btn" type="button" data-action="toggle-minimap">${mapVisible ? 'Hide map' : 'Show map'}</button>
          ${fsBtn}
          ${installBtn}
          <button class="btn" type="button" data-action="open-panel" data-panel="settings">Settings</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="journal">Crop Journal</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="requests">Requests</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="rebirth">Rebirth</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="whatsnew">What's new</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="about">About / Privacy</button>
          <button class="btn" type="button" data-action="report-bug" title="Report a bug or send feedback (opens a prefilled GitHub issue)">Report a bug</button>
          <button class="btn" type="button" data-action="open-panel" data-panel="logout">${guest ? 'Exit to title' : 'Logout'}</button>
        </div>
        <div class="setting pause-text-size"><span>Text size</span>${textSizeControlsHTML(settings)}</div>
        ${iosHint}
        <h3>Controls</h3>
        <p class="hint-line">WASD / arrows move · E or Space interact (clear, plant, talk, forage) · with a rod equipped: cast at the water, HOOK on the bite, tap inside the CATCH ZONE · Q drink Energy Drink · 1-9 equip hotbar slot (press again, 0, or Backspace for empty hands) · I inventory (assign/drag hotbar slots) · G goals · J journal · R requests · C compost · M market · B rebirth · N sleep · P or Esc pause. Click or tap a nearby tile to face and interact with it.</p>
      </div>` + foot(`<span class="muted">Pixel Farmer v${APP_VERSION} · autosaves on pause, tab hide, sleep, and exit.</span>`);
  }

  function backupHTML(g) {
    const info = getSlotInfo?.() || { username: 'guest', slot: 0 };
    const storageErr = getLastStorageError();
    const seasons = g.data?.config?.time?.seasons || [];
    const statusCls = backupStatus.text ? (backupStatus.error ? 'field-error visible' : 'field-error visible done') : 'field-error';
    const confirmBlock = pendingImport ? `
      <div class="save-reminder" role="alert">
        <p>Replace <b>Slot ${info.slot + 1}</b> with <b>Day ${pendingImport.summary.day}, ${esc(seasons[pendingImport.summary.season]?.name || 'Spring')} · LV ${pendingImport.summary.level} · ${formatMoney(pendingImport.summary.cash)}</b>?</p>
        <div class="backup-btn-row">
          <button class="btn small primary" type="button" data-action="confirm-import-save">Replace</button>
          <button class="btn small" type="button" data-action="cancel-import-save">Cancel</button>
        </div>
      </div>` : '';
    return head('Backup & Import', `Slot ${info.slot + 1} · saves live in this browser`) + `
      <div class="panel-body">
        ${storageErr ? `<div class="storage-warn" role="alert">${esc(storageErr.message)}</div>` : ''}
        <p class="hint-line">Your farm saves live only in this browser on this device. Export a backup before clearing site data or switching devices.</p>
        <h3>Export current farm</h3>
        <div class="backup-btn-row">
          <button class="btn primary" type="button" data-action="export-save-file">Download save file</button>
          <button class="btn" type="button" data-action="export-save-copy">Copy save text</button>
        </div>
        <h3>Import into Slot ${info.slot + 1}</h3>
        <div class="backup-btn-row">
          <label class="btn file-btn">Choose save file (.json)<input id="import-save-file" type="file" accept=".json,application/json" class="sr-only" /></label>
        </div>
        <label class="field"><span>Or paste exported save text</span>
          <textarea id="import-save-text" class="textarea-input" rows="4" placeholder="Paste Pixel Farmer save JSON here..."></textarea>
        </label>
        <div class="backup-btn-row">
          <button class="btn" type="button" data-action="validate-import-text">Validate &amp; import</button>
        </div>
        ${confirmBlock}
        <p class="${statusCls}" role="status">${esc(backupStatus.text || '')}</p>
      </div>` + foot(`<button class="btn" type="button" data-action="open-panel" data-panel="pause">Back to menu</button>
        <button class="btn primary" type="button" data-action="close-panel">Resume</button>`);
  }

  function settingsHTML() {
    return head('Settings', 'Applies immediately, stored in this browser') + `
      <div class="panel-body">
        <label class="setting"><span>Volume</span>
          <input type="range" min="0" max="100" value="${Math.round(settings.volume * 100)}" data-input="volume" /></label>
        <label class="setting"><span>Ambient music</span>
          <input type="checkbox" data-input="ambient" ${settings.ambient ? 'checked' : ''} /></label>
        <label class="setting"><span>Reduced motion</span>
          <input type="checkbox" data-input="reducedMotion" ${settings.reducedMotion ? 'checked' : ''} /></label>
        <div class="setting"><span>Text size</span>${textSizeControlsHTML(settings)}</div>
        <div class="setting"><span>Zoom</span>${zoomControlsHTML(settings)}</div>
        <div class="setting"><span>Touch controls</span>${touchModeControlsHTML(settings)}</div>
        <label class="setting"><span>Left-handed touch layout</span>
          <input type="checkbox" data-input="leftHanded" ${settings.leftHanded ? 'checked' : ''} /></label>
        <div class="setting"><span>Minimap</span>${minimapControlsHTML(settings)}</div>
        <div class="setting"><span>Render quality</span>${qualityControlsHTML(settings)}</div>
        <div class="setting"><span>Sleep cutscenes</span>${cutsceneControlsHTML(settings)}</div>
        <p class="hint-line">Low quality trims weather/ambient particles and lowers canvas scaling to save battery on older phones. Floating joystick appears wherever your thumb drags on the movement side of the screen (quick taps still interact with tiles). Sleep cutscenes: Full plays every shot, Short trims the timings, Off skips straight to morning.</p>
      </div>` + foot(`<button class="btn" type="button" data-action="open-panel" data-panel="pause">Back to menu</button>
        <button class="btn primary" type="button" data-action="close-panel">Done</button>`);
  }

  function aboutHTML() {
    return head('About / Privacy', `Pixel Farmer v${APP_VERSION}`) + `
      <div class="panel-body">
        <p class="hint-line"><b>Your save never leaves this device.</b> Farms live in this browser's local storage only — there is no game server. Use <b>Menu &rarr; Backup / Import</b> to export a copy before clearing site data or switching devices.</p>
        <h3>What is collected</h3>
        <ul class="plain">
          <li><b>Nothing leaves your device.</b> No analytics, no crash reports, no third-party scripts, no external requests.</li>
          <li><b>Optional local accounts</b> store a salted password hash in this browser only, to keep save sets separate on one device. This is not online authentication.</li>
          <li><b>Local error log:</b> the last 20 error messages are kept in this browser so <i>Copy debug info</i> and <i>Report a bug</i> can include them. They hold error text only — never your save data.</li>
          <li><b>Debug info</b> contains the app version, browser, screen size and recent errors. It is copied only when you click the button, and posted to GitHub only if you choose to submit that issue yourself.</li>
        </ul>
        <h3>Offline &amp; credits</h3>
        <p class="hint-line">The game works fully offline once installed (PWA). The Pixelify Sans font is self-hosted under the SIL Open Font License; code and original art are MIT licensed. Source code and issue tracker: <b>github.com/Justinabit/pixel_farmer</b>.</p>
        <div class="backup-btn-row">
          <button class="btn" type="button" data-action="open-panel" data-panel="whatsnew">See what's new</button>
          <button class="btn" type="button" data-action="report-bug">Report a bug / feedback</button>
        </div>
      </div>` + foot(`<button class="btn" type="button" data-action="open-panel" data-panel="pause">Back to menu</button>
        <button class="btn primary" type="button" data-action="close-panel">Done</button>`);
  }

  function whatsnewHTML(entries) {
    const list = Array.isArray(entries) && entries.length
      ? entries
      : (getGame()?.data?.whatsnew || []);
    const body = list.length
      ? [...list].reverse().map((e) => `
        <h3>Version ${esc(String(e.version))} &mdash; ${esc(e.title || '')}</h3>
        <ul class="plain">${(e.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>`).join('')
      : '<p class="empty">You are up to date &mdash; nothing new to show.</p>';
    return head("What's new", `You are playing v${APP_VERSION}`) +
      `<div class="panel-body">${body}</div>` +
      foot(`<button class="btn" type="button" data-action="open-panel" data-panel="pause">Back to menu</button>
        <button class="btn primary" type="button" data-action="close-panel">Back to the farm</button>`);
  }

  function levelupHTML(info) {
    const level = info.levels[info.levels.length - 1];
    const unlocks = info.unlocks.length
      ? info.unlocks.map((u) => `<li><span class="pill">LV ${u.level}</span> <b>${esc(u.type)}</b> ${esc(u.name)}</li>`).join('')
      : '<li>No new unlocks at this level. Keep farming!</li>';
    const energyLine = info.energyIncrease
      ? `<div class="rebirth-figure energy-levelup"><span>Maximum energy</span><b>+${info.energyIncrease} · now ${info.maxEnergy}</b></div>`
      : '';
    return `<div class="panel-head"><div><h2 id="active-panel-title">LEVEL ${level}</h2><p class="panel-sub">${info.levels.length > 1 ? `Gained ${info.levels.length} levels` : 'A new level!'}</p></div></div>
      <div class="panel-body">${energyLine}<p class="hint-line">Newly unlocked:</p><ul class="unlock-list">${unlocks}</ul></div>` +
      foot('<button class="btn primary" data-action="close-panel">Back to the farm</button>');
  }

  function rebirthHTML(g) {
    const i = g.rebirthInfo();
    const s = g.s;
    if (!i.eligible) {
      return head('Rebirth', 'Prestige your farm') + `
        <div class="panel-body">
          <p class="hint-line">Rebirth becomes available at <b>Level ${i.levelCap}</b>. You are currently Level ${s.level}.</p>
          <div class="bar big"><span style="width:${clamp(s.level / i.levelCap * 100, 0, 100)}%"></span></div>
          <div class="split-cols">
            <div><h3>Resets</h3><ul class="plain">${i.resets.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
            <div><h3>Kept</h3><ul class="plain">${i.keeps.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
          </div>
          <p class="hint-line">Next multiplier: x${i.nextMultiplier.toFixed(2)} (now x${i.currentMultiplier.toFixed(2)}).</p>
        </div>` + foot('<span class="muted">Keep earning XP from planting, watering, harvesting, selling and requests.</span><button class="btn" data-action="close-panel">Close</button>');
    }
    if (rebirthStep === 0) {
      const newCrops = i.newCrops.length
        ? i.newCrops.map((c) => `<div class="row">${swatchForCrop(c)}<div class="row-main"><b>${esc(c.name)}</b><small>${esc(c.seasons.join(' / '))} · needs LV ${c.requiredLevel} · base ${c.baseSellPrice}g</small></div></div>`).join('')
        : '<p class="empty">No new seed tier yet, but you still gain the permanent cash bonus.</p>';
      return head('Rebirth', `${esc(i.currentTier.name)} → ${esc(i.nextTier.name)}`) + `
        <div class="panel-body">
          <div class="rebirth-figure"><span>Sales multiplier</span>
            <b>x${i.currentMultiplier.toFixed(2)} → x${i.nextMultiplier.toFixed(2)}</b></div>
          <div class="split-cols">
            <div><h3>Resets</h3><ul class="plain">${i.resets.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
            <div><h3>Kept</h3><ul class="plain">${i.keeps.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
          </div>
          <h3>Newly unlockable crops (Tier ${i.nextCount}: ${esc(i.nextTier.name)})</h3>${newCrops}
          <p class="hint-line">${esc(i.nextTier.note)}</p>
        </div>` + foot(`<span class="muted">Rebirth ${i.count} → ${i.nextCount}</span>
          <button class="btn" data-action="close-panel">Cancel</button>
          <button class="btn primary" data-action="rebirth-next">Review rebirth</button>`);
    }
    return head('Confirm Rebirth', 'This cannot be undone') + `
      <div class="panel-body">
        <p class="warning">Your level, cash, inventory, land and crops in the ground will be reset to a fresh farm.</p>
        <p class="hint-line">You keep: rebirth count (${i.nextCount}), all ${s.journal.discovered.length} Crop Journal discoveries, and a permanent <b>x${i.nextMultiplier.toFixed(2)}</b> cash multiplier on every sale. Tier ${i.nextCount} crops become available in the seed shop.</p>
      </div>` + foot(`
        <button class="btn" data-action="rebirth-cancel">Go back</button>
        <button class="btn danger" data-action="rebirth-confirm">Yes, start a new life</button>`);
  }

  function sleepHTML(g, fromBed = false) {
    const s = g.s;
    const watered = s.tiles.filter((t) => t.crop && t.watered).length;
    const planted = s.tiles.filter((t) => t.crop).length;
    return head('Farmhouse', `Day ${s.time.day}, ${g.seasonName()} · ${formatClock(s.time.minutes)}`) + `
      <div class="panel-body">
        <p class="hint-line">Sleeping saves the game, advances one day, restores energy and grows every watered crop by one day.</p>
        <div class="pill-row"><span class="pill">${planted} crops planted</span><span class="pill">${watered} watered today</span>
          <span class="pill">${Math.round(s.stamina)} energy</span></div>
      </div>` + foot(`<button class="btn" data-action="close-panel">Not yet</button>
        <button class="btn primary" data-action="sleep" data-from-bed="${fromBed ? '1' : '0'}">Sleep until morning</button>`);
  }

  // Phase 22: offered once after the 5th sleep so the long cutscenes stay optional.
  function cutsceneOfferHTML(p) {
    const current = isValidCutsceneMode(settings.cutsceneMode) ? settings.cutsceneMode : 'full';
    return head('Short cutscenes?', 'You can change this anytime in Settings') + `
      <div class="panel-body">
        <p class="hint-line">Bedtime plays a short cutscene every night. Keep it short or turn it off — the sleep itself works exactly the same.</p>
        <div class="setting"><span>Sleep cutscenes</span>${cutsceneControlsHTML(settings)}</div>
        <p class="hint-line">Current: ${current === 'off' ? 'Off — a quick fade' : current === 'short' ? 'Short — trimmed timings' : 'Full — every shot'}.</p>
      </div>` + foot(`<button class="btn primary" data-action="cutscene-offer-accept" data-payload="${esc(JSON.stringify(p.entry || {}))}">Continue</button>`);
  }

  function logoutHTML() {
    const guest = !!isGuest?.();
    return head(guest ? 'Exit to title' : 'Logout', 'Save first?') + `
      <div class="panel-body"><p class="hint-line">${guest
        ? 'Your guest farm is saved locally in this browser. Tap Play as guest anytime to continue, or export a backup before clearing site data.'
        : 'Your farm is saved locally in this browser under your account. You can log back in and continue from the save menu.'}</p></div>` +
      foot(`<button class="btn" type="button" data-action="close-panel">Stay</button>
        <button class="btn" type="button" data-action="save">Save now</button>
        <button class="btn danger" type="button" data-action="confirm-logout">${guest ? 'Exit to title' : 'Logout'}</button>`);
  }

  function sprinklerPromptHTML(g, p) {
    const data = g.data;
    const s = g.s;
    const tileObj = g.tile(p.x, p.y)?.object;
    const tier = Sprinklers.normalizeTier(data, tileObj?.kind === 'sprinkler' ? tileObj.tier : p.tier);
    const cur = Sprinklers.getTierDef(data, tier);
    const nextId = Sprinklers.nextTierId(data, tier);
    const next = nextId ? Sprinklers.getTierDef(data, nextId) : null;
    const curIcon = tier === 'basic' ? 'sprinkler' : `sprinkler:${tier}`;
    let body = `<div class="panel-body">
      <div class="sprinkler-prompt-compare">
        <div class="sprinkler-prompt-box">
          ${itemSpriteHTML(data, curIcon)}
          ${sprinklerGridHTML(data, tier)}
          <b>${esc(cur.name)}</b>
          <small>Tier ${cur.tier} · ${esc(cur.patternLabel)}</small>
        </div>`;
    let upgradeBtn = '';
    if (next) {
      const nextIcon = `sprinkler:${nextId}`;
      const costStr = Sprinklers.formatCost(data, next.upgradeCost, next.upgradeMaterials);
      const locked = s.level < next.requiredLevel;
      const missing = Sprinklers.missingMaterials(s, data, next.upgradeMaterials);
      const canUp = !locked && s.cash >= next.upgradeCost && !missing.length;
      const status = locked
        ? `Unlocks at Level ${next.requiredLevel}`
        : s.cash < next.upgradeCost
          ? `Need ${formatMoney(next.upgradeCost)} (have ${formatMoney(s.cash)})`
          : missing.length
            ? `Missing ${missing.map((m) => `${m.need - m.have} ${m.name}`).join(', ')}`
            : 'Ready to upgrade in place!';
      body += `<div class="sprinkler-prompt-arrow" aria-hidden="true">-&gt;</div>
        <div class="sprinkler-prompt-box next">
          ${itemSpriteHTML(data, nextIcon)}
          ${sprinklerGridHTML(data, nextId)}
          <b>${esc(next.name)}</b>
          <small>Tier ${next.tier} · ${esc(next.patternLabel)}</small>
        </div>
      </div>
      <p class="hint-line"><b>Upgrade cost:</b> ${esc(costStr)} (LV ${next.requiredLevel}). ${esc(status)}</p>`;
      upgradeBtn = `<button class="btn primary" data-action="upgrade-sprinkler-placed" data-x="${p.x}" data-y="${p.y}" ${canUp ? '' : 'disabled'}>Upgrade to ${esc(next.shortName)}</button>`;
    } else {
      body += `</div><p class="hint-line">This sprinkler is already at the highest tier.</p>`;
    }
    body += `</div>`;
    return head(cur.name, `Tier ${cur.tier} · placed sprinkler`) + body + foot(`
      <button class="btn" data-action="close-panel">Cancel</button>
      <button class="btn" data-action="pickup-sprinkler" data-x="${p.x}" data-y="${p.y}">Pick up</button>
      ${upgradeBtn}`);
  }

  function confirmHTML(p) {
    return head(p.title || 'Please confirm', 'This action needs a yes or no') + `
      <div class="panel-body"><p class="warning" id="confirm-message">${esc(p.message || 'Are you sure?')}</p></div>` +
      foot(`<button class="btn" data-action="confirm-no">${esc(p.no || 'Keep it')}</button>
        <button class="btn danger" data-action="confirm-yes">${esc(p.yes || 'Yes, continue')}</button>`);
  }

  const FOCUSABLE_SEL = 'button:not([disabled]):not(.hidden), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function getFocusable(root) {
    return [...root.querySelectorAll(FOCUSABLE_SEL)].filter((el) => {
      if (el.closest('.hidden')) return false;
      const r = el.getBoundingClientRect?.();
      return !r || r.width > 0 || r.height > 0 || el.classList.contains('sr-only');
    });
  }
  function restorePanelFocus() {
    const opener = panelOpener;
    panelOpener = null;
    const target = opener?.isConnected && opener.matches?.('button,a,input,select,textarea,[tabindex]')
      ? opener
      : $('hud')?.querySelector('[data-panel="pause"]');
    target?.focus?.({ preventScroll: true });
  }

  // ---- panel stack --------------------------------------------------------
  function renderPanels() {
    const oldBody=panelLayer.querySelector('.inventory-body'),oldScroll=oldBody?.scrollTop||0;
    const active=document.activeElement,wasInventory=!!oldBody?.contains(active);
    const focusedAction=active?.dataset?.action;
    const wasInPanel = panelLayer.contains(active);
    // Synchronize through every close/replace/push route, including Escape and
    // backdrop clicks. A covered dialogue remains active until removed.
    getGame()?.setDialogueNpc(stack.find(p => p.name === 'dialogue')?.npc?.id ?? null);
    if (!stack.length) {
      const hadPanel = !!lastPanelName;
      lastPanelName = '';
      panelLayer.innerHTML = '';
      panelLayer.classList.add('hidden');
      setInputEnabled?.(true);
      if (hadPanel) restorePanelFocus();
      return;
    }
    panelLayer.classList.remove('hidden');
    setInputEnabled?.(false);
    const top = stack[stack.length - 1];
    const switchedPanel = top.name !== lastPanelName;
    lastPanelName = top.name;
    const wide = ['rebirth', 'journal', 'market', 'inventory'].includes(top.name);
    panelLayer.innerHTML = `<div class="panel-backdrop" data-action="close-panel"></div>
      <div class="panel ${wide ? 'wide' : ''} ${top.name === 'levelup' ? 'celebrate' : ''}${top.name === 'confirm' ? ' confirm' : ''}" role="dialog" aria-modal="true" aria-labelledby="active-panel-title"${top.name === 'confirm' ? ' aria-describedby="confirm-message"' : ''}>
        ${panelHTML(top)}</div>`;
    if(top.name==='inventory'&&!oldBody) {
      panelLayer.querySelector('.inventory-slot')?.focus({preventScroll:true});
      return;
    }
    if(top.name==='inventory'&&oldBody){
      const body=panelLayer.querySelector('.inventory-body');body.scrollTop=oldScroll;
      if(wasInventory){
        const action=[...body.querySelectorAll('.inventory-actions button')].find(b=>b.dataset.action===focusedAction&&!b.disabled);
        const slot=[...body.querySelectorAll('.inventory-slot')].find(b=>b.dataset.inventoryKey===inventorySelection);
        (action||slot)?.focus({preventScroll:true});
        return;
      }
    }
    if (switchedPanel || wasInPanel) {
      const dlg = panelLayer.querySelector('.panel');
      const items = dlg ? getFocusable(dlg) : [];
      const preferred = items.find((el) => !el.classList.contains('btn-icon')) || items[0];
      preferred?.focus?.({ preventScroll: true });
    }
  }

  function openPanel(name, extra = {}) {
    audio?.play('click');
    hotbarPickItem = null;
    inventorySwapSource = null;
    if (hotbarEditMode) { hotbarEditMode = false; hotbarEditSource = null; renderHotbar(); }
    if (!stack.length) panelOpener = document.activeElement;
    if (name === 'market') tab = 'sell';
    if (name === 'journal') journalTab = 'crops';
    if (name === 'rebirth') rebirthStep = 0;
    if (name === 'dialogue') dialogueLine = 0;
    if (name === 'backup') { backupStatus = { text: '', error: false }; pendingImport = null; }
    if (name === 'pause') onSave?.(true);
    stack = [{ ...extra, name }]; // a payload never renames its panel
    if (name === 'sleep' && extra.fromBed === undefined) {
      stack[0].fromBed = isAtBedStation(getGame());
    }
    renderPanels();
  }
  function closePanel() {
    if (!stack.length) return;
    if (stack.at(-1)?.name === 'inventory') { hotbarPickItem = null; inventorySwapSource = null; }
    stack.pop();
    renderPanels();
  }
  function togglePanel(name) {
    if (stack.length && stack[stack.length - 1].name === name) closePanel();
    else openPanel(name);
  }
  function pushPanel(name, extra = {}) {
    stack.push({ ...extra, name });
    renderPanels();
  }
  const isPanelOpen = () => stack.length > 0;

  function handleEscape() {
    if (stack.length) closePanel();
    else if (hotbarEditMode) {
      hotbarEditMode = false;
      hotbarEditSource = null;
      renderHotbar();
    } else openPanel('pause');
  }

  function showLevelUp(info) { pushPanel('levelup', { info }); }
  function showWhatsNew(entries) { pushPanel('whatsnew', { entries }); }
  function showDialogue(npc) { openPanel('dialogue', { npc }); }
  function showConfirm(payload) { confirmState = payload || null; openPanel('confirm', payload); }
  function showSprinklerPrompt(payload) { openPanel('sprinklerPrompt', payload); }
  function showDay(info) { showBanner(`DAY ${info.day}  ·  ${info.season.toUpperCase()}${info.weather ? `  ·  ${info.weather.toUpperCase()}` : ''}`); }

  // ---- fishing overlay (Phase 15) -----------------------------------------
  // Not a panel: the game keeps running while the CATCH ZONE is on screen.
  let fishingOverlay = null;
  let fishingSync = { phase: 'idle', marker: -1, wait: -1, win: -1 };

  function ensureFishingOverlay() {
    if (fishingOverlay && fishingOverlay.isConnected) return fishingOverlay;
    fishingOverlay = document.createElement('div');
    fishingOverlay.id = 'fishing-overlay';
    fishingOverlay.hidden = true;
    fishingOverlay.setAttribute('aria-live', 'polite');
    fishingOverlay.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (!el) return;
      e.stopPropagation();
      handleAction(el.dataset.action, el.dataset, el);
    });
    document.body.appendChild(fishingOverlay);
    return fishingOverlay;
  }

  function fishingOverlayHtml(st) {
    if (st.phase === 'wait') {
      return `<div class="fish-wait" role="status">
        <span class="fish-chip">Waiting for a bite…</span>
        <div class="fish-wait-bar" aria-hidden="true"><i class="fish-wait-fill" style="width:${Math.round(st.waitProgress * 100)}%"></i></div>
        <button class="btn small" type="button" data-action="fishing-cancel">Reel in</button>
      </div>`;
    }
    if (st.phase === 'bite') {
      return `<div class="fish-bite" role="alert">
        <span class="fish-chip bite">Bite!</span>
        <div class="fish-wait-bar bite-bar" aria-hidden="true"><i class="fish-bite-fill" style="width:${Math.round((1 - st.windowProgress) * 100)}%"></i></div>
        <button class="btn primary fish-hook" type="button" data-action="fishing-hook">HOOK!</button>
      </div>`;
    }
    if (st.phase === 'game') {
      const zonePct = Math.round(st.zone * 100);
      return `<div class="fish-game" role="group" aria-label="Catch mini-game">
        <p class="fish-label">Tap <b>CATCH</b> (or Space) when the marker is inside the <b>CATCH ZONE</b></p>
        <div class="fish-bar" data-action="fishing-catch" role="button" tabindex="0"
          aria-label="Catch bar: tap when the marker is inside the zone">
          <span class="fish-zone" style="width:${zonePct}%"></span>
          <span class="fish-marker" style="left:${Math.round((st.marker?.pos ?? 0.5) * 100)}%"></span>
        </div>
        <button class="btn primary fish-catch" type="button" data-action="fishing-catch">CATCH!</button>
      </div>`;
    }
    return '';
  }

  /** Called every frame from the main loop; cheap when nothing changed. */
  function syncFishing(game) {
    if (!game?.fishingStatus) return;
    const st = game.fishingStatus();
    const visible = st.phase === 'wait' || st.phase === 'bite' || st.phase === 'game';
    if (!visible) {
      if (fishingOverlay && !fishingOverlay.hidden) {
        fishingOverlay.hidden = true;
        fishingOverlay.innerHTML = '';
      }
      fishingSync = { phase: 'idle', marker: -1, wait: -1, win: -1 };
      return;
    }
    const el = ensureFishingOverlay();
    if (fishingSync.phase !== st.phase) {
      fishingSync.phase = st.phase;
      fishingSync.marker = -1;
      fishingSync.wait = -1;
      fishingSync.win = -1;
      el.innerHTML = fishingOverlayHtml(st);
      el.hidden = false;
      return;
    }
    // Phase unchanged: only touch the moving parts.
    if (st.phase === 'game' && st.marker) {
      const pos = Math.round(st.marker.pos * 100);
      if (pos !== fishingSync.marker) {
        fishingSync.marker = pos;
        el.querySelector('.fish-marker')?.style.setProperty('left', `${pos}%`);
      }
    } else if (st.phase === 'wait') {
      const w = Math.round(st.waitProgress * 100);
      if (w !== fishingSync.wait) {
        fishingSync.wait = w;
        el.querySelector('.fish-wait-fill')?.style.setProperty('width', `${w}%`);
      }
    } else if (st.phase === 'bite') {
      const w = Math.round((1 - st.windowProgress) * 100);
      if (w !== fishingSync.win) {
        fishingSync.win = w;
        el.querySelector('.fish-bite-fill')?.style.setProperty('width', `${w}%`);
      }
    }
  }

  // ---- actions ------------------------------------------------------------
  function handleAction(action, d, el) {
    const g = getGame();
    if (!g) return;
    switch (action) {
      case 'close-panel': closePanel(); return;
      case 'open-panel': openPanel(d.panel); return;
      case 'tab': tab = d.tab; audio?.play('click'); renderPanels(); return;
      case 'journal-tab': journalTab = d.tab; audio?.play('click'); renderPanels(); return;
      case 'buy-rod': g.buyRod(d.id); break;
      case 'buy-bait': g.buyBait(d.id, Number(d.qty) || 1); break;
      case 'hire-helper': g.hireHelper(); break;
      case 'fire-helper': g.fireHelper(); break;
      case 'select-bait': g.selectBait(d.id); return;
      case 'sell-fish': g.sellFish(d.id, d.qty === 'all' ? Infinity : Number(d.qty)); return;
      case 'fishing-hook': g.hookFish(); refresh(); return;
      case 'fishing-catch': g.resolveMiniGame(); refresh(); return;
      case 'fishing-cancel': g.cancelFishing(); refresh(); return;
      case 'inspect-item': inspectItem(d.inventoryKey); return;
      case 'inventory-equip': {
        const id = d.hotbarId;
        if (id) {
          const activeId = g.s.activeTool === null ? null : g.s.hotbar?.[g.s.activeTool] ?? null;
          if (activeId === id) g.unequip();
          else g.equipHotbarItem(id);
        } else {
          g.setTool(Number(d.index));
        }
        break;
      }
      case 'toggle-hotbar-pick':
        hotbarPickItem = hotbarPickItem === d.hotbarId ? null : d.hotbarId;
        inventorySwapSource = null;
        audio?.play('click');
        renderPanels();
        if (hotbarPickItem) panelLayer.querySelector('.picker-slot')?.focus({ preventScroll: true });
        return;
      case 'cancel-hotbar-pick':
        hotbarPickItem = null;
        audio?.play('click');
        renderPanels();
        return;
      case 'assign-hotbar-slot':
        g.setHotbarSlot(Number(d.slotIndex), d.hotbarId || hotbarPickItem);
        hotbarPickItem = null;
        inventorySwapSource = null;
        break;
      case 'assign-next-free':
        g.assignToNextFreeHotbarSlot(d.hotbarId);
        hotbarPickItem = null;
        break;
      case 'clear-hotbar-slot':
        g.clearHotbarSlot(Number(d.slotIndex));
        if (inventorySwapSource === Number(d.slotIndex)) inventorySwapSource = null;
        break;
      case 'inventory-hotbar-click': {
        const idx = Number(d.slotIndex);
        if (inventorySwapSource === null) {
          inventorySwapSource = idx;
          audio?.play('click');
          renderPanels();
          return;
        }
        if (inventorySwapSource === idx) {
          inventorySwapSource = null;
          audio?.play('click');
          renderPanels();
          return;
        }
        g.swapHotbarSlots(inventorySwapSource, idx);
        inventorySwapSource = null;
        break;
      }
      case 'reset-hotbar':
        g.resetHotbar();
        hotbarPickItem = null;
        inventorySwapSource = null;
        hotbarEditSource = null;
        break;
      case 'hotbar-prev': pageHotbar(-1); return;
      case 'hotbar-next': pageHotbar(1); return;
      case 'toggle-hotbar-edit':
        hotbarEditMode = !hotbarEditMode;
        hotbarEditSource = null;
        audio?.play('click');
        renderHotbar();
        return;
      case 'hotbar-edit-clear':
        if (hotbarEditSource !== null) {
          g.clearHotbarSlot(hotbarEditSource);
          hotbarEditSource = null;
        }
        renderHotbar();
        return;
      case 'hotbar-slot': {
        const idx = Number(d.index);
        if (hotbarEditMode) {
          if (hotbarEditSource === null) {
            hotbarEditSource = idx;
            audio?.play('click');
            renderHotbar();
          } else if (hotbarEditSource === idx) {
            hotbarEditSource = null;
            audio?.play('click');
            renderHotbar();
          } else {
            g.swapHotbarSlots(hotbarEditSource, idx);
            hotbarEditSource = null;
            refresh();
          }
          return;
        }
        g.setTool(idx);
        refresh();
        return;
      }
      case 'set-tool': g.setTool(Number(d.index)); refresh(); return;
      case 'unequip': g.unequip(); refresh(); return;
      case 'select-seed': g.setSelectedSeed(d.id); break;
      case 'select-fert': g.setSelectedFertilizer(d.tier); break;
      case 'sell': g.sellCrop(d.id, Number(d.qty)); break;
      case 'sell-all': g.sellAll(); break;
      case 'sell-resource': g.sellResource(d.id, Number(d.qty)); break;
      case 'buy-seed': g.buySeed(d.id, Number(d.qty)); break;
      case 'buy-fert': g.buyFertilizer(d.tier, Number(d.qty)); break;
      case 'buy-energy-drink': g.buyEnergyDrink(Number(d.qty)); break;
      case 'buy-sprinkler': g.buySprinkler(d.tier || 'basic'); break;
      case 'upgrade-sprinkler-inv': g.upgradeInventorySprinkler(d.tier || 'basic'); break;
      case 'pickup-sprinkler': g.pickupSprinkler(Number(d.x), Number(d.y)); closePanel(); return;
      case 'upgrade-sprinkler-placed':
        if (g.upgradePlacedSprinkler(Number(d.x), Number(d.y))) closePanel();
        return;
      case 'drink-energy': g.drinkEnergy(); break;
      case 'buy-upgrade': g.buyUpgrade(d.tool); break;
      case 'buy-compost-upgrade': g.buyCompostUpgrade(); break;
      case 'buy-shovel': g.buyShovel(); break;
      case 'buy-expansion': g.buyExpansion(d.id); break;
      case 'claim-festival': g.claimFestival(); break;
      case 'buy-animal': g.buyAnimal(d.id); break;
      case 'feed-animal': g.feedAnimals(d.id); break;
      case 'sell-good': g.sellGood(d.id, Number(d.qty)); break;
      case 'locked-seed': {
        const c = g.data.cropsById[d.id];
        toast(`${c.name} unlocks at ${Economy.unlockRequirement(g.data, c)}.`, 'warn');
        audio?.play('error');
        break;
      }
      case 'compost': g.compostCrop(d.id, Number(d.qty)); break;
      case 'collect-compost': g.collectCompost(); break;
      case 'deliver-request': g.completeRequest(d.id); break;
      case 'sleep': {
        const fromBed = d.fromBed === '1';
        closePanel();
        if (onSleepRequest) onSleepRequest({ fromBed, auto: false });
        else g.sleep();
        return;
      }
      case 'save': onSave?.(false); if (stack.length) renderPanels(); return;
      case 'open-slots':
        stack = [];
        renderPanels();
        onOpenSlots?.();
        return;
      case 'dismiss-save-reminder':
        markLocalSaveReminderSeen();
        document.querySelectorAll('[data-save-reminder]').forEach((n) => n.classList.add('hidden'));
        if (stack.length && stack.at(-1)?.name === 'pause') renderPanels();
        return;
      case 'report-bug': {
        // Prefilled GitHub issue: opens a draft tab ONLY on this click.
        // The debug report contains version/browser/screen/errors — no save data.
        const info = buildDebugInfo();
        const body = [
          '### Describe the bug or feedback', '',
          '<!-- What happened? What did you expect? Steps to reproduce? Screenshots help. -->', '',
          '### Debug info (added by the game — no save data, no personal information)', '',
          '```', info, '```'
        ].join('\n');
        const url = `${FEEDBACK_ISSUE_URL}?title=${encodeURIComponent('[Bug] ')}&body=${encodeURIComponent(body)}`;
        try {
          window.open(url, '_blank', 'noopener');
          toast('Opened a prefilled GitHub issue draft. Nothing is sent until you press Submit there.');
        } catch {
          toast('Could not open the issue page. Use Copy debug info on the crash screen instead.', 'warn');
        }
        return;
      }
      case 'export-save-file': {
        const info = getSlotInfo?.() || { username: 'guest', slot: 0 };
        const json = serializeSave(g.toJSON());
        const ok = downloadTextFile(saveExportFilename(info.username, info.slot, g.s), json);
        backupStatus = ok
          ? { text: 'Downloaded save backup file.', error: false }
          : { text: 'Could not start file download. Try Copy save text.', error: true };
        renderPanels();
        return;
      }
      case 'export-save-copy': {
        const json = serializeSave(g.toJSON());
        copyTextToClipboard(json).then((ok) => {
          backupStatus = ok
            ? { text: 'Copied save text to clipboard.', error: false }
            : { text: 'Clipboard blocked — use Download save file instead.', error: true };
          if (stack.at(-1)?.name === 'backup') renderPanels();
        });
        return;
      }
      case 'validate-import-text': {
        const ta = panelLayer.querySelector('#import-save-text');
        const res = validateSaveText(ta?.value || '', g.data, sanitizeState);
        if (!res.ok) {
          pendingImport = null;
          backupStatus = { text: res.error, error: true };
        } else {
          pendingImport = res;
          backupStatus = { text: 'Save validated. Confirm below to replace this slot.', error: false };
        }
        renderPanels();
        return;
      }
      case 'confirm-import-save': {
        if (!pendingImport) return;
        const chosen = pendingImport.state;
        pendingImport = null;
        backupStatus = { text: '', error: false };
        stack = [];
        renderPanels();
        onImportSave?.(chosen);
        return;
      }
      case 'cancel-import-save':
        pendingImport = null;
        backupStatus = { text: 'Import cancelled.', error: false };
        renderPanels();
        return;
      case 'set-zoom': {
        const next = Number(d.zoom);
        if (!isValidZoom(next)) return;
        settings.zoom = next;
        onSettingsChange?.();
        renderPanels();
        refresh();
        return;
      }
      case 'set-text-size': {
        if (!isValidTextSize(d.size)) return;
        settings.textSize = d.size;
        onSettingsChange?.();
        renderPanels();
        refresh();
        return;
      }
      case 'set-touch-mode': {
        if (!isValidTouchMode(d.mode)) return;
        settings.touchMode = d.mode;
        onSettingsChange?.();
        renderPanels();
        return;
      }
      case 'set-minimap': {
        if (!isValidMinimapMode(d.mode)) return;
        settings.minimap = d.mode;
        onSettingsChange?.();
        renderPanels();
        syncLayoutUI();
        return;
      }
      case 'set-quality': {
        if (!isValidRenderQuality(d.quality)) return;
        settings.renderQuality = d.quality;
        onSettingsChange?.();
        renderPanels();
        return;
      }
      case 'set-cutscene': {
        if (!isValidCutsceneMode(d.mode)) return;
        settings.cutsceneMode = d.mode;
        onSettingsChange?.();
        renderPanels();
        return;
      }
      case 'cutscene-offer-accept': {
        let payload = {};
        try { payload = JSON.parse(d.payload || '{}'); } catch { payload = {}; }
        closePanel();
        onCutsceneOffer?.(payload);
        return;
      }
      case 'toggle-minimap': {
        const currentlyVisible = resolveMinimapVisible(settings.minimap);
        settings.minimap = currentlyVisible ? 'off' : 'on';
        audio?.play('click');
        onSettingsChange?.();
        syncLayoutUI();
        if (stack.length) renderPanels();
        return;
      }
      case 'toggle-fullscreen': {
        if (!isFullscreenSupported()) return;
        const target = document.documentElement;
        const op = isFullscreenActive()
          ? (document.exitFullscreen?.() || document.webkitExitFullscreen?.())
          : (target.requestFullscreen?.({ navigationUI: 'hide' }) || target.webkitRequestFullscreen?.());
        Promise.resolve(op).catch(() => {}).finally(() => {
          syncLayoutUI();
          if (stack.length) renderPanels();
        });
        return;
      }
      case 'dismiss-rotate-hint':
        rotateHint?.classList?.add('dismissed');
        return;
      case 'toggle-mute':
        settings.muted = !settings.muted;
        audio?.setMuted(settings.muted);
        onSettingsChange?.();
        refresh();
        return;
      case 'dialogue-next': dialogueLine += 1; renderPanels(); return;
      case 'rebirth-next': rebirthStep = 1; audio?.play('click'); renderPanels(); return;
      case 'rebirth-cancel': rebirthStep = 0; closePanel(); return;
      case 'rebirth-confirm': {
        const ok = g.doRebirth();
        rebirthStep = 0;
        stack = [];
        renderPanels();
        refresh();
        if (ok) toast('A new life begins. Your journal and bonuses remain.');
        return;
      }
      case 'confirm-logout':
        stack = [];
        renderPanels();
        onLogout?.();
        return;
      case 'confirm-no': confirmState = null; closePanel(); return;
      case 'confirm-yes': {
        const payload = confirmState;
        confirmState = null;
        closePanel();
        if (payload?.kind === 'remove-crop') g.removeCrop(payload.x, payload.y);
        if (payload?.kind === 'dig') g.confirmDig(payload);
        return;
      }
      default: break;
    }
    refresh();
    renderPanels();
  }

  function handleInput(el) {
    const key = el.dataset.input;
    if (key === 'volume') {
      audio?.setVolume(Number(el.value) / 100);
      onSettingsChange?.();
      return;
    }
    const checked = el.type === 'checkbox' ? el.checked : el.value === 'true';
    if (key === 'muted') { settings.muted = checked; audio?.setMuted(checked); }
    if (key === 'ambient') { settings.ambient = checked; audio?.setAmbient(checked); }
    if (key === 'reducedMotion') settings.reducedMotion = checked;
    if (key === 'leftHanded') settings.leftHanded = checked;
    onSettingsChange?.();
    // Re-render only for checkboxes so the volume slider keeps its drag focus.
    if (key !== 'volume') renderPanels();
    refresh();
  }

  panelLayer.addEventListener('pointerover',e=>{const slot=e.target.closest('.inventory-slot');if(slot&&!slot.contains(e.relatedTarget))inspectItem(slot.dataset.inventoryKey,true)});
  // Click/focus pins the selection. Hover is a preview only: crossing other
  // slots en route to the action area must not silently change a pinned sale.
  panelLayer.addEventListener('pointerout',e=>{
    const grid=e.target.closest('.inventory-grid');
    if(grid&&!grid.contains(e.relatedTarget))inspectItem(inventorySelection);
  });
  panelLayer.addEventListener('focusin',e=>{const slot=e.target.closest('.inventory-slot');if(slot)inspectItem(slot.dataset.inventoryKey)});
  panelLayer.addEventListener('keydown',e=>{
    if(e.key==='Tab'&&panelLayer.querySelector('.inventory-body')){
      const buttons=[...panelLayer.querySelectorAll('button:not(:disabled)')];
      if(e.shiftKey&&document.activeElement===buttons[0]){buttons.at(-1)?.focus();e.preventDefault();return;}
      if(!e.shiftKey&&document.activeElement===buttons.at(-1)){buttons[0]?.focus();e.preventDefault();return;}
    }
    const slot=e.target.closest('.inventory-slot');if(!slot)return;
    const keys=['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Home','End'];if(!keys.includes(e.key))return;
    const slots=[...panelLayer.querySelectorAll('.inventory-slot')],index=slots.indexOf(slot);
    const columns=Math.max(1,getComputedStyle(slot.parentElement).gridTemplateColumns.split(' ').length);
    const next=e.key==='Home'?0:e.key==='End'?slots.length-1:index+({ArrowRight:1,ArrowLeft:-1,ArrowDown:columns,ArrowUp:-columns}[e.key]);
    slots[Math.max(0,Math.min(slots.length-1,next))]?.focus();e.preventDefault();
  });
  // ACT and world taps open a panel while that finger is still down, and the
  // same tap's click then lands on whatever appeared under it: the backdrop
  // (closing the panel at once) or a button. So a panel ignores pointer clicks
  // whose press began outside it. Keyboard activation has detail 0.
  let pressBeganOutside = false;
  document.addEventListener('pointerdown', (e) => { pressBeganOutside = !panelLayer.contains(e.target); }, true);
  panelLayer.addEventListener('click', (e) => {
    if (pressBeganOutside && e.detail) { pressBeganOutside = false; e.preventDefault(); return; }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    handleAction(el.dataset.action, el.dataset, el);
  });
  // Range uses `input` (live drag); checkboxes use `change` so a control is
  // never re-rendered twice by the same click.
  panelLayer.addEventListener('input', (e) => {
    const el = e.target.closest('input[type="range"][data-input]');
    if (el) handleInput(el);
  });
  panelLayer.addEventListener('change', async (e) => {
    const fileInput = e.target.closest('#import-save-file');
    if (fileInput) {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      const g = getGame();
      if (!file || !g) return;
      try {
        const text = await file.text();
        const res = validateSaveText(text, g.data, sanitizeState);
        if (!res.ok) {
          pendingImport = null;
          backupStatus = { text: res.error, error: true };
        } else {
          pendingImport = res;
          backupStatus = { text: 'File validated. Confirm below to replace this slot.', error: false };
        }
      } catch {
        pendingImport = null;
        backupStatus = { text: 'Could not read the selected file.', error: true };
      }
      renderPanels();
      return;
    }
    const el = e.target.closest('input[type="checkbox"][data-input]');
    if (el) handleInput(el);
  });
  $('hud').addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el) handleAction(el.dataset.action, el.dataset, el);
  });
  hotbarBar.addEventListener('click', (e) => {
    if (suppressNextHotbarClick) { suppressNextHotbarClick = false; return; }
    const el = e.target.closest('[data-action]');
    if (el) handleAction(el.dataset.action, el.dataset, el);
  });
  // Keep keyboard Tab focus trapped inside any active modal dialog.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !stack.length || panelLayer.classList.contains('hidden')) return;
    const dlg = panelLayer.querySelector('.panel');
    if (!dlg) return;
    const items = getFocusable(dlg);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !dlg.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !dlg.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  });
  rotateHint?.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el) handleAction(el.dataset.action, el.dataset, el);
  });
  saveReminderFloat?.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="dismiss-save-reminder"]')) {
      markLocalSaveReminderSeen();
      document.querySelectorAll('[data-save-reminder]').forEach((n) => n.classList.add('hidden'));
      if (stack.length && stack.at(-1)?.name === 'pause') renderPanels();
    }
  });

  // Mobile/touch long-press on a hotbar slot enters Edit mode for that slot.
  // Moving the pointer cancels it so horizontal scrolling remains smooth.
  const cancelLongPress = () => {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
    longPressStart = null;
  };
  hotbar.addEventListener('pointerdown', (e) => {
    if (hotbarEditMode || e.button > 0) return;
    const slot = e.target.closest('.slot[data-index]');
    if (!slot) return;
    cancelLongPress();
    const idx = Number(slot.dataset.index);
    longPressStart = { x: e.clientX, y: e.clientY, idx };
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      longPressStart = null;
      hotbarEditMode = true;
      hotbarEditSource = idx;
      suppressNextHotbarClick = true;
      audio?.play('click');
      renderHotbar();
    }, 450);
  });
  hotbar.addEventListener('pointermove', (e) => {
    if (!longPressStart) return;
    if (Math.hypot(e.clientX - longPressStart.x, e.clientY - longPressStart.y) > 8) cancelLongPress();
  });
  hotbar.addEventListener('pointerup', cancelLongPress);
  hotbar.addEventListener('pointercancel', cancelLongPress);
  hotbar.addEventListener('scroll', () => { cancelLongPress(); updateHotbarArrows(); }, { passive: true });

  // Desktop drag-and-drop: drag inventory items onto hotbar slots, or drag
  // hotbar slots onto each other to move/swap.
  function clearDropTargets() {
    for (const el of document.querySelectorAll('.drop-target')) el.classList.remove('drop-target');
  }
  function wireHotbarDrag(root) {
    root.addEventListener('dragstart', (e) => {
      cancelLongPress();
      const inv = e.target.closest('.inventory-slot[data-hotbar-id]');
      const slot = e.target.closest('[data-drop-slot]');
      if (inv) {
        dragPayload = { kind: 'item', itemId: inv.dataset.hotbarId };
        e.dataTransfer?.setData('text/plain', inv.dataset.hotbarId);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
      } else if (slot && !slot.classList.contains('empty')) {
        const from = Number(slot.dataset.dropSlot);
        dragPayload = { kind: 'slot', from };
        e.dataTransfer?.setData('text/plain', String(from));
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      } else {
        dragPayload = null;
      }
    });
    root.addEventListener('dragover', (e) => {
      if (!dragPayload) return;
      const target = e.target.closest('[data-drop-slot]');
      if (!target) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = dragPayload.kind === 'slot' ? 'move' : 'copy';
      clearDropTargets();
      target.classList.add('drop-target');
    });
    root.addEventListener('dragleave', (e) => {
      const target = e.target.closest('[data-drop-slot]');
      if (target && !target.contains(e.relatedTarget)) target.classList.remove('drop-target');
    });
    root.addEventListener('drop', (e) => {
      const target = e.target.closest('[data-drop-slot]');
      clearDropTargets();
      if (!dragPayload || !target) { dragPayload = null; return; }
      e.preventDefault();
      const g = getGame();
      const to = Number(target.dataset.dropSlot);
      const payload = dragPayload;
      dragPayload = null;
      if (!g) return;
      if (payload.kind === 'item') g.setHotbarSlot(to, payload.itemId);
      else if (payload.kind === 'slot') g.swapHotbarSlots(payload.from, to);
      hotbarPickItem = null;
      inventorySwapSource = null;
      refresh();
      if (stack.length) renderPanels();
    });
    root.addEventListener('dragend', () => { dragPayload = null; clearDropTargets(); });
  }
  wireHotbarDrag(panelLayer);
  wireHotbarDrag(hotbar);

  function showSaveReminderIfNeeded(show = true) {
    if (!saveReminderFloat) return;
    saveReminderFloat.classList.toggle('hidden', !show || hasSeenLocalSaveReminder());
  }

  return {
    refresh, refreshClock, syncLayoutUI, toast, showBanner, openPanel, closePanel, togglePanel,
    pushPanel, handleEscape, isPanelOpen, showLevelUp, showDialogue, showConfirm, showSprinklerPrompt, showDay,
    showWhatsNew, renderPanels, showSaveReminderIfNeeded, syncFishing, refreshTheme: () => { if (stack.length) renderPanels(); },
    showCutsceneOffer: (payload) => openPanel('cutscene-offer', { entry: payload || {} }),
    isPanelLayerOpen: () => stack.length > 0
  };
}
