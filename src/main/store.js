const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULT_SPELLCHECK_LANGUAGES = ['pt-BR', 'en-US'];

/** Allowed hibernation delays (seconds). */
const HIBERNATION_STRATEGIES = [60, 300, 600, 1800];

const DEFAULT_SETTINGS = {
  startMaximized: false,
  hibernationStrategy: 300,
  enableTray: true,
  closeToTray: true,
  minimizeToTray: false,
  openAtLogin: false,
  showNavBar: false,
  hideNotificationContent: false,
  askDownloadLocation: true,
  // Last folder picked in the save dialog ('' = ~/Downloads).
  lastDownloadDir: '',
  // 0 = off, -1 = until turned off, otherwise epoch ms.
  dndUntil: 0,
};

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;

const DEFAULT_CONFIG = {
  services: [],
  activeServiceId: null,
  settings: { ...DEFAULT_SETTINGS },
  splits: [],
};

function normalizeHibernationStrategy(value) {
  const n = Number(value);
  if (HIBERNATION_STRATEGIES.includes(n)) return n;
  return DEFAULT_SETTINGS.hibernationStrategy;
}

function normalizeSettings(settings) {
  const src = settings && typeof settings === 'object' ? settings : {};
  return {
    startMaximized: Boolean(src.startMaximized),
    hibernationStrategy: normalizeHibernationStrategy(src.hibernationStrategy),
    enableTray: src.enableTray !== false,
    closeToTray: src.closeToTray !== false,
    minimizeToTray: Boolean(src.minimizeToTray),
    openAtLogin: Boolean(src.openAtLogin),
    showNavBar: Boolean(src.showNavBar),
    hideNotificationContent: Boolean(src.hideNotificationContent),
    askDownloadLocation: src.askDownloadLocation !== false,
    lastDownloadDir: typeof src.lastDownloadDir === 'string' ? src.lastDownloadDir : '',
    dndUntil: normalizeDndUntil(src.dndUntil),
  };
}

function normalizeDndUntil(value) {
  const n = Number(value);
  if (n === -1) return -1;
  return Number.isFinite(n) && n > Date.now() ? Math.floor(n) : 0;
}

function normalizeZoom(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, n)) * 10) / 10;
}

function normalizeTime(value, fallback) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

function clampRatio(ratio) {
  const n = Number(ratio);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(0.8, Math.max(0.2, n));
}

const SPLIT_MAX = 4;

/**
 * 2 = side by side, 3 = one left + two stacked right, 4 = 2×2 grid.
 * `ratio` is the column split, `rowRatio` the row split (3 and 4 panes).
 * Older configs stored `{ leftId, rightId }`.
 * @returns {{ ids: string[], ratio: number, rowRatio: number } | null}
 */
function normalizeSplit(split, services = []) {
  if (!split || typeof split !== 'object') return null;
  const raw = Array.isArray(split.ids) ? split.ids : [split.leftId, split.rightId];
  const known = new Set((services || []).filter((s) => !s.disabled).map((s) => s.id));
  const ids = [];
  for (const id of raw) {
    if (typeof id === 'string' && known.has(id) && !ids.includes(id)) ids.push(id);
  }
  if (ids.length < 2) return null;
  return {
    ids: ids.slice(0, SPLIT_MAX),
    ratio: clampRatio(split.ratio),
    rowRatio: clampRatio(split.rowRatio),
  };
}

/**
 * Several splits can coexist; a service belongs to at most one (the first that lists it).
 * Older configs stored a single `split`.
 * @returns {{ ids: string[], ratio: number, rowRatio: number }[]}
 */
function normalizeSplits(splits, services = [], legacySplit = null) {
  const raw = Array.isArray(splits) ? splits : legacySplit ? [legacySplit] : [];
  const taken = new Set();
  const out = [];
  for (const entry of raw) {
    const split = normalizeSplit(entry, services);
    if (!split) continue;
    const ids = split.ids.filter((id) => !taken.has(id));
    if (ids.length < 2) continue;
    for (const id of ids) taken.add(id);
    out.push({ ...split, ids });
  }
  return out;
}

