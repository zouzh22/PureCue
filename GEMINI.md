# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮雅可比多接触对称冲球冲击波求解、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩的 `Mathavan` 库边黏弹性反弹、袋角低弹硫化护套（`e_jaw ∈ [0.35, 0.54]`）+ `14 mm` 石板导坡 + `1 G` 唇口重力倾覆（温柔顺库吃袋 / 大力双库角往返晃袋吐球，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐），以及**跳球出界三维自由落体、木库顶/实木地板/护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/聚光 AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线与 3D 菲涅尔透视假想球着色器** + `4x MSAA + SMAA + ACES Filmic`（彻底移除导致近景球杆黑雾阴影的 `N8AO` 与暗角滤镜）。
  - **48kHz 多力度分层声学引擎**：`scripts/bake_hd_audio.py` 离线合成 29 组 48kHz WAV 酚醛球体赫兹接触模态采样、三维镜像源法立体声房间脉冲响应 (`IR`)、跳球木地板/墙裙撞击声及连续调制的石板毛昵滚动摩擦声。
  - **联机可扩展「球房制」(`BilliardRoom`)、顶部正中 15 球槽图形计分板与 ShootersPool 视角体系**：`src/core/room.ts` 以可序列化的 `BilliardRoomConfig` 管理球房大厅（预置 8 间球房 + 新建/自定义球房：玩法、场馆、左右席位玩家/AI/姓名、先手与轮流/胜方开球、抢局与标准对局/自由散台）；屏幕正上方中央采用 ShootersPool 风格图形化 15 球槽对阵计分板（落袋即变空槽，零废话文字）；普通瞄准按住左键前后拉近拉远（`0.34~2.15 m`）、右键切换无顶灯遮挡的 360° 俯视全景、**仅在按住 `S` 后按左/右键**锁杆微调视角；贴库调高杆实时降低被迫抬杆角；AI 回合解耦 `aiCuePose` 自动释放玩家至 `360°` 自由观战视角；击球后 `72%` 视锥束缚紧跟白球绝不丢视野，停球换人采用 `1.35~2.28 s` 五次曲线圆弧漫步过渡消除眩晕。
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
