/**
 * PWA install helper.
 *
 * The browser fires `beforeinstallprompt` once the app is installable. We keep that event so
 * our own banner can offer installation on every visit until the user actually installs. After
 * 'appinstalled' (or when the app runs in standalone mode) a flag is stored and the banner
 * never appears again.
 */

const INSTALLED_KEY = 'pwa_installed_v1';

let deferredPrompt = null;
const listeners = new Set();

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // a broken listener must not break the banner
    }
  });
}

export function isStandalone() {
  try {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.navigator && window.navigator.standalone === true) return true;
  } catch {
    // ignore
  }
  return false;
}

export function isInstalled() {
  try {
    if (isStandalone()) return true;
    return localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markInstalled() {
  try {
    localStorage.setItem(INSTALLED_KEY, '1');
  } catch {
    // ignore
  }
  deferredPrompt = null;
  notify();
}

export function canPrompt() {
  return Boolean(deferredPrompt);
}

export function subscribeInstall(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * @returns {Promise<'accepted'|'dismissed'|'unavailable'>}
 */
export async function promptInstall() {
  if (!deferredPrompt) return 'unavailable';
  const event = deferredPrompt;
  deferredPrompt = null;
  try {
    event.prompt();
    const choice = await event.userChoice;
    notify();
    return choice && choice.outcome ? choice.outcome : 'dismissed';
  } catch {
    notify();
    return 'unavailable';
  } finally {
    notify();
  }
}

export function isIos() {
  try {
    const ua = window.navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    markInstalled();
  });
}
