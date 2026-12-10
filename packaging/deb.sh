#!/usr/bin/env bash
# Runs in Linux from build/linux: packs ./Confcrow into a .deb and a portable .tar.gz.
set -euo pipefail
VERSION=$1
root=$(mktemp -d)   # a Linux file system, so permissions survive
trap 'rm -rf "$root"' EXIT
mkdir -p "$root/DEBIAN" "$root/opt/confcrow" "$root/usr/bin" "$root/usr/share/applications" "$root/usr/share/icons/hicolor/512x512/apps"
cp -r Confcrow/. "$root/opt/confcrow/"
rm "$root/opt/confcrow/deb.sh"
mv "$root/opt/confcrow/confcrow.desktop" "$root/usr/share/applications/"
cp "$root/opt/confcrow/confcrow.png" "$root/usr/share/icons/hicolor/512x512/apps/"
find "$root" -type d -exec chmod 755 {} +
find "$root" -type f -exec chmod 644 {} +
chmod 755 "$root/opt/confcrow/confcrow"
ln -s /opt/confcrow/confcrow "$root/usr/bin/confcrow"
cat > "$root/DEBIAN/control" <<EOF
Package: confcrow
Version: $VERSION
Architecture: amd64
Maintainer: badnite.tech <noreply@badnite.tech>
Depends: libstdc++6, libgcc-s1, zlib1g, libssl3t64 | libssl3, libc6, libwebkit2gtk-4.1-0, libnotify4, libicu74 | libicu76 | libicu78 | libicu72
Section: editors
Priority: optional
Homepage: https://badnite.tech
Description: Checks and tidies configuration files
 Recognises YAML, nginx, netplan, sshd, fstab and more, explains mistakes and tidies them.
EOF
dpkg-deb --root-owner-group --build "$root" "confcrow_${VERSION}_amd64.deb" >/dev/null

# portable archive, also built on the Linux file system for correct permissions
out=$PWD
stage=$(mktemp -d)
trap 'rm -rf "$root" "$stage"' EXIT
mkdir -p "$stage/Confcrow"
cp -r Confcrow/. "$stage/Confcrow/"
rm "$stage/Confcrow/deb.sh" "$stage/Confcrow/confcrow.desktop"
touch "$stage/Confcrow/portable"
find "$stage" -type d -exec chmod 755 {} +
find "$stage" -type f -exec chmod 644 {} +
chmod 755 "$stage/Confcrow/confcrow"
tar -C "$stage" --owner=0 --group=0 -czf "$out/Confcrow-$VERSION-linux-x64-portable.tar.gz" Confcrow
