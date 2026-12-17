const $ = (sel) => document.querySelector(sel);

const MAINTENANCE_MS = 15 * 1000;
const BADGE_POLL_MS = 2 * 1000;
const DEFAULT_HIBERNATE_MS = 5 * 60 * 1000;
const HIBERNATE_ICON = `<svg width="8" height="8" viewBox="0 0 8 8" fill="none"><path d="M5.6 1.2A3.2 3.2 0 1 0 6.8 5.2 2.4 2.4 0 0 1 5.6 1.2Z" fill="currentColor"/></svg>`;
const PREFERRED_LANGS = new Set(['pt-BR', 'en-US']);

const els = {
  list: $('#service-list'),
  empty: $('#empty'),
  viewsRoot: $('#views-root'),
  splitDivider: $('#split-divider'),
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
  importBrowserField: $('#import-browser-field'),
  importBrowserSession: $('#import-browser-session'),
  importBrowserHint: $('#import-browser-hint'),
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
  setDarkMode: $('#set-dark-mode'),
  setTrapLinks: $('#set-trap-links'),
  setProxyEnabled: $('#set-proxy-enabled'),
  proxyFields: $('#proxy-fields'),
  setProxyHost: $('#set-proxy-host'),
  setProxyPort: $('#set-proxy-port'),
  setProxyUser: $('#set-proxy-user'),
  setProxyPassword: $('#set-proxy-password'),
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
  btnCloseAppSettings: $('#btn-close-app-settings'),
  btnCancelAppSettings: $('#btn-cancel-app-settings'),
  modalQuickSwitch: $('#modal-quick-switch'),
  quickSwitchInput: $('#quick-switch-input'),
  quickSwitchList: $('#quick-switch-list'),
  btnCloseQuickSwitch: $('#btn-close-quick-switch'),
};

let state = {
  services: [],
  activeServiceId: null,
  badges: {},
  split: null,
  settings: { hibernationStrategy: 300 },
  recipeBadgeIds: new Set(),
};
let presets = [];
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

function hibernateAfterMs() {
  const sec = Number(state.settings?.hibernationStrategy);
  if (Number.isFinite(sec) && sec > 0) return sec * 1000;
  return DEFAULT_HIBERNATE_MS;
}

