const $ = (sel) => document.querySelector(sel);

const MAINTENANCE_MS = 15 * 1000;
const BADGE_POLL_MS = 2 * 1000;
const DEFAULT_HIBERNATE_MS = 5 * 60 * 1000;
const BACKGROUND_LOAD_DELAY_MS = 3 * 1000;
const BACKGROUND_LOAD_TIMEOUT_MS = 20 * 1000;
const RECOVERY_DELAYS_MS = [2000, 5000, 15000, 30000, 60000];
const RECOVERY_WINDOW_MS = 10 * 60 * 1000;
// Hidden this long, a heavy page (WhatsApp) may have lost its painted frame: reveal it only
// after it repaints underneath the one on screen, or after the cap.
const STAGED_REVEAL_AFTER_MS = 10 * 1000;
const STAGED_REVEAL_MAX_MS = 300;
// Chromium ERR_ABORTED: a navigation replaced by another (or sent to the browser).
const ERR_ABORTED = -3;
const SPLIT_MAX = 4;
const HIBERNATE_ICON = `<svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M5.6 1.2A3.2 3.2 0 1 0 6.8 5.2 2.4 2.4 0 0 1 5.6 1.2Z" fill="currentColor"/></svg>`;
const PREFERRED_LANGS = new Set(['pt-BR', 'en-US']);

const els = {
  list: $('#service-list'),
  empty: $('#empty'),
  viewsRoot: $('#views-root'),
  splitDivider: $('#split-divider'),
  splitDividerRow: $('#split-divider-row'),
  splitDrop: $('#split-drop'),
  btnAdd: $('#btn-add'),
  btnEmptyAdd: $('#btn-empty-add'),
  modal: $('#modal-add'),
  form: $('#form-add'),
  preset: $('#preset'),
  name: $('#name'),
  url: $('#url'),
  urlField: $('#url-field'),
  teamIdField: $('#team-id-field'),
  teamId: $('#team-id'),
  teamIdPrefix: $('#team-id-prefix'),
  teamIdSuffix: $('#team-id-suffix'),
  color: $('#color'),
  btnClose: $('#btn-close-modal'),
  btnCancel: $('#btn-cancel'),
  shareProfileField: $('#share-profile-field'),
  shareProfile: $('#share-profile'),
  modalSettings: $('#modal-settings'),
  formSettings: $('#form-settings'),
  setName: $('#set-name'),
  setColor: $('#set-color'),
  setIconPreview: $('#set-icon-preview'),
  modalIcons: $('#modal-icons'),
  setIconSearch: $('#set-icon-search'),
  iconResults: $('#icon-results'),
  iconSearchStatus: $('#icon-search-status'),
  btnClearIcon: $('#btn-clear-icon'),
  btnCloseIcons: $('#btn-close-icons'),
  btnDoneIcons: $('#btn-done-icons'),
  setHibernate: $('#set-hibernate'),
  setMuted: $('#set-muted'),
  setLinksInServices: $('#set-links-in-services'),
  setProxyEnabled: $('#set-proxy-enabled'),
  proxyFields: $('#proxy-fields'),
  setProxyHost: $('#set-proxy-host'),
  setProxyPort: $('#set-proxy-port'),
  setProxyUser: $('#set-proxy-user'),
  setProxyPassword: $('#set-proxy-password'),
  credentialsHint: $('#credentials-hint'),
  credentialsFields: $('#credentials-fields'),
  setLoginUser: $('#set-login-user'),
  setLoginPassword: $('#set-login-password'),
  btnClearLogin: $('#btn-clear-login'),
  setSpellcheck: $('#set-spellcheck'),
  spellLangs: $('#spellcheck-langs'),
  spellLangsField: $('#spellcheck-langs-field'),
  btnCloseSettings: $('#btn-close-settings'),
  btnCancelSettings: $('#btn-cancel-settings'),
  btnAppSettings: $('#btn-app-settings'),
  modalAppSettings: $('#modal-app-settings'),
  formAppSettings: $('#form-app-settings'),
  setStartMaximized: $('#set-start-maximized'),
  setHibernationStrategy: $('#set-hibernation-strategy'),
  setEnableTray: $('#set-enable-tray'),
  setCloseToTray: $('#set-close-to-tray'),
  setMinimizeToTray: $('#set-minimize-to-tray'),
  trayOptions: $('#tray-options'),
  btnCloseAppSettings: $('#btn-close-app-settings'),
  btnCancelAppSettings: $('#btn-cancel-app-settings'),
  modalQuickSwitch: $('#modal-quick-switch'),
  quickSwitchInput: $('#quick-switch-input'),
  quickSwitchList: $('#quick-switch-list'),
  btnCloseQuickSwitch: $('#btn-close-quick-switch'),
  btnDnd: $('#btn-dnd'),
  navBar: $('#nav-bar'),
  navBack: $('#nav-back'),
  navForward: $('#nav-forward'),
  navReload: $('#nav-reload'),
  navHome: $('#nav-home'),
  navUrl: $('#nav-url'),
  findBar: $('#find-bar'),
  findInput: $('#find-input'),
  findCount: $('#find-count'),
  findPrev: $('#find-prev'),
  findNext: $('#find-next'),
  findClose: $('#find-close'),
  noticeBar: $('#notice-bar'),
  noticeText: $('#notice-text'),
  noticeActions: $('#notice-actions'),
  disabledView: $('#disabled-view'),
  disabledName: $('#disabled-name'),
  btnEnableService: $('#btn-enable-service'),
  toast: $('#toast'),
  downloadsBar: $('#downloads-bar'),
  downloadsList: $('#downloads-list'),
  btnClearDownloads: $('#btn-clear-downloads'),
  setHideContent: $('#set-hide-content'),
  setWorkHours: $('#set-work-hours'),
  workHoursFields: $('#work-hours-fields'),
  setWorkStart: $('#set-work-start'),
  setWorkEnd: $('#set-work-end'),
  setOpenAtLogin: $('#set-open-at-login'),
  setShowNavBar: $('#set-show-nav-bar'),
  setAskDownload: $('#set-ask-download'),
  setHideContentGlobal: $('#set-hide-content-global'),
  btnExportConfig: $('#btn-export-config'),
  btnImportConfig: $('#btn-import-config'),
};

let state = {
  services: [],
  activeServiceId: null,
  badges: {},
  splits: [],
  settings: { hibernationStrategy: 300 },
  recipeBadgeIds: new Set(),
  silencedIds: new Set(),
};
let presets = [];
/** Page a hibernated service was on, so it wakes up there instead of at its home URL. */
const lastUrls = new Map();
/** URL to open when the service's webview is created (link routed from another service). */
const pendingUrls = new Map();
/** @type {Map<string, { times: number[], timer: ReturnType<typeof setTimeout> | null }>} */
const recovery = new Map();
/** Services the background loader already handled (avoid re-creating hibernated ones). */
const backgroundLoaded = new Set();
let backgroundReady = false;
let backgroundRunning = false;
let toastTimer = null;
let settingsServiceId = null;
let settingsIconId = '';
let availableLanguages = [];
let overlayCount = 0;
const svgCache = new Map();
const lastUsedAt = new Map();
/** @type {Map<string, boolean>} */
const mediaPlaying = new Map();
let iconSearchTimer = null;
let iconSearchSeq = 0;
let resizingSplit = false;
let quickSwitchIndex = 0;
/** Service whose page the find bar is searching (null = closed). */
let findServiceId = null;

function hibernateAfterMs() {
  const sec = Number(state.settings?.hibernationStrategy);
  if (Number.isFinite(sec) && sec > 0) return sec * 1000;
  return DEFAULT_HIBERNATE_MS;
}

/** WhatsApp/Gmail-style unread from document title — strip bidi marks that break ^\(N\). */
function unreadFromTitle(title) {
  const cleaned = String(title || '')
    .replace(/^[\s\u200E\u200F\u202A-\u202E\u2066-\u2069]+/, '')
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');
  const leading = cleaned.match(/^\((\d+)\+?\)/);
  if (leading) return Math.min(99, parseInt(leading[1], 10));
  // Gmail: "Inbox (3) - …" / "Caixa de entrada (3) - …"
  const folder = cleaned.match(/^[^-=]{0,80}?\((\d+)\+?\)\s*[-–—]/);
  if (folder) return Math.min(99, parseInt(folder[1], 10));
  return 0;
}

function applyTitleBadge(serviceId, title) {
  if (!serviceId) return;
  // Main ignores title counts once the service's recipe has reported.
  setBadgeCount(serviceId, unreadFromTitle(title));
}

function formatBadge(n) {
  const count = Number(n) || 0;
  if (count <= 0) return '';
  if (count > 99) return '99+';
  return String(count);
}

