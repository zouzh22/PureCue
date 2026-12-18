# PureCue 全景架构导读与刚体物理引擎代码审阅手册

本文档面向开发者本人（邹卓恒）提供从**刚体摩擦学与图形/声学前置概念定义 → 系统全景数据流与单杆生命周期跟跑 → 核心模块文件/函数级代码映射**的完整审阅路径。所有物理量在内核中统一采用国际单位制（SI：长度 $\text{m}$、质量 $\text{kg}$、时间 $\text{s}$、角速度 $\text{rad/s}$）。

---

## 一、核心物理、渲染与声学术语定义（零盲区前置概念）

1. **接触滑移速度 (`Contact Slip Velocity`, $\mathbf{v}_{\text{slip}}$)**：
   - **定义**：球体底部与台呢接触点（相对于球心位置向量 $\mathbf{r}_b = (0, -R, 0)$）相对于静止石板平面的瞬时水平速度：
     $$\mathbf{v}_{\text{slip}} = \mathbf{v}_{\text{horiz}} + \boldsymbol{\omega} \times \mathbf{r}_b = (v_x + R\omega_z,\; 0,\; v_z - R\omega_x)$$
   - **作用**：当 $|\mathbf{v}_{\text{slip}}| > \epsilon$ 时球处于**滑行态（Sliding）**，受库仑滑动摩擦力 $\mathbf{F}_s = -\mu_s M g \frac{\mathbf{v}_{\text{slip}}}{|\mathbf{v}_{\text{slip}}|}$ 作用（驱动缩杆拉回、定杆滑行与扎杆弧线）；当 $|\mathbf{v}_{\text{slip}}| \to 0$ 时锁入**纯滚动态（Pure Rolling）**，满足运动学无滑移约束 $\omega_z = -v_x/R,\; \omega_x = v_z/R$，仅受小一个量级的滚动阻力 $\mu_r M g$ 减速（在袋口 `6.3 mm` 石板下坡导坡区，当重力切向分量 $0.115\tau > 1.18\mu_r$ 时自动解除极低速静止钳制，杜绝袋沿悬停卡死）。

2. **塞偏 (`Squirt / Cue-Ball Deflection`, $\theta_{\text{squirt}}$)**：
   - **定义**：当皮头偏离母球中心横向击打（横向打点偏移量为 $a$）施加左右横塞时，球杆前肢先角端在 $1\sim 2\text{ ms}$ 接触时间内发生横向弹性挠曲，使母球初速度方向朝**打点相反一侧**偏离球杆中心瞄准线的夹角（打右塞向左侧偏离，打左塞向右侧偏离）。
   - **输入输出**：输入考虑皮头圆弧曲率后的横向打点偏移 $a$、仰角 $\theta$ 与前肢塞偏系数 $k_{\text{shaft}}$（碳纤维低塞偏前肢约 $0.28$，英式白蜡木通杆约 $0.92$），输出水平初速偏转角 $\theta_{\text{squirt}} = -k_{\text{shaft}} \cdot 0.0535 \cdot (a/R)\cos\theta$。

3. **扎杆弧线 (`Swerve / Massé`) 与石板弹性跳球 (`Slate Jump Bounce`)**：
   - **定义**：当球杆抬起仰角 $\theta > 0$ 且施加横塞时，冲量赋予母球的初始角速度向量 $\boldsymbol{\omega}_0$ 在水平轴 $(\omega_x, \omega_z)$ 上具有非零侧向分量，使接触滑移速度 $\mathbf{v}_{\text{slip}}$ 与前进方向呈夹角；台呢滑动摩擦力持续提供横向加速度，使母球在锁入纯滚动前走出弯曲轨迹。当仰角 $\theta > 7^\circ$ 且向下的冲击分量经石板弹性恢复系数反转后产生向上初速度 $v_{y0} > 0.16\text{ m/s}$ 时，母球脱离石板进入三维抛物线跳球飞行态（`airborne`）。

