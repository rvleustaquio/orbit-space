const fs = require('fs');
const path = require('path');
const { app, Notification, shell } = require('electron');
const { randomUUID } = require('crypto');

/**
 * @typedef {{
 *   id: string, serviceId: string | null, filename: string, savePath: string,
 *   received: number, total: number, state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted',
 *   startedAt: number,
 * }} DownloadInfo
 */

/** @type {Map<string, { info: DownloadInfo, item: Electron.DownloadItem | null }>} */
const downloads = new Map();
let onChange = () => {};
let getOptions = () => ({ ask: false, dir: '' });
let onDirChosen = () => {};
let pushTimer = null;

/**
 * @param {{
 *   onUpdate: (list: DownloadInfo[]) => void,
 *   options?: () => { ask: boolean, dir: string },
 *   onDir?: (dir: string) => void,
 * }} hooks
 */
function init({ onUpdate, options, onDir }) {
  onChange = onUpdate;
  if (options) getOptions = options;
  if (onDir) onDirChosen = onDir;
}

function downloadDir(preferred) {
  try {
    if (preferred && fs.statSync(preferred).isDirectory()) return preferred;
  } catch {
    /* gone */
  }
  return app.getPath('downloads');
}

function list() {
  return [...downloads.values()].map((d) => ({ ...d.info }));
}

function schedulePush() {
  if (pushTimer) return;
  pushTimer = setTimeout(() => {
    pushTimer = null;
    onChange(list());
  }, 250);
}

function uniquePath(dir, filename) {
  const safe = String(filename || 'download').replace(/[/\\]/g, '_') || 'download';
  const ext = path.extname(safe);
  const base = safe.slice(0, safe.length - ext.length);
  let candidate = path.join(dir, safe);
  for (let i = 1; fs.existsSync(candidate); i += 1) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
  }
  return candidate;
}

/**
 * Either asks where to save (Electron's native dialog, opened in the last folder picked) or
 * saves straight to ~/Downloads; tracks progress for the renderer bar.
 */
function handleWillDownload(item, serviceId) {
  const { ask, dir } = getOptions();
  const suggested = uniquePath(downloadDir(ask ? dir : ''), item.getFilename());
  if (ask) {
    item.setSaveDialogOptions({ title: 'Salvar arquivo', defaultPath: suggested });
  } else {
    item.setSavePath(suggested);
  }
  const id = randomUUID();
  const info = {
    id,
    serviceId,
    filename: path.basename(suggested),
    savePath: ask ? '' : suggested,
    received: 0,
    total: item.getTotalBytes() || 0,
    state: 'progressing',
    startedAt: Date.now(),
  };
  // With the dialog, the entry only shows up once a path was chosen (cancel = never listed).
  const track = () => {
    if (info.savePath) return true;
    const chosen = item.getSavePath();
    if (!chosen) return false;
    info.savePath = chosen;
    info.filename = path.basename(chosen);
    onDirChosen(path.dirname(chosen));
    downloads.set(id, { info, item });
    return true;
  };
  if (!ask) downloads.set(id, { info, item });
  schedulePush();

  item.on('updated', (_e, state) => {
    if (!track()) return;
    info.received = item.getReceivedBytes();
    info.total = item.getTotalBytes() || info.total;
    info.state =
      state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
    schedulePush();
  });

  item.once('done', (_e, state) => {
    if (!track()) return;
    info.received = item.getReceivedBytes();
    info.state = state;
    const entry = downloads.get(id);
    if (entry) entry.item = null;
    schedulePush();
    if (state === 'completed' && Notification.isSupported()) {
      const n = new Notification({ title: 'Download concluído', body: info.filename });
      n.on('click', () => shell.showItemInFolder(info.savePath));
      n.show();
    }
  });
}

function cancel(id) {
  downloads.get(id)?.item?.cancel();
}

function open(id) {
  const d = downloads.get(id);
  if (d?.info.state === 'completed') shell.openPath(d.info.savePath);
}

function showInFolder(id) {
  const d = downloads.get(id);
  if (d) shell.showItemInFolder(d.info.savePath);
}

function dismiss(id) {
  const d = downloads.get(id);
  if (!d || d.item) return;
  downloads.delete(id);
  schedulePush();
}

function clearFinished() {
  for (const [id, d] of downloads) {
    if (!d.item) downloads.delete(id);
  }
  schedulePush();
}

/** Overall progress 0..1 for the taskbar, or -1 when nothing is downloading. */
function overallProgress() {
  let received = 0;
  let total = 0;
  for (const { info, item } of downloads.values()) {
    if (!item || !info.total) continue;
    received += info.received;
    total += info.total;
  }
  return total > 0 ? received / total : -1;
}

module.exports = {
  init,
  list,
  handleWillDownload,
  cancel,
  open,
  showInFolder,
  dismiss,
  clearFinished,
  overallProgress,
};
