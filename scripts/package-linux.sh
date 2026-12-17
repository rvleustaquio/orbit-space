#!/usr/bin/env bash
# Build Orbit Space .deb and Arch .pkg.tar.zst from electron-builder dir output.
# Avoids electron-builder fpm (needs libcrypt.so.1 on Arch).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

NAME="orbit-space"
PRODUCT="Orbit Space"
VERSION="$(node -p "require('./package.json').version")"
ARCH_DEB="amd64"
ARCH_PAC="x86_64"
APP_DIR="dist/linux-unpacked"
OPT_DIR="opt/${PRODUCT}"
OUT_DEB="dist/${NAME}-${VERSION}-${ARCH_DEB}.deb"
OUT_PAC="dist/${NAME}-${VERSION}-1-${ARCH_PAC}.pkg.tar.zst"

TARGETS="${1:-all}"

echo "==> Packaging app directory (electron-builder dir)"
npx electron-builder --linux dir --x64 --publish never

BIN_REL="orbit-space"
if [[ ! -x "${APP_DIR}/${BIN_REL}" ]]; then
  if [[ -x "${APP_DIR}/${PRODUCT}" ]]; then
    BIN_REL="${PRODUCT}"
  else
    echo "Missing binary in ${APP_DIR}" >&2
    ls -la "${APP_DIR}" >&2 || true
    exit 1
  fi
fi

stage_common() {
  local stage="$1"
  rm -rf "$stage"
  mkdir -p \
    "${stage}/${OPT_DIR}" \
    "${stage}/usr/bin" \
    "${stage}/usr/share/applications" \
    "${stage}/usr/share/icons/hicolor/128x128/apps" \
    "${stage}/usr/share/icons/hicolor/256x256/apps" \
    "${stage}/usr/share/icons/hicolor/512x512/apps" \
    "${stage}/usr/share/licenses/${NAME}"

  cp -a "${APP_DIR}/." "${stage}/${OPT_DIR}/"
  # Normalize binary name for /usr/bin symlink
  if [[ "${BIN_REL}" != "orbit-space" && -x "${stage}/${OPT_DIR}/${BIN_REL}" ]]; then
    ln -sfn "${BIN_REL}" "${stage}/${OPT_DIR}/orbit-space"
  fi
  ln -sfn "/${OPT_DIR}/orbit-space" "${stage}/usr/bin/orbit-space"

  install -m644 build/orbit-space.desktop "${stage}/usr/share/applications/orbit-space.desktop"
  sed -i 's|^Exec=.*|Exec=orbit-space %U|' "${stage}/usr/share/applications/orbit-space.desktop"
  sed -i 's|^Icon=.*|Icon=orbit-space|' "${stage}/usr/share/applications/orbit-space.desktop"

  install -m644 build/icons/128x128.png "${stage}/usr/share/icons/hicolor/128x128/apps/orbit-space.png"
  install -m644 build/icons/256x256.png "${stage}/usr/share/icons/hicolor/256x256/apps/orbit-space.png"
  install -m644 build/icons/512x512.png "${stage}/usr/share/icons/hicolor/512x512/apps/orbit-space.png"
  install -m644 LICENSE "${stage}/usr/share/licenses/${NAME}/LICENSE"

  if [[ -f "${stage}/${OPT_DIR}/chrome-sandbox" ]]; then
    chmod 4755 "${stage}/${OPT_DIR}/chrome-sandbox" || true
  fi
}

build_deb() {
  local stage="dist/deb-root"
  stage_common "$stage"
  mkdir -p "${stage}/DEBIAN"

  local size
  size="$(du -sk "${stage}/${OPT_DIR}" | awk '{print $1}')"

  cat > "${stage}/DEBIAN/control" <<EOF
Package: ${NAME}
Version: ${VERSION}
Section: net
Priority: optional
Architecture: ${ARCH_DEB}
Maintainer: Orbit Space <orbit-space@local>
Homepage: https://github.com/orbit-space/orbit-space
Installed-Size: ${size}
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1
Description: Multi-webapp desktop client with isolated profiles
 Painel único para webapps do dia a dia, cada um com perfil isolado.
EOF

  install -m755 build/after-install.sh "${stage}/DEBIAN/postinst"
  install -m755 build/after-remove.sh "${stage}/DEBIAN/postrm"

  if command -v dpkg-deb >/dev/null 2>&1; then
    dpkg-deb --root-owner-group --build "$stage" "$OUT_DEB"
  else
    # Portable .deb without dpkg-deb (ar + tar)
    local debwork="dist/deb-build"
    rm -rf "$debwork"
    mkdir -p "$debwork"
    (
      cd "${stage}/DEBIAN"
      tar --owner=0 --group=0 -czf "$ROOT/$debwork/control.tar.gz" .
    )
    (
      cd "$stage"
      tar --owner=0 --group=0 -cJf "$ROOT/$debwork/data.tar.xz" --exclude=./DEBIAN .
    )
    echo "2.0" > "$debwork/debian-binary"
    (
      cd "$debwork"
      ar r "$ROOT/$OUT_DEB" debian-binary control.tar.gz data.tar.xz
    )
  fi
  echo "Built ${OUT_DEB} ($(du -h "$OUT_DEB" | awk '{print $1}'))"
}

build_arch() {
  # Use makepkg against packaging/arch/PKGBUILD (clean Arch package format).
  echo "==> Building Arch package via makepkg"
  (
    cd packaging/arch
    rm -rf pkg src *.pkg.tar.* 2>/dev/null || true
    makepkg -f CLEANBUILD=1
  )
  local built
  built="$(ls -1t packaging/arch/${NAME}-${VERSION}-*.pkg.tar.* 2>/dev/null | head -n1 || true)"
  [[ -n "$built" ]] || {
    echo "makepkg did not produce a package" >&2
    return 1
  }
  mkdir -p dist
  cp -f "$built" "dist/$(basename "$built")"
  # Stable alias for docs
  cp -f "$built" "$OUT_PAC"
  echo "Built dist/$(basename "$built")"
}

case "$TARGETS" in
  deb) build_deb ;;
  arch|pacman) build_arch ;;
  all)
    build_arch
    build_deb
    ;;
  *)
    echo "Usage: $0 [all|deb|arch]" >&2
    exit 1
    ;;
esac

echo "==> Artifacts"
ls -lh dist/*.deb dist/*.pkg.tar.* 2>/dev/null || ls -lh dist/
