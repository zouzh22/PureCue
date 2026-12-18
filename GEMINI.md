# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 刚体摩擦学物理核**：塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、`Mathavan` 库边黏弹性反弹与紧袋口晃袋 (`Jaw Rattle`)、石板圆孔三维重力倾覆落袋。
  - **精细多部件三维建模与后处理渲染管线**：Three.js WebGL2 + 独立压铸金属护角球台（含三维编织网兜、桌下黄铜十字架杆器、直线木纹导轨）+ 立体凹凸护墙板/藻井木梁/百叶窗/软包看台球房建模 + 八款手工镶嵌三维球杆（鲍鱼贝菱形、四插火焰蝴蝶纹、3K 斜纹碳纤等）+ `3D 球杆装备库展厅 (K)` + 四样式无级长短三维辅助线 (`G`) + 32-bit `.hdr` 光场 + `N8AO` + `HDR Bloom` + `SMAA` + `ACES Filmic`。
  - **48kHz 多力度分层声学引擎**：`scripts/bake_hd_audio.py` 离线合成 29 组 48kHz WAV 酚醛球体赫兹接触模态采样、三维镜像源法立体声房间脉冲响应 (`IR`) 及连续调制的石板毛昵滚动摩擦声。
  - **零延迟相机局部坐标系操控与两级简洁菜单**：macOS `120Hz` 增量合并防积压原生鼠标桥接（松手零漂移）；`按住 M` 摆球与 `按住 V` 自由视角严格对齐当前实时相机屏幕右向与前向；一级设置保持极简直观，高阶物理与人机参数统一折叠于二级高级设置面板。
- **跨平台与云端研发约定**：
  - **云端主力编译与无头渲染节点**：`codex-workbench:/workspace/purecue/`（96 核，避免占用本机 M5 资源）。
  - **macOS 原生桌面端**：`platforms/macos/PureCueApp.swift`（Swift 6 + AppKit + CoreGraphics 原生无边界鼠标桥接 + `WKURLSchemeHandler` `purecue://` 离线加载内嵌高清资产，**零常驻后台守护进程**），双击入口 `PureCue.app` / `启动 PureCue 台球.command`。
  - **Windows / Android 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2）、`platforms/android/capacitor.config.ts`（Capacitor 6）。

## 二、常用命令
- 拉取/烘焙 4K PBR、HDRI 与 48kHz WAV 高清资产：`npm run setup:assets`
- 运行物理与规则单测：`npm test`
- 编译打包 macOS 原生应用：`npm run build:macos`