function initials(name) {
  const parts = String(name || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function tintSvg(svg) {
  let out = String(svg || '');
  out = out.replace(/fill="(?!none)[^"]*"/gi, 'fill="currentColor"');
  out = out.replace(/stroke="(?!none)[^"]*"/gi, 'stroke="currentColor"');
  if (!/fill=/.test(out)) out = out.replace(/<svg\b([^>]*)>/i, '<svg$1 fill="currentColor">');
  return out;
}

async function loadIconsSvg(iconIds) {
  const missing = iconIds.filter((id) => id && !svgCache.has(id));
  if (missing.length) {
    const map = await window.orbit.getIconsSvg(missing);
    for (const [id, svg] of Object.entries(map || {})) {
      if (svg) svgCache.set(id, svg);
    }
  }
  const out = {};
  for (const id of iconIds) {
    if (svgCache.has(id)) out[id] = svgCache.get(id);
  }
  return out;
}

async function renderIconHtml(iconId, fallback) {
  if (!iconId) return fallback;
  try {
    const map = await loadIconsSvg([iconId]);
    return map[iconId] ? tintSvg(map[iconId]) : fallback;
  } catch {
    return fallback;
  }
}

function pushOverlay() {
  overlayCount += 1;
  document.body.classList.add('is-overlay');
  window.orbit.setOverlay(true).catch(() => {});
}

function popOverlay() {
  overlayCount = Math.max(0, overlayCount - 1);
  if (overlayCount === 0) {
    document.body.classList.remove('is-overlay');
    window.orbit.setOverlay(false).catch(() => {});
  }
}

function touch(serviceId) {
  if (serviceId) lastUsedAt.set(serviceId, Date.now());
}

function profileOf(service) {
  return service?.profileId || service?.id;
}

function getWebview(serviceId) {
  return els.viewsRoot.querySelector(`webview[data-service-id="${serviceId}"]`);
}

/**
 * The split `serviceId` belongs to (several can exist; a service is in at most one).
 * @returns {{ ids: string[], ratio: number, rowRatio: number } | null}
 */
function splitOf(serviceId) {
  const split = (state.splits || []).find(
    (s) => Array.isArray(s?.ids) && s.ids.length >= 2 && s.ids.includes(serviceId)
  );
  if (!split) return null;
  return {
    ids: split.ids,
    ratio: Number(split.ratio) || 0.5,
    rowRatio: Number(split.rowRatio) || 0.5,
  };
}

/** The split on screen: the focused service's, if it has one. */
function splitIds() {
  return splitOf(state.activeServiceId);
}

/** In the split on screen. */
function isInSplit(serviceId) {
  return Boolean(splitIds()?.ids.includes(serviceId));
}

/** On screen right now: focused service, or both panes when split is visible. Never hibernate these. */
function isServiceInUse(serviceId) {
  if (!serviceId) return false;
  if (serviceId === state.activeServiceId) return true;
  return activeInSplit() && isInSplit(serviceId);
}

function shouldKeepLoaded(service, now = Date.now()) {
  // In use → never unload.
  if (isServiceInUse(service.id)) return true;
  // Already mounted: keep warm (unless hibernate grace expired). Never pre-create unused services.
  if (!getWebview(service.id)) return false;
  if (mediaPlaying.get(service.id)) return true;
  if (!service.hibernate) return true;
  const last = lastUsedAt.get(service.id) || service.createdAt || now;
  return now - last < hibernateAfterMs();
}

function createWebview(service) {
  let webview = getWebview(service.id);
  if (webview) return webview;

  const startUrl = pendingUrls.get(service.id) || lastUrls.get(service.id) || service.url;
  pendingUrls.delete(service.id);
  lastUrls.delete(service.id);

  webview = document.createElement('webview');
  webview.dataset.serviceId = service.id;
  webview.className = 'service-webview is-hidden';
  webview.setAttribute('partition', `persist:orbit-${profileOf(service)}`);
  webview.setAttribute('allowpopups', 'false');
  webview.setAttribute(
    'webpreferences',
    'contextIsolation=yes, nativeWindowOpen=yes, backgroundThrottling=yes'
  );
  if (service.userAgent) webview.setAttribute('useragent', service.userAgent);
  webview.src = startUrl;

  const syncBadgeFromWebview = (title) => {
    const t = title || (typeof webview.getTitle === 'function' ? webview.getTitle() : '');
    applyTitleBadge(service.id, t);
  };
  webview.addEventListener('page-title-updated', (e) => {
    syncBadgeFromWebview(e.title);
  });
  webview.addEventListener('did-finish-load', () => {
    syncBadgeFromWebview();
    applyWebviewMute(webview, service);
  });
  webview.addEventListener('dom-ready', () => {
    syncBadgeFromWebview();
    applyWebviewMute(webview, service);
  });
  webview.addEventListener('did-attach', () => {
    try {
      window.orbit.registerWebview(service.id, webview.getWebContentsId()).catch(() => {});
    } catch {
      /* not attached yet */
    }
  });
  for (const evt of ['did-navigate', 'did-navigate-in-page', 'did-stop-loading']) {
    webview.addEventListener(evt, updateNavBar);
  }
  webview.addEventListener('did-fail-load', (e) => {
    if (!e.isMainFrame || e.errorCode === ERR_ABORTED) return;
    scheduleRecovery(service.id);
  });
  webview.addEventListener('found-in-page', (e) => {
    if (findServiceId === service.id) showFindResult(e.result);
  });
  webview.addEventListener('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isInPlace && findServiceId === service.id) closeFind();
  });
  webview.addEventListener('render-process-gone', () => scheduleRecovery(service.id));

  // External links: handled in main via setWindowOpenHandler + will-navigate.

  els.viewsRoot.appendChild(webview);
  if (els.splitDivider) els.viewsRoot.appendChild(els.splitDivider);
  if (els.splitDividerRow) els.viewsRoot.appendChild(els.splitDividerRow);
  applyWebviewMute(webview, service);
  keepPaneSize(webview);
  return webview;
}

function applyWebviewMute(webview, service) {
  if (!webview || !service) return;
  // DND / outside work hours: silence background services, keep the one on screen audible.
  const silenced = state.silencedIds.has(service.id) && !isServiceInUse(service.id);
  try {
    if (typeof webview.setAudioMuted === 'function') {
      webview.setAudioMuted(Boolean(service.muted) || silenced);
    }
  } catch {
    /* ignore */
  }
}

function refreshMutes() {
  for (const service of state.services) applyWebviewMute(getWebview(service.id), service);
}

function rememberPage(serviceId, webview) {
  try {
    const url = webview.getURL();
    if (/^https?:/i.test(url)) lastUrls.set(serviceId, url);
  } catch {
    /* not attached */
  }
}

/** Unloads unless on screen or playing media. Hibernation keeps the page for the next wake-up. */
function destroyWebview(serviceId, { keepPage = true } = {}) {
  if (isServiceInUse(serviceId)) return;
  if (mediaPlaying.get(serviceId)) return;
  const webview = getWebview(serviceId);
  if (!webview) return;
  if (keepPage) rememberPage(serviceId, webview);
  webview.remove();
}

/** Crashes and failed loads (offline, DNS) retry with backoff; gives up after 5 tries in 10 min. */
function scheduleRecovery(serviceId) {
  const entry = recovery.get(serviceId) || { times: [], timer: null };
  recovery.set(serviceId, entry);
  if (entry.timer) return;
  const now = Date.now();
  entry.times = entry.times.filter((t) => now - t < RECOVERY_WINDOW_MS);
  if (entry.times.length >= RECOVERY_DELAYS_MS.length) return;
  const delay = RECOVERY_DELAYS_MS[entry.times.length];
  entry.times.push(now);
  entry.timer = setTimeout(() => {
    entry.timer = null;
    try {
      getWebview(serviceId)?.reload();
    } catch {
      /* gone */
    }
  }, delay);
}

function recoverNow() {
  for (const [serviceId, entry] of recovery) {
    if (!entry.timer) continue;
    clearTimeout(entry.timer);
    entry.timer = null;
    try {
      getWebview(serviceId)?.reload();
    } catch {
      /* gone */
    }
  }
}

function waitForLoad(webview, timeoutMs) {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      webview.removeEventListener('did-stop-loading', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    webview.addEventListener('did-stop-loading', done);
  });
}

/**
 * Loads non-hibernating services one at a time, in sidebar order, so badges and notifications
 * work without opening each one — and without the CPU/RAM spike of loading all at once.
 */
async function loadInBackground() {
  if (!backgroundReady || backgroundRunning) return;
  backgroundRunning = true;
  try {
    for (;;) {
      const next = state.services.find(
        (s) => !s.disabled && !s.hibernate && !backgroundLoaded.has(s.id) && !getWebview(s.id)
      );
      if (!next) break;
      backgroundLoaded.add(next.id);
      const webview = createWebview(next);
      applyBackgroundThrottling(webview, !isServiceInUse(next.id));
      await waitForLoad(webview, BACKGROUND_LOAD_TIMEOUT_MS);
    }
  } finally {
    backgroundRunning = false;
  }
}

/** @type {Map<string, number>} when each webview last left the screen */
const hiddenAt = new Map();
let revealSeq = 0;

function setWebviewVisible(serviceId, visible) {
  const webview = getWebview(serviceId);
  if (!webview) return;
  if (!visible && webview.classList.contains('is-active')) hiddenAt.set(serviceId, Date.now());
  webview.classList.toggle('is-active', visible);
  webview.classList.toggle('is-hidden', !visible);
  delete webview.dataset.splitSlot;
}

function activeInSplit() {
  return isInSplit(state.activeServiceId);
}

/** Pane geometry lives in CSS (`.split-nN > [data-split-slot]`), driven by these vars. */
function setSplitGeometry(el, count, ratio, rowRatio) {
  el.classList.remove('split-n2', 'split-n3', 'split-n4');
  if (count >= 2) el.classList.add(`split-n${count}`);
  el.style.setProperty('--split-ratio', String(ratio));
  el.style.setProperty('--split-row', String(rowRatio));
}

/** Width and height of pane `slot` as fractions of the stage (same layouts as the CSS). */
function paneSize(slot, count, ratio, rowRatio) {
  const left = count === 4 ? slot % 2 === 0 : slot === 0;
  const w = left ? ratio : 1 - ratio;
  if (count === 2 || (count === 3 && slot === 0)) return { w, h: 1 };
  const top = count === 4 ? slot < 2 : slot === 1;
  return { w, h: top ? rowRatio : 1 - rowRatio };
}

