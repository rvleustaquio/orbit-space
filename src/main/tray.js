const { Tray, Menu, nativeImage } = require('electron');
const path = require('path');

/** @type {import('electron').Tray | null} */
let tray = null;

function appIconPath() {
  return path.join(__dirname, '../../assets/icon.png');
}

function destroyTray() {
  if (!tray) return;
  try {
    tray.destroy();
  } catch {
    /* ignore */
  }
  tray = null;
}

/**
 * @param {{
 *   getConfig: () => { services: Array<{id:string,name:string}>, activeServiceId: string|null },
 *   getBadgeTotal: () => number,
 *   focusWindow: () => void,
 *   selectService: (id: string) => void,
 *   quitApp: () => void,
 * }} api
 */
function createOrUpdateTray(api) {
  const settings = api.getSettings?.() || {};
  if (settings.enableTray === false) {
    destroyTray();
    return null;
  }

  if (!tray) {
    let image = nativeImage.createFromPath(appIconPath());
    if (image.isEmpty()) {
      image = nativeImage.createEmpty();
    } else {
      image = image.resize({ width: 32, height: 32 });
    }
    tray = new Tray(image);
    tray.setToolTip('Orbit Space');
    tray.on('click', () => api.focusWindow());
    tray.on('double-click', () => api.focusWindow());
  }

  const config = api.getConfig() || { services: [] };
  const services = (config.services || []).slice(0, 8);
  const total = api.getBadgeTotal() || 0;
  tray.setToolTip(total > 0 ? `Orbit Space (${total})` : 'Orbit Space');

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    { label: 'Abrir Orbit Space', click: () => api.focusWindow() },
    { type: 'separator' },
  ];

  for (const svc of services) {
    template.push({
      label: svc.name || 'Serviço',
      click: () => {
        api.selectService(svc.id);
        api.focusWindow();
      },
    });
  }

  if (services.length) template.push({ type: 'separator' });
  template.push({
    label: 'Sair',
    click: () => api.quitApp(),
  });

  tray.setContextMenu(Menu.buildFromTemplate(template));
  return tray;
}

function updateTrayTooltip(total) {
  if (!tray) return;
  const n = Number(total) || 0;
  tray.setToolTip(n > 0 ? `Orbit Space (${n})` : 'Orbit Space');
}

module.exports = {
  createOrUpdateTray,
  destroyTray,
  updateTrayTooltip,
  appIconPath,
};