4. **雅可比多接触对称冲击波求解 (`6-Wave Jacobi Multi-Contact Impulse`) 与摩擦带球 (`CIT / SIT`)**：
   - **定义**：开球时 15 颗球以 `4 μm` 模板级间隙紧摆，单子步内主球冲击需穿透五排球堆。若按数组下标顺序串行施加冲量，首颗受撞球会先把主球撞偏，破坏左右对称性。雅可比（Jacobi）多接触迭代在每一轮扫描中**先基于同一时刻速度场并行收集全部接触对的法向弹性冲量与库仑切向摩擦冲量，再统一累加至各球速度与自转**，连续执行 `6` 轮冲击波传递与 `2` 轮正反向交替高斯-赛德尔（Gauss-Seidel）位置消叠（接地球严格钳制 $y \ge R$）。接触面切向库仑冲量 $|\mathbf{J}_t| \le \mu_{\text{ball}} J_n$ 同时产生切角摩擦带球（`CIT`）与横塞齿轮带球（`SIT`）。

5. **含库鼻/石板双接触力矩的 Mathavan 库边反弹与袋角晃袋 (`Mathavan Cushion & Jaw-Rattle Dynamics`)**：
   - **定义**：库边橡胶鼻尖高度 $h_{\text{nose}} \approx 0.635 \times 2R$ 高于球心（接触向量 $\mathbf{r}_c = (-n_x R\cos\alpha,\; h_{\text{nose}}-R,\; -n_z R\cos\alpha)$，其中 $\sin\alpha = (h_{\text{nose}}-R)/R$）。球撞击库边时，法向冲量同时产生向下的石板挤压分量 $J_n\sin\alpha$ 与改变滚动自转的俯仰力矩：底部石板对出射球的瞬时反向摩擦冲量 $J_{\text{pinch}} \le \mu_s J_n\sin\alpha$ 施加方向为 $-\hat{\mathbf{n}}$ 的水平减速与反向力矩，使纯滚动撞库球保留符合实测的 `~48%` 动能自然回弹且严格满足 $E_{\text{after}} < E_{\text{before}}$；水平切向冲量将垂直自转 $\omega_y$ 转化为顺塞加速或逆塞收角。袋角圆弧采用低弹硫化护套系数 $e_{\text{jaw}} \in [0.35, 0.54]$，配合石板圆孔 `1 G` 重力倾覆与后半空间皮袋口兜底，还原温柔顺库吃袋与大力双库角往返晃袋吐球。

6. **双 UV 通道多孔哑光羊毛材质 (`UV0 + UV1 Matte Worsted Baize`) 与石板背面阴影阻断 (`BackSide Shadow`)**：
   - **定义**：
     - `.glb` 石板网格携带两套纹理坐标：`UV0`（`channel = 0`）映射 `4096×2048` 全桌标线（含八球三角框、九球菱形框、俄式十字与斯诺克 D 区）及库鼻遮蔽渐晕（6 槽 LRU 显存缓存）；`UV1`（`channel = 1`，`16 tiles/m` 物理米制比例）映射解析法线高度场求导生成的 `0.97 mm` 纱距 `2×2` 精纺羊毛斜纹微距法线与微粗糙度贴图；
     - 多孔羊毛台呢将折射率设为 `ior = 1.03`、`specularIntensity = 0.025`、`roughness = 0.98`、`sheen = 0.0`，彻底消除第一人称 `~10°` 低掠射角下的塑料感镜面泛白；
     - `SlateBed` 设置 `castShadow = true` 且 `shadowSide = THREE.BackSide`，仅由石板底面阻断顶灯阴影贴图射线穿透至球桌下方地板，同时保证 `y = 0` 台面顶面零自阴影伪影。