/**
 * Off screen, a split member keeps its pane size: back in the split it would otherwise be
 * resized from full stage and repaint, flashing the empty stage.
 */
function keepPaneSize(node) {
  const split = splitOf(node.dataset.serviceId);
  if (!split || node.classList.contains('is-active')) {
    node.style.width = '';
    node.style.height = '';
    return;
  }
  const slot = split.ids.indexOf(node.dataset.serviceId);
  const { w, h } = paneSize(slot, split.ids.length, split.ratio, split.rowRatio);
  node.style.width = `${w * 100}%`;
  node.style.height = `${h * 100}%`;
}

function applySplitLayout() {
  const split = splitIds();
  const showSplit = activeInSplit();
  const count = showSplit ? split.ids.length : 0;
  els.viewsRoot.classList.toggle('is-split', showSplit);
  setSplitGeometry(els.viewsRoot, count, split?.ratio ?? 0.5, split?.rowRatio ?? 0.5);
  if (els.splitDivider) els.splitDivider.hidden = !showSplit;
  if (els.splitDividerRow) els.splitDividerRow.hidden = count < 3;

  for (const node of els.viewsRoot.querySelectorAll('webview')) {
    const slot = showSplit ? split.ids.indexOf(node.dataset.serviceId) : -1;
    if (slot === -1) {
      delete node.dataset.splitSlot;
      keepPaneSize(node);
      continue;
    }
    node.style.width = '';
    node.style.height = '';
    node.dataset.splitSlot = String(slot);
    node.classList.add('is-active');
    node.classList.remove('is-hidden');
  }
}

function setBadgeCount(serviceId, count) {
  const n = Math.max(0, Number(count) || 0);
  if ((state.badges[serviceId] || 0) === n) return;
  // Main decides (recipe may own this badge); apply its answer, not the title guess.
  window.orbit
    .setBadges({ [serviceId]: n })
    .then((badges) => {
      if (badges && typeof badges === 'object') applyBadges(badges);
    })
    .catch(() => {});
}

/** Resolves once the guest has run two frames, i.e. it has painted again. */
function guestRepainted(webview) {
  try {
    return webview.executeJavaScript(
      'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'
    );
  } catch {
    return Promise.resolve();
  }
}

/** Where each on-screen webview sits, relative to the stage. */
function shownRects() {
  const root = els.viewsRoot.getBoundingClientRect();
  const rects = new Map();
  for (const el of els.viewsRoot.querySelectorAll('webview.is-active')) {
    const r = el.getBoundingClientRect();
    rects.set(el, { left: r.left - root.left, top: r.top - root.top, w: r.width, h: r.height });
  }
  return rects;
}

function clearStaging() {
  for (const el of els.viewsRoot.querySelectorAll('.is-leaving, .is-preparing')) {
    el.classList.remove('is-leaving', 'is-preparing');
    if (el.dataset.pinned) {
      delete el.dataset.pinned;
      el.style.left = '';
      el.style.top = '';
      keepPaneSize(el);
    }
  }
}

/**
 * Webviews coming on screen may need a repaint first (several split panes at once, or a heavy
 * page hidden for a while), which flashes the empty stage. Keep what was on screen pinned on
 * top until the newcomers repaint in place underneath.
 */
function stageReveal(rectsBefore) {
  const seq = ++revealSeq;
  clearStaging();
  const shownNow = [...els.viewsRoot.querySelectorAll('webview.is-active')];
  const incoming = shownNow.filter((el) => !rectsBefore.has(el));
  const leaving = [...rectsBefore.keys()].filter((el) => el.isConnected && !shownNow.includes(el));
  if (!incoming.length || !leaving.length) return;
  // Into or out of a split: always. Single to single: only after a long time hidden.
  if (!activeInSplit() && leaving.length === 1) {
    const since = hiddenAt.get(state.activeServiceId);
    if (!since || Date.now() - since < STAGED_REVEAL_AFTER_MS) return;
  }

  for (const el of incoming) el.classList.add('is-preparing');
  for (const el of leaving) {
    const r = rectsBefore.get(el);
    el.dataset.pinned = '1';
    el.style.left = `${r.left}px`;
    el.style.top = `${r.top}px`;
    el.style.width = `${r.w}px`;
    el.style.height = `${r.h}px`;
    el.classList.add('is-leaving');
  }
  const done = () => {
    if (seq === revealSeq) clearStaging();
  };
  Promise.race([
    Promise.all(incoming.map(guestRepainted)),
    new Promise((r) => setTimeout(r, STAGED_REVEAL_MAX_MS)),
  ]).then(done, done);
}

function syncWebviews() {
  const ids = new Set(state.services.map((s) => s.id));
  const now = Date.now();
  const split = splitIds();
  const rectsBefore = shownRects();

  for (const node of [...els.viewsRoot.querySelectorAll('webview')]) {
    if (!ids.has(node.dataset.serviceId)) node.remove();
  }

  const showSplit = activeInSplit();
  for (const service of state.services) {
    if (isServiceInUse(service.id)) touch(service.id);
  }

  for (const service of state.services) {
    if (service.disabled) {
      destroyWebview(service.id, { keepPage: false });
      // destroyWebview refuses while on screen; a disabled service must go regardless.
      getWebview(service.id)?.remove();
      continue;
    }
    const inSplit = Boolean(split?.ids.includes(service.id));
    const wantVisible = showSplit ? inSplit : service.id === state.activeServiceId;
    // Create on demand when in use; keep already-mounted ones via shouldKeepLoaded.
    if (wantVisible || shouldKeepLoaded(service, now)) {
      const webview = createWebview(service);
      applyBackgroundThrottling(webview, !wantVisible);
      if (showSplit) {
        // Split members are positioned by applySplitLayout — don't strip classes here.
        if (!inSplit) setWebviewVisible(service.id, false);
      } else {
        setWebviewVisible(service.id, service.id === state.activeServiceId);
      }
    } else {
      destroyWebview(service.id);
    }
  }

  applySplitLayout();
  stageReveal(rectsBefore);
  refreshMutes();
  updateDisabledView();
  updateNavBar();
  if (findServiceId && (!isServiceInUse(findServiceId) || !getWebview(findServiceId))) closeFind();
}

function findWebview() {
  return findServiceId ? getWebview(findServiceId) : null;
}

function runFind({ forward = true, again = false } = {}) {
  const webview = findWebview();
  const text = els.findInput.value;
  if (!webview) return;
  try {
    if (!text) {
      webview.stopFindInPage('clearSelection');
      els.findCount.textContent = '';
      return;
    }
    webview.findInPage(text, { forward, findNext: !again });
  } catch {
    /* not ready */
  }
}

function showFindResult(result) {
  if (!result || !els.findInput.value) return;
  els.findCount.textContent = result.matches
    ? `${result.activeMatchOrdinal}/${result.matches}`
    : 'Nenhum resultado';
}

function openFind(serviceId) {
  if (document.body.classList.contains('is-overlay')) return;
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc || svc.disabled || !getWebview(serviceId)) return;
  if (findServiceId && findServiceId !== serviceId) closeFind({ refocus: false });
  findServiceId = serviceId;
  els.findBar.hidden = false;
  els.findInput.focus();
  els.findInput.select();
  if (els.findInput.value) runFind();
}

function closeFind({ refocus = true } = {}) {
  const webview = findWebview();
  findServiceId = null;
  els.findBar.hidden = true;
  els.findCount.textContent = '';
  if (!webview) return;
  try {
    webview.stopFindInPage('keepSelection');
    if (refocus) webview.focus();
  } catch {
    /* gone */
  }
}

function setupFindBar() {
  els.findInput.addEventListener('input', () => runFind());
  els.findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runFind({ forward: !e.shiftKey, again: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFind();
    }
  });
  els.findNext.addEventListener('click', () => runFind({ again: true }));
  els.findPrev.addEventListener('click', () => runFind({ forward: false, again: true }));
  els.findClose.addEventListener('click', () => closeFind());
  window.orbit.onFind((serviceId) => openFind(serviceId));
}

function activeService() {
  return state.services.find((s) => s.id === state.activeServiceId) || null;
}

function updateDisabledView() {
  const svc = activeService();
  const show = Boolean(svc?.disabled) && !activeInSplit();
  els.disabledView.hidden = !show;
  if (show) els.disabledName.textContent = svc.name;
}

function navWebview() {
  const svc = activeService();
  return svc && !svc.disabled ? getWebview(svc.id) : null;
}

function updateNavBar() {
  const show = Boolean(state.settings?.showNavBar) && state.services.length > 0;
  els.navBar.hidden = !show;
  if (!show) return;
  const webview = navWebview();
  let url = '';
  let back = false;
  let forward = false;
  if (webview) {
    try {
      url = webview.getURL();
      back = webview.canGoBack();
      forward = webview.canGoForward();
    } catch {
      /* not ready */
    }
  }
  els.navUrl.textContent = url;
  els.navUrl.title = url;
  els.navBack.disabled = !back;
  els.navForward.disabled = !forward;
  els.navReload.disabled = !webview;
  els.navHome.disabled = !webview;
}

function setupNavBar() {
  const run = (fn) => {
    const webview = navWebview();
    if (!webview) return;
    try {
      fn(webview);
    } catch {
      /* not ready */
    }
  };
  els.navBack.addEventListener('click', () => run((w) => w.goBack()));
  els.navForward.addEventListener('click', () => run((w) => w.goForward()));
  els.navReload.addEventListener('click', () => run((w) => w.reload()));
  els.navHome.addEventListener('click', () =>
    run((w) => w.loadURL(activeService().url).catch(() => {}))
  );
}

