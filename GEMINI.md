# PureCue 台球模拟器 · 项目记忆与工程规范

## 一、项目定位与架构约定
- **项目名称**：`PureCue Simulator`（开源第一人称刚体物理台球模拟器，MIT License，GitHub 仓库：`git@github.com:zouzh22/PureCue.git` / https://github.com/zouzh22/PureCue）。
- **核心架构**：
  - **2000 Hz (`Δt = 0.5 ms`) 全三维球房边界刚体物理核**：`4 μm` 紧摆球 6 轮连续速度加权雅可比多接触对称冲球冲击波求解（严守 $E_{\text{after}} \le E_{\text{before}}$）、塞偏 (`Squirt`)、扎杆弧线 (`Swerve/Massé`)、石板弹性跳球 (`Jump`)、碰撞摩擦带球 (`CIT/SIT`)、**三段式实验台呢滚动摩擦定律**（$-\mathrm{d}v/\mathrm{d}t = \mu_r(\theta_{\text{nap}}, v)\,g + k_{\text{air}} v^2$：主段 $p = 0$ 羊毛压陷恒定迟滞损耗 + `< 0.10 m/s` $C^1$ 黏弹驻留蠕变 + 高速雷诺二次空气阻力 + 斯诺克 Strachan 6811 $\pm 6.5\%$ 顺逆毛各向异性）、含库鼻/石板双接触力矩与正向耗散约束的 `Mathavan` 库边黏弹性反弹、**$C^1$ 双曲率复合袋角模板（WPBSA 斯诺克与 CBSA 中八 `105–115 mm` 入口缓和导弧 + `36–38 mm` 袋角鼻头主弧、WPA 美式 `142°/104°` 直切导角、ICP 俄式 `73.0 mm / 83.0 mm` 窄袋）** + `6.3 mm` 3D 石板圆唇翻滚倾覆 + **深袋井（`y = -152 mm`）全程可见落袋与袋内阴影渐暗**（彻底消除唇口提前消失，高速撞击触发 `'pocket_hood_slam'` 硬邦反弹，前唇口 `0.000 mm` 零内吸，与 `.glb` 实体袋口曲线 `0.000 mm` 同源对齐）、**`2000 Hz` 二次碰撞时刻 (`TOI`) 精确 `2R` 假想球轨迹预测**，以及**跳球出界三维自由落体、木库顶/实木地板/按场馆自适应护墙板弹性反弹与全 8 种台球规则自动判罚置回**。
  - **实体 CAD + Blender 4.2 `.glb` 建模、三维凸起牛皮响袋硬邦、零泄漏 GPU 纹理/渲染器池化、锦标赛台布标线、哑光羊毛台呢防反光与无雾影通透光学管线**：通过 `manifold3d` 实体布尔与 Blender 4.2 LTS 导出 5 张锦标赛 `.glb` 球台（[cad_build_tables.py](scripts/cad_build_tables.py)，配备**高于木库面 `+11.5 mm` 的三维弧形模压牛皮响袋硬邦 (`PocketLeathers`) 与外圈齐平黄铜压口铁 (`PocketIrons`)**，经 [verify_table_geometry.py](scripts/verify_table_geometry.py) 检验台面共面误差 `0.0 um`、每台 `222/222` 袋口垂直落球射线无遮挡、袋角物理-网格偏差 `0.000 mm`；自定义袋口松紧 `pocketTightnessDeltaM ≠ 0` 时自动嫁接 `.glb` 实木底柜/桌腿/皮袋网兜并同步生成凸起牛皮硬邦与 6 袋镂空石板遮影层；`4096×2048` 台布纹理采用 6 槽位 LRU 显存淘汰池、HDRI PMREM 单次烘焙复用、球杆库 3D 展台采用单持久 `WebGLRenderer` 零上下文泄漏，台布按项目精准绘制 15 球三角框、9 球菱形框与 ICP 俄式金字塔十字/三角标线，开伦与俄式配备电视转播红点旋转识别球；台呢材质设定 `ior = 1.03, specularIntensity = 0.025, roughness = 0.98`，`toneMappingExposure = 1.02`）+ 6 类 PolyHaven CC0 精模球房家具 `.glb`（[fetch_hall_models.py](scripts/fetch_hall_models.py)）+ 双 UV 通道（`UV0` 全桌标线/AO + `UV1` `16 tiles/m` 精纺羊毛斜纹微距法线与硬木棕眼微法线）+ **ShootersPool 风格高斯羽化光学瞄准线、3D 菲涅尔透视假想球与 `0.008 ↔ 0.21` 极淡微距呼吸指球/指袋浮空小箭头** + `4x MSAA + SMAA + ACES Filmic`（全包体积精简至 `~48 MB`）。
  - **72 组多力度真实比赛与近场麦克风 48kHz 声学引擎（零合成音 / 零语音配乐残留 / 赫兹黏弹性速度-频谱耦合）**：从无解说无配乐 WST 英锦赛/世界公开赛台面收音、中式八球实战清台原声、`KVV_Audio` 96kHz 录音棚台球包、`#138405` 真实冲球录音及 `ekiefl/pooltool` 切片并逐条双轮人工试听核验 **72 组 `< 0.25 ms` 零延迟 48kHz WAV**（24 组 6 档速度球碰球与 15 球开球炸裂声、16 组 5 档速度皮头/电木击球、18 组极轻闷声低频橡胶库边反弹 `p_max ∝ v^1.42` + `< 820 Hz` 接触带宽低通与袋角晃袋、9 组三级袋口声学：高速撞击牛皮硬邦清脆**响袋** `pocket_slam` / 中速落袋 `pocket_med` / 轻推翻唇入袋底网兜微晃 `pocket_soft`，及 5 组石板/地板/滑杆/巧克/毛呢滚球音，详见 `THIRD_PARTY_NOTICES.md`）。
  - **联机可扩展「球房制」(`BilliardRoom`)、默认 `Alice / Bob` 席位、全 8 项国际标准规则（ICEA/WPA/WPBSA/UMB/ICP 零误判犯规）+ 12 项完整细则与出杆倒计时、战术 AI、6 大残局特训、独立暂停卡片、全屏球台战术指袋、犯规标注原声同步回放与惯性化视角体系**：`src/core/room.ts` 管理可序列化的球房大厅；`G` 键纯粹控制**辅助线开/关**（开启时自动恢复玩家在 `设置 ▸ 辅助线` 配置的样式与参数）；正式规则局根除满巧克极限杆法假滑杆、`0.1 mm/s` 薄切/轻贴库漏记、斯诺克 `0.25 ms` 炸球堆连带误判、中八开球过中线漏计与出杆实速报袋偏差等 5 类幽灵犯规；`P` 键**回放模式**新增醒目**红底 `犯规标注` 横幅 + 2000Hz 裁判事实摘要（`首碰 / 碰后吃库 / 落袋`）+ `跳至犯规点` 一键定位 + 进度条红针 + 3D 台面脉冲红圈箭头**；标准 `S` 趴杆眼睛距球杆高度降至 **`7.8 cm`**（若按 `S` 时当前视角已在可调节范围内则优先保留当前视角高度，按住 `S + 左/右键` 微调头部视线松开鼠标后在本杆内保持不回弹、下一回合自动归零，`C` 键手动复位）；`PureCueApp.swift` 支持跨应用切回与 `acceptsFirstMouse` 实时球台自动重捕无边界鼠标（彻底消除切屏返回后鼠标撞出窗口边界失效）。
