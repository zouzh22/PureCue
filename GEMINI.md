# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮连续速度加权雅可比多接触对称冲球冲击波求解（严守 $E_{\text{after}} \le E_{\text{before}}$）、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、斯诺克定向顺毛漂移、含库鼻/石板双接触力矩与正向耗散约束的 `Mathavan` 库边黏弹性反弹、袋角低弹硫化护套（`e_jaw ∈ [0.35, 0.54]`，含 `73 mm / 83 mm` 袋口校准型 ICP 俄式金字塔球台）+ `6.3 mm` 唇口顺滑导坡 + `1 G` 重力倾覆（温柔顺库吃袋 / 大力双库角往返晃袋吐球，前唇口 `0.000 mm` 零内吸，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐）、**`2000 Hz` 二次碰撞时刻 (`TOI`) 精确 `2R` 假想球轨迹预测**，以及**跳球出界三维自由落体、木库顶/实木地板/按场馆自适应护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模、零泄漏 GPU 纹理/渲染器池化、锦标赛台布标线、哑光羊毛台呢防反光与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡；自定义袋口松紧 `pocketTightnessDeltaM ≠ 0` 时自动嫁接 `.glb` 实木底柜/桌腿/皮袋网兜并带 6 袋镂空石板遮影层；`4096×2048` 台布纹理采用 6 槽位 LRU 显存淘汰池、HDRI PMREM 单次烘焙复用、球杆库 3D 展台采用单持久 `WebGLRenderer` 零上下文泄漏，台布按项目精准绘制 15 球三角框、9 球菱形框与 ICP 俄式金字塔十字/三角标线，开伦与俄式配备电视转播红点旋转识别球；台呢材质设定 `ior = 1.03, specularIntensity = 0.025, roughness = 0.98`，`toneMappingExposure = 1.02`）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线、3D 菲涅尔透视假想球与 `0.008 ↔ 0.21` 极淡微距呼吸指球/指袋浮空小箭头** + `4x MSAA + SMAA + ACES Filmic`（全包体积精简至 `~45 MB`）。
  - **63 组多力度纯真实录音 48kHz 声学引擎（零合成音 / 零合成混响 / 零梳状滤波）**：`scripts/build_real_audio_bank.py` 从 `craigsmith` 好莱坞 CC0 拟音库、`KVV_Audio` 96kHz 录音棚台球包（CC-BY 4.0）、`#138405` 高信噪比真实冲球录音（CC-BY 3.0）、`#218168` 真实 12 英尺斯诺克赛场录音（CC0）及 `ekiefl/pooltool`（Apache-2.0）切片 63 组完整 20kHz 频宽、`< 0.25 ms` 零延迟 48kHz WAV（24 组 6 档速度球碰球与清脆炸裂开球“啪”声、16 组 5 档速度皮头/电木击球、12 组 5 档速度橡胶碰库与袋角晃袋、11 组落袋/响袋/石板/地板/巧克与微声真实毛呢滚球音，详见 `THIRD_PARTY_NOTICES.md`）。
  - **联机可扩展「球房制」(`BilliardRoom`)、默认 `Alice / Bob` 席位、全 8 项国际标准规则（ICEA/WPA/WPBSA/UMB/ICP）+ 12 项完整细则与出杆倒计时、战术 AI、6 大残局特训、独立暂停卡片、全屏球台战术指袋、原声同步自由视角回放与惯性化零冲突视角过渡体系**：`src/core/room.ts` 管理可序列化的球房大厅（终局后主菜单点击「返回球台」自动重置开新局，球房设定开放全部 12 项赛规细则、`30s/45s/60s` 实时出杆限时倒计时与超时判罚）；`Esc` 打开独立「游戏暂停」卡片（`继续游戏 / 重新开局 / 上一杆回放 / 键位指南 / 游戏设置 / 返回主菜单`），「游戏设置」左侧仅排布 4 个纯设置标签并将返回主菜单独立置于底栏；正式规则局 100% 禁用撤回复位；**斯诺克严格遵循 WPBSA 自由球 4 分罚分与 Rule 14 未解到（`Foul & Miss`）复位判定，中央记分板实时展示 `击打`、`分差 / 台面剩余 / 差X超分(或已超X·需K杆)` 与 `单杆`，俄式金字塔严格区分单局 8 球制胜与多局 `raceTo` 并展示全 16 球槽，UMB 开伦严格去重连续同库碰撞并按开球方互换黄/白母球点位，战术 AI 支持八球精确报袋、俄式多母球自落与斯诺克自由球决策，6 套残局特训配备完整项目规则与目标通关判定**；`F` 键进入隐藏场馆背景的**全屏纯球台 2D 俯视点选画面**（`96.8%` 屏宽铺满、支持俄式/散台点击任意球切换本杆母球，配备几何战术箭头光标，零系统手指指针），`H` 键/右下角按钮/设置页共用 4 分区**统一键位指南**；`P` 键**回放模式**全程保留可见鼠标光标、支持 `0.15x ~ 2.0x` 倍速缩放同步回放 48kHz 物理碰撞与毛呢滚球原声、原地复用 `#rp-scrub` 进度轴零拖拽中断，且终局看回放退出后自动恢复结算面板；标准平杆趴杆瞳孔距球心精确 `11.0 cm`（距杆顶 `9.9 cm`），**跨球权/视角切换采用 $C^2$ 柱坐标-球面视线惯性化过渡与同轴方位角积分**（帧 0 零跳变，过渡途中一动鼠标立即 `1:1` 接管零拉扯），出杆采用原生单调时钟 `dtMs` + 抗指针加速压缩曲线（`[0.38, 6.60] m/s`）。
- **跨平台与云端研发约定**：
  - **云端主力编译与无头渲染节点**：`codex-workbench:/workspace/purecue/`（96 核，避免占用本机 M5 资源）。
  - **macOS 原生桌面端**：`platforms/macos/PureCueApp.swift`（Swift 6 + AppKit + CoreGraphics 原生无边界鼠标桥接 + `WKURLSchemeHandler` `purecue://` 离线加载内嵌高清资产，**零常驻后台守护进程**），双击入口 `PureCue.app` / `启动 PureCue 台球.command`。
  - **Windows / Android 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2）、`platforms/android/capacitor.config.ts`（Capacitor 6）。

## 二、常用命令
- 拉取/构建 32-bit HDRI、实体 CAD 球台与 48kHz WAV 高清资产：`npm run setup:assets`
- 云端实体 CAD 布尔构建 5 张 `.glb` 球台并执行 `trimesh` 几何共面/袋口射线检验：`npm run build:cad`
- 拉取并通过 Blender 4.2 打包 PolyHaven CC0 球房家具 `.glb`：`npm run fetch:hall`
- 运行 39 项物理、八大国际赛规、战术 AI 与残局题库单测：`npm test`
- 编译打包 macOS 原生应用：`npm run build:macos`
