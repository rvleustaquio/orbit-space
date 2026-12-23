const {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  shell,
  webContents,
} = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const {
  loadConfig,
  saveConfig,
  normalizeService,
  normalizeSettings,
  normalizeSplit,
  normalizeSplits,
  normalizeZoom,
  clampRatio,
  SPLIT_MAX,
  PROFILE_FIELDS,
} = require('./store');
const { PRESETS, chromeUserAgent, resolvePresetUrl } = require('./presets');
const sessions = require('./sessions');
const { searchIcons, fetchIconsSvg } = require('./icons');
const { getRecipe, listRecipeMeta } = require('../recipes');
const { createOrUpdateTray, destroyTray } = require('./tray');
const downloads = require('./downloads');
const notifications = require('./notifications');
const credentials = require('./credentials');
const { applyOpenAtLogin, startedHidden } = require('./autostart');
const { shortcutAction } = require('./shortcuts');
const { isDndActive, isSilenced, tomorrowMorning } = require('./silence');

const SILENCE_CHECK_MS = 30 * 1000;
const MEMORY_CHECK_MS = 60 * 1000;
const MEMORY_WARN_MB = 1200;
const MEMORY_WARN_INTERVAL_MS = 30 * 60 * 1000;

/** Stable folder (not the display name) so renames do not orphan sessions. */
function ensureUserData() {
  const appData = app.getPath('appData');
  const stable = path.join(appData, 'orbit-space');
  app.setPath('userData', stable);
  app.setName('Orbit Space');

  if (fs.existsSync(path.join(stable, 'config.json'))) return;

  const candidates = [path.join(appData, 'orbit'), path.join(appData, 'Orbit Space')];
  for (const from of candidates) {
    const cfg = path.join(from, 'config.json');
    if (!fs.existsSync(cfg)) continue;
    fs.mkdirSync(stable, { recursive: true });
    fs.copyFileSync(cfg, path.join(stable, 'config.json'));
    const partsFrom = path.join(from, 'Partitions');
    const partsTo = path.join(stable, 'Partitions');
    if (fs.existsSync(partsFrom) && !fs.existsSync(partsTo)) {
      fs.cpSync(partsFrom, partsTo, { recursive: true });
    }
    break;
  }
}

ensureUserData();

// One instance per userData: a second launch (autostart, launcher) focuses the running one.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) app.exit(0);
app.on('second-instance', () => focusMainWindow());

let mainWindow = null;
let config = null;
/** @type {Record<string, number>} */
let badges = {};
/** Presets that report DOM badges — title fallback skipped for these. */
const recipeBadgeIds = new Set();
/** @type {Set<string>} service ids with recipe-sourced badge */
const recipeBadgeSources = new Set();
let quitting = false;
let lastSilenceKey = '';
/** @type {Map<string, number>} */
const memoryWarnedAt = new Map();

function isHttpUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** Same registrable domain (e.g. mail.google.com ↔ accounts.google.com). */
function isSameSite(currentUrl, nextUrl) {
  try {
    const a = new URL(currentUrl);
    const b = new URL(nextUrl);
    if (a.origin === b.origin) return true;
    const parts = (host) => host.split('.').filter(Boolean);
    const ap = parts(a.hostname);
    const bp = parts(b.hostname);
    if (ap.length < 2 || bp.length < 2) return false;
    return ap.slice(-2).join('.') === bp.slice(-2).join('.');
  } catch {
    return false;
  }
}

function openInDefaultBrowser(url) {
  if (!isHttpUrl(url)) return;
  shell.openExternal(url);
}

/** webContents id of each <webview> → service id (partitions can be shared). */
const webviewServices = new Map();

function serviceIdForContents(contents) {
  if (!contents || !config) return null;
  const registered = webviewServices.get(contents.id);
  if (registered) return registered;
  // Not registered yet: resolve only when the partition belongs to a single service.
  const profileId = sessions.profileIdFromPartition(contents.session?.partition || '');
  const owners = config.services.filter((s) => sessions.profileOf(s) === profileId);
  return owners.length === 1 ? owners[0].id : null;
}

function serviceForWebContents(contents) {
  const serviceId = serviceIdForContents(contents);
  return serviceId ? config.services.find((s) => s.id === serviceId) || null : null;
}

function profileSiblings(service) {
  const profileId = sessions.profileOf(service);
  return config.services.filter((s) => sessions.profileOf(s) === profileId);
}

function webContentsForService(serviceId) {
  for (const [wcId, sid] of webviewServices) {
    if (sid !== serviceId) continue;
    const wc = webContents.fromId(wcId);
    if (wc && !wc.isDestroyed()) return wc;
  }
  return null;
}

