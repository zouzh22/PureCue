# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮雅可比多接触对称冲球冲击波求解、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩的 `Mathavan` 库边黏弹性反弹、袋角低弹硫化护套（`e_jaw ∈ [0.35, 0.54]`）+ `14 mm` 石板导坡 + `1 G` 唇口重力倾覆（温柔顺库吃袋 / 大力双库角往返晃袋吐球，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐），以及**跳球出界三维自由落体、木库顶/实木地板/护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模、石板背面防透影与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡，`SlateBed` 启用 `shadowSide: THREE.BackSide` 彻底阻断球桌下方地板透影并在台面呈现多灯柔和球影）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/聚光 AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线、3D 菲涅尔透视假想球与 2D/3D 正弦呼吸式半透明指球/指袋浮空箭头** + `4x MSAA + SMAA + ACES Filmic`。
  - **48kHz 真实台球麦克风录音采样声学引擎**：`scripts/build_real_audio_bank.py` 基于 `ekiefl/pooltool`（Apache-2.0）与 Freesound CC0 1.0 真实台球录音母带处理 32 组 `< 0.35 ms` 零延迟 48kHz WAV（球碰球、皮头/电木开球击球、K-66 库边、硫化袋角高频晃袋、轻落袋/快进袋/高球速皮革铜口响袋、青石板跳球弹跳、跳球出界木地板弹跳、擦巧克粉、毛呢连续滚动摩擦与三维房间脉冲响应 `IR`，详见 `THIRD_PARTY_NOTICES.md`）。
  - **联机可扩展「球房制」(`BilliardRoom`)、八球 15 球槽 / 斯诺克球房专用记分板、WPBSA 国际标准规则与 ShootersPool 视角体系**：`src/core/room.ts` 管理可序列化的球房大厅；八球/九球/俄式采用顶部正中 15 球槽图形计分板，**斯诺克采用专用球房数字记分板（当前目标球 + 本杆同色合并球体内部标数字计数 + 每次交换球权插入白色母球 `⚪` 的本局进袋时间轴）**；全玩法犯规居中醒目红字提示，斯诺克严格执行锁定彩球提名、**WPBSA 双极限切边几何斯诺克自由球判定**与最后黑球犯规终局规则，犯规零模态弹窗默认直接接手击球并附带 `[5] 让对方接着打 / [6] 复位重打 / [7] 自由球` 悬浮热键；按 **`F` 键（或右上鼠标图标）**进入带原生光标的纯 2D 不可旋转俯视指球/指袋视图；默认视线高度 `13.2 cm`，按住左键前后推拉（全景下按左键纯缩放无双旋转）、`B` 键抬杆均支持在 `操控 ▸ 高级设置` 反转方向，AI 回合自由观战视角支持**左键缩放距离、右键平移位置**；`PureCueApp.swift` 通过 `SilentGameWindow` / `SilentGameWebView` + 全键位 `preventDefault` 彻底消除 macOS 长按按键系统提示音。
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
