/**
 * Runs inside each service <webview> partition.
 * Relays notifications, recipe badges, and media state.
 */
const { contextBridge, ipcRenderer, webFrame } = require('electron');

/** @type {{ presetId?: string, badgeCode?: string, serviceName?: string, silenced?: boolean, hideContent?: boolean } | null} */
let guestConfig = null;

try {
  contextBridge.exposeInMainWorld('orbitGuest', {
    notify: (payload) => {
      try {
        ipcRenderer.send('orbit:notify', payload);
      } catch {
        /* ignore */
      }
    },
    closeNotification: (id) => {
      try {
        ipcRenderer.send('orbit:notify-close', id);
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
  // id → page-side Notification stand-in; the OS popup itself is shown by the main process.
  const live = (window.__orbitNotifications = window.__orbitNotifications || new Map());
  let seq = 0;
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
  const absolute = (url) => {
    try {
      return url ? new URL(String(url), location.href).href : '';
    } catch (e) {
      return '';
    }
  };
  // blob: URLs only exist inside this page, so the main process gets a data: URL instead.
  const iconFor = (url) => {
    if (!url.startsWith('blob:')) return Promise.resolve(url);
    return fetch(url)
      .then((r) => r.blob())
      .then(
        (blob) =>
          new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          })
      )
      .catch(() => '');
  };
  const send = (id, title, options) => {
    const o = options || {};
    iconFor(absolute(o.icon || o.image)).then((icon) => {
      try {
        window.orbitGuest.notify({
          id,
          title: String(title || ''),
          body: String(o.body || ''),
          icon,
          silent: Boolean(o.silent),
        });
      } catch (e) {}
    });
  };
  const fire = (n, type) => {
    const ev = new Event(type);
    try {
      n.dispatchEvent(ev);
      const handler = n['on' + type];
      if (typeof handler === 'function') handler.call(n, ev);
    } catch (e) {}
  };
  const standIn = (title, options, id) => {
    const o = options || {};
    const n = Object.assign(new EventTarget(), {
      title: String(title || ''),
      body: String(o.body || ''),
      tag: o.tag || '',
      icon: o.icon || '',
      data: o.data === undefined ? null : o.data,
      silent: Boolean(o.silent),
      onclick: null,
      onclose: null,
      onshow: null,
      onerror: null,
      close() {
        if (!id || !live.has(id)) return;
        live.delete(id);
        try {
          window.orbitGuest.closeNotification(id);
        } catch (e) {}
        fire(n, 'close');
      },
    });
    return n;
  };
  window.__orbitNotificationEvent = function (id, type) {
    const n = live.get(id);
    if (!n) return;
    if (type === 'close') live.delete(id);
    fire(n, type);
  };
  const Wrapped = function Notification(title, options) {
    const p = policy();
    // Silenced: hand back an inert object so the page's own code keeps working.
    if (p.silenced) return standIn(title, options, '');
    const [t, o] = masked(p, title, options);
    const id = 'n' + Date.now().toString(36) + '-' + seq++;
    const n = standIn(title, options, id);
    if (o && o.tag) {
      for (const other of Array.from(live.values())) {
        if (other.tag === o.tag) other.close();
      }
    }
    live.set(id, n);
    send(id, t, o);
    setTimeout(() => fire(n, 'show'), 0);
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
    SWR.prototype.showNotification = function (title, options) {
      const p = policy();
      if (p.silenced) return Promise.resolve();
      const [t, o] = masked(p, title, options);
      send('sw' + Date.now().toString(36) + '-' + seq++, t, o);
      return Promise.resolve();
    };
    SWR.prototype.__orbitHooked = true;
  }

  window.__orbitClearNotifications = function () {
    for (const n of Array.from(live.values())) n.close();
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

ipcRenderer.on('orbit:notification-event', (_e, payload) => {
  const id = JSON.stringify(String(payload?.id || ''));
  const type = payload?.type === 'close' ? '"close"' : '"click"';
  try {
    webFrame
      .executeJavaScript(
        `window.__orbitNotificationEvent && window.__orbitNotificationEvent(${id}, ${type})`,
        true
      )
      .catch(() => {});
  } catch {
    /* ignore */
  }
});