function isDndActive() {
  const until = Number(state.settings?.dndUntil) || 0;
  return until === -1 || until > Date.now();
}

function updateDndButton() {
  const active = isDndActive();
  els.btnDnd.classList.toggle('is-active', active);
  const until = Number(state.settings?.dndUntil) || 0;
  let title = 'Não perturbe';
  if (active && until === -1) title = 'Não perturbe: ativo até você reativar';
  else if (active) {
    const when = new Date(until).toLocaleString('pt-BR', {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    title = `Não perturbe até ${when}`;
  }
  els.btnDnd.title = title;
  els.btnDnd.setAttribute('aria-label', title);
}

function showToast(text) {
  els.toast.textContent = text;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 1500);
}

function hideNotice() {
  els.noticeBar.hidden = true;
  els.noticeActions.innerHTML = '';
}

function noticeButton(label, onClick, primary = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `${primary ? 'primary-btn' : 'ghost-btn'} small`;
  btn.textContent = label;
  btn.addEventListener('click', () => {
    hideNotice();
    onClick?.();
  });
  return btn;
}

function showMemoryWarning({ serviceId, mb }) {
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc) return;
  const gb = (mb / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  els.noticeText.textContent = `${svc.name} está usando ${gb} GB de memória.`;
  els.noticeActions.innerHTML = '';
  els.noticeActions.append(noticeButton('Recarregar', () => getWebview(serviceId)?.reload(), true));
  if (!isServiceInUse(serviceId)) {
    els.noticeActions.append(noticeButton('Hibernar agora', () => destroyWebview(serviceId)));
  }
  els.noticeActions.append(noticeButton('Ignorar'));
  els.noticeBar.hidden = false;
}

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${(v / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function downloadStatus(d) {
  if (d.state === 'completed') return 'Concluído';
  if (d.state === 'cancelled') return 'Cancelado';
  if (d.state === 'interrupted') return 'Falhou';
  const size = d.total
    ? `${formatBytes(d.received)} / ${formatBytes(d.total)}`
    : formatBytes(d.received);
  return d.state === 'paused' ? `Pausado · ${size}` : size;
}

function downloadAction(label, onClick, muted = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'link-btn' + (muted ? ' muted' : '');
  btn.textContent = label;
  btn.addEventListener('click', onClick);
  return btn;
}

function renderDownloads(list) {
  const items = Array.isArray(list) ? list : [];
  els.downloadsBar.hidden = items.length === 0;
  els.downloadsList.innerHTML = '';
  for (const d of [...items].reverse()) {
    const active = d.state === 'progressing' || d.state === 'paused';
    const item = document.createElement('div');
    item.className = 'download-item';

    const head = document.createElement('div');
    head.className = 'download-head';
    const name = document.createElement('span');
    name.className = 'download-name';
    name.textContent = d.filename;
    name.title = d.savePath;
    const status = document.createElement('span');
    status.className = 'download-status';
    status.textContent = downloadStatus(d);
    head.append(name, status);
    item.append(head);

    if (active) {
      const bar = document.createElement('div');
      bar.className = 'download-progress';
      const fill = document.createElement('span');
      fill.style.width = d.total ? `${Math.round((d.received / d.total) * 100)}%` : '30%';
      bar.append(fill);
      item.append(bar);
    }

    const actions = document.createElement('div');
    actions.className = 'download-actions';
    if (active) {
      actions.append(downloadAction('Cancelar', () => window.orbit.cancelDownload(d.id)));
    } else {
      if (d.state === 'completed') {
        actions.append(
          downloadAction('Abrir', () => window.orbit.openDownload(d.id)),
          downloadAction('Mostrar na pasta', () => window.orbit.showDownload(d.id))
        );
      }
      actions.append(downloadAction('Dispensar', () => window.orbit.dismissDownload(d.id), true));
    }
    item.append(actions);
    els.downloadsList.append(item);
  }
}

function openUrlInService({ serviceId, url }) {
  if (!serviceId || !url) return;
  const webview = getWebview(serviceId);
  if (!webview) {
    pendingUrls.set(serviceId, url);
    return;
  }
  try {
    webview.loadURL(url).catch(() => {});
  } catch {
    // Not dom-ready yet: replacing src still navigates.
    webview.src = url;
  }
}

/** Strip Electron's "Error invoking remote method 'x': Error:" prefix from IPC errors. */
function ipcErrorMessage(err, fallback) {
  const raw = String(err?.message || '');
  return raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '') || fallback;
}

function applyBackgroundThrottling(webview, throttle) {
  if (!webview) return;
  try {
    if (typeof webview.setBackgroundThrottling === 'function') {
      webview.setBackgroundThrottling(Boolean(throttle));
      return;
    }
  } catch {
    /* ignore */
  }
}

function updateSplitFocus(activeId) {
  for (const pair of els.list.querySelectorAll('.service-btn.is-split-pair')) {
    const inSplit = unitIds(pair).includes(activeId);
    pair.classList.toggle('active', inSplit);
    for (const half of pair.querySelectorAll('.split-half')) {
      half.classList.toggle('is-focused', inSplit && half.dataset.id === activeId);
    }
  }
  for (const btn of els.list.querySelectorAll('.service-btn[data-id]')) {
    btn.classList.toggle('active', btn.dataset.id === activeId);
  }
}

function runMaintenance() {
  updateDndButton();
  const now = Date.now();
  const limit = hibernateAfterMs();
  for (const service of state.services) {
    if (!service.hibernate) continue;
    if (isServiceInUse(service.id)) continue;
    if (mediaPlaying.get(service.id)) continue;
    const last = lastUsedAt.get(service.id) || service.createdAt || now;
    if (now - last >= limit && getWebview(service.id)) {
      destroyWebview(service.id);
    }
  }
}

function pollWebviewBadges() {
  for (const node of els.viewsRoot.querySelectorAll('webview[data-service-id]')) {
    try {
      if (typeof node.getTitle !== 'function') continue;
      applyTitleBadge(node.dataset.serviceId, node.getTitle());
    } catch {
      /* webview not ready */
    }
  }
}

function bindServiceTarget(el, serviceId) {
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    touch(serviceId);
    // Optimistic focus for split partners — keep left bar while IPC runs.
    if (isInSplit(serviceId)) {
      state.activeServiceId = serviceId;
      updateSplitFocus(serviceId);
    }
    window.orbit.selectService(serviceId).catch((err) => {
      alert(err?.message || 'Falha ao abrir serviço');
    });
  });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    handleContextMenu(serviceId, e.clientX, e.clientY);
  });
}

const SPLIT_SLOT_NAMES = {
  2: ['esquerda', 'direita'],
  3: ['esquerda', 'direita em cima', 'direita embaixo'],
  4: ['esquerda em cima', 'direita em cima', 'esquerda embaixo', 'direita embaixo'],
};

function createHalf(service, slot, count, focused) {
  const half = document.createElement('span');
  half.className = 'split-half' + (focused ? ' is-focused' : '');
  half.dataset.id = service.id;
  half.dataset.splitSlot = String(slot);
  half.draggable = true;
  half.style.setProperty('--svc-color', service.color || '#6B7280');
  half.title = `${service.name} (${SPLIT_SLOT_NAMES[count]?.[slot] || ''})`;
  half.setAttribute('role', 'button');
  half.tabIndex = -1;

  const color = service.color || '#6B7280';
  const badge = formatBadge(state.badges[service.id]);
  half.innerHTML =
    `<span class="service-dot" style="color:${color}">${initials(service.name)}</span>` +
    (badge ? `<span class="service-badge">${badge}</span>` : '') +
    (service.hibernate ? `<span class="service-hibernate">${HIBERNATE_ICON}</span>` : '');

  if (service.iconId) {
    renderIconHtml(service.iconId, initials(service.name)).then((html) => {
      const live = els.list.querySelector(`.split-half[data-id="${service.id}"] .service-dot`);
      if (live) live.innerHTML = html;
    });
  }

  bindServiceTarget(half, service.id);
  return half;
}

/** One sidebar control for the whole split, drawn in the same 2 / 3 / 4-pane layout as the stage. */
function createSplitPairButton(split) {
  const members = split.ids.map((id) => state.services.find((s) => s.id === id));
  if (members.some((s) => !s)) return null;

  const focused = split.ids.includes(state.activeServiceId);
  const btn = document.createElement('div');
  btn.className = `service-btn is-split-pair split-n${members.length}` + (focused ? ' active' : '');
  btn.setAttribute('role', 'group');
  btn.setAttribute('aria-label', `Split: ${members.map((s) => s.name).join(', ')}`);
  btn.title = members.map((s) => s.name).join(' | ');
  btn.dataset.splitIds = split.ids.join(',');

  members.forEach((svc, slot) => {
    btn.append(createHalf(svc, slot, members.length, state.activeServiceId === svc.id));
  });
  // Clicks on the lines between panes land here: open the split on its last-used pane.
  btn.addEventListener('click', () => {
    if (split.ids.includes(state.activeServiceId)) return;
    const id = [...split.ids].sort(
      (a, b) => (lastUsedAt.get(b) || 0) - (lastUsedAt.get(a) || 0)
    )[0];
    btn.querySelector(`.split-half[data-id="${id}"]`)?.click();
  });
  return btn;
}

