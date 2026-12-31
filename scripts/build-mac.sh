#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]]
export CSC_IDENTITY_AUTO_DISCOVERY=false
node_modules/.bin/electron-builder --mac dir --arm64 --publish never
name="Golden Hand Admin"
app="dist/mac-arm64/$name.app"
bin="$app/Contents/MacOS/$name"
lipo -verify_arch arm64 "$bin"
# Local ad-hoc signature only. This build is not notarized.
codesign --deep --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict --verbose=2 "$app"
version=$(node -p 'require("./package.json").version')
dmg="dist/Golden-Hand-Admin-$version-arm64.dmg"
stage=$(mktemp -d)
ditto "$app" "$stage/$name.app"
ln -s /Applications "$stage/Applications"
hdiutil create -volname "$name" -srcfolder "$stage" -format UDZO -fs HFS+ -ov "$dmg"
hdiutil verify "$dmg"
shasum -a 256 "$dmg"
