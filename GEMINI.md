# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 刚体摩擦学物理核**：塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、`Mathavan` 库边黏弹性反弹与紧袋口晃袋 (`Jaw Rattle`)、石板圆孔三维重力倾覆落袋。
  - **次世代 4K PBR 与后处理渲染管线**：Three.js WebGL2 + PolyHaven CC0 4K 物理材质贴图组 (`Diffuse` / `NormalGL` / `ARM`) + 32-bit `.hdr` 球房光场 + 天鹅绒掠射角台昵 (`sheen`) + `N8AO` 屏幕空间环境光遮蔽 + 物理 HDR Mipmap 泛光 + `SMAA` + `ACES Filmic`。
  - **48kHz 多力度分层声学引擎**：`scripts/bake_hd_audio.py` 离线合成 29 组 48kHz WAV 酚醛球体赫兹接触模态采样、三维镜像源法立体声房间脉冲响应 (`IR`) 及连续调制的石板毛昵滚动摩擦声。
  - **ShootersPool 原生鼠标与组合键规范**：零按键原生鼠标瞄准（点击画面激活 CoreGraphics / Pointer Lock 无边界捕获），`按住 S + 推拉鼠标` 运杆出杆，`按住 E + 鼠标` 调母球打点，`按住 B + 鼠标` 调抬杆角与手架，`按住 V + 鼠标` 自由移动视角，`按住 M + 鼠标` 移自由球，`1~4` 切四槽球杆盒；平时保持极简零遮挡画面，全部 9 轴灵敏度与定制收纳于 `Esc` 菜单。
- **跨平台与云端研发约定**：
  - **云端主力编译与无头渲染节点**：`codex-workbench:/workspace/purecue/`（96 核，避免占用本机 M5 资源）。
  - **macOS 原生桌面端**：`platforms/macos/PureCueApp.swift`（Swift 6 + AppKit + CoreGraphics 原生无边界鼠标桥接 + `WKURLSchemeHandler` `purecue://` 离线加载内嵌高清资产，**零常驻后台守护进程**），双击入口 `PureCue.app` / `启动 PureCue 台球.command`。
  - **Windows / Android 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2）、`platforms/android/capacitor.config.ts`（Capacitor 6）。

## 二、常用命令
- 拉取/烘焙 4K PBR、HDRI 与 48kHz WAV 高清资产：`npm run setup:assets`
- 运行物理与规则单测：`npm test`
- 编译打包 macOS 原生应用：`npm run build:macos`
