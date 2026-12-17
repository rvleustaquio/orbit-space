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
};

const DEFAULT_CONFIG = {
  services: [],
  activeServiceId: null,
  settings: { ...DEFAULT_SETTINGS },
  split: null,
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
  };
}

function clampRatio(ratio) {
  const n = Number(ratio);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(0.8, Math.max(0.2, n));
}

/** @returns {{ leftId: string, rightId: string, ratio: number } | null} */
function normalizeSplit(split, services = []) {
  if (!split || typeof split !== 'object') return null;
  const leftId = typeof split.leftId === 'string' ? split.leftId : '';
  const rightId = typeof split.rightId === 'string' ? split.rightId : '';
  if (!leftId || !rightId || leftId === rightId) return null;
  const ids = new Set((services || []).map((s) => s.id));
  if (!ids.has(leftId) || !ids.has(rightId)) return null;
  return { leftId, rightId, ratio: clampRatio(split.ratio) };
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
    hibernate: Boolean(service.hibernate),
    muted: Boolean(service.muted),
    darkMode: Boolean(service.darkMode),
    trapLinks: service.trapLinks !== false,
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

function configPath() {
  return path.join(app.getPath('userData'), 'config.json');
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(configPath(), 'utf8');
    const parsed = { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    parsed.services = (parsed.services || []).map(normalizeService);
    parsed.settings = normalizeSettings(parsed.settings);
    parsed.split = normalizeSplit(parsed.split, parsed.services);
    return parsed;
  } catch {
    return {
      ...DEFAULT_CONFIG,
      services: [],
      settings: { ...DEFAULT_SETTINGS },
      split: null,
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
    split: normalizeSplit(config.split, services),
  };
  fs.writeFileSync(configPath(), JSON.stringify(toSave, null, 2), 'utf8');
}

module.exports = {
  loadConfig,
  saveConfig,
  normalizeService,
  normalizeSettings,
  normalizeSplit,
  clampRatio,
  DEFAULT_CONFIG,
  DEFAULT_SETTINGS,
  DEFAULT_SPELLCHECK_LANGUAGES,
  HIBERNATION_STRATEGIES,
};