7. **无雾影半浮点后处理管线 (`4x MSAA + SMAA + High-Threshold Bloom + ACES Filmic`) 与零泄漏上下文池化**：
   - **定义**：在 `HalfFloatType` 帧缓冲上启用 `4x MSAA` 硬件多重采样、`SMAA` 亚像素边缘抗锯齿、高阈值微高光泛光（`luminanceThreshold = 1.85, intensity = 0.08`，彻底移除造成近景球杆黑雾光晕的屏幕空间 AO 与暗角滤镜）及 `ACES Filmic` 色调映射。球杆工坊 `CueShowcaseRenderer` 全局复用单一持久 WebGL2 上下文与单次烘焙 `PMREM` 探针，瞄准辅助线复用预编译 GLSL 着色器与假想球几何体，确保高频切换零显存泄漏、零帧间着色器重编译。

8. **63 组 48kHz 纯真实多力度声学引擎与零梳状滤波调度 (`Zero-Synthesis Multi-Velocity Acoustic Engine`)**：
   - **定义**：`scripts/build_real_audio_bank.py` 从真实录音棚与 12 英尺斯诺克赛场麦克风母带切片出 63 组完整 `20 kHz` 频宽、`< 0.25 ms` 瞬态对齐的 `48 kHz` WAV（零数学正弦合成、零白噪声卷积混响）。运行时 `BilliardAcousticSynth` 对开球多球簇爆炸采用“单主开球脆响 + 至多 2 路非周期互斥散落音（`+27 ms / +63 ms`）”调度，根除等间距多声部触发造成的梳状滤波金属嗡鸣；`ShotReplaySystem` 按实时回放倍速（`0.15x ~ 2.0x`）同步推进事件游标，实现慢动作回放的精确碰撞原声重现。

9. **$C^2$ 柱坐标-球面视线惯性化视角过渡与抗加速运杆桥接 (`Inertialized Camera & Monotonic Stroke Bridge`)**：
   - **定义**：
     - `PureCueApp.swift` 通过 `CGAssociateMouseAndMouseCursorPosition(0)` 捕获硬件相对位移，记录 `ProcessInfo.systemUptime` 原生单调时钟间隔 `dtMs`，以 `120 Hz` 背压门禁合并下发至 WebKit；运杆过零检测结合 `55 ms` 前推窗口与围绕 `1.80 m/s` 锚点的指数压缩（默认指数 `0.66`），抵消 macOS 系统指针加速与滚动距离平方律叠加造成的力度失控；
     - 跨球权或切视角时，`ErgonomicCameraController` 在帧 0 将 `aimAzimuthRad` 对齐至当前相机指向新母球的真实视线方位角（位置跳变 `0.000 mm`、角度跳变 `0.0000°`），沿柱坐标半径/高度与球面注视方向执行五次多项式（Quintic $C^2$）平滑过渡；过渡途中玩家一旦移动鼠标，手部旋转立即 `1:1` 生效，自动旋转分量在 `~80 ms` 内临界阻尼归零，绝不与手部抢夺控制权。

---

## 二、全景系统架构与单杆数据流跟跑

![PureCue Architecture Dataflow](./architecture-dataflow.svg)

### 单杆生命周期跟跑（从原生无边界瞄准到规则结算与原声回放）
1. **原生鼠标与组合键采样**：`ErgonomicCameraController` 消费 `Pointer Lock` 或 macOS `CoreGraphics` 注入的 `(Δx, Δy, dtMs)`：
   - **空鼠移动**：按灵敏度与 `Shift` 精细倍率实时更新水平瞄准方位角 $\psi$ 与自然俯仰角（平杆趴杆瞳孔距球心精确 `11.00 cm`）；
   - **按住左键 / 点击右键 / 按 `F`**：左键沿瞄准线推拉视距；右键升至支持 `WASD` 四向平移的 360° 俯视全景；`F` 键切入 `96.8%` 满屏纯球台 2D 战术点选视图（点击袋口指袋、点击彩球指定目标、自由俄式/散台点击任意球切换 `activeCueBallId`）；
   - **按住 `E` / `B`**：`E` 更新母球打点 $(u_x, u_y)$ 并联动三维锥度球杆—库边/障碍球二分避障器实时重算最小安全仰角（贴库球调高杆自动放平杆尾）；`B` 调节主动抬杆角；
   - **按住 `S` 运杆**：平滑回到标准击球视线高度（按住 `S` 期间可按左/右键微调头部观察角），前推穿过触球零点时输出 `[0.38, 6.60] m/s` 范围内的 `cueSpeedMs`，构造 `StrikeInput`。
