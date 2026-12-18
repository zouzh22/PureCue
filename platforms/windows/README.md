# PureCue Windows 桌面版打包指南 (Tauri v2 / WebView2)

PureCue 核心物理引擎（2000Hz 刚体碰撞）、八大国际台球规则与战术 AI、Three.js 实体 CAD `.glb` 渲染器以及 63 组 48kHz 真实录音 WebAudio 声学引擎均为 100% 平台无关的前端构建产物（`dist/`，含全套离线球台/球房 `.glb`、32-bit `.hdr` 光场与 48kHz WAV 音频共 `~44 MB`）。

在 Windows 10 / 11（如 RTX 3070 Ti 游戏本/台式机）上，通过 **Tauri v2** 调用系统原生 Edge WebView2 硬件加速（Direct3D 11/12 后端 + HTML5 Raw Pointer Lock 无边界鼠标瞄准），打包后独立安装包约 `~48 MB`，无需附带百兆 Chromium 内核，内存占用显著低于 Electron。

## 本地或 CI 构建步骤

1. 在 Windows 机器（或 GitHub Actions `windows-latest` Runner）安装 Rust 工具链与 Node.js 20+：
   ```powershell
   npm install
   npm run build
   npm install -D @tauri-apps/cli@^2.0.0
   ```
2. 使用当前目录下的 `tauri.conf.json` 执行生产打包：
   ```powershell
   npx tauri build --config platforms/windows/tauri.conf.json
   ```
3. 生成的原生 `.exe` / `.msi` 安装程序位于 `src-tauri/target/release/bundle/`。