function serviceHasRecipeBadge(service) {
  return Boolean(service?.presetId && state.recipeBadgeIds.has(service.presetId));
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
  const service = state.services.find((s) => s.id === serviceId);
  if (serviceHasRecipeBadge(service)) return;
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

function getWebview(serviceId) {
  return els.viewsRoot.querySelector(`webview[data-service-id="${serviceId}"]`);
}

function splitIds() {
  const split = state.split;
  if (!split) return null;
  return { leftId: split.leftId, rightId: split.rightId, ratio: Number(split.ratio) || 0.5 };
}

function isInSplit(serviceId) {
  const split = splitIds();
  return Boolean(split && (split.leftId === serviceId || split.rightId === serviceId));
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

  webview = document.createElement('webview');
  webview.dataset.serviceId = service.id;
  webview.className = 'service-webview is-hidden';
  webview.setAttribute('partition', `persist:orbit-${service.id}`);
  webview.setAttribute('allowpopups', 'false');
  webview.setAttribute(
    'webpreferences',
    'contextIsolation=yes, nativeWindowOpen=yes, backgroundThrottling=yes'
  );
  if (service.userAgent) webview.setAttribute('useragent', service.userAgent);
  webview.src = service.url;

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

  // External links: handled in main via setWindowOpenHandler + will-navigate.

  els.viewsRoot.appendChild(webview);
  if (els.splitDivider) els.viewsRoot.appendChild(els.splitDivider);
  applyWebviewMute(webview, service);
  return webview;
}

function applyWebviewMute(webview, service) {
  if (!webview) return;
  try {
    if (typeof webview.setAudioMuted === 'function') {
      webview.setAudioMuted(Boolean(service?.muted));
    }
  } catch {
    /* ignore */
  }
}

function destroyWebview(serviceId) {
  if (isServiceInUse(serviceId)) return;
  if (mediaPlaying.get(serviceId)) return;
  getWebview(serviceId)?.remove();
}

function setWebviewVisible(serviceId, visible) {
  const webview = getWebview(serviceId);
  if (!webview) return;
  webview.classList.toggle('is-active', visible);
  webview.classList.toggle('is-hidden', !visible);
  webview.classList.remove('is-split-left', 'is-split-right');
}

function activeInSplit() {
  const split = splitIds();
  return Boolean(
    split && (state.activeServiceId === split.leftId || state.activeServiceId === split.rightId)
  );
}

function applySplitLayout() {
  const split = splitIds();
  const showSplit = activeInSplit();
  const ratio = split?.ratio ?? 0.5;
  els.viewsRoot.classList.toggle('is-split', showSplit);
  els.viewsRoot.style.setProperty('--split-ratio', String(ratio));
  if (els.splitDivider) {
    els.splitDivider.hidden = !showSplit;
  }

  for (const node of els.viewsRoot.querySelectorAll('webview')) {
    node.classList.remove('is-split-left', 'is-split-right');
    if (!showSplit) continue;
    if (node.dataset.serviceId === split.leftId) {
      node.classList.add('is-split-left');
      node.classList.add('is-active');
      node.classList.remove('is-hidden');
    } else if (node.dataset.serviceId === split.rightId) {
      node.classList.add('is-split-right');
      node.classList.add('is-active');
      node.classList.remove('is-hidden');
    }
  }
}

function setBadgeCount(serviceId, count) {
  const n = Math.max(0, Number(count) || 0);
  if ((state.badges[serviceId] || 0) === n) return;
  state.badges = { ...state.badges, [serviceId]: n };
  applyBadges(state.badges);
  window.orbit.setBadges(state.badges).catch(() => {});
}

function syncWebviews() {
  const ids = new Set(state.services.map((s) => s.id));
  const now = Date.now();
  const split = splitIds();

  for (const node of [...els.viewsRoot.querySelectorAll('webview')]) {
    if (!ids.has(node.dataset.serviceId)) node.remove();
  }

  const showSplit = activeInSplit();
  for (const service of state.services) {
    if (isServiceInUse(service.id)) touch(service.id);
  }

  for (const service of state.services) {
    const inSplit = Boolean(split) && (service.id === split.leftId || service.id === split.rightId);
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
  const split = splitIds();
  const inSplit = Boolean(split) && (activeId === split.leftId || activeId === split.rightId);
  const pair = els.list.querySelector('.service-btn.is-split-pair');
  if (pair) {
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

function createHalf(service, side, focused) {
  const half = document.createElement('span');
  half.className = `split-half split-half-${side}` + (focused ? ' is-focused' : '');
  half.dataset.id = service.id;
  half.dataset.side = side;
  half.style.setProperty('--svc-color', service.color || '#6B7280');
  half.title = `${service.name} (${side === 'left' ? 'esquerda' : 'direita'})`;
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

function createSplitPairButton(split) {
  const left = state.services.find((s) => s.id === split.leftId);
  const right = state.services.find((s) => s.id === split.rightId);
  if (!left || !right) return null;

  const focused = state.activeServiceId === left.id || state.activeServiceId === right.id;
  const btn = document.createElement('div');
  btn.className = 'service-btn is-split-pair' + (focused ? ' active' : '');
  btn.setAttribute('role', 'group');
  btn.setAttribute('aria-label', `Split: ${left.name} e ${right.name}`);
  btn.title = `${left.name} | ${right.name}`;
  btn.dataset.splitLeft = left.id;
  btn.dataset.splitRight = right.id;

  btn.append(
    createHalf(left, 'left', state.activeServiceId === left.id),
    createHalf(right, 'right', state.activeServiceId === right.id)
  );

  btn.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.split-half')) return;
    e.preventDefault();
    const rect = btn.getBoundingClientRect();
    const serviceId = e.clientX < rect.left + rect.width / 2 ? left.id : right.id;
    handleContextMenu(serviceId, e.clientX, e.clientY);
  });
  btn.addEventListener('click', (e) => {
    if (e.target.closest('.split-half')) return;
    const rect = btn.getBoundingClientRect();
    const serviceId = e.clientX < rect.left + rect.width / 2 ? left.id : right.id;
    touch(serviceId);
    state.activeServiceId = serviceId;
    updateSplitFocus(serviceId);
    window.orbit.selectService(serviceId).catch((err) => {
      alert(err?.message || 'Falha ao abrir serviço');
    });
  });

  return btn;
}

function createServiceButton(svc) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'service-btn' + (svc.id === state.activeServiceId ? ' active' : '');
  btn.style.setProperty('--svc-color', svc.color || '#6B7280');
  btn.title = svc.hibernate ? `${svc.name} (hiberna)` : svc.name;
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

function renderList() {
  els.list.innerHTML = '';
  const hasServices = state.services.length > 0;
  els.empty.hidden = hasServices;
  const split = splitIds();
  let splitInserted = false;

  for (const svc of state.services) {
    if (split && (svc.id === split.leftId || svc.id === split.rightId)) {
      if (splitInserted) continue;
      splitInserted = true;
      const pair = createSplitPairButton(split);
      if (pair) els.list.appendChild(pair);
      continue;
    }
    els.list.appendChild(createServiceButton(svc));
  }
}

function sameSplit(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.leftId === b.leftId && a.rightId === b.rightId;
}

function applyState(next) {
  const prev = state;
  const nextServices = next.services || [];
  const nextSplit = next.split || null;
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
        s.darkMode === n.darkMode
      );
    });
  const splitSame = sameSplit(prev.split, nextSplit);
  const prevInSplit =
    Boolean(prev.split) &&
    (prev.activeServiceId === prev.split.leftId || prev.activeServiceId === prev.split.rightId);
  const nextInSplit =
    Boolean(nextSplit) && (nextActive === nextSplit.leftId || nextActive === nextSplit.rightId);
  const onlyFocusChanged =
    servicesSame &&
    splitSame &&
    Boolean(nextSplit) &&
    prev.activeServiceId !== nextActive &&
    prevInSplit &&
    nextInSplit;

  state = {
    services: nextServices,
    activeServiceId: nextActive,
    // Badges come from page titles / badges:updated — don't let config broadcasts wipe them.
    badges: prev.services.length === 0 ? { ...(next.badges || {}) } : { ...(prev.badges || {}) },
    split: nextSplit,
    settings: nextSettings,
    recipeBadgeIds: nextRecipeIds,
  };

  for (const service of nextServices) {
    applyWebviewMute(getWebview(service.id), service);
  }

  if (onlyFocusChanged) {
    updateSplitFocus(nextActive);
    syncWebviews();
    return;
  }

  renderList();
  syncWebviews();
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
  else if (action === 'unsplit') await window.orbit.clearSplit();
  else if (action === 'reload') getWebview(serviceId)?.reload();
  else if (action === 'clear') {
    if (confirm('Limpar cookies e dados deste perfil?')) {
      await window.orbit.clearServiceData(serviceId);
      destroyWebview(serviceId);
      syncWebviews();
    }
  } else if (action === 'remove') {
    if (confirm('Remover este serviço?')) {
      destroyWebview(serviceId);
      await window.orbit.removeService(serviceId);
    }
  }
}

