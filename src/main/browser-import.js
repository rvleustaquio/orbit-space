const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { session } = require('electron');

const CHROMIUM_CANDIDATES = [
  {
    id: 'brave',
    label: 'Brave',
    desktop: ['brave-browser', 'brave-browser-stable'],
    cookies: path.join(os.homedir(), '.config/BraveSoftware/Brave-Browser/Default/Cookies'),
    keyringApps: ['brave', 'Brave Safe Storage', 'chrome'],
  },
  {
    id: 'chrome',
    label: 'Google Chrome',
    desktop: ['google-chrome', 'google-chrome-stable'],
    cookies: path.join(os.homedir(), '.config/google-chrome/Default/Cookies'),
    keyringApps: ['chrome', 'Chrome Safe Storage'],
  },
  {
    id: 'chromium',
    label: 'Chromium',
    desktop: ['chromium', 'chromium-browser'],
    cookies: path.join(os.homedir(), '.config/chromium/Default/Cookies'),
    keyringApps: ['chromium', 'Chrome Safe Storage', 'chrome'],
  },
];

function defaultDesktopId() {
  try {
    return execFileSync('xdg-settings', ['get', 'default-web-browser'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    return '';
  }
}

function findBrowserProfile() {
  const desktop = defaultDesktopId().toLowerCase();
  const ordered = [
    ...CHROMIUM_CANDIDATES.filter((c) => c.desktop.some((d) => desktop.includes(d))),
    ...CHROMIUM_CANDIDATES,
  ];
  const seen = new Set();
  for (const candidate of ordered) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    if (fs.existsSync(candidate.cookies)) return candidate;
  }
  return null;
}

function lookupKeyringPassword(apps) {
  for (const app of apps) {
    try {
      const out = execFileSync('secret-tool', ['lookup', 'application', app], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (out) return out;
    } catch {
      /* try next */
    }
  }
  return 'peanuts';
}

function deriveChromeKey(password) {
  return crypto.pbkdf2Sync(password, 'saltysalt', 1, 16, 'sha1');
}

function decryptChromeValue(encrypted, key) {
  if (!encrypted || encrypted.length < 4) return '';
  const prefix = encrypted.subarray(0, 3).toString('utf8');
  if (prefix !== 'v10' && prefix !== 'v11') {
    return encrypted.toString('utf8');
  }
  const iv = Buffer.alloc(16, ' ');
  const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
  decipher.setAutoPadding(true);
  const decrypted = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()]);
  return decrypted.toString('utf8');
}

function readCookieRows(cookiesPath, targetHost) {
  const py = `
import os, shutil, sqlite3, tempfile, json, sys, base64
src, target = sys.argv[1], sys.argv[2].lower()
tmpdir = tempfile.mkdtemp(prefix="orbit-cookies-")
dest = os.path.join(tmpdir, "Cookies")
shutil.copy2(src, dest)
for s in ("-journal", "-wal", "-shm"):
    p = src + s
    if os.path.exists(p):
        try: shutil.copy2(p, dest + s)
        except Exception: pass
con = sqlite3.connect(f"file:{dest}?mode=ro", uri=True)
rows = con.execute(
  "SELECT host_key, name, value, encrypted_value, path, expires_utc, is_secure, is_httponly FROM cookies"
).fetchall()
con.close()
shutil.rmtree(tmpdir, ignore_errors=True)
out=[]
for host,name,value,enc,cpath,expires,secure,httponly in rows:
    h=(host or "").lstrip(".").lower()
    if not h: continue
    if not (target==h or target.endswith("."+h) or h.endswith("."+target)):
        continue
    out.append({
      "host": host,
      "name": name,
      "value": value or "",
      "encrypted_value_b64": base64.b64encode(enc or b"").decode("ascii"),
      "path": cpath or "/",
      "expires_utc": expires or 0,
      "secure": bool(secure),
      "httpOnly": bool(httponly),
    })
print(json.dumps(out))
`;
  const raw = execFileSync('python3', ['-c', py, cookiesPath, targetHost], {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return JSON.parse(raw);
}

function rowsToCookies(rows, key) {
  return rows
    .map((row) => {
      let value = row.value || '';
      if (!value && row.encrypted_value_b64) {
        try {
          value = decryptChromeValue(Buffer.from(row.encrypted_value_b64, 'base64'), key);
        } catch {
          value = '';
        }
      }
      return {
        host: row.host,
        name: row.name,
        value,
        path: row.path || '/',
        secure: Boolean(row.secure),
        httpOnly: Boolean(row.httpOnly),
        expirationDate:
          row.expires_utc > 0 ? Math.floor(row.expires_utc / 1000000 - 11644473600) : undefined,
      };
    })
    .filter((c) => c.name && c.value);
}

async function importCookiesForUrl(partition, url) {
  const profile = findBrowserProfile();
  if (!profile) {
    return {
      ok: false,
      imported: 0,
      browser: null,
      error: 'Nenhum perfil Brave/Chrome/Chromium encontrado.',
    };
  }

  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return { ok: false, imported: 0, browser: profile.label, error: 'URL inválida' };
  }

  const password = lookupKeyringPassword(profile.keyringApps);
  const key = deriveChromeKey(password);

  let cookies;
  try {
    cookies = rowsToCookies(readCookieRows(profile.cookies, hostname), key);
  } catch (err) {
    return {
      ok: false,
      imported: 0,
      browser: profile.label,
      error: err?.message || 'Falha ao ler cookies. Feche o navegador e tente novamente.',
    };
  }

  const ses = session.fromPartition(partition);
  let imported = 0;
  for (const c of cookies) {
    const domainHost = String(c.host || '').replace(/^\./, '');
    const cookieUrl = `${c.secure ? 'https' : 'http'}://${domainHost}${c.path || '/'}`;
    try {
      await ses.cookies.set({
        url: cookieUrl,
        name: c.name,
        value: c.value,
        domain: c.host,
        path: c.path || '/',
        secure: c.secure,
        httpOnly: c.httpOnly,
        expirationDate: c.expirationDate,
      });
      imported += 1;
    } catch {
      try {
        await ses.cookies.set({
          url: `https://${hostname}/`,
          name: c.name,
          value: c.value,
          path: c.path || '/',
          secure: true,
          httpOnly: c.httpOnly,
          expirationDate: c.expirationDate,
        });
        imported += 1;
      } catch {
        /* skip */
      }
    }
  }

  await ses.cookies.flushStore();
  return {
    ok: imported > 0,
    imported,
    browser: profile.label,
    error:
      imported > 0
        ? null
        : 'Nenhum cookie usable para este domínio (login pode exigir IndexedDB, ex.: WhatsApp).',
  };
}

function detectBrowserImport() {
  const profile = findBrowserProfile();
  return {
    available: Boolean(profile),
    browser: profile?.label || null,
    desktop: defaultDesktopId() || null,
  };
}

module.exports = {
  detectBrowserImport,
  importCookiesForUrl,
};
