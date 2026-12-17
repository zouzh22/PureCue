# PureCue Windows 桌面版打包指南 (Tauri v2 / WebView2)

PureCue 核心物理引擎（2000Hz 刚体碰撞）、八大规则状态机、Three.js PBR 渲染器与程序化 WebAudio 合成器均为 100% 平台无关的静态前端构建产物（`dist/`，Gzip 后仅 `~195 KB`）。

在 Windows 10 / 11（如 RTX 3070 Ti 台式机/游戏本）上，使用 **Tauri v2** 调用系统原生 Edge WebView2 硬件加速（Direct3D 11/12 ANGLE 后端），安装包体积小于 `8 MB`，内存占用远低于传统 Electron 套壳。

## 本地或 CI 构建步骤

1. 在 Windows 机器（或 GitHub Actions `windows-latest` Runner）安装 Rust 工具链与 Node.js 20+：
   ```powershell
   npm install
   npm install -D @tauri-apps/cli@^2.0.0
   ```
2. 使用当前目录下的 `tauri.conf.json` 执行生产打包：
   ```powershell
   npx tauri build --config platforms/windows/tauri.conf.json
   ```
3. 生成的原生 `.exe` / `.msi` 安装程序位于 `src-tauri/target/release/bundle/`。
