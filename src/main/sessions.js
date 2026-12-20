const path = require('path');
const { session } = require('electron');

const ALLOWED_PERMISSIONS = new Set([
  'notifications',
  'media',
  'mediaKeySystem',
  'pointerLock',
  'fullscreen',
  'clipboard-sanitized-write',
  // WhatsApp Web needs this; denial causes chat panes to re-fetch every open.
  'persistent-storage',
  'storage-access',
]);

const GUEST_PRELOAD = path.join(__dirname, '../preload/webview-guest.js');
const registeredPreloads = new Set();
const downloadSessions = new Set();
/** @type {((event: Electron.Event, item: Electron.DownloadItem, wc: Electron.WebContents) => void) | null} */
let downloadHandler = null;

function setDownloadHandler(handler) {
  downloadHandler = handler;
}

function registerDownloads(profileId) {
  const key = partitionId(profileId);
  if (downloadSessions.has(key)) return;
  downloadSessions.add(key);
  getSession(profileId).on('will-download', (event, item, wc) => {
    downloadHandler?.(event, item, wc);
  });
}

function profileOf(service) {
  return service?.profileId || service?.id;
}

function partitionId(profileId) {
  return `persist:orbit-${profileId}`;
}

function getSession(profileId) {
  return session.fromPartition(partitionId(profileId));
}

function profileIdFromPartition(partition) {
  const raw = String(partition || '');
  const m = raw.match(/^persist:orbit-(.+)$/);
  return m ? m[1] : null;
}

function setupPermissions(profileId) {
  const ses = getSession(profileId);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  // Chromium often checks before requesting; without this, persist() stays denied.
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
}

function registerGuestPreload(profileId) {
  const key = partitionId(profileId);
  if (registeredPreloads.has(key)) return;
  const ses = getSession(profileId);
  try {
    ses.registerPreloadScript({
      id: `orbit-guest-${profileId}`,
      type: 'frame',
      filePath: GUEST_PRELOAD,
    });
    registeredPreloads.add(key);
  } catch {
    try {
      const existing = typeof ses.getPreloads === 'function' ? ses.getPreloads() : [];
      if (!existing.includes(GUEST_PRELOAD)) {
        ses.setPreloads([...existing, GUEST_PRELOAD]);
      }
      registeredPreloads.add(key);
    } catch {
      /* ignore */
    }
  }
}

function applySpellcheck(service) {
  const ses = getSession(profileOf(service));
  const enabled = service.spellcheck !== false;
  try {
    ses.setSpellCheckerEnabled(enabled);
  } catch {
    /* ignore */
  }
  if (!enabled) return;
  const requested = Array.isArray(service.spellcheckLanguages)
    ? service.spellcheckLanguages
    : ['pt-BR', 'en-US'];
  try {
    const available = ses.availableSpellCheckerLanguages || [];
    const langs = requested.filter((l) => available.includes(l));
    if (langs.length) ses.setSpellCheckerLanguages(langs);
  } catch {
    /* ignore */
  }
}

async function applyProxy(service) {
  const ses = getSession(profileOf(service));
  try {
    if (!service.proxyEnabled || !service.proxyHost) {
      await ses.setProxy({ mode: 'direct' });
      return;
    }
    const host = String(service.proxyHost).trim();
    const port = Number(service.proxyPort) || 0;
    if (!host || !port) {
      await ses.setProxy({ mode: 'direct' });
      return;
    }
    const auth =
      service.proxyUser && service.proxyPassword
        ? `${encodeURIComponent(service.proxyUser)}:${encodeURIComponent(service.proxyPassword)}@`
        : service.proxyUser
          ? `${encodeURIComponent(service.proxyUser)}@`
          : '';
    const proxyRules = `http=${auth}${host}:${port};https=${auth}${host}:${port}`;
    await ses.setProxy({
      proxyRules,
      proxyBypassRules: '<local>',
    });
  } catch {
    /* ignore */
  }
}

function prepareServiceSession(service) {
  const profileId = profileOf(service);
  setupPermissions(profileId);
  registerGuestPreload(profileId);
  registerDownloads(profileId);
  applySpellcheck(service);
  applyProxy(service).catch(() => {});
}

function prepareAll(services) {
  for (const service of services || []) prepareServiceSession(service);
}

function clearProfileData(profileId) {
  return getSession(profileId).clearStorageData();
}

function flushAll(services) {
  for (const profileId of new Set((services || []).map(profileOf))) {
    try {
      getSession(profileId).flushStorageData();
    } catch {
      /* ignore */
    }
  }
}

function listSpellcheckLanguages() {
  try {
    return session.defaultSession.availableSpellCheckerLanguages || [];
  } catch {
    return [];
  }
}

module.exports = {
  profileOf,
  partitionId,
  profileIdFromPartition,
  prepareServiceSession,
  prepareAll,
  setDownloadHandler,
  clearProfileData,
  flushAll,
  listSpellcheckLanguages,
  applySpellcheck,
  applyProxy,
};
