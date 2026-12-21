// PWA install prompt, iOS Add-to-Home-Screen tip, and service worker update
// lifecycle ("Update ready - reload"). Safe to import in headless Node tests.

const IOS_HINT_DISMISSED_KEY = 'pixelfarmer.v1.iosInstallDismissed';
const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export function isStandalone(
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  if (nav && nav.standalone === true) return true;
  if (win && typeof win.matchMedia === 'function') {
    try {
      if (win.matchMedia('(display-mode: standalone)').matches) return true;
    } catch { /* ignore */ }
  }
  return false;
}

export function isIosSafari(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav || !nav.userAgent) return false;
  const ua = String(nav.userAgent);
  const isIos = /iPhone|iPad|iPod/i.test(ua)
    || (nav.platform === 'MacIntel' && Number(nav.maxTouchPoints || 0) > 1);
  if (!isIos) return false;
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isSafari;
}

function readFlag(storage, key) {
  if (!storage) return false;
  try { return storage.getItem(key) === '1'; } catch { return false; }
}

function writeFlag(storage, key, value) {
  if (!storage) return;
  try {
    if (value) storage.setItem(key, '1');
    else storage.removeItem(key);
  } catch { /* ignore private/full storage */ }
}

export function createPwa({
  onBeforeReload,
  onToast,
  onChange,
  win = typeof window !== 'undefined' ? window : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
  doc = typeof document !== 'undefined' ? document : null,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
} = {}) {
  let deferredPrompt = null;
  let registration = null;
  let waitingWorker = null;
  let updateDismissed = false;
  let userRequestedReload = false;
  let reloading = false;
  let installed = isStandalone(win, nav);
  let iosHintDismissed = readFlag(storage, IOS_HINT_DISMISSED_KEY);
  let lastUpdateCheck = 0;
  let updateCheckTimer = null;

  const canInstall = () => !installed && !!deferredPrompt;
  const shouldShowIosHint = () => !installed && !deferredPrompt && !iosHintDismissed && isIosSafari(nav);
  const hasUpdate = () => !!waitingWorker && !updateDismissed;

  function notify() {
    syncDOM();
    onChange?.();
  }

  function syncDOM() {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const showInstall = canInstall();
    doc.querySelectorAll('[data-pwa-install]').forEach((el) => {
      el.classList.toggle('hidden', !showInstall);
    });
    const showIos = shouldShowIosHint();
    doc.querySelectorAll('[data-ios-install-hint]').forEach((el) => {
      el.classList.toggle('hidden', !showIos);
    });
    const banner = doc.getElementById?.('update-banner');
    if (banner) banner.classList.toggle('hidden', !hasUpdate());
  }

  function markWaiting(worker) {
    if (!worker) return;
    waitingWorker = worker;
    updateDismissed = false;
    notify();
  }

  async function promptInstall() {
    if (!deferredPrompt) return { supported: false, outcome: 'unavailable' };
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    notify();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      const outcome = choice?.outcome || 'dismissed';
      if (outcome === 'accepted') installed = true;
      notify();
      return { supported: true, outcome };
    } catch {
      notify();
      return { supported: true, outcome: 'error' };
    }
  }

  function dismissIosHint() {
    iosHintDismissed = true;
    writeFlag(storage, IOS_HINT_DISMISSED_KEY, true);
    notify();
  }

  function dismissUpdate() {
    updateDismissed = true;
    notify();
  }

  function reloadPage() {
    if (reloading) return;
    reloading = true;
    try { onBeforeReload?.(); } catch { /* ignore save hook errors */ }
    win?.location?.reload?.();
  }

  function applyUpdate() {
    try { onBeforeReload?.(); } catch { /* ignore save hook errors */ }
    userRequestedReload = true;
    if (waitingWorker && typeof waitingWorker.postMessage === 'function') {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      // Fallback if controllerchange does not fire promptly (e.g., already redundant).
      if (waitingWorker.state === 'activated' || waitingWorker.state === 'redundant') {
        reloadPage();
      }
      return true;
    }
    reloadPage();
    return false;
  }

  const onBeforeInstallPrompt = (event) => {
    event?.preventDefault?.();
    deferredPrompt = event;
    notify();
  };

  const onAppInstalled = () => {
    deferredPrompt = null;
    installed = true;
    notify();
    onToast?.('Pixel Farmer installed.');
  };

  const onControllerChange = () => {
    if (!userRequestedReload || reloading) return;
    reloadPage();
  };

  function stopPeriodicUpdateCheck() {
    if (updateCheckTimer === null) return;
    try { win?.clearInterval?.(updateCheckTimer); } catch { /* ignore */ }
    updateCheckTimer = null;
  }

  function startPeriodicUpdateCheck() {
    if (updateCheckTimer !== null || doc?.hidden || !registration?.update
      || typeof win?.setInterval !== 'function') return;
    updateCheckTimer = win.setInterval(() => {
      if (doc?.hidden || !registration?.update) return;
      lastUpdateCheck = Date.now();
      try { Promise.resolve(registration.update()).catch(() => {}); } catch { /* ignore */ }
    }, UPDATE_CHECK_INTERVAL_MS);
    // Avoid keeping headless Node tests alive if a test exits before destroy().
    updateCheckTimer?.unref?.();
  }

  const onVisibilityChange = () => {
    if (doc?.hidden) {
      stopPeriodicUpdateCheck();
      return;
    }
    if (registration && typeof registration.update === 'function') {
      const now = Date.now();
      if (now - lastUpdateCheck >= UPDATE_CHECK_INTERVAL_MS) {
        lastUpdateCheck = now;
        try { Promise.resolve(registration.update()).catch(() => {}); } catch { /* ignore */ }
      }
      startPeriodicUpdateCheck();
    }
  };

  const onDocumentClick = (event) => {
    const btn = event?.target?.closest?.('[data-action]');
    if (!btn) return;
    const action = btn.dataset?.action;
    if (action === 'install-app') {
      event.preventDefault?.();
      promptInstall();
    } else if (action === 'dismiss-ios-install') {
      event.preventDefault?.();
      dismissIosHint();
    } else if (action === 'reload-update') {
      event.preventDefault?.();
      applyUpdate();
    } else if (action === 'dismiss-update') {
      event.preventDefault?.();
      dismissUpdate();
    }
  };

  win?.addEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
  win?.addEventListener?.('appinstalled', onAppInstalled);
  doc?.addEventListener?.('visibilitychange', onVisibilityChange);
  doc?.addEventListener?.('click', onDocumentClick);

  async function registerServiceWorker(url = './sw.js') {
    const sw = nav?.serviceWorker;
    if (!sw || typeof sw.register !== 'function') return null;
    const proto = win?.location?.protocol || '';
    if (proto && proto !== 'https:' && proto !== 'http:') return null;

    sw.addEventListener?.('controllerchange', onControllerChange);
    try {
      registration = await sw.register(url, { scope: './', updateViaCache: 'none' });
      lastUpdateCheck = Date.now();
      startPeriodicUpdateCheck();
      if (registration?.waiting && sw.controller) {
        markWaiting(registration.waiting);
      }
      registration?.addEventListener?.('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener?.('statechange', () => {
          if (installing.state === 'installed' && sw.controller) {
            markWaiting(registration.waiting || installing);
          }
        });
      });
      return registration;
    } catch {
      return null;
    }
  }

  function destroy() {
    stopPeriodicUpdateCheck();
    win?.removeEventListener?.('beforeinstallprompt', onBeforeInstallPrompt);
    win?.removeEventListener?.('appinstalled', onAppInstalled);
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
    doc?.removeEventListener?.('click', onDocumentClick);
    nav?.serviceWorker?.removeEventListener?.('controllerchange', onControllerChange);
  }

  syncDOM();

  return {
    canInstall,
    isInstalled: () => installed,
    shouldShowIosHint,
    hasUpdate,
    promptInstall,
    dismissIosHint,
    applyUpdate,
    dismissUpdate,
    registerServiceWorker,
    syncDOM,
    destroy
  };
}