function sendToService(serviceId, channel, ...args) {
  webContentsForService(serviceId)?.send(channel, ...args);
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Another service whose URL has exactly this host (docs.google.com → the "Docs" service).
 * Ambiguous matches (two Gmail accounts) only resolve within the source's own profile;
 * otherwise the link goes to the browser rather than to the wrong account.
 */
function serviceForUrl(url, source) {
  if (!isHttpUrl(url)) return null;
  const host = hostOf(url);
  const sourceHost = source ? hostOf(source.url) : '';
  if (!host || host === sourceHost) return null;
  const matches = config.services.filter(
    (s) => s.id !== source?.id && !s.disabled && hostOf(s.url) === host
  );
  if (matches.length <= 1) return matches[0] || null;
  const sameProfile = source
    ? matches.filter((s) => sessions.profileOf(s) === sessions.profileOf(source))
    : [];
  return sameProfile.length === 1 ? sameProfile[0] : null;
}

function openInService(target, url, source) {
  if (source && source.linksInServices === false) {
    openInDefaultBrowser(url);
    return;
  }
  if (config.activeServiceId !== target.id) {
    config.activeServiceId = target.id;
    persist();
    broadcast();
  }
  sendToRenderer('service:open-url', { serviceId: target.id, url });
  focusMainWindow();
}

const AUTH_HOSTS = new Set([
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'login.microsoft.com',
  'login.live.com',
  'account.live.com',
]);

/**
 * "Entrar com Google/Apple/Microsoft" and other OAuth/SSO steps. They must run in the
 * service's own session: in the default browser the login never gets back to the app.
 */
function isAuthUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (AUTH_HOSTS.has(u.hostname)) return true;
  const params = u.searchParams;
  if (params.has('redirect_uri') || (params.has('client_id') && params.has('response_type'))) {
    return true;
  }
  return /\/(oauth2?|authorize|sso|saml2?|openid-connect)(\/|$)/i.test(u.pathname);
}

const AUTH_POPUP_SETTLE_MS = 1500;

/**
 * Popup from a sign-in button: same session as the service, closes itself when done. If it
 * lands back on the service's own host and stays (a whole login run in the popup), that page
 * moves into the service and the popup closes.
 */
function attachAuthPopup(win, service, opener) {
  win.setMenuBarVisibility(false);
  const popup = win.webContents;
  popup.on('did-navigate', (_event, url) => {
    if (!service || isAuthUrl(url) || hostOf(url) !== hostOf(service.url)) return;
    setTimeout(() => {
      if (win.isDestroyed() || popup.getURL() !== url) return;
      if (opener && !opener.isDestroyed()) opener.loadURL(url);
      win.close();
    }, AUTH_POPUP_SETTLE_MS);
  });
  popup.setWindowOpenHandler(({ url }) => {
    if (isAuthUrl(url)) return { action: 'allow' };
    openInDefaultBrowser(url);
    return { action: 'deny' };
  });
  popup.on('did-start-navigation', (details) => {
    if (!details.isMainFrame) return;
    const { url } = details;
    if (!isHttpUrl(url) || isAuthUrl(url)) return;
    if (service && isSameSite(service.url, url)) return;
    if (isAuthUrl(popup.getURL())) return;
    openInDefaultBrowser(url);
    if (!win.isDestroyed()) win.close();
  });
  popup.on('did-create-window', (child) => attachAuthPopup(child, service, opener));
}

function attachWebviewLinkHandlers(contents) {
  contents.on('did-create-window', (win) => {
    attachAuthPopup(win, serviceForWebContents(contents), contents);
  });

  contents.setWindowOpenHandler(({ url, disposition }) => {
    const service = serviceForWebContents(contents);
    // A sign-in link that opens a tab ("Fazer login" on a landing page) signs in right in the
    // service; only real popups (window.open with a size) become a window.
    if (isAuthUrl(url) && disposition !== 'new-window') {
      setImmediate(() => {
        if (!contents.isDestroyed()) contents.loadURL(url);
      });
      return { action: 'deny' };
    }
    if (isAuthUrl(url) || url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 720,
          autoHideMenuBar: true,
          parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
        },
      };
    }
    const target = serviceForUrl(url, service);
    if (target) {
      openInService(target, url, service);
      return { action: 'deny' };
    }
    openInDefaultBrowser(url);
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    const current = contents.getURL();
    if (!current || current === 'about:blank') return;
    const service = serviceForWebContents(contents);
    if (isAuthUrl(url) || isAuthUrl(current)) return;
    if (hostOf(url) !== hostOf(current)) {
      const target = serviceForUrl(url, service);
      if (target) {
        event.preventDefault();
        openInService(target, url, service);
        return;
      }
    }
    if (isSameSite(current, url)) return;
    // Coming back from a sign-in page lands on the service's own site.
    if (service && isSameSite(service.url, url)) return;
    event.preventDefault();
    openInDefaultBrowser(url);
  });
}

/** Main window → focused service; a <webview> → its own service. */
function shortcutTarget(contents) {
  if (mainWindow && contents === mainWindow.webContents) return config.activeServiceId;
  return serviceIdForContents(contents);
}

function attachShortcuts(contents) {
  contents.on('before-input-event', (event, input) => {
    const action = shortcutAction(input);
    if (!action) return;
    event.preventDefault();
    runShortcut(action, shortcutTarget(contents));
  });
}

function runShortcut(action, serviceId) {
  if (action === 'next-service' || action === 'prev-service' || action === 'quick-switch') {
    sendToRenderer('ui:shortcut', action);
    return;
  }
  if (action === 'find') {
    if (serviceId) sendToRenderer('ui:find', serviceId);
    return;
  }
  const service = config.services.find((s) => s.id === serviceId);
  const wc = service ? webContentsForService(service.id) : null;
  if (!wc) return;
  const nav = wc.navigationHistory;
  switch (action) {
    case 'zoom-in':
      setServiceZoom(service, service.zoom + 0.1);
      break;
    case 'zoom-out':
      setServiceZoom(service, service.zoom - 0.1);
      break;
    case 'zoom-reset':
      setServiceZoom(service, 1);
      break;
    case 'reload':
      wc.reload();
      break;
    case 'hard-reload':
      wc.reloadIgnoringCache();
      break;
    case 'back':
      if (nav.canGoBack()) nav.goBack();
      break;
    case 'forward':
      if (nav.canGoForward()) nav.goForward();
      break;
    default:
      break;
  }
}

