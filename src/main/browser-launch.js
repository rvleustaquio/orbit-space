const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const BROWSER_CANDIDATES = [
  {
    id: 'brave',
    desktop: ['brave-browser', 'brave'],
    bins: ['brave', 'brave-browser', 'brave-browser-stable'],
  },
  {
    id: 'chrome',
    desktop: ['google-chrome', 'google-chrome-stable'],
    bins: ['google-chrome-stable', 'google-chrome'],
  },
  {
    id: 'chromium',
    desktop: ['chromium', 'chromium-browser'],
    bins: ['chromium', 'chromium-browser'],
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

function which(bin) {
  try {
    return execFileSync('which', [bin], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function resolveBrowser() {
  const desktop = defaultDesktopId().toLowerCase();
  const ordered = [
    ...BROWSER_CANDIDATES.filter((c) => c.desktop.some((d) => desktop.includes(d))),
    ...BROWSER_CANDIDATES,
  ];
  const seen = new Set();
  for (const candidate of ordered) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    for (const bin of candidate.bins) {
      const resolved = which(bin);
      if (resolved) {
        return { id: candidate.id, bin: resolved, label: candidate.id };
      }
    }
  }
  return null;
}

function isolatedProfileDir(serviceId) {
  return path.join(app.getPath('userData'), 'browser-profiles', serviceId);
}

/**
 * Same model as Cinnamon WebApp Manager for Chromium browsers:
 * - isolated → --app + --user-data-dir=<dedicated>
 * - shared   → --app only (browser default profile)
 */
function launchWebApp({ serviceId, url, isolateProfile, name }) {
  const browser = resolveBrowser();
  if (!browser) {
    throw new Error('Nenhum Brave/Chrome/Chromium encontrado no sistema.');
  }

  const codename = `OrbitSpace-${String(serviceId).slice(0, 8)}`;
  const args = [`--app=${url}`, `--class=${codename}`, `--name=${codename}`];

  if (isolateProfile) {
    const profilePath = isolatedProfileDir(serviceId);
    fs.mkdirSync(profilePath, { recursive: true });
    args.push(`--user-data-dir=${profilePath}`);
  }

  const child = spawn(browser.bin, args, {
    detached: true,
    stdio: 'ignore',
    env: process.env,
  });
  child.unref();

  return {
    ok: true,
    browser: browser.label,
    bin: browser.bin,
    isolated: Boolean(isolateProfile),
    name: name || codename,
  };
}

function detectLauncher() {
  const browser = resolveBrowser();
  return {
    available: Boolean(browser),
    browser: browser?.label || null,
    bin: browser?.bin || null,
    desktop: defaultDesktopId() || null,
    home: os.homedir(),
  };
}

module.exports = {
  launchWebApp,
  detectLauncher,
  isolatedProfileDir,
  resolveBrowser,
};