function createServiceButton(svc) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className =
    'service-btn' +
    (svc.id === state.activeServiceId ? ' active' : '') +
    (svc.disabled ? ' is-disabled' : '');
  btn.style.setProperty('--svc-color', svc.color || '#6B7280');
  btn.title = svc.disabled
    ? `${svc.name} (desativado)`
    : svc.hibernate
      ? `${svc.name} (hiberna)`
      : svc.name;
  btn.dataset.id = svc.id;
  const badge = formatBadge(state.badges[svc.id]);
  const color = svc.color || '#6B7280';
  btn.innerHTML =
    `<span class="service-dot" style="color:${color}">${initials(svc.name)}</span>` +
    (badge ? `<span class="service-badge">${badge}</span>` : '') +
    (svc.hibernate ? `<span class="service-hibernate">${HIBERNATE_ICON}</span>` : '');

  if (svc.iconId) {
    renderIconHtml(svc.iconId, initials(svc.name)).then((html) => {
      const live = els.list.querySelector(`.service-btn[data-id="${svc.id}"] .service-dot`);
      if (live) live.innerHTML = html;
    });
  }

  bindServiceTarget(btn, svc.id);
  return btn;
}

/** Ids a sidebar item stands for: one service, or every pane of the split. */
function unitIds(el) {
  return el.dataset.splitIds ? el.dataset.splitIds.split(',') : [el.dataset.id];
}

/** @type {string[] | null} */
let dragUnit = null;
/** The one service being dragged (a split pane's quadrant drags just that pane). */
let dragServiceId = null;

function serviceName(id) {
  return state.services.find((s) => s.id === id)?.name || '';
}

/**
 * Drop zones for the stage while a service is dragged from the sidebar, laid out like the
 * split they would produce. Zones without `ids` are shown but don't accept the drop.
 * @returns {{ count: number, zones: { slot: number, label: string, ids?: string[], current?: boolean, add?: boolean }[] } | null}
 */
function splitDropPlan() {
  const dragged = state.services.find((s) => s.id === dragServiceId);
  if (!dragged || dragged.disabled) return null;
  const split = splitIds();
  if (split && activeInSplit()) {
    const ids = split.ids;
    const from = ids.indexOf(dragged.id);
    if (from !== -1) {
      const zones = ids.map((id, slot) => {
        if (slot === from) return { slot, label: serviceName(id), current: true };
        const next = [...ids];
        next[slot] = dragged.id;
        next[from] = id;
        return { slot, label: `Trocar com ${serviceName(id)}`, ids: next };
      });
      return { count: ids.length, zones };
    }
    const zones = ids.map((id, slot) => {
      const next = [...ids];
      next[slot] = dragged.id;
      return { slot, label: `Substituir ${serviceName(id)}`, ids: next };
    });
    if (ids.length < SPLIT_MAX) {
      zones.push({
        slot: ids.length,
        label: 'Adicionar ao split',
        ids: [...ids, dragged.id],
        add: true,
      });
    }
    return { count: zones.length, zones };
  }
  // A pane of a split that isn't on screen: reorder it on the sidebar icon instead —
  // pairing it with the focused service here would break that split up.
  if (splitOf(dragged.id)) return null;
  const active = activeService();
  if (!active || active.disabled || active.id === dragged.id) return null;
  return {
    count: 2,
    zones: [
      { slot: 0, label: active.name, current: true },
      { slot: 1, label: 'Abrir em split', ids: [active.id, dragged.id], add: true },
    ],
  };
}

function showSplitDrop() {
  const plan = splitDropPlan();
  if (!plan || !els.splitDrop) return;
  const split = splitIds();
  setSplitGeometry(els.splitDrop, plan.count, split?.ratio ?? 0.5, split?.rowRatio ?? 0.5);
  els.splitDrop.innerHTML = '';
  const focusId = dragServiceId;
  for (const zone of plan.zones) {
    const el = document.createElement('div');
    el.className =
      'split-drop-zone' + (zone.current ? ' is-current' : '') + (zone.add ? ' is-add' : '');
    el.dataset.splitSlot = String(zone.slot);
    const label = document.createElement('span');
    label.textContent = zone.label;
    el.appendChild(label);
    if (zone.ids) {
      el.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        el.classList.add('is-over');
      });
      el.addEventListener('dragleave', () => el.classList.remove('is-over'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        endDrag();
        window.orbit.setSplit(zone.ids, focusId).catch(() => {});
      });
    }
    els.splitDrop.appendChild(el);
  }
  els.splitDrop.hidden = false;
}

function endDrag() {
  dragUnit = null;
  dragServiceId = null;
  clearDropMarks();
  for (const el of els.list.querySelectorAll('.is-dragging')) el.classList.remove('is-dragging');
  if (els.splitDrop) {
    els.splitDrop.hidden = true;
    els.splitDrop.innerHTML = '';
  }
}

function clearDropMarks() {
  for (const el of els.list.querySelectorAll('.drop-before, .drop-after, .is-swap-over')) {
    el.classList.remove('drop-before', 'drop-after', 'is-swap-over');
  }
}

/** A split pane dropped on another pane of the same sidebar icon: swap the two. */
function swapTarget(e) {
  const half = e.target.closest?.('.split-half');
  if (!half || !dragServiceId || !dragUnit || dragUnit.length < 2) return null;
  const id = half.dataset.id;
  if (id === dragServiceId || !dragUnit.includes(id)) return null;
  return half;
}

function swapPanes(targetId) {
  const ids = [...dragUnit];
  const from = ids.indexOf(dragServiceId);
  const to = ids.indexOf(targetId);
  if (from === -1 || to === -1) return;
  ids[from] = targetId;
  ids[to] = dragServiceId;
  const focusId = ids.includes(state.activeServiceId) ? state.activeServiceId : null;
  window.orbit.setSplit(ids, focusId).catch(() => {});
}

function dropTarget(e) {
  const el = e.target.closest?.('.service-btn');
  if (!el || !els.list.contains(el) || !dragUnit) return null;
  if (unitIds(el).some((id) => dragUnit.includes(id))) return null;
  const rect = el.getBoundingClientRect();
  return { el, after: e.clientY > rect.top + rect.height / 2 };
}

function setupListReorder() {
  els.list.addEventListener('dragstart', (e) => {
    const el = e.target.closest?.('.service-btn');
    if (!el) return;
    const pane = e.target.closest?.('.split-half');
    dragUnit = unitIds(el);
    dragServiceId = pane?.dataset.id || el.dataset.id || null;
    (pane || el).classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragUnit.join(','));
    showSplitDrop();
  });
  // The source button may be re-rendered mid-drag (broadcast), so clean up at document level.
  document.addEventListener('dragend', endDrag);
  els.list.addEventListener('dragover', (e) => {
    if (!dragUnit) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    const swap = swapTarget(e);
    if (swap) {
      swap.classList.add('is-swap-over');
      return;
    }
    const target = dropTarget(e);
    if (target) target.el.classList.add(target.after ? 'drop-after' : 'drop-before');
  });
  els.list.addEventListener('dragleave', (e) => {
    if (!els.list.contains(e.relatedTarget)) clearDropMarks();
  });
  els.list.addEventListener('drop', (e) => {
    if (!dragUnit) return;
    e.preventDefault();
    const swap = swapTarget(e);
    if (swap) {
      swapPanes(swap.dataset.id);
      endDrag();
      return;
    }
    const target = dropTarget(e);
    const moving = dragUnit;
    endDrag();
    if (!target) return;
    const units = [...els.list.querySelectorAll(':scope > .service-btn')]
      .map(unitIds)
      .filter((ids) => !ids.some((id) => moving.includes(id)));
    const targetFirst = unitIds(target.el)[0];
    const at = units.findIndex((ids) => ids[0] === targetFirst);
    units.splice(target.after ? at + 1 : at, 0, moving);
    const ids = units.flat();
    if (ids.length !== state.services.length) return;
    if (ids.every((id, i) => id === state.services[i].id)) return;
    window.orbit.reorderServices(ids).catch(() => {});
  });
}

function renderList() {
  els.list.innerHTML = '';
  const hasServices = state.services.length > 0;
  els.empty.hidden = hasServices;
  const inserted = new Set();

  for (const svc of state.services) {
    const split = splitOf(svc.id);
    if (split) {
      const key = split.ids.join(',');
      if (inserted.has(key)) continue;
      inserted.add(key);
      const pair = createSplitPairButton(split);
      if (pair) els.list.appendChild(pair);
      continue;
    }
    const btn = createServiceButton(svc);
    btn.draggable = true;
    els.list.appendChild(btn);
  }
}

function splitsKey(splits) {
  return (splits || []).map((s) => (s.ids || []).join(',')).join('|');
}

function applyState(next) {
  const prev = state;
  const nextServices = next.services || [];
  const nextSplits = Array.isArray(next.splits) ? next.splits : [];
  const nextActive = next.activeServiceId ?? null;
  const nextSettings = next.settings || prev.settings || { hibernationStrategy: 300 };
  const nextRecipeIds = new Set(next.recipeBadgeIds || [...prev.recipeBadgeIds]);
  const servicesSame =
    prev.services.length === nextServices.length &&
    prev.services.every((s, i) => {
      const n = nextServices[i];
      return (
        n &&
        s.id === n.id &&
        s.name === n.name &&
        s.color === n.color &&
        s.iconId === n.iconId &&
        s.hibernate === n.hibernate &&
        s.muted === n.muted &&
        s.disabled === n.disabled
      );
    });
  const splitsSame = splitsKey(prev.splits) === splitsKey(nextSplits);
  const prevSplit = splitOf(prev.activeServiceId);
  const onlyFocusChanged =
    servicesSame &&
    splitsSame &&
    Boolean(prevSplit) &&
    prev.activeServiceId !== nextActive &&
    prevSplit.ids.includes(nextActive);

  state = {
    services: nextServices,
    activeServiceId: nextActive,
    // Badges come from page titles / badges:updated — don't let config broadcasts wipe them.
    badges: prev.services.length === 0 ? { ...(next.badges || {}) } : { ...(prev.badges || {}) },
    splits: nextSplits,
    settings: nextSettings,
    recipeBadgeIds: nextRecipeIds,
    silencedIds: next.silencedIds ? new Set(next.silencedIds) : prev.silencedIds,
  };

  updateDndButton();

  if (onlyFocusChanged) {
    updateSplitFocus(nextActive);
    syncWebviews();
    return;
  }

  renderList();
  syncWebviews();
  loadInBackground();
}

