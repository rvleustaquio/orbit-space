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
let pushTimer = null;

function init({ onUpdate }) {
  onChange = onUpdate;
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

/** Saves straight to ~/Downloads (no dialog) and tracks progress for the renderer bar. */
function handleWillDownload(item, serviceId) {
  const savePath = uniquePath(app.getPath('downloads'), item.getFilename());
  item.setSavePath(savePath);
  const id = randomUUID();
  const info = {
    id,
    serviceId,
    filename: path.basename(savePath),
    savePath,
    received: 0,
    total: item.getTotalBytes() || 0,
    state: 'progressing',
    startedAt: Date.now(),
  };
  downloads.set(id, { info, item });
  schedulePush();

  item.on('updated', (_e, state) => {
    info.received = item.getReceivedBytes();
    info.total = item.getTotalBytes() || info.total;
    info.state =
      state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
    schedulePush();
  });

  item.once('done', (_e, state) => {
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
