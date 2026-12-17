#!/bin/bash
set -e
# Refresh desktop/icon caches when tools are available.
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database -q /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
# Electron chrome-sandbox needs setuid root when present.
SANDBOX="$(dirname "$(readlink -f /usr/bin/orbit-space 2>/dev/null || true)")/chrome-sandbox"
if [[ -f /opt/Orbit Space/chrome-sandbox ]]; then
  SANDBOX="/opt/Orbit Space/chrome-sandbox"
fi
# electron-builder default install path
for candidate in \
  "/opt/Orbit Space/chrome-sandbox" \
  "/usr/lib/orbit-space/chrome-sandbox"
do
  if [[ -f "$candidate" ]]; then
    chmod 4755 "$candidate" || true
    chown root:root "$candidate" || true
  fi
done