- **跨平台与云端研发约定**：
  - **云端主力编译与无头渲染节点**：`codex-workbench:/workspace/purecue/`（96 核，避免占用本机 M5 资源）。
  - **macOS 原生桌面端**：`platforms/macos/PureCueApp.swift`（Swift 6 + AppKit + CoreGraphics 原生无边界鼠标桥接 + `WKURLSchemeHandler` `purecue://` 离线加载内嵌高清资产，**零常驻后台守护进程**），双击入口 `PureCue.app` / `启动 PureCue 台球.command`。
  - **Windows / Android 扩展端**：`platforms/windows/tauri.conf.json`（Tauri v2）、`platforms/android/capacitor.config.ts`（Capacitor 6）。

## 二、常用命令
- 拉取/构建 32-bit HDRI、实体 CAD 球台与 48kHz WAV 高清资产：`npm run setup:assets`
- 云端实体 CAD 布尔构建 5 张 `.glb` 球台并执行 `trimesh` 几何共面/袋口射线检验：`npm run build:cad`
- 拉取并通过 Blender 4.2 打包 PolyHaven CC0 球房家具 `.glb`：`npm run fetch:hall`
- 运行 41 项物理、复合袋口/摩擦定律、八大国际赛规、战术 AI 与残局题库单测：`npm test`
- 编译打包 macOS 原生应用：`npm run build:macos`
