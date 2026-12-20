const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const HIDDEN_FLAG = '--hidden';

function desktopFilePath() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'autostart', 'orbit-space.desktop');
}

function execLine() {
  const quote = (s) => `"${String(s).replace(/(["\\$`])/g, '\\$1')}"`;
  const parts = [quote(process.execPath)];
  // Dev runs through the electron binary and needs the app path.
  if (!app.isPackaged) parts.push(quote(app.getAppPath()));
  parts.push(HIDDEN_FLAG);
  return parts.join(' ');
}

/** Linux: XDG autostart entry (setLoginItemSettings is macOS/Windows only). */
function applyOpenAtLogin(enabled) {
  try {
    if (process.platform !== 'linux') {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled), args: [HIDDEN_FLAG] });
      return;
    }
    const file = desktopFilePath();
    if (!enabled) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const content = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Orbit Space',
      `Exec=${execLine()}`,
      'Icon=orbit-space',
      'Terminal=false',
      'X-GNOME-Autostart-enabled=true',
      '',
    ].join('\n');
    fs.writeFileSync(file, content, 'utf8');
  } catch (err) {
    console.error('[orbit] autostart', err);
  }
}

function startedHidden() {
  return process.argv.includes(HIDDEN_FLAG);
}

module.exports = { applyOpenAtLogin, startedHidden };
