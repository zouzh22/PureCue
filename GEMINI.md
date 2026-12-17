# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue`（开源第一人称刚体物理台球模拟器，MIT License）。
- **核心架构**：TypeScript + Three.js WebGL2 PBR + 自研 `2000 Hz` (`Δt = 0.5 ms`) 刚体摩擦学物理引擎 + 程序化 WebAudio 模态声学合成器。
- **跨平台交付形态**：
  - **macOS 原生桌面端（主力首选）**：`platforms/macos/PureCueApp.swift`（基于 Swift 6 + AppKit + `WKWebView` + `WKURLSchemeHandler` `purecue://` 内存静态资源协议，**严禁引入任何需要后台常驻的本地 HTTP 守护进程**）。编译产物为根目录 `PureCue.app`（`arm64`，约 `1.9 MB`），配套双击即用入口 `启动 PureCue 台球.command`。
  - **Windows 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2 / WebView2）。
  - **Android 扩展端**：`platforms/android/capacitor.config.ts`（Capacitor 6，核心相机与运杆 UI 已原生支持 `touchstart/touchmove` 与 `PointerEvent` 触控）。

## 二、物理与几何铁律
- **坐标系与国际单位制（SI）**：`X` 轴为球台长轴（`-L/2` 开球/Baulk 端 → `+L/2` 置球点/黑球端），`Y` 轴向上（`Y = 0` 为石板台昵上表面，静止球心位于 `Y = R`），`Z` 轴为短轴（站在 `-X` 朝 `+X` 观察时，`-Z` 为左侧，`+Z` 为右侧；斯诺克 D 区严格遵守左绿 `-r_D`、中棕 `0`、右黄 `+r_D`）。
- **视觉与碰撞几何同源**：`src/render/tableBuilder.ts` 的三维库边、圆弧袋角及石板圆形掏孔必须 100% 由 `src/core/tables.ts` 生成的 `TableBlueprint` 同一组参数驱动，严禁视觉网格与物理碰撞体脱节。

## 三、常用构建与验证命令
- 运行物理与规则单测：`npm test`
- 开发调试预览：`npm run dev`
- 编译 macOS 原生 `.app`：`npm run build:macos`