2. **2000Hz 瞄准预测与皮头冲击 (`t = 0`)**：
   - 瞄准阶段 `predictAimTrajectory` 以与实打完全一致的 `2000 Hz`（$\Delta t = 0.5\text{ ms}$）步长与二次接触时刻（Quadratic TOI）插值求解精确相切假想球圆心 `ghostBallCenter`、塞偏/扎杆弧线及目标球出射路径；
   - 击球瞬间 `executeStrike` 调用 `applyCueStrike` 判定滑杆（计入皮头曲率半径修正）、刚体耦合冲量、塞偏角、跳球起飞垂向速度与三维初始角速度。
3. **2000Hz 确定性子步循环 (`Δt = 0.0005 s`)**：
   - 依次执行 `stepBallClothDynamics`（含袋口导坡防冻结与台外三维自由落体/木地板护墙板反弹）→ `resolveBallCollisions`（6 轮雅可比多接触冲击波）→ `resolveCushionCollisions`（Mathavan 库鼻/石板双接触力矩与袋角低弹护套）→ `stepPocketGravityAndCapture`（`1 G` 重力倾覆与后半空间皮袋约束）；
   - 每 `1/120 s` 记录 6-DOF `ReplayFrame`，实时触发 63 组 48kHz 真实采样声效，同时由 `updateDuringLiveShot` 动态计算全体运动球联合视锥包络，确保母球与远端运动目标球同时保持在屏幕可视区内。
4. **规则结算、限时监控与战术 AI 推演**：
   - 停球后 `CueSportRuleEngine.evaluateCompletedShot`（在清空自由球标志前先捕获 `preSnap` 快照）按八大国际规则或 6 套残局特训独立状态机 `evaluateDrillShot` 完成计分、高低点位彩球置回、WPA 纵向 `1.5 mm` 置球、斯诺克 `Foul & Miss` / `Free Ball` 裁决或局胜判定；开启 `shotClockSeconds` 时实时监控超时并调用 `evaluateTimeoutFoul`；
   - 轮到 AI 席位时自动切入自由观战视角，`TacticalBilliardAI.planShot` 执行至多 32 次 2000Hz 物理前向推演（精确校验指定袋口、禁跳台/误进黑八、俄式多母球与自落球角度、开伦同库去重），驱动三维 AI 运杆动画击球。

---

## 三、逐模块文件与核心函数映射表

