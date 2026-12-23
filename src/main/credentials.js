/**
 * Saved logins per service, encrypted with the OS keyring (safeStorage → KWallet / libsecret).
 * Kept in their own file, never in config.json, never exported, and the password never goes
 * back to the Orbit UI — only to the service's own guest page, to fill its login form.
 */
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

/** @type {Record<string, { username: string, password: string }> | null} base64 ciphertexts */
let cache = null;

function filePath() {
  return path.join(app.getPath('userData'), 'credentials.json');
}

function load() {
  if (cache) return cache;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8'));
    cache = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    cache = {};
  }
  return cache;
}

function save() {
  fs.writeFileSync(filePath(), JSON.stringify(cache || {}, null, 2), { mode: 0o600 });
}

/** Linux without a keyring falls back to a hardcoded key ("basic_text"): refuse to store. */
function availability() {
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, reason: 'O cofre de senhas do sistema não está disponível.' };
  }
  if (
    process.platform === 'linux' &&
    typeof safeStorage.getSelectedStorageBackend === 'function' &&
    safeStorage.getSelectedStorageBackend() === 'basic_text'
  ) {
    return {
      ok: false,
      reason:
        'Nenhum cofre de senhas do sistema (KWallet / GNOME Keyring) encontrado; ' +
        'sem ele a senha ficaria sem proteção.',
    };
  }
  return { ok: true, reason: '' };
}

function encrypt(text) {
  return safeStorage.encryptString(String(text)).toString('base64');
}

function decrypt(b64) {
  try {
    return safeStorage.decryptString(Buffer.from(String(b64 || ''), 'base64'));
  } catch {
    return '';
  }
}

/** For the settings form: no password, only whether one is saved. */
function summary(serviceId) {
  const entry = load()[serviceId];
  const { ok, reason } = availability();
  return {
    available: ok,
    reason,
    username: entry ? decrypt(entry.username) : '',
    hasPassword: Boolean(entry?.password),
  };
}

/** `password` undefined/empty keeps the saved one (the form never receives it back). */
function set(serviceId, username, password) {
  const { ok, reason } = availability();
  if (!ok) throw new Error(reason);
  const data = load();
  const prev = data[serviceId];
  const user = String(username || '').trim();
  const pass = password ? String(password) : prev ? decrypt(prev.password) : '';
  if (!user && !pass) {
    remove(serviceId);
    return;
  }
  data[serviceId] = { username: encrypt(user), password: pass ? encrypt(pass) : '' };
  save();
}

function remove(serviceId) {
  const data = load();
  if (!data[serviceId]) return;
  delete data[serviceId];
  save();
}

function has(serviceId) {
  return Boolean(load()[serviceId]);
}

/** Plain credentials for filling the service's login form, or null. */
function get(serviceId) {
  const entry = load()[serviceId];
  if (!entry || !availability().ok) return null;
  const username = decrypt(entry.username);
  const password = entry.password ? decrypt(entry.password) : '';
  if (!username && !password) return null;
  return { username, password };
}

module.exports = { summary, set, remove, has, get };
