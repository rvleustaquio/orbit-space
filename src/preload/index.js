const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orbit', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (payload) => ipcRenderer.invoke('settings:update', payload),
  listPresets: () => ipcRenderer.invoke('presets:list'),
  listRecipeMeta: () => ipcRenderer.invoke('recipes:meta'),
  addService: (payload) => ipcRenderer.invoke('service:add', payload),
  detectBrowserImport: () => ipcRenderer.invoke('browser-import:detect'),
  removeService: (id) => ipcRenderer.invoke('service:remove', id),
  selectService: (id) => ipcRenderer.invoke('service:select', id),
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
  splitWith: (serviceId) => ipcRenderer.invoke('split:with', serviceId),
  clearSplit: () => ipcRenderer.invoke('split:clear'),
  setSplitRatio: (ratio) => ipcRenderer.invoke('split:ratio', ratio),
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
  onNotificationOpen: (cb) => {
    const handler = (_e, serviceId) => cb(serviceId);
    ipcRenderer.on('orbit:notification-open', handler);
    return () => ipcRenderer.removeListener('orbit:notification-open', handler);
  },
});
