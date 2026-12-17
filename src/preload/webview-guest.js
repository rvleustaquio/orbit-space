/**
 * Runs inside each service <webview> partition.
 * Relays HTML5 Notification clicks so Orbit can focus and select the service.
 */
const { contextBridge, ipcRenderer, webFrame } = require('electron');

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

function installHook() {
  try {
    webFrame.executeJavaScript(HOOK, true).catch(() => {});
  } catch {
    /* ignore */
  }
}

installHook();
window.addEventListener('DOMContentLoaded', installHook);
setTimeout(installHook, 500);
setTimeout(installHook, 2000);