function applyZoom(serviceId) {
  const service = config.services.find((s) => s.id === serviceId);
  if (!service) return;
  for (const [wcId, sid] of webviewServices) {
    if (sid !== serviceId) continue;
    const wc = webContents.fromId(wcId);
    if (wc && !wc.isDestroyed()) wc.setZoomFactor(service.zoom || 1);
  }
}

function setServiceZoom(service, value) {
  service.zoom = normalizeZoom(value);
  // Quiet like split:ratio — a broadcast would rebuild the sidebar for a zoom tweak.
  persist();
  applyZoom(service.id);
  sendToRenderer('service:zoom', { serviceId: service.id, zoom: service.zoom });
}

function silencedIds() {
  return config.services.filter((s) => isSilenced(s, config.settings)).map((s) => s.id);
}

/** DND / work hours change over time; push only when the silenced set actually changes. */
function refreshSilence(force = false) {
  const ids = silencedIds();
  const key = ids.join(',');
  if (!force && key === lastSilenceKey) return;
  lastSilenceKey = key;
  sendToRenderer('silence:updated', ids);
  notifyGuestSettings();
  refreshTray();
}

function setDnd(mode) {
  let until = 0;
  if (mode === 'forever') until = -1;
  else if (mode === 'tomorrow') until = tomorrowMorning();
  else if (Number(mode) > 0) until = Date.now() + Number(mode) * 60 * 1000;
  config.settings = normalizeSettings({ ...config.settings, dndUntil: until });
  persist();
  sendToRenderer('settings:updated', config.settings);
  refreshSilence(true);
  return config.settings;
}

function dndMenuItems() {
  const items = [
    { label: 'Pausar por 1 hora', click: () => setDnd(60) },
    { label: 'Pausar por 4 horas', click: () => setDnd(240) },
    { label: 'Pausar até amanhã (8h)', click: () => setDnd('tomorrow') },
    { label: 'Pausar até eu reativar', click: () => setDnd('forever') },
  ];
  if (isDndActive(config.settings)) {
    items.unshift(
      { label: 'Reativar notificações', click: () => setDnd(0) },
      { type: 'separator' }
    );
  }
  return items;
}

function checkMemory() {
  if (!mainWindow || mainWindow.isDestroyed() || !webviewServices.size) return;
  const byPid = new Map(app.getAppMetrics().map((m) => [m.pid, m.memory?.workingSetSize || 0]));
  const perService = new Map();
  for (const [wcId, serviceId] of webviewServices) {
    const wc = webContents.fromId(wcId);
    if (!wc || wc.isDestroyed()) continue;
    const kb = byPid.get(wc.getOSProcessId()) || 0;
    perService.set(serviceId, Math.max(perService.get(serviceId) || 0, kb));
  }
  const now = Date.now();
  for (const [serviceId, kb] of perService) {
    const mb = Math.round(kb / 1024);
    if (mb < MEMORY_WARN_MB) continue;
    if (now - (memoryWarnedAt.get(serviceId) || 0) < MEMORY_WARN_INTERVAL_MS) continue;
    memoryWarnedAt.set(serviceId, now);
    sendToRenderer('orbit:memory-warning', { serviceId, mb });
  }
}

function appIconPath() {
  return path.join(__dirname, '../../assets/icon.png');
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  try {
    mainWindow.moveTop();
  } catch {
    /* ignore */
  }
  // KWin/GNOME focus-stealing prevention may only flash the taskbar; briefly pinning on top
  // gets the window raised and focused.
  if (process.platform === 'linux' && !mainWindow.isFocused()) {
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.setAlwaysOnTop(false);
      mainWindow.focus();
    }, 200);
  }
}

function badgeTotal() {
  return Object.values(badges).reduce((sum, n) => sum + (Number(n) || 0), 0);
}

function refreshTray() {
  createOrUpdateTray({
    getSettings: () => normalizeSettings(config?.settings),
    getConfig: () => ({
      services: config?.services || [],
      activeServiceId: config?.activeServiceId || null,
    }),
    focusWindow: focusMainWindow,
    isDndActive: () => isDndActive(config?.settings),
    dndMenuItems,
    selectService: (id) => {
      if (!config?.services?.some((s) => s.id === id)) return;
      if (config.activeServiceId === id) return;
      config.activeServiceId = id;
      persist();
      broadcast();
    },
    quitApp: () => {
      quitting = true;
      app.quit();
    },
  });
}

function notifyGuestSettings(serviceId) {
  for (const [wcId, sid] of webviewServices) {
    if (serviceId && sid !== serviceId) continue;
    try {
      const wc = webContents.fromId(wcId);
      if (wc && !wc.isDestroyed()) wc.send('orbit:guest-settings');
    } catch {
      /* ignore */
    }
  }
}

