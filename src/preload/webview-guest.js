/**
 * Runs inside each service <webview> partition.
 * Relays notifications, recipe badges, and media state.
 */
const { contextBridge, ipcRenderer, webFrame } = require('electron');

/** @type {{ presetId?: string, badgeCode?: string, serviceName?: string, silenced?: boolean, hideContent?: boolean } | null} */
let guestConfig = null;

try {
  contextBridge.exposeInMainWorld('orbitGuest', {
    notificationClick: () => {
      try {
        ipcRenderer.send('orbit:notification-click');
      } catch {
        /* ignore */
      }
    },
    // Read synchronously by the page-world hook on every notification.
    policy: () => ({
      silenced: Boolean(guestConfig?.silenced),
      hideContent: Boolean(guestConfig?.hideContent),
      serviceName: String(guestConfig?.serviceName || ''),
    }),
  });
} catch {
  // Preload may run twice (session + tag); ignore duplicate expose.
}

const HOOK = `
(function () {
  const Native = window.Notification;
  if (!Native || Native.__orbitHooked) return;
  const live = (window.__orbitNotifications = window.__orbitNotifications || new Set());
  const policy = () => {
    try {
      return (window.orbitGuest && window.orbitGuest.policy()) || {};
    } catch (e) {
      return {};
    }
  };
  const masked = (p, title, options) => {
    if (!p.hideContent) return [title, options];
    const opts = Object.assign({}, options || {});
    opts.body = 'Nova notificação';
    delete opts.icon;
    delete opts.image;
    return [p.serviceName || 'Orbit Space', opts];
  };
  // Silenced: hand back an inert object so the page's own code keeps working.
  const stub = (title, options) => {
    const t = new EventTarget();
    return Object.assign(t, {
      title: String(title || ''),
      body: '',
      tag: (options && options.tag) || '',
      data: (options && options.data) || null,
      onclick: null,
      onclose: null,
      onshow: null,
      onerror: null,
      close() {},
    });
  };
  const Wrapped = function Notification(title, options) {
    const p = policy();
    if (p.silenced) return stub(title, options);
    const [t, o] = masked(p, title, options);
    const n = new Native(t, o);
    live.add(n);
    try {
      n.addEventListener('close', () => live.delete(n));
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

  const SWR = window.ServiceWorkerRegistration;
  if (SWR && SWR.prototype.showNotification && !SWR.prototype.__orbitHooked) {
    const original = SWR.prototype.showNotification;
    SWR.prototype.showNotification = function (title, options) {
      const p = policy();
      if (p.silenced) return Promise.resolve();
      const [t, o] = masked(p, title, options);
      return original.call(this, t, o);
    };
    SWR.prototype.__orbitHooked = true;
  }

  window.__orbitClearNotifications = function () {
    for (const n of live) {
      try {
        n.close();
      } catch (e) {}
    }
    live.clear();
    try {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) {
          reg.getNotifications().then((list) => list.forEach((n) => n.close()));
        }
      });
    } catch (e) {}
  };
})();
true;
`;

let lastBadgeKey = '';
let lastBadgeTotal = 0;
let lastMedia = null;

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
}

async function pollBadge() {
  const code = guestConfig?.badgeCode;
  if (!code) return;
  try {
    // Recipes may return a value or a Promise (e.g. WhatsApp IndexedDB).
    const result = await webFrame.executeJavaScript(
      `(async function(){ try { return await (${code}); } catch (e) { return null; } })()`,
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
    const total = direct + indirect;
    // Everything was read elsewhere (phone, another tab): drop the stale popups too.
    if (total === 0 && lastBadgeTotal > 0) clearNotifications();
    lastBadgeTotal = total;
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

function clearNotifications() {
  try {
    webFrame
      .executeJavaScript(
        'window.__orbitClearNotifications && window.__orbitClearNotifications()',
        true
      )
      .catch(() => {});
  } catch {
    /* ignore */
  }
}

ipcRenderer.on('orbit:clear-notifications', clearNotifications);
