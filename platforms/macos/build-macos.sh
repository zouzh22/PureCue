#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APP_DIR="$ROOT_DIR/PureCue.app"
BUILD_TMP="$ROOT_DIR/platforms/macos/build"

echo "==> [1/4] Ensuring web assets in dist/ are built..."
if [ ! -f "$ROOT_DIR/dist/index.html" ]; then
  (cd "$ROOT_DIR" && npm run build)
fi

echo "==> [2/4] Preparing PureCue.app bundle structure..."
rm -rf "$APP_DIR" "$BUILD_TMP"
mkdir -p "$APP_DIR/Contents/MacOS"
mkdir -p "$APP_DIR/Contents/Resources/web"
mkdir -p "$BUILD_TMP/AppIcon.iconset"

cp "$ROOT_DIR/platforms/macos/Info.plist" "$APP_DIR/Contents/Info.plist"
cp -R "$ROOT_DIR/dist/"* "$APP_DIR/Contents/Resources/web/"

echo "==> [3/4] Generating native macOS AppIcon.icns..."
swift "$ROOT_DIR/platforms/macos/GenerateIcon.swift" "$BUILD_TMP/icon_1024.png"
for sz in 16 32 128 256 512; do
  sips -z $sz $sz "$BUILD_TMP/icon_1024.png" --out "$BUILD_TMP/AppIcon.iconset/icon_${sz}x${sz}.png" >/dev/null
  sz2=$((sz * 2))
  sips -z $sz2 $sz2 "$BUILD_TMP/icon_1024.png" --out "$BUILD_TMP/AppIcon.iconset/icon_${sz}x${sz}@2x.png" >/dev/null
done
iconutil -c icns "$BUILD_TMP/AppIcon.iconset" -o "$APP_DIR/Contents/Resources/AppIcon.icns"

echo "==> [4/4] Compiling native Apple Silicon (arm64) Swift 6 PureCue binary..."
swiftc -O -parse-as-library \
  -framework Cocoa \
  -framework WebKit \
  "$ROOT_DIR/platforms/macos/PureCueApp.swift" \
  -o "$APP_DIR/Contents/MacOS/PureCue"

codesign --force --deep --sign - "$APP_DIR" >/dev/null 2>&1 || true
rm -rf "$BUILD_TMP"

echo "==> Built native macOS bundle: $APP_DIR"
