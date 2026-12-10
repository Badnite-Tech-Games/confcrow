#!/usr/bin/env bash
# Builds every package into release/. Run from Git Bash on Windows:
#   bash packaging/build.sh
# Needs: .NET 11 SDK, NSIS, WSL (for the .deb), Node.js.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(sed -n 's:.*<Version>\(.*\)</Version>.*:\1:p' Confcrow.csproj)
NSIS="${NSIS:-/c/Program Files (x86)/NSIS/makensis.exe}"

rm -rf release build
mkdir -p release build
[ -d node_modules ] || npm ci
npm run build

publish() {
  dotnet publish Confcrow.csproj -c Release -r "$1" --self-contained -p:PublishSingleFile=true \
    -p:IncludeNativeLibrariesForSelfExtract=true -o "$2" --nologo -v q
  cp LICENSE packaging/THIRD-PARTY.md README.md README.tr.md "$2"/
  cp -r packaging/licenses "$2"/
}

# Windows
win=build/win/Confcrow
publish win-x64 "$win"
cp assets/confcrow.ico "$win"/
(cd build/win && MSYS_NO_PATHCONV=1 "$NSIS" -V2 -DVERSION="$VERSION" "$(cygpath -w ../../packaging/installer.nsi)")
touch "$win/portable"
(cd build/win && powershell.exe -NoProfile -Command "Compress-Archive -Path Confcrow -DestinationPath ../../release/Confcrow-$VERSION-windows-x64-portable.zip")

# Linux
linux=build/linux/Confcrow
publish linux-x64 "$linux"
cp assets/confcrow.png packaging/confcrow.desktop packaging/deb.sh "$linux"/
(cd build/linux && MSYS_NO_PATHCONV=1 wsl.exe bash Confcrow/deb.sh "$VERSION")
mv build/linux/*.deb build/linux/*.tar.gz release/

# the in-app updater only installs signed files; the key is on the maker's computer
[ -f "$HOME/.badnite/update-key.pem" ] || echo "WARNING: no signing key, installed copies will not update to this build"
[ -f "$HOME/.badnite/update-key.pem" ] && pwsh -NoProfile -NonInteractive -File packaging/sign.ps1 -File "$(cygpath -w release/*setup.exe)"

(cd release && sha256sum *.exe *.zip *.deb *.tar.gz > SHA256SUMS.txt)
ls -l release
