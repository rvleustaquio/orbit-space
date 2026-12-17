const { app, BrowserWindow, ipcMain, Menu, nativeTheme, shell, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const {
  loadConfig,
  saveConfig,
  normalizeService,
  normalizeSettings,
  normalizeSplit,
  clampRatio,
} = require('./store');
const { PRESETS, chromeUserAgent, resolvePresetUrl } = require('./presets');
const sessions = require('./sessions');
const { searchIcons, fetchIconsSvg } = require('./icons');
const { detectBrowserImport, importCookiesForUrl } = require('./browser-import');
const { getRecipe, getDarkModeCss, listRecipeMeta } = require('../recipes');
const { createOrUpdateTray, destroyTray, updateTrayTooltip } = require('./tray');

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

let mainWindow = null;
let config = null;
/** @type {Record<string, number>} */
let badges = {};
/** Presets that report DOM badges — title fallback skipped for these. */
const recipeBadgeIds = new Set();
/** @type {Set<string>} service ids with recipe-sourced badge */
const recipeBadgeSources = new Set();
let quitting = false;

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

function serviceForWebContents(contents) {
  const partition = contents?.session?.partition || '';
  const serviceId = sessions.serviceIdFromPartition(partition);
  if (!serviceId || !config) return null;
  return config.services.find((s) => s.id === serviceId) || null;
}

function attachWebviewLinkHandlers(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    const service = serviceForWebContents(contents);
    if (service && service.trapLinks === false) {
      return { action: 'allow' };
    }
    openInDefaultBrowser(url);
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    const current = contents.getURL();
    if (!current || current === 'about:blank') return;
    if (isSameSite(current, url)) return;
    const service = serviceForWebContents(contents);
    if (service && service.trapLinks === false) return;
    event.preventDefault();
    openInDefaultBrowser(url);
  });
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
    getBadgeTotal: badgeTotal,
    focusWindow: focusMainWindow,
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
  for (const wc of webContents.getAllWebContents()) {
    try {
      if (wc.isDestroyed() || wc.getType?.() !== 'webview') continue;
      const sid = sessions.serviceIdFromPartition(wc.session?.partition || '');
      if (serviceId && sid !== serviceId) continue;
      wc.send('orbit:guest-settings');
    } catch {
      /* ignore */
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 560,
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
    mainWindow.maximize();
  }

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
  updateTrayTooltip(total);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle(total > 0 ? `Orbit Space (${total})` : 'Orbit Space');
  }
}

function publicConfig() {
  return {
    services: config.services,
    activeServiceId: config.activeServiceId,
    badges,
    settings: normalizeSettings(config.settings),
    split: normalizeSplit(config.split, config.services),
    recipeBadgeIds: [...recipeBadgeIds],
  };
}

function broadcast() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('config:updated', publicConfig());
  }
  refreshTray();
}

function clearSplit() {
  config.split = null;
}

function setSplitWith(serviceId) {
  const primary = config.activeServiceId;
  if (!primary || primary === serviceId) return null;
  if (!config.services.find((s) => s.id === serviceId)) return null;
  if (!config.services.find((s) => s.id === primary)) return null;
  const ratio = clampRatio(config.split?.ratio ?? 0.5);
  config.split = { leftId: primary, rightId: serviceId, ratio };
  config.activeServiceId = serviceId;
  return config.split;
}

