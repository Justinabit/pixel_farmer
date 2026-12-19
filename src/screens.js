// Login / register screen, save-slot menu, Continue / New Farm / Delete flows.

import * as Auth from './auth.js';
import * as Save from './save.js';
import { sanitizeState } from './state.js';
import { esc } from './util.js';

export function createScreens({ onStartGame, onPlayGuest, onLeaveGame, setHomepageRunning, seasons, getData }) {
  const $ = (id) => document.getElementById(id);
  const authScreen = $('screen-auth');
  const menuScreen = $('screen-menu');
  const gameScreen = $('screen-game');
  const homeLayer = $('home-layer');
  const slotList = $('slot-list');
  const menuWelcome = $('menu-welcome');
  const menuError = $('menu-error');
  const loginForm = $('form-login');
  const registerForm = $('form-register');
  const btnContinue = $('btn-continue');
  const btnMenuLogout = $('btn-menu-logout');
  const btnMenuBackup = $('btn-menu-backup');
  const menuBackupBox = $('menu-backup-box');
  const menuBackupSlot = $('menu-backup-slot');
  const menuImportText = $('menu-import-text');
  const menuImportFile = $('menu-import-file');
  const menuBackupStatus = $('menu-backup-status');
  const authStorageWarn = $('auth-storage-warn');
  const menuStorageWarn = $('menu-storage-warn');
  const menuSaveReminder = $('menu-save-reminder');

  let mode = 'login';
  let username = null;
  let confirmDelete = -1;

  function showErrors(form, errors) {
    form.querySelectorAll('[data-error]').forEach((el) => {
      el.textContent = errors[el.dataset.error] || '';
      el.classList.toggle('visible', !!errors[el.dataset.error]);
    });
  }

  function setMode(next) {
    mode = next;
    document.querySelectorAll('[data-action="auth-tab"]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === mode);
    });
    loginForm.classList.toggle('hidden', mode !== 'login');
    registerForm.classList.toggle('hidden', mode !== 'register');
    showErrors(loginForm, {});
    showErrors(registerForm, {});
  }

  function showScreen(which) {
    authScreen.classList.toggle('hidden', which !== 'auth');
    menuScreen.classList.toggle('hidden', which !== 'menu');
    gameScreen.classList.toggle('hidden', which !== 'game');
    const showHome = which !== 'game';
    homeLayer.classList.toggle('hidden', !showHome);
    setHomepageRunning?.(showHome);
  }

  function showStorageWarning(msg = '') {
    const text = msg || Save.getLastStorageError()?.message || '';
    for (const el of [authStorageWarn, menuStorageWarn]) {
      if (!el) continue;
      el.textContent = text;
      el.classList.toggle('hidden', !text);
    }
  }

  function setBackupStatus(text = '', isError = true) {
    if (!menuBackupStatus) return;
    menuBackupStatus.textContent = text;
    menuBackupStatus.classList.toggle('visible', !!text);
    menuBackupStatus.classList.toggle('done', !!text && !isError);
  }

  function showAuth() {
    username = null;
    confirmDelete = -1;
    const last = Save.getLastUser();
    const prefill = Auth.isGuestUser(last) ? '' : last;
    $('login-user').value = prefill;
    $('register-user').value = prefill;
    setMode('login');
    showStorageWarning();
    showScreen('auth');
  }

  function showMenu() {
    username = Auth.getSession()?.username || null;
    if (!username) { showAuth(); return; }
    confirmDelete = -1;
    menuError.textContent = '';
    menuWelcome.textContent = Auth.isGuestUser(username)
      ? 'Playing as Guest (no account needed).'
      : `Welcome back, ${Auth.displayName(username)}.`;
    if (btnMenuLogout) btnMenuLogout.textContent = Auth.isGuestUser(username) ? 'Back to title' : 'Logout';
    if (menuBackupBox) menuBackupBox.classList.add('hidden');
    if (btnMenuBackup) btnMenuBackup.setAttribute('aria-expanded', 'false');
    if (menuSaveReminder) menuSaveReminder.classList.toggle('hidden', Save.hasSeenLocalSaveReminder());
    setBackupStatus('');
    showStorageWarning();
    renderSlots();
    showScreen('menu');
  }

  function showGame() { showScreen('game'); }

  /** Refuse a newer-version save with a clear message on the slot menu (Phase 14). */
  function showLoadError(message) {
    try { showMenu(); } catch { showAuth(); }
    if (menuError) menuError.textContent = String(message || 'This save could not be loaded.');
  }

  function seasonName(index) {
    return seasons?.[index]?.name || 'Spring';
  }

  function renderSlots() {
    const slots = Save.getSlots(username);
    slotList.innerHTML = slots.map((s) => {
      if (confirmDelete === s.slot) {
        return `<div class="slot-card danger-card">
          <div class="slot-card-head">SAVE SLOT ${s.slot + 1}</div>
          <p>Delete this save permanently?</p>
          <div class="slot-card-actions">
            <button class="btn small" data-action="cancel-delete">Cancel</button>
            <button class="btn small danger" data-action="confirm-delete" data-slot="${s.slot}">Yes, delete</button>
          </div></div>`;
      }
      const sum = s.summary;
      return `<div class="slot-card ${s.empty ? 'empty-slot' : ''}">
        <div class="slot-card-head">SAVE SLOT ${s.slot + 1}</div>
        ${s.empty
          ? '<p class="muted">Empty slot</p>'
          : `<p>Day ${sum.day}, ${esc(seasonName(sum.season))} &middot; LV ${sum.level} &middot; ${sum.cash}g</p>
             <p class="muted">Rebirth ${sum.rebirth} &middot; ${sum.updatedAt ? new Date(sum.updatedAt).toLocaleString() : 'no date'}</p>`}
        <div class="slot-card-actions">
          ${s.empty
            ? `<button class="btn small" data-action="start-slot" data-slot="${s.slot}">New Farm here</button>`
            : `<button class="btn small primary" data-action="continue-slot" data-slot="${s.slot}">Continue</button>
               <button class="btn small" data-action="delete-slot" data-slot="${s.slot}">Delete</button>`}
        </div></div>`;
    }).join('');
    const recent = Save.mostRecentSlot(username);
    btnContinue.disabled = recent < 0;
    btnContinue.textContent = recent < 0 ? 'No save yet' : `Continue (Slot ${recent + 1})`;
  }

  function startSlot(slot) {
    const raw = Save.readSlot(username, slot);
    if (raw) {
      menuError.textContent = `Slot ${slot + 1} already has a farm. Continue it or delete it first.`;
      return;
    }
    onStartGame?.(username, slot, null);
  }

  function continueSlot(slot) {
    const raw = Save.readSlot(username, slot);
    if (!raw) { menuError.textContent = 'That save no longer exists.'; renderSlots(); return; }
    onStartGame?.(username, slot, raw);
  }

  // ---- auth form events ---------------------------------------------------
  authScreen.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-action="auth-tab"]');
    if (tab) { setMode(tab.dataset.tab); return; }
    const guestBtn = e.target.closest('[data-action="play-guest"]');
    if (guestBtn) {
      const res = Auth.playAsGuest();
      if (res.ok) onPlayGuest?.(res.username);
    }
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await Auth.login($('login-user').value, $('login-pass').value);
    showErrors(loginForm, res.errors);
    if (res.ok) { $('login-pass').value = ''; showMenu(); }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await Auth.register($('register-user').value, $('register-pass').value, $('register-confirm').value);
    showErrors(registerForm, res.errors);
    if (res.ok) {
      $('register-pass').value = '';
      $('register-confirm').value = '';
      showMenu();
    }
  });

  function importIntoMenuSlot(rawText) {
    if (!username) return;
    const slot = Math.max(0, Math.min(Save.SLOT_COUNT - 1, Number(menuBackupSlot?.value || 0)));
    const data = getData?.();
    const res = Save.validateSaveText(rawText, data, sanitizeState);
    if (!res.ok) { setBackupStatus(res.error, true); return; }
    const payload = { ...res.state, username, slot, updatedAt: Date.now() };
    // One-slot "last good" rollback copy of the slot being replaced (Phase 14).
    Save.backupSlotBeforeOverwrite(username, slot);
    const saved = Save.writeSlotResult(username, slot, payload);
    if (!saved.ok) {
      showStorageWarning(saved.message);
      setBackupStatus(saved.message, true);
      return;
    }
    showStorageWarning();
    if (menuImportText) menuImportText.value = '';
    renderSlots();
    setBackupStatus(`Imported Day ${res.summary.day}, LV ${res.summary.level} (${res.summary.cash}g) into Slot ${slot + 1}.`, false);
  }

  menuImportFile?.addEventListener('change', async () => {
    const file = menuImportFile.files?.[0];
    menuImportFile.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      importIntoMenuSlot(text);
    } catch {
      setBackupStatus('Could not read the selected file.', true);
    }
  });

  // ---- menu events --------------------------------------------------------
  menuScreen.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    menuError.textContent = '';
    const slot = Number(el.dataset.slot);
    switch (el.dataset.action) {
      case 'continue': {
        const recent = Save.mostRecentSlot(username);
        if (recent < 0) { menuError.textContent = 'No save to continue yet.'; return; }
        continueSlot(recent);
        break;
      }
      case 'continue-slot': continueSlot(slot); break;
      case 'start-slot': startSlot(slot); break;
      case 'new-farm': {
        const slots = Save.getSlots(username);
        const free = slots.find((s) => s.empty);
        if (!free) { menuError.textContent = 'All three slots are full. Delete a save to start a new farm.'; return; }
        startSlot(free.slot);
        break;
      }
      case 'delete-slot': confirmDelete = slot; renderSlots(); break;
      case 'cancel-delete': confirmDelete = -1; renderSlots(); break;
      case 'confirm-delete':
        Save.deleteSlot(username, slot);
        confirmDelete = -1;
        renderSlots();
        menuError.textContent = `Slot ${slot + 1} deleted.`;
        break;
      case 'toggle-menu-backup': {
        const open = menuBackupBox?.classList.toggle('hidden') === false;
        btnMenuBackup?.setAttribute('aria-expanded', String(open));
        setBackupStatus('');
        break;
      }
      case 'menu-export-file': {
        const target = Number(menuBackupSlot?.value || 0);
        const raw = Save.readSlot(username, target);
        if (!raw) { setBackupStatus(`Slot ${target + 1} is empty.`, true); return; }
        const ok = Save.downloadTextFile(Save.saveExportFilename(username, target, raw), Save.serializeSave(raw));
        setBackupStatus(ok ? `Downloaded backup for Slot ${target + 1}.` : 'Could not start file download.', !ok);
        break;
      }
      case 'menu-export-copy': {
        const target = Number(menuBackupSlot?.value || 0);
        const raw = Save.readSlot(username, target);
        if (!raw) { setBackupStatus(`Slot ${target + 1} is empty.`, true); return; }
        const ok = await Save.copyTextToClipboard(Save.serializeSave(raw));
        setBackupStatus(ok ? `Copied Slot ${target + 1} save text to clipboard.` : 'Clipboard blocked — use Download file instead.', !ok);
        break;
      }
      case 'menu-import-text':
        importIntoMenuSlot(menuImportText?.value || '');
        break;
      case 'dismiss-save-reminder':
        Save.markLocalSaveReminderSeen();
        document.querySelectorAll('[data-save-reminder]').forEach((n) => n.classList.add('hidden'));
        break;
      case 'logout':
        Auth.logout();
        showAuth();
        break;
      default: break;
    }
  });

  return { showAuth, showMenu, showGame, renderSlots, showStorageWarning, showLoadError, get username() { return username; } };
}
