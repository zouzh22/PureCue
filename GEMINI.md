# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮雅可比多接触对称冲球冲击波求解、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩的 `Mathavan` 库边黏弹性反弹、袋角低弹硫化护套（`e_jaw ∈ [0.35, 0.54]`）+ `14 mm` 石板导坡 + `1 G` 唇口重力倾覆（温柔顺库吃袋 / 大力双库角往返晃袋吐球，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐），以及**跳球出界三维自由落体、木库顶/实木地板/护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模、哑光羊毛台呢防反光、石板背面防透影与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡，`SlateBed` 启用 `shadowSide: THREE.BackSide` 阻断地板透影，台呢材质设定 `ior = 1.03, specularIntensity = 0.025, roughness = 0.98` 彻底消除低掠射角镜面泛白反光，`toneMappingExposure = 1.02`）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线、3D 菲涅尔透视假想球与 `0.008 ↔ 0.21` 极淡微距呼吸指球/指袋浮空小箭头** + `4x MSAA + SMAA + ACES Filmic`。
  - **63 组多力度纯真实录音 48kHz 声学引擎（零合成音 / 零合成混响 / 零梳状滤波）**：`scripts/build_real_audio_bank.py` 从 `craigsmith` 好莱坞 CC0 拟音库、`KVV_Audio` 96kHz 录音棚台球包（CC-BY 4.0）、`#138405` 高信噪比真实冲球录音（CC-BY 3.0）、`#218168` 真实 12 英尺斯诺克赛场录音（CC0）及 `ekiefl/pooltool`（Apache-2.0）切片 63 组完整 20kHz 频宽、`< 0.25 ms` 零延迟 48kHz WAV（24 组 6 档速度球碰球与清脆炸裂开球“啪”声、16 组 5 档速度皮头/电木击球、12 组 5 档速度橡胶碰库与袋角晃袋、11 组落袋/响袋/石板/地板/巧克与微声真实毛呢滚球音，详见 `THIRD_PARTY_NOTICES.md`）。
  - **联机可扩展「球房制」(`BilliardRoom`)、默认 `Alice / Bob` 席位、全 8 项国际标准规则（ICEA/WPA/WPBSA/UMB/ICP）、独立暂停卡片、全屏球台战术指袋、自由视角回放与惯性化零冲突视角过渡体系**：`src/core/room.ts` 管理可序列化的球房大厅（终局后主菜单点击「返回球台」自动重置开新局）；`Esc` 打开独立「游戏暂停」卡片（`继续游戏 / 重新开局 / 上一杆回放 / 键位指南 / 游戏设置 / 返回主菜单`），「游戏设置」左侧仅排布 4 个纯设置标签并将返回主菜单独立置于底栏；正式规则局 100% 禁用撤回复位；**斯诺克中央记分板实时展示 `击打`、`分差 / 台面剩余 / 差X超分(或已超X·需K杆)` 与 `单杆`，双顶角记录历史进球与白球交换球权，彩球自动指定基于 1000Hz 物理首碰与 `2R` 扫掠遮挡，犯规悬浮条紧贴记分板下方（`top: 82px` 半透明）零视线遮挡**；`F` 键进入隐藏场馆背景的**全屏纯球台 2D 俯视点选画面**（`96.8%` 屏宽铺满并配备几何战术箭头光标，零系统手指指针），`H` 键/右下角按钮/设置页共用 4 分区**统一键位指南**；`P` 键**回放模式**全程保留可见鼠标光标并支持左键 360° 自由旋转、右键/`WASD` 平移、滚轮缩放与倍速点选；标准平杆趴杆瞳孔距球心精确 `11.0 cm`（距杆顶 `9.9 cm`），**跨球权/视角切换采用 $C^2$ 柱坐标-球面视线惯性化过渡与同轴方位角积分**（帧 0 零跳变，且过渡途中玩家一动鼠标立即 `1:1` 接管并 `~80 ms` 柔顺解除自动旋转，零拉扯对抗），出杆采用原生单调时钟 `dtMs` + 抗指针加速压缩曲线（`[0.38, 6.60] m/s`）。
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