function applyBadgeOn(host, serviceId) {
  if (!host) return;
  const label = formatBadge(state.badges[serviceId]);
  let el = host.querySelector(':scope > .service-badge');
  if (!label) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('span');
    el.className = 'service-badge';
    host.appendChild(el);
  }
  el.textContent = label;
}

function applyBadges(badges) {
  state.badges = badges || {};
  for (const btn of els.list.querySelectorAll('.service-btn[data-id]')) {
    applyBadgeOn(btn, btn.dataset.id);
  }
  for (const half of els.list.querySelectorAll('.split-half[data-id]')) {
    applyBadgeOn(half, half.dataset.id);
  }
}

async function handleContextMenu(serviceId, x, y) {
  // Native Menu.popup sits above <webview>; do not park the service off-screen
  // (that left the stage black while the menu was open).
  const action = await window.orbit.openServiceContextMenu(x, y, serviceId);
  if (!action) return;
  if (action === 'settings') await openSettings(serviceId);
  else if (action === 'split') await window.orbit.splitWith(serviceId);
  else if (action === 'unsplit') await window.orbit.clearSplit(serviceId);
  else if (action === 'split-remove') await window.orbit.removeFromSplit(serviceId);
  else if (action === 'reload') getWebview(serviceId)?.reload();
  else if (action === 'clear') {
    const svc = state.services.find((s) => s.id === serviceId);
    const others = state.services.filter(
      (s) => s.id !== serviceId && profileOf(s) === profileOf(svc)
    );
    const message = others.length
      ? `Este perfil é compartilhado com ${others.map((s) => s.name).join(', ')}. ` +
        'Limpar cookies e dados desloga todos. Continuar?'
      : 'Limpar cookies e dados deste perfil?';
    if (confirm(message)) {
      const affected = await window.orbit.clearServiceData(serviceId);
      for (const id of affected || [serviceId]) getWebview(id)?.reload();
    }
  } else if (action === 'disable' || action === 'enable') {
    await window.orbit.setServiceDisabled(serviceId, action === 'disable');
  } else if (action === 'remove') {
    if (confirm('Remover este serviço?')) {
      destroyWebview(serviceId, { keepPage: false });
      lastUrls.delete(serviceId);
      backgroundLoaded.delete(serviceId);
      await window.orbit.removeService(serviceId);
    }
  }
}

/** Column divider (all layouts) and row divider (3 and 4 panes). */
function setupSplitDivider() {
  const bind = (divider, axis) => {
    if (!divider) return;
    const key = axis === 'x' ? 'ratio' : 'rowRatio';
    const cssVar = axis === 'x' ? '--split-ratio' : '--split-row';

    const onMove = (e) => {
      if (!resizingSplit || !splitIds()) return;
      const rect = els.viewsRoot.getBoundingClientRect();
      const size = axis === 'x' ? rect.width : rect.height;
      if (size <= 0) return;
      const pos = axis === 'x' ? e.clientX - rect.left : e.clientY - rect.top;
      const value = Math.min(0.8, Math.max(0.2, pos / size));
      els.viewsRoot.style.setProperty(cssVar, String(value));
      const shown = splitIds();
      state.splits = state.splits.map((s) =>
        shown && s.ids.join(',') === shown.ids.join(',') ? { ...s, [key]: value } : s
      );
    };

    const onUp = () => {
      if (!resizingSplit) return;
      resizingSplit = false;
      els.viewsRoot.classList.remove('is-resizing', 'is-resizing-row');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const split = splitIds();
      if (split) {
        window.orbit
          .setSplitRatio({ ratio: split.ratio, rowRatio: split.rowRatio })
          .catch(() => {});
      }
    };

    divider.addEventListener('pointerdown', (e) => {
      if (!splitIds()) return;
      e.preventDefault();
      resizingSplit = true;
      els.viewsRoot.classList.add(axis === 'x' ? 'is-resizing' : 'is-resizing-row');
      divider.setPointerCapture?.(e.pointerId);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  };
  bind(els.splitDivider, 'x');
  bind(els.splitDividerRow, 'y');
}

async function loadPresets() {
  presets = await window.orbit.listPresets();
  els.preset.innerHTML = '';
  for (const p of presets) {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    els.preset.appendChild(opt);
  }
  syncPresetFields();
}

function syncPresetFields() {
  const p = presets.find((x) => x.id === els.preset.value);
  if (!p) return;
  const needsTeam = Boolean(p.hasTeamId);
  const needsUrl = Boolean(p.hasCustomUrl) || p.id === 'custom' || (!p.url && !needsTeam);
  if (els.teamIdField) els.teamIdField.hidden = !needsTeam;
  if (els.urlField) els.urlField.hidden = needsTeam && !needsUrl;
  if (els.url) {
    els.url.required = needsUrl || (!needsTeam && !p.url);
    if (!needsUrl && p.url) els.url.value = p.url;
  }
  if (needsTeam) {
    if (els.teamIdPrefix) els.teamIdPrefix.textContent = p.urlInputPrefix || '';
    if (els.teamIdSuffix) els.teamIdSuffix.textContent = p.urlInputSuffix || '';
    if (els.teamId) els.teamId.required = true;
  } else if (els.teamId) {
    els.teamId.required = false;
    els.teamId.value = '';
  }
  if (p.id !== 'custom' && !needsTeam && !p.hasCustomUrl) {
    els.name.value = p.name;
    els.url.value = p.url || '';
    els.color.value = p.color || '#6B7280';
  } else if (p.id !== 'custom') {
    els.name.value = p.name;
    els.color.value = p.color || '#6B7280';
    if (p.hasCustomUrl && !els.url.value) els.url.value = '';
  } else if (!els.url.value) {
    els.name.value = '';
    els.url.value = '';
  }
}

/** One option per existing profile; services sharing a partition are listed together. */
function renderShareProfileOptions() {
  if (!els.shareProfile) return;
  const groups = new Map();
  for (const svc of state.services) {
    const key = profileOf(svc);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(svc);
  }
  els.shareProfile.innerHTML = '';
  const isolated = document.createElement('option');
  isolated.value = '';
  isolated.textContent = 'Novo perfil isolado';
  els.shareProfile.appendChild(isolated);
  for (const members of groups.values()) {
    const opt = document.createElement('option');
    opt.value = members[0].id;
    opt.textContent = `Compartilhar com ${members.map((s) => s.name).join(', ')}`;
    els.shareProfile.appendChild(opt);
  }
  els.shareProfile.value = '';
  if (els.shareProfileField) els.shareProfileField.hidden = groups.size === 0;
}

async function openModal() {
  syncPresetFields();
  renderShareProfileOptions();
  pushOverlay();
  els.modal.showModal();
  els.name.focus();
}

function closeModal() {
  if (els.modal.open) els.modal.close();
}

els.modal.addEventListener('close', () => popOverlay());

async function updateSettingsPreview() {
  const name = els.setName.value.trim();
  const color = els.setColor.value || '#6B7280';
  els.setIconPreview.style.setProperty('--preview-color', color);
  els.setIconPreview.style.color = color;
  els.setIconPreview.innerHTML = settingsIconId
    ? await renderIconHtml(settingsIconId, initials(name || '?'))
    : initials(name || '?');
}

async function renderIconResults(iconIds) {
  els.iconResults.innerHTML = '';
  const svgs = await loadIconsSvg(iconIds);
  for (const id of iconIds) {
    const svg = svgs[id];
    if (!svg) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-result' + (id === settingsIconId ? ' is-selected' : '');
    btn.title = id;
    btn.innerHTML = tintSvg(svg);
    btn.addEventListener('click', async () => {
      settingsIconId = id;
      await updateSettingsPreview();
      closeIconPicker();
    });
    els.iconResults.appendChild(btn);
  }
}

async function runIconSearch(query) {
  const seq = ++iconSearchSeq;
  els.iconSearchStatus.textContent = query.trim() ? 'Buscando…' : 'Sugestões populares';
  try {
    const icons = await window.orbit.searchIcons(query);
    if (seq !== iconSearchSeq) return;
    await renderIconResults(icons);
    els.iconSearchStatus.textContent = query.trim()
      ? `${icons.length} resultado(s)`
      : 'Sugestões populares';
  } catch (err) {
    if (seq !== iconSearchSeq) return;
    els.iconSearchStatus.textContent = err?.message || 'Falha na busca';
  }
}

async function openIconPicker() {
  els.setIconSearch.value = '';
  await runIconSearch('');
  if (!els.modalIcons.open) {
    pushOverlay();
    els.modalIcons.showModal();
  }
  els.setIconSearch.focus();
}

function closeIconPicker() {
  if (els.modalIcons.open) els.modalIcons.close();
}

els.modalIcons.addEventListener('close', () => popOverlay());

function renderLangList(selected) {
  const selectedSet = new Set(selected || []);
  const langs = [...availableLanguages].sort((a, b) => {
    const pa = PREFERRED_LANGS.has(a) ? 0 : 1;
    const pb = PREFERRED_LANGS.has(b) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });
  els.spellLangs.innerHTML = '';
  for (const lang of langs) {
    const label = document.createElement('label');
    label.className = 'lang-item';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = lang;
    input.checked = selectedSet.has(lang);
    const span = document.createElement('span');
    span.textContent = lang;
    label.append(input, span);
    els.spellLangs.appendChild(label);
  }
}

function syncProxyFieldsVisibility() {
  if (els.proxyFields) els.proxyFields.hidden = !els.setProxyEnabled?.checked;
}

const CREDENTIALS_HINT =
  'Preenche usuário e senha quando o serviço pedir login de novo. ' +
  'A senha fica no cofre do sistema e não entra no backup.';

/** The form never receives the password: only the username and whether one is saved. */
async function loadCredentialsForm(serviceId) {
  let info = null;
  try {
    info = await window.orbit.getCredentialsSummary(serviceId);
  } catch {
    info = null;
  }
  const available = Boolean(info?.available);
  els.credentialsFields.hidden = !available;
  els.credentialsHint.textContent = available
    ? CREDENTIALS_HINT
    : info?.reason || 'O cofre de senhas do sistema não está disponível.';
  els.setLoginUser.value = info?.username || '';
  els.setLoginPassword.value = '';
  els.setLoginPassword.placeholder = info?.hasPassword
    ? '•••••••• (salva — deixe vazio para manter)'
    : 'Senha';
  els.btnClearLogin.hidden = !(info?.username || info?.hasPassword);
}

async function openSettings(serviceId) {
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc) return;
  settingsServiceId = serviceId;
  settingsIconId = svc.iconId || '';
  els.setName.value = svc.name || '';
  els.setColor.value = svc.color || '#6B7280';
  els.setHibernate.checked = Boolean(svc.hibernate);
  if (els.setMuted) els.setMuted.checked = Boolean(svc.muted);
  els.setLinksInServices.checked = svc.linksInServices !== false;
  els.setHideContent.checked = Boolean(svc.hideNotificationContent);
  els.setWorkHours.checked = Boolean(svc.workHoursEnabled);
  els.setWorkStart.value = svc.workStart || '09:00';
  els.setWorkEnd.value = svc.workEnd || '18:00';
  els.workHoursFields.hidden = !els.setWorkHours.checked;
  if (els.setProxyEnabled) els.setProxyEnabled.checked = Boolean(svc.proxyEnabled);
  if (els.setProxyHost) els.setProxyHost.value = svc.proxyHost || '';
  if (els.setProxyPort) els.setProxyPort.value = svc.proxyPort || '';
  if (els.setProxyUser) els.setProxyUser.value = svc.proxyUser || '';
  if (els.setProxyPassword) els.setProxyPassword.value = svc.proxyPassword || '';
  syncProxyFieldsVisibility();
  els.setSpellcheck.checked = svc.spellcheck !== false;
  await loadCredentialsForm(serviceId);
  await updateSettingsPreview();
  if (!availableLanguages.length) {
    availableLanguages = await window.orbit.listSpellcheckLanguages();
  }
  renderLangList(svc.spellcheckLanguages || ['pt-BR', 'en-US']);
  els.spellLangsField.hidden = !els.setSpellcheck.checked;
  pushOverlay();
  els.modalSettings.showModal();
  els.setName.focus();
}

function closeSettings() {
  closeIconPicker();
  if (els.modalSettings.open) els.modalSettings.close();
}

els.modalSettings.addEventListener('close', () => {
  closeIconPicker();
  settingsServiceId = null;
  popOverlay();
});

/** Close/minimize to tray only mean something while the tray is on. */
function updateTrayOptions() {
  els.trayOptions.hidden = !els.setEnableTray.checked;
}

function selectSettingsTab(dialog, panelId) {
  const tabs = [...dialog.querySelectorAll('.settings-tab')];
  const target = tabs.find((t) => t.dataset.panel === panelId) || tabs[0];
  if (!target) return;
  for (const tab of tabs) {
    const active = tab === target;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  for (const panel of dialog.querySelectorAll('.settings-panel')) {
    panel.hidden = panel.dataset.panel !== target.dataset.panel;
  }
  const scroller = dialog.querySelector('.settings-panels');
  if (scroller) scroller.scrollTop = 0;
  return target;
}

function setupSettingsTabs(dialog) {
  const nav = dialog.querySelector('.settings-nav');
  if (!nav) return;
  nav.addEventListener('click', (e) => {
    const tab = e.target.closest('.settings-tab');
    if (tab) selectSettingsTab(dialog, tab.dataset.panel);
  });
  nav.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const tabs = [...nav.querySelectorAll('.settings-tab')];
    const i = tabs.indexOf(nav.querySelector('.settings-tab.is-active'));
    const next = tabs[(i + step + tabs.length) % tabs.length];
    selectSettingsTab(dialog, next.dataset.panel)?.focus();
  });
  selectSettingsTab(dialog);
}

