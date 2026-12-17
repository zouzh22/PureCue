#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

if [ ! -d "$DIR/PureCue.app" ]; then
  echo "正在首次编译原生 macOS 版 PureCue.app..."
  npm run build:macos
fi

echo "正在启动 PureCue 原生桌面台球模拟器 (无常驻后台进程)..."
open "$DIR/PureCue.app"
