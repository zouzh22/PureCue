# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮雅可比多接触对称冲球冲击波求解、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩的 `Mathavan` 库边黏弹性反弹、袋角低弹硫化护套（`e_jaw ∈ [0.35, 0.54]`）+ `14 mm` 石板导坡 + `1 G` 唇口重力倾覆（温柔顺库吃袋 / 大力双库角往返晃袋吐球，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐），以及**跳球出界三维自由落体、木库顶/实木地板/护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模、转播级明亮照明、石板背面防透影与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡，`SlateBed` 启用 `shadowSide: THREE.BackSide` 彻底阻断球桌下方地板透影并在明亮锦标赛台布上呈现多灯柔和球影，`toneMappingExposure = 1.18`）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/聚光 AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线、3D 菲涅尔透视假想球与 `0.008 ↔ 0.21` 极淡微距呼吸指球/指袋浮空小箭头** + `4x MSAA + SMAA + ACES Filmic`。
  - **96kHz 录音棚拟音 + 48kHz 真实斯诺克赛场录音采样声学引擎**：`scripts/build_real_audio_bank.py` 融合 `KVV_Audio` 96kHz 室内台球录音棚采样（CC-BY 4.0）、真实 12 英尺斯诺克赛桌实录（CC0）、`ekiefl/pooltool`（Apache-2.0）与 Freesound CC0 音源，母带处理 33 组 `< 0.35 ms` 零延迟 48kHz WAV（清脆斯诺克球碰球、皮头/电木开球击球、K-66 库边、硫化袋角高频晃袋、轻落袋/满袋落球/双轮询高球速皮革铜口厚重**响袋**、青石板跳球弹跳、跳球出界木地板弹跳、擦巧克粉、峰值 `≤ 0.011` 近乎无声的真实毛呢微滚动与超干近麦脉冲响应 `IR`，详见 `THIRD_PARTY_NOTICES.md`）。
  - **联机可扩展「球房制」(`BilliardRoom`)、八球 15 球槽 / 斯诺克双顶角历史+双行中央记分板、WPBSA 国际标准规则与全运动球包络视角体系**：`src/core/room.ts` 管理可序列化的球房大厅；八球/九球/俄式采用顶部正中 15 球槽图形计分板，**斯诺克采用分栏球房记分板（正上方玩家名下方仅展示 `当前击打` 与 `单杆` 球内标数字统计，左右两侧最上方顶角分别记录双方历史进球与白色母球 `⚪` 交换球权标记）**；全玩法犯规居中醒目红字提示，斯诺克严格执行锁定彩球提名、**WPBSA 双极限切边几何斯诺克自由球判定**与最后黑球犯规终局规则，犯规零模态弹窗默认直接接手击球并附带 `[5] 让对方接着打 / [6] 复位重打 / [7] 自由球` 悬浮热键；按 **`F` 键（或右下角鼠标图标）**进入带原生光标的纯 2D 不可旋转俯视指球/指袋视图；**击球行进间采用 `{母球 ∪ 全部运动目标球 ∪ 0.6s 落袋余韵点}` 联合视锥包络追踪确保白球与所有运动球全程同屏可见**；默认视线高度 `13.2 cm`，按住左键前后推拉（全景下按左键纯缩放无双旋转）、`B` 键抬杆均支持在 `操控 ▸ 高级设置` 反转方向，AI 回合自由观战视角支持**左键缩放距离、右键平移位置**；`PureCueApp.swift` 通过 `SilentGameWindow` / `SilentGameWebView` + 全键位 `preventDefault` 彻底消除 macOS 长按按键系统提示音。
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