function createWindow() {
  // Autostart passes --hidden: stay in the tray (only if there is a tray to come back from).
  const hidden = startedHidden() && normalizeSettings(config?.settings).enableTray;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 560,
    show: !hidden,
    backgroundColor: '#0c0e12',
    title: 'Orbit Space',
    icon: appIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  if (config?.settings?.startMaximized) {
    if (hidden) mainWindow.once('show', () => mainWindow?.maximize());
    else mainWindow.maximize();
  }

  attachShortcuts(mainWindow.webContents);
  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.on('close', (e) => {
    if (quitting) return;
    if (config?.settings?.closeToTray !== false && config?.settings?.enableTray !== false) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('minimize', (e) => {
    if (config?.settings?.minimizeToTray && config?.settings?.enableTray !== false) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function persist() {
  saveConfig(config);
}

function applyDockBadge() {
  const total = badgeTotal();
  try {
    app.setBadgeCount(total);
  } catch {
    /* linux */
  }
}

function publicConfig() {
  return {
    services: config.services,
    activeServiceId: config.activeServiceId,
    badges,
    settings: normalizeSettings(config.settings),
    splits: currentSplits(),
    recipeBadgeIds: [...recipeBadgeIds],
    silencedIds: silencedIds(),
  };
}

function broadcast() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('config:updated', publicConfig());
  }
  refreshTray();
}

function currentSplits() {
  return normalizeSplits(config.splits, config.services);
}

/** The split `serviceId` belongs to (each service is in at most one). */
function splitOf(serviceId) {
  return currentSplits().find((s) => s.ids.includes(serviceId)) || null;
}

/**
 * Puts `next` in place of the split it was edited from (`base`), pulling its ids out of
 * every other split; one left over ends that split. Other splits are kept.
 */
function replaceSplit(base, next) {
  const splits = currentSplits();
  const at = base ? splits.findIndex((s) => s.ids.join(',') === base.ids.join(',')) : -1;
  const result = [];
  splits.forEach((split, i) => {
    if (i === at) {
      if (next) result.push(next);
      return;
    }
    const ids = split.ids.filter((id) => !next?.ids.includes(id));
    if (ids.length >= 2) result.push({ ...split, ids });
  });
  if (next && at === -1) result.push(next);
  config.splits = normalizeSplits(result, config.services);
}

/** "Sair do split": ends the split `serviceId` is in. */
function clearSplit(serviceId) {
  const split = splitOf(serviceId);
  if (split) replaceSplit(split, null);
}

/**
 * Active service is in a split → add `serviceId` as a new pane (max SPLIT_MAX).
 * Otherwise → new split of the active service + `serviceId`; other splits stay.
 */
function setSplitWith(serviceId) {
  const target = config.services.find((s) => s.id === serviceId);
  const active = config.services.find((s) => s.id === config.activeServiceId);
  if (!target || target.disabled) return null;
  const split = splitOf(config.activeServiceId);
  let next;
  if (split) {
    if (split.ids.includes(serviceId) || split.ids.length >= SPLIT_MAX) return null;
    next = { ...split, ids: [...split.ids, serviceId] };
  } else {
    if (!active || active.disabled || active.id === serviceId) return null;
    next = { ids: [active.id, serviceId], ratio: 0.5, rowRatio: 0.5 };
  }
  replaceSplit(split, next);
  config.activeServiceId = serviceId;
  return next;
}

/** Drops one pane; fewer than two left ends that split. */
function removeFromSplit(serviceId) {
  const split = splitOf(serviceId);
  if (!split) return false;
  const ids = split.ids.filter((id) => id !== serviceId);
  replaceSplit(split, ids.length >= 2 ? { ...split, ids } : null);
  return true;
}

function setBadgeForService(serviceId, count, fromRecipe) {
  const n = Math.max(0, Number(count) || 0);
  if (fromRecipe) {
    // A recipe proves it works by reporting > 0 once; until then a 0 may just be a
    // broken selector, so the title stays in charge.
    if (n > 0) recipeBadgeSources.add(serviceId);
    else if (!recipeBadgeSources.has(serviceId)) return;
  } else if (recipeBadgeSources.has(serviceId)) {
    // Title lags behind the recipe and would flicker the badge back.
    return;
  }
  if ((badges[serviceId] || 0) === n) return;
  badges = { ...badges, [serviceId]: n };
  applyDockBadge();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('badges:updated', badges);
  }
}

function registerIpc() {
  ipcMain.handle('config:get', () => publicConfig());

  ipcMain.handle('settings:get', () => normalizeSettings(config.settings));

  ipcMain.handle('settings:update', (_e, payload) => {
    const prevOpenAtLogin = Boolean(config.settings?.openAtLogin);
    const next = normalizeSettings({
      ...config.settings,
      ...(payload && typeof payload === 'object' ? payload : {}),
    });
    config.settings = next;
    persist();
    sendToRenderer('settings:updated', next);
    if (next.openAtLogin !== prevOpenAtLogin) applyOpenAtLogin(next.openAtLogin);
    refreshTray();
    if (!next.enableTray) destroyTray();
    refreshSilence(true);
    return next;
  });

  ipcMain.handle('dnd:set', (_e, mode) => setDnd(mode));

  ipcMain.handle('ui:dnd-menu', (_e, { x, y }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    Menu.buildFromTemplate(dndMenuItems()).popup({
      window: mainWindow,
      x: Math.round(x),
      y: Math.round(y),
    });
    return true;
  });

  ipcMain.handle('downloads:list', () => downloads.list());
  ipcMain.handle('downloads:cancel', (_e, id) => downloads.cancel(id));
  ipcMain.handle('downloads:open', (_e, id) => downloads.open(id));
  ipcMain.handle('downloads:show', (_e, id) => downloads.showInFolder(id));
  ipcMain.handle('downloads:dismiss', (_e, id) => downloads.dismiss(id));
  ipcMain.handle('downloads:clear', () => downloads.clearFinished());

  ipcMain.handle('config:export', async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar configuração',
      defaultPath: path.join(app.getPath('downloads'), `orbit-space-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { canceled: true };
    const services = config.services.map((s) => {
      const copy = { ...s };
      // Secrets stay on this machine.
      delete copy.proxyPassword;
      return copy;
    });
    const data = {
      app: 'orbit-space',
      version: 1,
      exportedAt: new Date().toISOString(),
      services,
      settings: normalizeSettings(config.settings),
      splits: currentSplits(),
    };
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return { ok: true, path: filePath };
  });

  ipcMain.handle('config:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Importar configuração',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths?.[0]) return { canceled: true };
    let data;
    try {
      data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    } catch {
      throw new Error('Arquivo inválido: não é um JSON.');
    }
    if (!Array.isArray(data?.services)) {
      throw new Error('Arquivo inválido: não tem lista de serviços.');
    }
    const previous = new Map(config.services.map((s) => [s.id, s]));
    const seen = new Set();
    const services = [];
    for (const raw of data.services) {
      if (!raw || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
      if (!isHttpUrl(raw.url)) continue;
      seen.add(raw.id);
      services.push(
        normalizeService({ ...raw, proxyPassword: previous.get(raw.id)?.proxyPassword || '' })
      );
    }
    config.services = services;
    config.settings = normalizeSettings({ ...config.settings, ...(data.settings || {}) });
    config.splits = normalizeSplits(data.splits, services, data.split);
    if (!services.some((s) => s.id === config.activeServiceId)) {
      config.activeServiceId = services[0]?.id || null;
    }
    badges = {};
    recipeBadgeSources.clear();
    applyDockBadge();
    sessions.prepareAll(services);
    applyOpenAtLogin(config.settings.openAtLogin);
    persist();
    broadcast();
    sendToRenderer('settings:updated', config.settings);
    sendToRenderer('badges:updated', badges);
    refreshSilence(true);
    return { ok: true, count: services.length };
  });

  ipcMain.handle('presets:list', () =>
    PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      url: p.url,
      color: p.color,
      hasTeamId: Boolean(p.hasTeamId),
      hasCustomUrl: Boolean(p.hasCustomUrl),
      urlTemplate: p.urlTemplate || '',
      urlInputPrefix: p.urlInputPrefix || '',
      urlInputSuffix: p.urlInputSuffix || '',
    }))
  );

  ipcMain.handle('recipes:meta', () => listRecipeMeta());

  ipcMain.handle('badges:set', (_e, next) => {
    const incoming = next && typeof next === 'object' ? next : {};
    let changed = false;
    const merged = { ...badges };
    for (const [id, count] of Object.entries(incoming)) {
      if (recipeBadgeSources.has(id)) continue;
      const n = Math.max(0, Number(count) || 0);
      if ((merged[id] || 0) === n) continue;
      merged[id] = n;
      changed = true;
    }
    if (!changed) return badges;
    badges = merged;
    applyDockBadge();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('badges:updated', badges);
    }
    return badges;
  });

  ipcMain.handle('webview:register', (_e, { serviceId, webContentsId }) => {
    const id = Number(webContentsId);
    if (!Number.isInteger(id) || !config.services.some((s) => s.id === serviceId)) return false;
    const wc = webContents.fromId(id);
    if (!wc || wc.isDestroyed()) return false;
    webviewServices.set(id, serviceId);
    wc.once('destroyed', () => webviewServices.delete(id));
    // Chromium resets zoom on cross-origin navigations; reapply the service's level.
    const reapplyZoom = () => {
      const svc = config.services.find((s) => s.id === webviewServices.get(id));
      if (svc && !wc.isDestroyed()) wc.setZoomFactor(svc.zoom || 1);
    };
    wc.on('did-finish-load', reapplyZoom);
    reapplyZoom();
    // Guest may have asked for its config before registration (shared partition).
    wc.send('orbit:guest-settings');
    return true;
  });

  ipcMain.handle('orbit:guest-config', (event) => {
    const service = serviceForWebContents(event.sender);
    if (!service) {
      return { presetId: '', badgeCode: '' };
    }
    const recipe = getRecipe(service.presetId);
    return {
      presetId: service.presetId || '',
      serviceName: service.name || '',
      muted: Boolean(service.muted),
      badgeCode: recipe?.getBadgeCode || '',
      silenced: isSilenced(service, config.settings),
      hideContent: Boolean(
        service.hideNotificationContent || config.settings?.hideNotificationContent
      ),
    };
  });

  ipcMain.handle('spellcheck:languages', () => sessions.listSpellcheckLanguages());

  ipcMain.handle('service:add', async (_e, payload) => {
    const preset =
      PRESETS.find((p) => p.id === payload.presetId) || PRESETS.find((p) => p.id === 'custom');
    const id = randomUUID();
    const url = resolvePresetUrl(preset, payload);
    const shareWith = config.services.find((s) => s.id === payload?.shareProfileWith) || null;
    const profileFields = shareWith
      ? Object.fromEntries(PROFILE_FIELDS.map((k) => [k, shareWith[k]]))
      : {};
    const service = normalizeService({
      id,
      profileId: shareWith ? sessions.profileOf(shareWith) : id,
      name: (payload.name || preset.name || 'Service').trim(),
      url,
      color: payload.color || preset.color || '#6B7280',
      presetId: payload.presetId || 'custom',
      userAgent: preset.userAgent || null,
      createdAt: Date.now(),
      isolateProfile: true,
      hibernate: false,
      muted: false,
      linksInServices: true,
      spellcheck: true,
      spellcheckLanguages: ['pt-BR', 'en-US'],
      iconId: '',
      ...profileFields,
    });

    if (!service.url) throw new Error('URL is required');
    try {
      new URL(service.url);
    } catch {
      throw new Error('Invalid URL');
    }

    sessions.prepareServiceSession(service);

    config.services.push(service);
    // Focus the new service without clearing split — same as selecting a third
    // service: split stays mounted; only "Sair do split" clears it.
    config.activeServiceId = id;
    persist();
    broadcast();
    return { service };
  });

  ipcMain.handle('service:remove', (_e, serviceId) => {
    const idx = config.services.findIndex((s) => s.id === serviceId);
    if (idx === -1) return false;
    const splitBefore = splitOf(serviceId);
    config.services.splice(idx, 1);
    delete badges[serviceId];
    recipeBadgeSources.delete(serviceId);
    notifications.closeService(serviceId);
    credentials.remove(serviceId);
    applyDockBadge();
    if (config.activeServiceId === serviceId) {
      const partner = splitBefore?.ids.find((id) => id !== serviceId);
      config.activeServiceId = partner || config.services[0]?.id || null;
    }
    config.splits = currentSplits();
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('services:reorder', (_e, ids) => {
    if (!Array.isArray(ids) || ids.length !== config.services.length) return false;
    const byId = new Map(config.services.map((s) => [s.id, s]));
    const next = ids.map((id) => byId.get(id));
    if (next.some((s) => !s) || new Set(ids).size !== ids.length) return false;
    if (next.every((s, i) => s === config.services[i])) return true;
    config.services = next;
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('service:select', (_e, serviceId) => {
    if (!config.services.find((s) => s.id === serviceId)) return false;
    sendToService(serviceId, 'orbit:clear-notifications');
    notifications.closeService(serviceId);
    // Keep split mounted when focusing another service — only "Sair do split" clears it.
    if (config.activeServiceId === serviceId) return true;
    config.activeServiceId = serviceId;
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('split:with', (_e, serviceId) => {
    const next = setSplitWith(serviceId);
    if (!next) return null;
    persist();
    broadcast();
    return next;
  });

  ipcMain.handle('split:clear', (_e, serviceId) => {
    clearSplit(typeof serviceId === 'string' ? serviceId : config.activeServiceId);
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('split:remove', (_e, serviceId) => {
    if (!removeFromSplit(serviceId)) return null;
    persist();
    broadcast();
    return splitOf(serviceId);
  });

  /**
   * Drag & drop: the full pane order (2–4 ids) of the split being edited — the one shown
   * (active's), else the one these ids come from. Ids pulled from other splits leave them.
   */
  ipcMain.handle('split:set', (_e, payload) => {
    const ids = Array.isArray(payload?.ids) ? payload.ids : [];
    const shown = splitOf(config.activeServiceId);
    const base =
      shown && shown.ids.some((id) => ids.includes(id))
        ? shown
        : currentSplits().find((s) => ids.every((id) => s.ids.includes(id))) || null;
    const next = normalizeSplit(
      { ids, ratio: base?.ratio ?? 0.5, rowRatio: base?.rowRatio ?? 0.5 },
      config.services
    );
    if (!next || next.ids.length !== ids.length) return null;
    replaceSplit(base, next);
    const focusId = typeof payload?.focusId === 'string' ? payload.focusId : '';
    if (next.ids.includes(focusId)) config.activeServiceId = focusId;
    persist();
    broadcast();
    return next;
  });

  /** Ratios of the split on screen (the active service's). */
  ipcMain.handle('split:ratio', (_e, payload) => {
    const split = splitOf(config.activeServiceId);
    if (!split) return null;
    const ratios = typeof payload === 'object' && payload ? payload : { ratio: payload };
    const next = {
      ...split,
      ratio: clampRatio(ratios.ratio ?? split.ratio),
      rowRatio: clampRatio(ratios.rowRatio ?? split.rowRatio),
    };
    replaceSplit(split, next);
    // Persist quietly — broadcasting would rebuild the sidebar and drop focus UI.
    persist();
    return next;
  });

  ipcMain.handle('service:update-settings', async (_e, payload) => {
    const service = config.services.find((s) => s.id === payload.id);
    if (!service) return null;
    if (typeof payload.name === 'string' && payload.name.trim()) {
      service.name = payload.name.trim();
    }
    if (typeof payload.color === 'string' && payload.color.trim()) {
      service.color = payload.color.trim();
    }
    if (typeof payload.iconId === 'string') service.iconId = payload.iconId.trim();
    if (typeof payload.hibernate === 'boolean') service.hibernate = payload.hibernate;
    if (typeof payload.muted === 'boolean') service.muted = payload.muted;
    if (typeof payload.linksInServices === 'boolean') {
      service.linksInServices = payload.linksInServices;
    }
    if (typeof payload.hideNotificationContent === 'boolean') {
      service.hideNotificationContent = payload.hideNotificationContent;
    }
    if (typeof payload.workHoursEnabled === 'boolean') {
      service.workHoursEnabled = payload.workHoursEnabled;
    }
    if (typeof payload.workStart === 'string') service.workStart = payload.workStart;
    if (typeof payload.workEnd === 'string') service.workEnd = payload.workEnd;
    if (typeof payload.proxyEnabled === 'boolean') service.proxyEnabled = payload.proxyEnabled;
    if (typeof payload.proxyHost === 'string') service.proxyHost = payload.proxyHost.trim();
    if (payload.proxyPort !== undefined) service.proxyPort = payload.proxyPort;
    if (typeof payload.proxyUser === 'string') service.proxyUser = payload.proxyUser.trim();
    if (typeof payload.proxyPassword === 'string') service.proxyPassword = payload.proxyPassword;
    if (typeof payload.spellcheck === 'boolean') service.spellcheck = payload.spellcheck;
    if (Array.isArray(payload.spellcheckLanguages)) {
      service.spellcheckLanguages = payload.spellcheckLanguages.filter(
        (l) => typeof l === 'string' && l.trim()
      );
    }
    Object.assign(service, normalizeService(service));
    for (const sibling of profileSiblings(service)) {
      if (sibling === service) continue;
      for (const key of PROFILE_FIELDS) sibling[key] = service[key];
    }
    persist();
    sessions.applySpellcheck(service);
    await sessions.applyProxy(service);
    notifyGuestSettings(service.id);
    broadcast();
    refreshSilence();
    return service;
  });

  ipcMain.handle('service:set-disabled', (_e, { id, disabled }) => {
    const service = config.services.find((s) => s.id === id);
    if (!service) return null;
    service.disabled = Boolean(disabled);
    if (service.disabled) {
      notifications.closeService(id);
      const next = { ...badges };
      delete next[id];
      badges = next;
      recipeBadgeSources.delete(id);
      applyDockBadge();
      sendToRenderer('badges:updated', badges);
      // A disabled pane would leave a hole in the split: treat it like a removal.
      removeFromSplit(id);
    }
    persist();
    broadcast();
    return service;
  });

  ipcMain.handle('credentials:summary', (_e, serviceId) => credentials.summary(serviceId));

  ipcMain.handle('credentials:set', (_e, payload) => {
    if (!config.services.some((s) => s.id === payload?.id)) return null;
    credentials.set(payload.id, payload.username, payload.password);
    notifyGuestCredentials(payload.id);
    return credentials.summary(payload.id);
  });

  ipcMain.handle('credentials:clear', (_e, serviceId) => {
    credentials.remove(serviceId);
    return credentials.summary(serviceId);
  });

  ipcMain.handle('service:clear-data', async (_e, serviceId) => {
    const service = config.services.find((s) => s.id === serviceId);
    if (!service) return [];
    await sessions.clearProfileData(sessions.profileOf(service));
    return profileSiblings(service).map((s) => s.id);
  });

  ipcMain.handle('shell:open-external', (_e, url) => {
    openInDefaultBrowser(url);
  });

  ipcMain.handle('icons:search', async (_e, query) => searchIcons(query));
  ipcMain.handle('icons:svgs', async (_e, iconIds) =>
    fetchIconsSvg(Array.isArray(iconIds) ? iconIds : [])
  );

  // Park <webview> off-stage while HTML dialogs are open (native menus do not need this).
  ipcMain.handle('ui:set-overlay', (_e, open) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('ui:overlay', Boolean(open));
    }
    return true;
  });

  ipcMain.handle('ui:service-context-menu', async (_e, { x, y, serviceId }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return null;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (action) => {
        if (settled) return;
        settled = true;
        resolve(action);
      };

      const split = splitOf(serviceId);
      const activeSplit = splitOf(config.activeServiceId);
      const inSplit = Boolean(split);
      const activeInSplit = Boolean(activeSplit);
      const target = config.services.find((s) => s.id === serviceId);
      const active = config.services.find((s) => s.id === config.activeServiceId);
      const canSplit =
        Boolean(target && active) &&
        active.id !== serviceId &&
        !target.disabled &&
        !active.disabled;
      const canAdd = canSplit && activeInSplit && activeSplit.ids.length < SPLIT_MAX;

      const template = [
        { label: 'Configurações', click: () => finish('settings') },
        { type: 'separator' },
      ];
      const splitItems = [];
      if (!inSplit && canAdd) {
        splitItems.push({ label: 'Adicionar ao split', click: () => finish('split') });
      } else if (!inSplit && canSplit && !activeInSplit) {
        splitItems.push({ label: 'Abrir em split', click: () => finish('split') });
      }
      if (inSplit && split.ids.length > 2) {
        splitItems.push({ label: 'Remover do split', click: () => finish('split-remove') });
      }
      if (inSplit) {
        splitItems.push({ label: 'Sair do split', click: () => finish('unsplit') });
      }
      if (splitItems.length) template.push(...splitItems, { type: 'separator' });
      if (!target?.disabled) {
        template.push({ label: 'Recarregar', click: () => finish('reload') });
      }
      template.push(
        { label: 'Limpar dados / logout', click: () => finish('clear') },
        target?.disabled
          ? { label: 'Ativar', click: () => finish('enable') }
          : { label: 'Desativar', click: () => finish('disable') },
        { type: 'separator' },
        { label: 'Remover', click: () => finish('remove') }
      );

      const menu = Menu.buildFromTemplate(template);
      menu.popup({
        window: mainWindow,
        x: Math.round(x),
        y: Math.round(y),
        callback: () => finish(null),
      });
    });
  });
}

function refreshServiceUserAgents() {
  // Keep a stable UA once set — rotating Chrome/Electron UA makes WhatsApp ask to link again.
  let changed = false;
  for (const service of config.services || []) {
    if (
      service.userAgent &&
      /Chrome\/\d+/i.test(service.userAgent) &&
      !/Electron\//i.test(service.userAgent)
    ) {
      continue;
    }
    const preset = PRESETS.find((p) => p.id === service.presetId);
    const nextUa =
      (preset && typeof preset.userAgent === 'string' && preset.userAgent) ||
      (/web\.whatsapp\.com/i.test(service.url || '') ? chromeUserAgent() : null);
    if (nextUa && service.userAgent !== nextUa) {
      service.userAgent = nextUa;
      changed = true;
    }
  }
  if (changed) persist();
}

function refreshRecipeBadgeIds() {
  recipeBadgeIds.clear();
  for (const meta of listRecipeMeta()) {
    if (meta.hasBadge) recipeBadgeIds.add(meta.id);
  }
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    attachWebviewLinkHandlers(contents);
    attachShortcuts(contents);
    attachTextContextMenu(contents);
  }
});

/** Pages that draw their own menu cancel `contextmenu`, so this only shows where they don't. */
function attachTextContextMenu(contents) {
  contents.on('context-menu', (_event, params) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const template = [];
    const word = params.misspelledWord;
    if (word) {
      const suggestions = (params.dictionarySuggestions || []).slice(0, 5);
      for (const suggestion of suggestions) {
        template.push({
          label: suggestion,
          click: () => contents.replaceMisspelling(suggestion),
        });
      }
      if (!suggestions.length) template.push({ label: 'Sem sugestões', enabled: false });
      template.push(
        { type: 'separator' },
        {
          label: 'Adicionar ao dicionário',
          click: () => contents.session.addWordToSpellCheckerDictionary(word),
        }
      );
    }
    const flags = params.editFlags || {};
    const hasSelection = Boolean(params.selectionText && params.selectionText.trim());
    const editItems = [];
    if (params.isEditable && flags.canCut && hasSelection) {
      editItems.push({
        label: 'Recortar',
        accelerator: 'CmdOrCtrl+X',
        click: () => contents.cut(),
      });
    }
    if (hasSelection) {
      editItems.push({ label: 'Copiar', accelerator: 'CmdOrCtrl+C', click: () => contents.copy() });
    }
    if (params.isEditable && flags.canPaste) {
      editItems.push({ label: 'Colar', accelerator: 'CmdOrCtrl+V', click: () => contents.paste() });
    }
    if (template.length && editItems.length) template.push({ type: 'separator' });
    template.push(...editItems);
    if (!template.length) return;
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });
}

function openFromNotification(serviceId, contents, notificationId) {
  focusMainWindow();
  if (!contents.isDestroyed()) {
    contents.send('orbit:notification-event', { id: notificationId, type: 'click' });
    contents.send('orbit:clear-notifications');
  }
  notifications.closeService(serviceId);
  if (serviceId && config?.services?.some((s) => s.id === serviceId)) {
    if (config.activeServiceId !== serviceId) {
      config.activeServiceId = serviceId;
      persist();
      broadcast();
    }
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('orbit:notification-open', serviceId || null);
  }
}

ipcMain.on('orbit:notify', (event, payload) => {
  const serviceId = serviceIdForContents(event.sender);
  const service = config?.services?.find((s) => s.id === serviceId);
  if (!service || service.disabled || isSilenced(service, config.settings)) return;
  notifications.show(event.sender, serviceId, payload, openFromNotification).catch(() => {});
});

/**
 * Guest asks for its service's saved login. Only the service's own webview, only its main
 * frame (not an embedded iframe) and only over https.
 * `{ retry: true }`: not answerable yet (webview not registered, keyring not ready at startup);
 * the guest asks again on its next poll instead of giving up on the page.
 */
let credentialsUnreadableLogged = false;
ipcMain.handle('orbit:credentials-fill', (event) => {
  const serviceId = serviceIdForContents(event.sender);
  if (!serviceId) return { retry: true };
  if (event.senderFrame !== event.sender.mainFrame) return null;
  let url;
  try {
    url = new URL(event.senderFrame.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!credentials.has(serviceId)) return null;
  const creds = credentials.get(serviceId);
  if (creds) return creds;
  if (!credentialsUnreadableLogged) {
    credentialsUnreadableLogged = true;
    console.warn('[orbit] login salvo ainda ilegível (cofre de senhas indisponível?)');
  }
  return { retry: true };
});

function notifyGuestCredentials(serviceId) {
  sendToService(serviceId, 'orbit:credentials-changed');
}

ipcMain.on('orbit:notify-close', (event, id) => {
  notifications.closeOne(event.sender, id);
});

ipcMain.on('orbit:badge', (event, payload) => {
  const serviceId = serviceIdForContents(event.sender);
  if (!serviceId) return;
  const direct = Math.max(0, Number(payload?.direct) || 0);
  const indirect = Math.max(0, Number(payload?.indirect) || 0);
  setBadgeForService(serviceId, direct + indirect, true);
});

ipcMain.on('orbit:media', (event, payload) => {
  const serviceId = serviceIdForContents(event.sender);
  if (!serviceId || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('orbit:media-updated', {
    serviceId,
    playing: Boolean(payload?.playing),
  });
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  if (process.platform === 'win32') {
    app.setAppUserModelId('app.orbitspace.desktop');
  }
  nativeTheme.themeSource = 'dark';
  config = loadConfig();
  refreshServiceUserAgents();
  refreshRecipeBadgeIds();
  downloads.init({
    onUpdate: (list) => {
      sendToRenderer('downloads:updated', list);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(downloads.overallProgress());
      }
    },
    options: () => ({
      ask: config.settings?.askDownloadLocation !== false,
      dir: config.settings?.lastDownloadDir || '',
    }),
    onDir: (dir) => {
      if (config.settings.lastDownloadDir === dir) return;
      config.settings.lastDownloadDir = dir;
      persist();
    },
  });
  sessions.setDownloadHandler((_event, item, wc) => {
    downloads.handleWillDownload(item, serviceIdForContents(wc));
  });
  sessions.prepareAll(config.services);
  registerIpc();
  createWindow();
  refreshTray();
  // Keeps the autostart entry pointing at the current executable after updates.
  if (config.settings?.openAtLogin) applyOpenAtLogin(true);
  lastSilenceKey = silencedIds().join(',');
  setInterval(() => refreshSilence(), SILENCE_CHECK_MS);
  setInterval(checkMemory, MEMORY_CHECK_MS);
});

app.on('before-quit', () => {
  quitting = true;
  try {
    sessions.flushAll(config?.services);
  } catch {
    /* ignore */
  }
  destroyTray();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
