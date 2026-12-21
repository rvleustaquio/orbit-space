/**
 * OS notifications for service pages. The guest hook replaces window.Notification and
 * forwards here: Chromium's own web notifications don't reliably report clicks on Linux.
 */
const { Notification, nativeImage } = require('electron');

const ICON_FETCH_TIMEOUT_MS = 3000;

/** `${webContentsId}:${id}` → { notification, serviceId, contents, id } — also keeps them from GC. */
const open = new Map();

function keyOf(contents, id) {
  return `${contents.id}:${id}`;
}

async function loadIcon(contents, url) {
  if (!url) return undefined;
  try {
    if (url.startsWith('data:')) {
      const img = nativeImage.createFromDataURL(url);
      return img.isEmpty() ? undefined : img;
    }
    if (!/^https?:/i.test(url)) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ICON_FETCH_TIMEOUT_MS);
    try {
      const res = await contents.session.fetch(url, { signal: controller.signal });
      if (!res.ok) return undefined;
      const img = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
      return img.isEmpty() ? undefined : img;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return undefined;
  }
}

function sendEvent(contents, id, type) {
  if (contents.isDestroyed()) return;
  contents.send('orbit:notification-event', { id, type });
}

/**
 * @param {Electron.WebContents} contents guest that asked for it
 * @param {string} serviceId
 * @param {{ id: string, title: string, body?: string, icon?: string, silent?: boolean }} payload
 * @param {(serviceId: string, contents: Electron.WebContents, id: string) => void} onClick
 */
async function show(contents, serviceId, payload, onClick) {
  if (!Notification.isSupported()) return;
  const id = String(payload?.id || '');
  if (!id) return;
  const icon = await loadIcon(contents, String(payload.icon || ''));
  if (contents.isDestroyed()) return;
  const notification = new Notification({
    title: String(payload.title || ''),
    body: String(payload.body || ''),
    silent: Boolean(payload.silent),
    icon,
  });
  const key = keyOf(contents, id);
  open.set(key, { notification, serviceId, contents, id });
  notification.on('click', () => {
    open.delete(key);
    onClick(serviceId, contents, id);
  });
  notification.on('close', () => {
    if (!open.delete(key)) return;
    sendEvent(contents, id, 'close');
  });
  notification.show();
}

/** Page called notification.close(): no event back, the page already knows. */
function closeOne(contents, id) {
  const key = keyOf(contents, String(id || ''));
  const entry = open.get(key);
  if (!entry) return;
  open.delete(key);
  entry.notification.close();
}

function closeService(serviceId) {
  for (const [key, entry] of open) {
    if (entry.serviceId !== serviceId) continue;
    open.delete(key);
    entry.notification.close();
    sendEvent(entry.contents, entry.id, 'close');
  }
}

module.exports = { show, closeOne, closeService };