| 文件路径 | 核心类 / 函数 | 输入 | 核心处理与边界约束 | 输出 |
| :--- | :--- | :--- | :--- | :--- |
| `src/core/types.ts` | 全局接口定义 | — | 定义 SI 物理状态、`TableBlueprint`、`BallState`、`CueSpec`、12 项 `CustomRuleConfig`、`ShotRecord` | TypeScript 类型契约 |
| `src/core/room.ts` | `BilliardRoomConfig`, `buildDefaultPresetRooms` | 球房与双席位配置 | 管理联机就绪的可序列化球房、默认 `Alice / Bob` 席位清洗与轮流/胜方开球顺序 | 球房领域模型 |
| `src/core/tables.ts` | `buildTableBlueprint(discipline, tightnessDelta)` | 项目 ID、袋口松紧偏移 | 同源生成直线库段、圆弧袋角与石板落球孔（含俄式 `49°/90°` 袋口宽度反推切削，严格对齐 `73mm/83mm`）及旋转可见斑点球规格 | `TableBlueprint` 与 `BallVisualSpec[]` |
| `scripts/cad_build_tables.py` | `build_table_glb` + `verify_table_geometry.py` | 5 套锦标赛球台规格 | `manifold3d` 实体布尔切削 + Blender 4.2 导出双 UV `.glb`，`trimesh` 校验台面共面 `0.0 um` 与 `222/222` 袋口射线零遮挡 | `public/assets/models/tables/*.glb` |
| `src/physics/cueStrike.ts` | `applyCueStrike` | 母球、击球输入、球杆与台布 | 计入皮头半径曲率的滑杆极限、塞偏角、仰角扎杆三维角动量与石板弹性起跳初速 | 原地更新母球 $\mathbf{v}, \boldsymbol{\omega}$，返回 `StrikeResult` |
| `src/physics/clothDynamics.ts` | `stepBallClothDynamics` | 单球状态、$\Delta t=0.5\text{ ms}$、场馆主题 | 滑滚摩擦退化截断、袋口导坡重力防卡死、斯诺克顺毛漂移、出界自由落体与分场馆护墙板弹性反弹 | 更新后球位置、速度、四元数与 `phase` |
| `src/physics/collisions.ts` | `resolveBallCollisions` | 全体球数组、球面摩擦系数 | `6` 轮雅可比多接触对称冲击波 + `2` 轮正反向位置消叠（接地球钳制 $y \ge R$）+ 库仑切向带球 `CIT/SIT` | 更新碰撞速度/自转并记录 `ball_ball` |
| `src/physics/cushions.ts` | `resolveCushionCollisions` | 单球、球台蓝图、库边弹性倍率 | 库鼻三维接触力臂（含跳球三维鼻尖球面判据）、石板底部反向捏合摩擦 `Jpinch`、袋角低弹护套 `e_jaw` | 更新反弹速度/自转并记录 `ball_cushion` / `ball_jaw` |
| `src/physics/pockets.ts` | `stepPocketGravityAndCapture` | 单球、球台蓝图 | `1 G` 唇口三维倾覆力矩与仅限外侧后半空间的皮袋护罩约束（绝不吞噬前唇晃袋球） | 落袋轨迹与含真实进袋速度的 `ball_potted` |
| `src/physics/engine.ts` | `BilliardPhysicsEngine` | 球台蓝图、实时 `dt` | 2000Hz 固定步长推进、AI 同步推演 `simulateFullShotSync` 与 2000Hz 二次 TOI 精确假想球预测 `predictAimTrajectory` | 物理事件流、120Hz 回放帧与瞄准预测 |
| `src/rules/rackBuilder.ts` | `buildOpeningRack`, `getSnookerColorSpots` | 项目 ID、球台、先手方 | `4 μm` 紧摆球型、单位化初始姿态四元数、斯诺克彩球点位与开伦先手方母球自动换位（UMB Art. 12） | 初始 `BallState[]` |
| `src/rules/drills.ts` | `PRO_DRILLS` | — | 定义 6 套残局特训（含 10 红球 107 分破百蛇彩、三库开伦五零路线、俄式自落球等）及目标通关判据 `DrillGoalSpec` | `TrainingDrill[]` |
| `src/rules/ruleEngine.ts` | `CueSportRuleEngine` | 击球前后球态与事件流 | 八大国际规则（含斯诺克自由球罚分与 `Foul & Miss`、俄式单局 8 球与抢局解耦、开伦同库去重与中轴置回、WPA 指定袋与两犯警告）、残局评估 `evaluateDrillShot` 与超时判罚 `evaluateTimeoutFoul` | `ShotOutcomeSummary` 与置点后球态 |
| `src/ai/tacticalAI.ts` | `TacticalBilliardAI.planShot` | 球态、规则引擎、难度档位 | 2000Hz 物理推演选杆：精确回传 `calledPocketIndex`、自由俄式多母球与自落球搜索、斯诺克自由球提名、被迫抬杆防跳台与开伦 32 路搜索 | `AIPlannedTurn` |
| `src/render/proceduralTextures.ts` | `ProceduralTextureFactory` | 球/台呢/木材/球杆规格 | 生成 2K 球面贴图、6 槽 LRU 回收 `4096×2048` 全桌标线台呢贴图（含三角/菱形/俄式摆球框）及 `UV1` 羊毛斜纹/硬木棕眼微法线 | 缓存 `THREE.CanvasTexture` |
| `src/render/pbrAssetLoader.ts` | `PbrAssetLoader` | `.glb` / `.hdr` 路径 | 缓存 `.glb` 原型网格（标记 `keepInGlbCache`）与单次烘焙 `pmremCache`（烘焙后即释放原始 RGBE 缓冲，零显存泄漏） | 克隆 `THREE.Group` 与 `PMREM` 纹理 |
| `src/render/sceneManager.ts` | `SceneManager` | 画布容器、画质档位 | 组装 `4x MSAA + SMAA + 微高光 Bloom + ACES Filmic` 通透管线、多灯柔光桌面球影与环境加载竞态令牌保护 | 实时 WebGL2 渲染帧 |
| `src/render/tableBuilder.ts` | `buildTableMeshGroup` | `TableBlueprint`、台布配色 | 挂载 `.glb` 实体球台（哑光羊毛台呢 + 石板 `BackSide` 防透影）；自定义袋口松紧时保持 6 孔镂空遮光板并自动嫁接 `.glb` 实木桌腿柜体与皮袋网兜 | `THREE.Group` 锦标赛球台 |
| `src/render/ballRenderer.ts` | `BallRenderer` | 球态、预测轨迹、指球指袋状态 | 严格单调 `renderOrder (2..12)` 透明叠层、池化假想球几何与光学丝带 Shader、精确库段反射与塞偏弧线分离渲染、极淡呼吸微距指球/指袋箭头 | 台球、桌面/地板接触影与辅助线 |
| `src/render/cueRenderer.ts` | `buildDetailedCueStickMesh`, `CueRenderer` | `CueSpec`、实时打点与拉杆量 | 构建 8 套手工镶嵌三维球杆，复用预分配临时向量并在巧克消耗时执行 $O(1)$ 皮头着色更新 | 第一人称与工坊共享三维球杆 |
| `src/render/cueShowcaseRenderer.ts` | `CueShowcaseRenderer` | 占位画布、`CueSpec` | 单实例持久 `<canvas>` + 持久 `WebGLRenderer` + 单次烘焙环境贴图的零上下文泄漏 3D 球杆展台 | 3D 球杆库交互视口与 SVG 缩略图 |
| `src/replay/replaySystem.ts` | `ShotReplaySystem` | `ShotRecord`、实时 `dt` | `120Hz` 四元数球面插值、`0.15x ~ 2.0x` 五档倍速、同步消费 `PhysicsEvent` 原声游标与 360° 全自由环绕/平移/缩放相机 | 插值球态与待播放原声事件 |
| `src/audio/acousticSynth.ts` | `BilliardAcousticSynth` | `PhysicsEvent[]`、运动球态 | 调度 63 组 48kHz 纯真实录音 WAV（开球防梳状滤波、播放完毕自动 `disconnect` 释放节点）及直播/回放微声毛呢滚球音 | 立体声空间化原声输出 |
| `src/camera/ergonomicCamera.ts` | `ErgonomicCameraController` | 原生鼠标位移与全套快捷键 | `11.0cm` 平杆视线、贴库高杆三维二分避障、$C^2$ 惯性化零拉扯视角过渡、全运动球视锥包络与全屏纯球台 `F` 俯视视图 | 实时相机姿态与击球触发回调 |
| `src/ui/hudController.ts` | `StudioHUDController` | 帧快照与交互回调 | 转播级图形计分板（含斯诺克超分计算与实时出杆倒计时）、纯内联 SVG 矢量图标、独立 `Esc` 暂停卡与全量 12 项赛规控制台 | 零遮挡 DOM 界面层 |
| `platforms/macos/PureCueApp.swift` | `LocalAssetSchemeHandler`, `AppDelegate` | `Resources/web/`、硬件键鼠事件 | `mappedIfSafe` 内存映射离线资源服务、静默按键防系统提示音、`120Hz` 单调时钟 `dtMs` 原生无边界鼠标桥接 | 原生 `arm64` `PureCue.app` (`~45 MB`) |
