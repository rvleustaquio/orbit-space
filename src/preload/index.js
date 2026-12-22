const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('orbit', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (payload) => ipcRenderer.invoke('settings:update', payload),
  listPresets: () => ipcRenderer.invoke('presets:list'),
  listRecipeMeta: () => ipcRenderer.invoke('recipes:meta'),
  addService: (payload) => ipcRenderer.invoke('service:add', payload),
  registerWebview: (serviceId, webContentsId) =>
    ipcRenderer.invoke('webview:register', { serviceId, webContentsId }),
  removeService: (id) => ipcRenderer.invoke('service:remove', id),
  selectService: (id) => ipcRenderer.invoke('service:select', id),
  reorderServices: (ids) => ipcRenderer.invoke('services:reorder', ids),
  clearServiceData: (id) => ipcRenderer.invoke('service:clear-data', id),
  updateServiceSettings: (payload) => ipcRenderer.invoke('service:update-settings', payload),
  listSpellcheckLanguages: () => ipcRenderer.invoke('spellcheck:languages'),
  searchIcons: (query) => ipcRenderer.invoke('icons:search', query),
  getIconsSvg: (iconIds) => ipcRenderer.invoke('icons:svgs', iconIds),
  setBadges: (badges) => ipcRenderer.invoke('badges:set', badges),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  setOverlay: (open) => ipcRenderer.invoke('ui:set-overlay', open),
  openServiceContextMenu: (x, y, serviceId) =>
    ipcRenderer.invoke('ui:service-context-menu', { x, y, serviceId }),
  setServiceDisabled: (id, disabled) =>
    ipcRenderer.invoke('service:set-disabled', { id, disabled }),
  setDnd: (mode) => ipcRenderer.invoke('dnd:set', mode),
  openDndMenu: (x, y) => ipcRenderer.invoke('ui:dnd-menu', { x, y }),
  listDownloads: () => ipcRenderer.invoke('downloads:list'),
  cancelDownload: (id) => ipcRenderer.invoke('downloads:cancel', id),
  openDownload: (id) => ipcRenderer.invoke('downloads:open', id),
  showDownload: (id) => ipcRenderer.invoke('downloads:show', id),
  dismissDownload: (id) => ipcRenderer.invoke('downloads:dismiss', id),
  clearDownloads: () => ipcRenderer.invoke('downloads:clear'),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importConfig: () => ipcRenderer.invoke('config:import'),
  splitWith: (serviceId) => ipcRenderer.invoke('split:with', serviceId),
  clearSplit: (serviceId) => ipcRenderer.invoke('split:clear', serviceId),
  getCredentialsSummary: (serviceId) => ipcRenderer.invoke('credentials:summary', serviceId),
  setCredentials: (id, username, password) =>
    ipcRenderer.invoke('credentials:set', { id, username, password }),
  clearCredentials: (serviceId) => ipcRenderer.invoke('credentials:clear', serviceId),
  removeFromSplit: (serviceId) => ipcRenderer.invoke('split:remove', serviceId),
  setSplit: (ids, focusId) => ipcRenderer.invoke('split:set', { ids, focusId }),
  setSplitRatio: (ratios) => ipcRenderer.invoke('split:ratio', ratios),
  onConfigUpdated: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('config:updated', handler);
    return () => ipcRenderer.removeListener('config:updated', handler);
  },
  onSettingsUpdated: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('settings:updated', handler);
    return () => ipcRenderer.removeListener('settings:updated', handler);
  },
  onBadgesUpdated: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('badges:updated', handler);
    return () => ipcRenderer.removeListener('badges:updated', handler);
  },
  onMediaUpdated: (cb) => {
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on('orbit:media-updated', handler);
    return () => ipcRenderer.removeListener('orbit:media-updated', handler);
  },
  onOverlay: (cb) => {
    const handler = (_e, open) => cb(open);
    ipcRenderer.on('ui:overlay', handler);
    return () => ipcRenderer.removeListener('ui:overlay', handler);
  },
  onShortcut: (cb) => on('ui:shortcut', cb),
  onFind: (cb) => on('ui:find', cb),
  onSilenceUpdated: (cb) => on('silence:updated', cb),
  onDownloadsUpdated: (cb) => on('downloads:updated', cb),
  onMemoryWarning: (cb) => on('orbit:memory-warning', cb),
  onOpenUrl: (cb) => on('service:open-url', cb),
  onZoom: (cb) => on('service:zoom', cb),
  onNotificationOpen: (cb) => {
    const handler = (_e, serviceId) => cb(serviceId);
    ipcRenderer.on('orbit:notification-open', handler);
    return () => ipcRenderer.removeListener('orbit:notification-open', handler);
  },
});
