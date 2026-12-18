# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩的 `Mathavan` 库边黏弹性反弹与 `C¹` 圆弧紧袋口晃袋 (`Jaw Rattle`)、石板圆孔三维重力倾覆落袋（与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐），以及**跳球出界三维自由落体、木库顶/实木地板/护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/聚光 AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线与 3D 菲涅尔透视假想球着色器** + `4x MSAA + SMAA + ACES Filmic`（彻底移除导致近景球杆黑雾阴影的 `N8AO` 与暗角滤镜）。
  - **48kHz 多力度分层声学引擎**：`scripts/bake_hd_audio.py` 离线合成 29 组 48kHz WAV 酚醛球体赫兹接触模态采样、三维镜像源法立体声房间脉冲响应 (`IR`)、跳球木地板/墙裙撞击声及连续调制的石板毛昵滚动摩擦声。
  - **默认完整规则双角自练、纯线性出杆与杆高 `1:1` 同步丝滑视角**：默认 `单人练球` (`solo_match`) 启用完整官方规则的双角色自练（`选手 1` vs `选手 2` 均由玩家控制，另设 `人机对战` 与 `自由无规则`）；每杆打完自动清零加塞与抬杆，`R` 键支持物理+规则双快照原子撤回；`1:1` 纯线性物理出杆速度传递（自动剥离回拉顶点静止停顿时长）；后斯诺/贴库被迫抬杆或按 `B` 抬杆时相机仰角与球杆 `1:1` 实时同步抬升，低视角看线后按 `S` 丝滑过渡至标准下巴击球高度，按住鼠标左/右键锁杆微调视角、按 `C` 键一键复位；macOS 原生深色标题栏支持自由拖拽。
- **跨平台与云端研发约定**：
  - **云端主力编译与无头渲染节点**：`codex-workbench:/workspace/purecue/`（96 核，避免占用本机 M5 资源）。
  - **macOS 原生桌面端**：`platforms/macos/PureCueApp.swift`（Swift 6 + AppKit + CoreGraphics 原生无边界鼠标桥接 + `WKURLSchemeHandler` `purecue://` 离线加载内嵌高清资产，**零常驻后台守护进程**），双击入口 `PureCue.app` / `启动 PureCue 台球.command`。
  - **Windows / Android 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2）、`platforms/android/capacitor.config.ts`（Capacitor 6）。

## 二、常用命令
- 拉取/烘焙 4K PBR、HDRI 与 48kHz WAV 高清资产：`npm run setup:assets`
- 云端实体 CAD 布尔构建 5 张 `.glb` 球台并执行 `trimesh` 几何共面/袋口射线检验：`npm run build:cad`
- 拉取并通过 Blender 4.2 打包 PolyHaven CC0 球房家具 `.glb`：`npm run fetch:hall`
- 运行物理与规则单测：`npm test`
- 编译打包 macOS 原生应用：`npm run build:macos`