async function openAppSettings() {
  selectSettingsTab(els.modalAppSettings);
  const settings = await window.orbit.getSettings();
  els.setStartMaximized.checked = Boolean(settings?.startMaximized);
  if (els.setHibernationStrategy) {
    els.setHibernationStrategy.value = String(settings?.hibernationStrategy || 300);
  }
  if (els.setEnableTray) els.setEnableTray.checked = settings?.enableTray !== false;
  if (els.setCloseToTray) els.setCloseToTray.checked = settings?.closeToTray !== false;
  if (els.setMinimizeToTray) els.setMinimizeToTray.checked = Boolean(settings?.minimizeToTray);
  updateTrayOptions();
  els.setOpenAtLogin.checked = Boolean(settings?.openAtLogin);
  els.setShowNavBar.checked = Boolean(settings?.showNavBar);
  els.setAskDownload.checked = settings?.askDownloadLocation !== false;
  els.setHideContentGlobal.checked = Boolean(settings?.hideNotificationContent);
  pushOverlay();
  els.modalAppSettings.showModal();
}

function closeQuickSwitch() {
  if (els.modalQuickSwitch?.open) els.modalQuickSwitch.close();
}

function renderQuickSwitchList(filter = '') {
  if (!els.quickSwitchList) return;
  const q = String(filter || '')
    .trim()
    .toLowerCase();
  const items = state.services.filter(
    (s) =>
      !q ||
      String(s.name || '')
        .toLowerCase()
        .includes(q)
  );
  els.quickSwitchList.innerHTML = '';
  quickSwitchIndex = Math.min(quickSwitchIndex, Math.max(0, items.length - 1));
  items.forEach((svc, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-switch-item' + (i === quickSwitchIndex ? ' is-active' : '');
    btn.setAttribute('role', 'option');
    btn.dataset.id = svc.id;
    btn.innerHTML =
      `<span class="quick-switch-dot" style="color:${svc.color || '#6B7280'}">${initials(svc.name)}</span>` +
      `<span class="quick-switch-name">${svc.name}</span>` +
      (state.activeServiceId === svc.id ? '<span class="quick-switch-current">ativo</span>' : '');
    btn.addEventListener('click', () => {
      selectServiceById(svc.id);
      closeQuickSwitch();
    });
    els.quickSwitchList.appendChild(btn);
  });
}

function openQuickSwitch() {
  if (!state.services.length) return;
  quickSwitchIndex = Math.max(
    0,
    state.services.findIndex((s) => s.id === state.activeServiceId)
  );
  if (els.quickSwitchInput) els.quickSwitchInput.value = '';
  renderQuickSwitchList('');
  if (!els.modalQuickSwitch.open) {
    pushOverlay();
    els.modalQuickSwitch.showModal();
  }
  els.quickSwitchInput?.focus();
}

function selectServiceById(serviceId) {
  if (!serviceId) return;
  touch(serviceId);
  if (isInSplit(serviceId)) {
    state.activeServiceId = serviceId;
    updateSplitFocus(serviceId);
  }
  window.orbit.selectService(serviceId).catch((err) => {
    alert(err?.message || 'Falha ao abrir serviço');
  });
}

function cycleService(delta) {
  const list = state.services.filter((s) => !s.disabled || s.id === state.activeServiceId);
  if (!list.length) return;
  const idx = list.findIndex((s) => s.id === state.activeServiceId);
  const next = list[(Math.max(0, idx) + delta + list.length) % list.length];
  if (next) selectServiceById(next.id);
}

/** Keys are captured in main (before-input-event) so they work with focus inside a service. */
function setupShortcuts() {
  window.orbit.onShortcut((action) => {
    if (action === 'quick-switch') {
      if (els.modalQuickSwitch?.open) closeQuickSwitch();
      else if (!document.body.classList.contains('is-overlay')) openQuickSwitch();
      return;
    }
    if (action === 'next-service' || action === 'prev-service') {
      if (document.body.classList.contains('is-overlay') && !els.modalQuickSwitch?.open) return;
      cycleService(action === 'prev-service' ? -1 : 1);
    }
  });

  els.quickSwitchInput?.addEventListener('input', () => {
    quickSwitchIndex = 0;
    renderQuickSwitchList(els.quickSwitchInput.value);
  });

  els.quickSwitchInput?.addEventListener('keydown', (e) => {
    const items = [...(els.quickSwitchList?.querySelectorAll('.quick-switch-item') || [])];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      quickSwitchIndex = Math.min(items.length - 1, quickSwitchIndex + 1);
      renderQuickSwitchList(els.quickSwitchInput.value);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      quickSwitchIndex = Math.max(0, quickSwitchIndex - 1);
      renderQuickSwitchList(els.quickSwitchInput.value);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const btn = items[quickSwitchIndex];
      if (btn?.dataset.id) {
        selectServiceById(btn.dataset.id);
        closeQuickSwitch();
      }
    } else if (e.key === 'Escape') {
      closeQuickSwitch();
    }
  });

  els.btnCloseQuickSwitch?.addEventListener('click', closeQuickSwitch);
  els.modalQuickSwitch?.addEventListener('close', () => popOverlay());
}