function setupSplitDivider() {
  if (!els.splitDivider) return;

  const onMove = (e) => {
    if (!resizingSplit || !splitIds()) return;
    const rect = els.viewsRoot.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(0.8, Math.max(0.2, (e.clientX - rect.left) / rect.width));
    els.viewsRoot.style.setProperty('--split-ratio', String(ratio));
    if (state.split) state.split = { ...state.split, ratio };
  };

  const onUp = () => {
    if (!resizingSplit) return;
    resizingSplit = false;
    els.viewsRoot.classList.remove('is-resizing');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    const split = splitIds();
    if (split) {
      window.orbit.setSplitRatio(split.ratio).catch(() => {});
    }
  };

  els.splitDivider.addEventListener('pointerdown', (e) => {
    if (!splitIds()) return;
    e.preventDefault();
    resizingSplit = true;
    els.viewsRoot.classList.add('is-resizing');
    els.splitDivider.setPointerCapture?.(e.pointerId);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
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

async function refreshBrowserImportOption() {
  try {
    const info = await window.orbit.detectBrowserImport();
    if (!els.importBrowserField) return;
    els.importBrowserField.hidden = !info?.available;
    if (info?.available && els.importBrowserHint) {
      els.importBrowserHint.textContent =
        `Copia cookies do ${info.browser} para o serviço embutido (snapshot). ` +
        `Feche o ${info.browser} se a importação falhar.`;
    }
    if (!info?.available) els.importBrowserSession.checked = false;
  } catch {
    if (els.importBrowserField) els.importBrowserField.hidden = true;
  }
}

async function openModal() {
  syncPresetFields();
  await refreshBrowserImportOption();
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

async function openSettings(serviceId) {
  const svc = state.services.find((s) => s.id === serviceId);
  if (!svc) return;
  settingsServiceId = serviceId;
  settingsIconId = svc.iconId || '';
  els.setName.value = svc.name || '';
  els.setColor.value = svc.color || '#6B7280';
  els.setHibernate.checked = Boolean(svc.hibernate);
  if (els.setMuted) els.setMuted.checked = Boolean(svc.muted);
  if (els.setDarkMode) els.setDarkMode.checked = Boolean(svc.darkMode);
  if (els.setTrapLinks) els.setTrapLinks.checked = svc.trapLinks !== false;
  if (els.setProxyEnabled) els.setProxyEnabled.checked = Boolean(svc.proxyEnabled);
  if (els.setProxyHost) els.setProxyHost.value = svc.proxyHost || '';
  if (els.setProxyPort) els.setProxyPort.value = svc.proxyPort || '';
  if (els.setProxyUser) els.setProxyUser.value = svc.proxyUser || '';
  if (els.setProxyPassword) els.setProxyPassword.value = svc.proxyPassword || '';
  syncProxyFieldsVisibility();
  els.setSpellcheck.checked = svc.spellcheck !== false;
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

async function openAppSettings() {
  const settings = await window.orbit.getSettings();
  els.setStartMaximized.checked = Boolean(settings?.startMaximized);
  if (els.setHibernationStrategy) {
    els.setHibernationStrategy.value = String(settings?.hibernationStrategy || 300);
  }
  if (els.setEnableTray) els.setEnableTray.checked = settings?.enableTray !== false;
  if (els.setCloseToTray) els.setCloseToTray.checked = settings?.closeToTray !== false;
  if (els.setMinimizeToTray) els.setMinimizeToTray.checked = Boolean(settings?.minimizeToTray);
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
  const items = state.services.filter((s) => !q || String(s.name || '').toLowerCase().includes(q));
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
  const list = state.services;
  if (!list.length) return;
  const idx = list.findIndex((s) => s.id === state.activeServiceId);
  const next = list[(Math.max(0, idx) + delta + list.length) % list.length];
  if (next) selectServiceById(next.id);
}

function setupShortcuts() {
  window.addEventListener('keydown', (e) => {
    const meta = e.ctrlKey || e.metaKey;
    if (!meta) return;
    if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      if (els.modalQuickSwitch?.open) closeQuickSwitch();
      else openQuickSwitch();
      return;
    }
    if (e.key === 'Tab') {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.body.classList.contains('is-overlay') && !els.modalQuickSwitch?.open) return;
      e.preventDefault();
      cycleService(e.shiftKey ? -1 : 1);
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

async function init() {
  await loadPresets();
  availableLanguages = await window.orbit.listSpellcheckLanguages();
  const config = await window.orbit.getConfig();
  applyState(config);
  setupSplitDivider();
  setupShortcuts();
  setInterval(runMaintenance, MAINTENANCE_MS);
  setInterval(pollWebviewBadges, BADGE_POLL_MS);

  window.orbit.onConfigUpdated(applyState);
  window.orbit.onBadgesUpdated(applyBadges);
  window.orbit.onMediaUpdated?.(({ serviceId, playing }) => {
    if (!serviceId) return;
    mediaPlaying.set(serviceId, Boolean(playing));
    if (playing) touch(serviceId);
  });
  window.orbit.onSettingsUpdated((next) => {
    state.settings = { ...state.settings, ...(next || {}) };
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
      const result = await window.orbit.addService({
        presetId: els.preset.value,
        name: els.name.value.trim(),
        url: els.url.value.trim(),
        teamId: els.teamId?.value?.trim() || '',
        color: els.color.value,
        importBrowserSession: Boolean(els.importBrowserSession?.checked),
      });
      closeModal();
      els.form.reset();
      if (els.importBrowserSession) els.importBrowserSession.checked = false;
      syncPresetFields();
      if (result?.browserImport && !result.browserImport.ok) {
        alert(
          result.browserImport.error ||
            'Serviço adicionado (embutido), mas a importação de cookies falhou.'
        );
      }
    } catch (err) {
      alert(err?.message || 'Falha ao adicionar');
    }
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
        darkMode: Boolean(els.setDarkMode?.checked),
        trapLinks: Boolean(els.setTrapLinks?.checked),
        proxyEnabled: Boolean(els.setProxyEnabled?.checked),
        proxyHost: els.setProxyHost?.value || '',
        proxyPort: Number(els.setProxyPort?.value) || 0,
        proxyUser: els.setProxyUser?.value || '',
        proxyPassword: els.setProxyPassword?.value || '',
        spellcheck: els.setSpellcheck.checked,
        spellcheckLanguages: langs.length ? langs : ['pt-BR', 'en-US'],
      });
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
      });
      state.settings = { ...state.settings, ...(next || {}) };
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