function setBadgeForService(serviceId, count, fromRecipe) {
  const n = Math.max(0, Number(count) || 0);
  if (fromRecipe) recipeBadgeSources.add(serviceId);
  else if (recipeBadgeSources.has(serviceId)) return;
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
    const next = normalizeSettings({
      ...config.settings,
      ...(payload && typeof payload === 'object' ? payload : {}),
    });
    config.settings = next;
    persist();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('settings:updated', next);
    }
    refreshTray();
    if (!next.enableTray) destroyTray();
    return next;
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
    const merged = { ...badges };
    for (const [id, count] of Object.entries(incoming)) {
      if (recipeBadgeSources.has(id)) continue;
      merged[id] = Math.max(0, Number(count) || 0);
    }
    badges = merged;
    applyDockBadge();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('badges:updated', badges);
    }
    return true;
  });

  ipcMain.handle('orbit:guest-config', (event) => {
    const partition = event.sender?.session?.partition || '';
    const serviceId = sessions.serviceIdFromPartition(partition);
    const service = config?.services?.find((s) => s.id === serviceId);
    if (!service) {
      return { presetId: '', darkMode: false, badgeCode: '', darkModeCss: '' };
    }
    const recipe = getRecipe(service.presetId);
    return {
      presetId: service.presetId || '',
      darkMode: Boolean(service.darkMode),
      muted: Boolean(service.muted),
      trapLinks: service.trapLinks !== false,
      badgeCode: recipe?.getBadgeCode || '',
      darkModeCss: getDarkModeCss(service.presetId),
    };
  });

  ipcMain.handle('spellcheck:languages', () => sessions.listSpellcheckLanguages());

  ipcMain.handle('browser-import:detect', () => detectBrowserImport());

  ipcMain.handle('service:add', async (_e, payload) => {
    const preset =
      PRESETS.find((p) => p.id === payload.presetId) || PRESETS.find((p) => p.id === 'custom');
    const id = randomUUID();
    const url = resolvePresetUrl(preset, payload);
    const service = normalizeService({
      id,
      name: (payload.name || preset.name || 'Service').trim(),
      url,
      color: payload.color || preset.color || '#6B7280',
      presetId: payload.presetId || 'custom',
      userAgent: preset.userAgent || null,
      createdAt: Date.now(),
      isolateProfile: true,
      hibernate: false,
      muted: false,
      darkMode: false,
      trapLinks: true,
      spellcheck: true,
      spellcheckLanguages: ['pt-BR', 'en-US'],
      iconId: '',
    });

    if (!service.url) throw new Error('URL is required');
    try {
      new URL(service.url);
    } catch {
      throw new Error('Invalid URL');
    }

    sessions.prepareServiceSession(service);

    let browserImport = null;
    if (payload?.importBrowserSession) {
      browserImport = await importCookiesForUrl(sessions.partitionId(service.id), service.url);
    }

    config.services.push(service);
    // Focus the new service without clearing split — same as selecting a third
    // service: split stays mounted; only "Sair do split" clears it.
    config.activeServiceId = id;
    persist();
    broadcast();
    return { service, browserImport };
  });

  ipcMain.handle('service:remove', (_e, serviceId) => {
    const idx = config.services.findIndex((s) => s.id === serviceId);
    if (idx === -1) return false;
    config.services.splice(idx, 1);
    delete badges[serviceId];
    recipeBadgeSources.delete(serviceId);
    applyDockBadge();
    if (config.split && (config.split.leftId === serviceId || config.split.rightId === serviceId)) {
      const other = config.split.leftId === serviceId ? config.split.rightId : config.split.leftId;
      clearSplit();
      if (config.activeServiceId === serviceId) {
        config.activeServiceId = other;
      }
    }
    if (config.activeServiceId === serviceId) {
      config.activeServiceId = config.services[0]?.id || null;
    }
    config.split = normalizeSplit(config.split, config.services);
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('service:select', (_e, serviceId) => {
    if (!config.services.find((s) => s.id === serviceId)) return false;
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

  ipcMain.handle('split:clear', () => {
    clearSplit();
    persist();
    broadcast();
    return true;
  });

  ipcMain.handle('split:ratio', (_e, ratio) => {
    if (!config.split) return null;
    config.split = {
      ...config.split,
      ratio: clampRatio(ratio),
    };
    // Persist quietly — broadcasting would rebuild the sidebar and drop focus UI.
    persist();
    return config.split;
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
    if (typeof payload.darkMode === 'boolean') service.darkMode = payload.darkMode;
    if (typeof payload.trapLinks === 'boolean') service.trapLinks = payload.trapLinks;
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
    persist();
    sessions.applySpellcheck(service);
    await sessions.applyProxy(service);
    notifyGuestSettings(service.id);
    broadcast();
    return service;
  });

  ipcMain.handle('service:clear-data', async (_e, serviceId) => {
    await sessions.clearServiceData(serviceId);
    return true;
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

      const split = normalizeSplit(config.split, config.services);
      const inSplit = Boolean(split) && (split.leftId === serviceId || split.rightId === serviceId);
      const canSplit =
        Boolean(config.activeServiceId) &&
        config.activeServiceId !== serviceId &&
        config.services.some((s) => s.id === serviceId);

      const template = [
        { label: 'Configurações', click: () => finish('settings') },
        { type: 'separator' },
      ];
      if (canSplit && !inSplit) {
        template.push({ label: 'Abrir em split', click: () => finish('split') });
      }
      if (inSplit) {
        template.push({ label: 'Sair do split', click: () => finish('unsplit') });
      }
      if ((canSplit && !inSplit) || inSplit) template.push({ type: 'separator' });
      template.push(
        { label: 'Recarregar', click: () => finish('reload') },
        { label: 'Limpar dados / logout', click: () => finish('clear') },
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
  }
});

ipcMain.on('orbit:notification-click', (event) => {
  const partition = (event.sender && event.sender.session && event.sender.session.partition) || '';
  const serviceId = sessions.serviceIdFromPartition(partition);
  focusMainWindow();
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
});

ipcMain.on('orbit:badge', (event, payload) => {
  const partition = event.sender?.session?.partition || '';
  const serviceId = sessions.serviceIdFromPartition(partition);
  if (!serviceId) return;
  const direct = Math.max(0, Number(payload?.direct) || 0);
  const indirect = Math.max(0, Number(payload?.indirect) || 0);
  setBadgeForService(serviceId, direct + indirect, true);
});

ipcMain.on('orbit:media', (event, payload) => {
  const partition = event.sender?.session?.partition || '';
  const serviceId = sessions.serviceIdFromPartition(partition);
  if (!serviceId || !mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('orbit:media-updated', {
    serviceId,
    playing: Boolean(payload?.playing),
  });
});

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('app.orbitspace.desktop');
  }
  nativeTheme.themeSource = 'dark';
  config = loadConfig();
  refreshServiceUserAgents();
  refreshRecipeBadgeIds();
  sessions.prepareAll(config.services);
  registerIpc();
  createWindow();
  refreshTray();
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