function closeAppSettings() {
  if (els.modalAppSettings.open) els.modalAppSettings.close();
}

els.modalAppSettings.addEventListener('close', () => popOverlay());
els.setEnableTray.addEventListener('change', updateTrayOptions);
setupSettingsTabs(els.modalAppSettings);

async function init() {
  await loadPresets();
  availableLanguages = await window.orbit.listSpellcheckLanguages();
  const config = await window.orbit.getConfig();
  applyState(config);
  setupSplitDivider();
  setupShortcuts();
  setupNavBar();
  setupFindBar();
  setupListReorder();
  setInterval(runMaintenance, MAINTENANCE_MS);
  setInterval(pollWebviewBadges, BADGE_POLL_MS);
  // Let the focused service load first, then fill in the rest.
  setTimeout(() => {
    backgroundReady = true;
    loadInBackground();
  }, BACKGROUND_LOAD_DELAY_MS);

  window.orbit.onConfigUpdated(applyState);
  window.orbit.onBadgesUpdated(applyBadges);
  window.orbit.onSilenceUpdated((ids) => {
    state.silencedIds = new Set(ids || []);
    refreshMutes();
  });
  window.orbit.onDownloadsUpdated(renderDownloads);
  window.orbit
    .listDownloads()
    .then(renderDownloads)
    .catch(() => {});
  window.orbit.onMemoryWarning(showMemoryWarning);
  window.orbit.onOpenUrl(openUrlInService);
  window.orbit.onZoom(({ serviceId, zoom }) => {
    const svc = state.services.find((s) => s.id === serviceId);
    if (svc) svc.zoom = zoom;
    showToast(`Zoom ${Math.round((Number(zoom) || 1) * 100)}%`);
  });
  window.addEventListener('online', recoverNow);
  els.btnDnd.addEventListener('click', () => {
    const rect = els.btnDnd.getBoundingClientRect();
    window.orbit.openDndMenu(rect.right + 4, rect.top).catch(() => {});
  });
  els.btnEnableService.addEventListener('click', () => {
    if (state.activeServiceId) window.orbit.setServiceDisabled(state.activeServiceId, false);
  });
  els.btnClearDownloads.addEventListener('click', () => window.orbit.clearDownloads());
  els.setWorkHours.addEventListener('change', () => {
    els.workHoursFields.hidden = !els.setWorkHours.checked;
  });
  els.btnExportConfig.addEventListener('click', async () => {
    try {
      const result = await window.orbit.exportConfig();
      if (result?.ok) showToast('Configuração exportada');
    } catch (err) {
      alert(ipcErrorMessage(err, 'Falha ao exportar'));
    }
  });
  els.btnImportConfig.addEventListener('click', async () => {
    const ok = confirm(
      'Importar substitui a lista de serviços e as preferências atuais. ' +
        'Serviços que já existem aqui (mesmo id) continuam logados; os outros vão pedir login. Continuar?'
    );
    if (!ok) return;
    try {
      const result = await window.orbit.importConfig();
      if (result?.ok) {
        closeAppSettings();
        alert(`${result.count} serviço(s) importado(s).`);
      }
    } catch (err) {
      alert(ipcErrorMessage(err, 'Falha ao importar'));
    }
  });
  window.orbit.onMediaUpdated?.(({ serviceId, playing }) => {
    if (!serviceId) return;
    mediaPlaying.set(serviceId, Boolean(playing));
    if (playing) touch(serviceId);
  });
  window.orbit.onSettingsUpdated((next) => {
    state.settings = { ...state.settings, ...(next || {}) };
    updateDndButton();
    updateNavBar();
  });
  window.orbit.onNotificationOpen((serviceId) => {
    if (!serviceId) return;
    touch(serviceId);
    // Config broadcast may already have switched active; ensure webviews catch up.
    if (state.activeServiceId !== serviceId) {
      state.activeServiceId = serviceId;
    }
    syncWebviews();
  });

  els.btnAdd.addEventListener('click', openModal);
  els.btnEmptyAdd.addEventListener('click', openModal);
  els.btnClose.addEventListener('click', closeModal);
  els.btnCancel.addEventListener('click', closeModal);
  els.preset.addEventListener('change', syncPresetFields);
  els.btnAppSettings.addEventListener('click', () => openAppSettings().catch(() => {}));
  els.btnCloseAppSettings.addEventListener('click', closeAppSettings);
  els.btnCancelAppSettings.addEventListener('click', closeAppSettings);
  els.btnCloseSettings.addEventListener('click', closeSettings);
  els.btnCancelSettings.addEventListener('click', closeSettings);
  els.setSpellcheck.addEventListener('change', () => {
    els.spellLangsField.hidden = !els.setSpellcheck.checked;
  });
  els.setProxyEnabled?.addEventListener('change', syncProxyFieldsVisibility);
  els.setIconPreview.addEventListener('click', () => openIconPicker().catch(() => {}));
  els.btnCloseIcons.addEventListener('click', closeIconPicker);
  els.btnDoneIcons.addEventListener('click', closeIconPicker);
  els.setName.addEventListener('input', () => updateSettingsPreview().catch(() => {}));
  els.setColor.addEventListener('input', () => updateSettingsPreview().catch(() => {}));
  els.setIconSearch.addEventListener('input', () => {
    clearTimeout(iconSearchTimer);
    iconSearchTimer = setTimeout(() => runIconSearch(els.setIconSearch.value).catch(() => {}), 280);
  });
  els.btnClearIcon.addEventListener('click', async () => {
    settingsIconId = '';
    await updateSettingsPreview();
    closeIconPicker();
  });

  els.form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await window.orbit.addService({
        presetId: els.preset.value,
        name: els.name.value.trim(),
        url: els.url.value.trim(),
        teamId: els.teamId?.value?.trim() || '',
        color: els.color.value,
        shareProfileWith: els.shareProfile?.value || '',
      });
      closeModal();
      els.form.reset();
      syncPresetFields();
    } catch (err) {
      alert(err?.message || 'Falha ao adicionar');
    }
  });

  els.btnClearLogin.addEventListener('click', async () => {
    if (!settingsServiceId || !confirm('Apagar o usuário e a senha salvos deste serviço?')) return;
    await window.orbit.clearCredentials(settingsServiceId).catch(() => {});
    await loadCredentialsForm(settingsServiceId);
  });

  els.formSettings.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!settingsServiceId) return;
    const name = els.setName.value.trim();
    if (!name) return;
    const langs = [...els.spellLangs.querySelectorAll('input:checked')].map((el) => el.value);
    try {
      await window.orbit.updateServiceSettings({
        id: settingsServiceId,
        name,
        color: els.setColor.value,
        iconId: settingsIconId || '',
        hibernate: els.setHibernate.checked,
        muted: Boolean(els.setMuted?.checked),
        linksInServices: els.setLinksInServices.checked,
        hideNotificationContent: els.setHideContent.checked,
        workHoursEnabled: els.setWorkHours.checked,
        workStart: els.setWorkStart.value || '09:00',
        workEnd: els.setWorkEnd.value || '18:00',
        proxyEnabled: Boolean(els.setProxyEnabled?.checked),
        proxyHost: els.setProxyHost?.value || '',
        proxyPort: Number(els.setProxyPort?.value) || 0,
        proxyUser: els.setProxyUser?.value || '',
        proxyPassword: els.setProxyPassword?.value || '',
        spellcheck: els.setSpellcheck.checked,
        spellcheckLanguages: langs.length ? langs : ['pt-BR', 'en-US'],
      });
      if (!els.credentialsFields.hidden) {
        const user = els.setLoginUser.value.trim();
        const pass = els.setLoginPassword.value;
        const before = await window.orbit.getCredentialsSummary(settingsServiceId);
        if (user !== (before?.username || '') || pass) {
          await window.orbit.setCredentials(settingsServiceId, user, pass);
        }
      }
      closeSettings();
    } catch (err) {
      alert(err?.message || 'Falha ao salvar');
    }
  });

  els.formAppSettings.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const next = await window.orbit.updateSettings({
        startMaximized: els.setStartMaximized.checked,
        hibernationStrategy: Number(els.setHibernationStrategy?.value) || 300,
        enableTray: Boolean(els.setEnableTray?.checked),
        closeToTray: Boolean(els.setCloseToTray?.checked),
        minimizeToTray: Boolean(els.setMinimizeToTray?.checked),
        openAtLogin: els.setOpenAtLogin.checked,
        showNavBar: els.setShowNavBar.checked,
        askDownloadLocation: els.setAskDownload.checked,
        hideNotificationContent: els.setHideContentGlobal.checked,
      });
      state.settings = { ...state.settings, ...(next || {}) };
      updateNavBar();
      closeAppSettings();
    } catch (err) {
      alert(err?.message || 'Falha ao salvar');
    }
  });
}

init().catch((err) => {
  console.error(err);
  els.empty.hidden = false;
  els.empty.querySelector('.empty-copy').textContent = 'Erro ao iniciar.';
});