function normalizeProxyPort(port) {
  const n = Number(port);
  if (!Number.isFinite(n) || n <= 0 || n > 65535) return 0;
  return Math.floor(n);
}

function normalizeService(service) {
  if (!service || typeof service !== 'object') return service;
  const langs = Array.isArray(service.spellcheckLanguages)
    ? service.spellcheckLanguages.filter((l) => typeof l === 'string' && l.trim())
    : [...DEFAULT_SPELLCHECK_LANGUAGES];

  const iconId =
    typeof service.iconId === 'string' && service.iconId.includes(':') ? service.iconId.trim() : '';

  return {
    ...service,
    // Always embedded in Orbit (Electron cannot share Brave/Chrome user-data-dir live).
    isolateProfile: true,
    // Partition owner: own id, or another service's profileId when sharing a session.
    profileId:
      typeof service.profileId === 'string' && service.profileId ? service.profileId : service.id,
    hibernate: Boolean(service.hibernate),
    disabled: Boolean(service.disabled),
    muted: Boolean(service.muted),
    zoom: normalizeZoom(service.zoom),
    hideNotificationContent: Boolean(service.hideNotificationContent),
    workHoursEnabled: Boolean(service.workHoursEnabled),
    workStart: normalizeTime(service.workStart, '09:00'),
    workEnd: normalizeTime(service.workEnd, '18:00'),
    linksInServices: service.linksInServices !== false,
    proxyEnabled: Boolean(service.proxyEnabled),
    proxyHost: typeof service.proxyHost === 'string' ? service.proxyHost.trim() : '',
    proxyPort: normalizeProxyPort(service.proxyPort),
    proxyUser: typeof service.proxyUser === 'string' ? service.proxyUser.trim() : '',
    proxyPassword: typeof service.proxyPassword === 'string' ? service.proxyPassword : '',
    spellcheck: service.spellcheck !== false,
    spellcheckLanguages: langs.length ? langs : [...DEFAULT_SPELLCHECK_LANGUAGES],
    iconId,
    color: typeof service.color === 'string' && service.color ? service.color : '#6B7280',
  };
}

/** Session-level fields: one Electron session per partition, so siblings must agree. */
const PROFILE_FIELDS = [
  'proxyEnabled',
  'proxyHost',
  'proxyPort',
  'proxyUser',
  'proxyPassword',
  'spellcheck',
  'spellcheckLanguages',
];

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    const parsed = { ...DEFAULT_CONFIG, ...raw };
    parsed.services = (parsed.services || []).map(normalizeService);
    parsed.settings = normalizeSettings(parsed.settings);
    parsed.splits = normalizeSplits(raw.splits, parsed.services, raw.split);
    delete parsed.split;
    return parsed;
  } catch {
    return {
      ...DEFAULT_CONFIG,
      services: [],
      settings: { ...DEFAULT_SETTINGS },
      splits: [],
    };
  }
}

function saveConfig(config) {
  const dir = path.dirname(configPath());
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const services = (config.services || []).map(normalizeService);
  const toSave = {
    ...config,
    services,
    settings: normalizeSettings(config.settings),
    splits: normalizeSplits(config.splits, services),
  };
  delete toSave.split;
  fs.writeFileSync(configPath(), JSON.stringify(toSave, null, 2), 'utf8');
}

module.exports = {
  loadConfig,
  saveConfig,
  normalizeService,
  normalizeSettings,
  normalizeSplit,
  normalizeSplits,
  normalizeZoom,
  clampRatio,
  SPLIT_MAX,
  DEFAULT_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_SPELLCHECK_LANGUAGES,
  HIBERNATION_STRATEGIES,
  PROFILE_FIELDS,
};
