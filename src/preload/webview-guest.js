/**
 * Runs inside each service <webview> partition.
 * Relays notifications, recipe badges, media state, and dark mode.
 */
const { contextBridge, ipcRenderer, webFrame } = require('electron');

const DEFAULT_DARK_CSS = `
html.orbit-dark-root { filter: invert(1) hue-rotate(180deg); }
html.orbit-dark-root img,
html.orbit-dark-root video,
html.orbit-dark-root picture,
html.orbit-dark-root canvas,
html.orbit-dark-root svg { filter: invert(1) hue-rotate(180deg); }
`;

try {
  contextBridge.exposeInMainWorld('orbitGuest', {
    notificationClick: () => {
      try {
        ipcRenderer.send('orbit:notification-click');
      } catch {
        /* ignore */
      }
    },
  });
} catch {
  // Preload may run twice (session + tag); ignore duplicate expose.
}

const HOOK = `
(function () {
  const Native = window.Notification;
  if (!Native || Native.__orbitHooked) return;
  const Wrapped = function Notification(title, options) {
    const n = new Native(title, options);
    try {
      n.addEventListener('click', () => {
        try {
          window.orbitGuest && window.orbitGuest.notificationClick();
        } catch (e) {}
      });
    } catch (e) {}
    return n;
  };
  Wrapped.prototype = Native.prototype;
  Object.defineProperty(Wrapped, 'permission', {
    enumerable: true,
    configurable: true,
    get: () => Native.permission,
  });
  Wrapped.requestPermission = function (...args) {
    return Native.requestPermission(...args);
  };
  if ('maxActions' in Native) {
    Object.defineProperty(Wrapped, 'maxActions', {
      enumerable: true,
      get: () => Native.maxActions,
    });
  }
  Wrapped.__orbitHooked = true;
  window.Notification = Wrapped;
})();
true;
`;

/** @type {{ presetId?: string, darkMode?: boolean, badgeCode?: string, darkModeCss?: string } | null} */
let guestConfig = null;
let lastBadgeKey = '';
let lastMedia = null;
let darkStyleEl = null;

function installHook() {
  try {
    webFrame.executeJavaScript(HOOK, true).catch(() => {});
  } catch {
    /* ignore */
  }
}

async function refreshConfig() {
  try {
    guestConfig = await ipcRenderer.invoke('orbit:guest-config');
  } catch {
    guestConfig = null;
  }
  applyDarkMode();
}

function applyDarkMode() {
  const enabled = Boolean(guestConfig?.darkMode);
  try {
    const doc = document;
    if (!doc?.documentElement) return;
    doc.documentElement.classList.toggle('orbit-dark-root', enabled);
    if (!enabled) {
      darkStyleEl?.remove();
      darkStyleEl = null;
      return;
    }
    if (!darkStyleEl) {
      darkStyleEl = doc.createElement('style');
      darkStyleEl.id = 'orbit-dark-style';
      (doc.head || doc.documentElement).appendChild(darkStyleEl);
    }
    const extra = typeof guestConfig?.darkModeCss === 'string' ? guestConfig.darkModeCss : '';
    darkStyleEl.textContent = DEFAULT_DARK_CSS + '\n' + extra;
  } catch {
    /* ignore */
  }
}

async function pollBadge() {
  const code = guestConfig?.badgeCode;
  if (!code) return;
  try {
    const result = await webFrame.executeJavaScript(
      `(function(){ try { return (${code}); } catch (e) { return null; } })()`,
      true
    );
    let direct = 0;
    let indirect = 0;
    if (typeof result === 'number') {
      direct = Math.max(0, Number(result) || 0);
    } else if (result && typeof result === 'object') {
      direct = Math.max(0, Number(result.direct) || 0);
      indirect = Math.max(0, Number(result.indirect) || 0);
    } else {
      return;
    }
    const key = `${direct}:${indirect}`;
    if (key === lastBadgeKey) return;
    lastBadgeKey = key;
    ipcRenderer.send('orbit:badge', { direct, indirect });
  } catch {
    /* ignore */
  }
}

function isMediaPlaying() {
  try {
    const nodes = document.querySelectorAll('audio, video');
    for (const el of nodes) {
      if (el && !el.paused && !el.muted && el.readyState > 2) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

function pollMedia() {
  const playing = isMediaPlaying();
  if (playing === lastMedia) return;
  lastMedia = playing;
  try {
    ipcRenderer.send('orbit:media', { playing });
  } catch {
    /* ignore */
  }
}

installHook();
window.addEventListener('DOMContentLoaded', () => {
  installHook();
  refreshConfig().catch(() => {});
});
setTimeout(installHook, 500);
setTimeout(installHook, 2000);

refreshConfig().catch(() => {});
setInterval(() => {
  refreshConfig().catch(() => {});
}, 5000);
setInterval(() => {
  pollBadge().catch(() => {});
  pollMedia();
}, 2000);

ipcRenderer.on('orbit:guest-settings', () => {
  refreshConfig().catch(() => {});
});
