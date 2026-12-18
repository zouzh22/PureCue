# PureCue 全景架构导读与刚体物理引擎代码审阅手册

本文档面向开发者本人（邹卓恒）提供从**刚体摩擦学与图形/声学前置概念定义 → 系统全景数据流与单杆生命周期跟跑 → 核心模块文件/函数级代码映射**的完整审阅路径。所有物理量在内核中统一采用国际单位制（SI：长度 $\text{m}$、质量 $\text{kg}$、时间 $\text{s}$、角速度 $\text{rad/s}$）。

---

## 一、核心物理、渲染与声学术语定义（零盲区前置概念）

1. **接触滑移速度 (`Contact Slip Velocity`, $\mathbf{v}_{\text{slip}}$)**：
   - **定义**：球体与台昵接触点（相对于球心位置向量 $\mathbf{r}_b = (0, -R, 0)$）相对于静止石板台面的瞬时水平速度：
     $$\mathbf{v}_{\text{slip}} = \mathbf{v}_{\text{horiz}} + \boldsymbol{\omega} \times \mathbf{r}_b = (v_x + R\omega_z,\; 0,\; v_z - R\omega_x)$$
   - **作用**：当 $|\mathbf{v}_{\text{slip}}| > \epsilon$ 时球处于**滑行态（Sliding）**，受滑动摩擦力 $\mathbf{F}_s = -\mu_s M g \frac{\mathbf{v}_{\text{slip}}}{|\mathbf{v}_{\text{slip}}|}$ 作用（产生缩杆拉回、定杆滑行与扎杆弧线）；当 $|\mathbf{v}_{\text{slip}}| \to 0$ 时球锁入**纯滚动态（Pure Rolling）**，满足运动学约束 $\omega_z = -v_x/R,\; \omega_x = v_z/R$，仅受数值小一个量级的滚动阻力 $\mu_r M g$ 减速。

2. **塞偏 (`Squirt / Cue-Ball Deflection`, $\theta_{\text{squirt}}$)**：
   - **定义**：当皮头偏离母球中心横向击打（横向打点偏移量为 $a$）施加左右横塞时，球杆前肢先角端在 $1\sim 2\text{ ms}$ 接触时间内发生横向弹性挠曲，导致母球初速度方向朝**打点相反一侧**偏离球杆瞄准中心线的夹角（打右塞向左侧偏离，打左塞向右侧偏离）。
   - **输入输出**：输入归一化横塞打点 $u_x \in [-1, 1]$ 与前肢塞偏系数 $k_{\text{shaft}}$（碳纤维低塞偏前肢约 $0.28$，传统英式白蜡木通杆约 $0.92$），输出初速度水平修正角 $\theta_{\text{squirt}} \approx -k_{\text{shaft}} k_{\text{end}} (a/R)\cos\theta$。

3. **扎杆弧线 (`Swerve / Massé`) 与石板弹性跳球 (`Slate Jump Bounce`)**：
   - **定义**：当球杆抬起仰角 $\theta > 0$ 且同时施加横塞时，冲量赋予母球的初始角速度向量 $\boldsymbol{\omega}_0$ 在水平轴 $(\omega_x, \omega_z)$ 上具有非零侧向分量，使得接触滑移速度 $\mathbf{v}_{\text{slip}}$ 与前进方向呈夹角；台昵滑动摩擦力持续提供横向加速度，使母球在锁入纯滚动前走出弯曲轨迹。当仰角较大且法向下击速度超过临界起跳阈值时，石板法向恢复冲量将下击分量反转为向上初速度 $v_{y0} > 0$，触发抛物线空中飞行段。

4. **碰撞摩擦带球 (`Cut-Induced Throw [CIT]` & `Spin-Induced Throw [SIT]`)**：
   - **定义**：两颗酚醛树脂球发生非对心斜向碰撞或带横塞碰撞时，接触点存在切向相对滑移速度 $\mathbf{v}_t$。接触面间的库仑切向摩擦冲量 $|\mathbf{J}_t| \le \mu_{\text{ball}} J_n$ 会使目标球实际出射方向偏离理想无摩擦球心连线方向（通常约 $0.5^\circ \sim 2.5^\circ$），同时发生自转传递（齿轮效应）。

5. **Mathavan 库边黏弹性反弹模型 (`Mathavan Cushion Dynamics`)**：
   - **定义**：台球库边橡胶鼻尖高度 $h_{\text{nose}} \approx 0.635 \times 2R$ 高于球心赤道面（$R$）。球撞击库边时，接触点位于球心斜上方，法向恢复系数 $e_n(v_n)$ 随入射法向速度升高因橡胶深压缩而递减（大力翻袋反弹角比轻推更陡/更短），同时库边切向摩擦将母球垂直轴自转 $\omega_y$ 转化为沿库边的切向加速（顺塞 `Running Side`）或减速收角（逆塞 `Check Side`）。

6. **四元数姿态积分 (`Quaternion Orientation Integration`, $\mathbf{q} \in SO(3)$)**：
   - **定义**：用单位四元数 $\mathbf{q} = (q_x, q_y, q_z, q_w)$ 表示球体在三维空间中的无万向节死锁旋转姿态。每个物理子步按世界系角速度 $\boldsymbol{\omega}$ 执行指数映射更新 $\mathbf{q}_{t+\Delta t} = \exp(\frac{1}{2}\boldsymbol{\omega}\Delta t) \otimes \mathbf{q}_t$，驱动 2K 球面号码牌、花色腰带与六红点母球的精确三维翻滚。

7. **32-bit HDRI 预滤波光场 (`PMREM`)、4K `ARM` 材质贴图与天鹅绒掠射模型 (`Velvet Sheen`)**：
   - **定义**：
     - `32-bit HDRI (.hdr)` 保存超出 `[0, 1]` 范围的真实场馆高动态范围辐射亮度，经 `PMREMGenerator`（预滤波多级渐远辐射度环境贴图生成器）按粗糙度卷积后，作为酚醛树脂清漆层（`clearcoat: 1.0`）与金属袋箍的镜面反射光源；
     - `ARM` 贴图将环境光遮蔽（`R` 通道 `aoMap`）、表面粗糙度（`G` 通道 `roughnessMap`）与金属性（`B` 通道 `metalnessMap`）打包进单张 4K 纹理，配合 OpenGL 法线贴图（`NormalGL`）还原紫檀木导管、压纹牛皮与红砖灰缝的毫米级凹凸；
     - `Sheen`（微绒毛掠射反射项）在 `MeshPhysicalMaterial` 中补偿羊毛/精纺尼龙台昵在低视角（趴杆瞄准角）下的菲涅尔微纤维逆向散射泛白质感。

8. **后处理渲染管线 (`N8AO` + `HDR Mipmap Bloom` + `SMAA` + `ACES Filmic`)**：
   - **定义**：在半精度浮点帧缓冲（`HalfFloatType`）上顺序执行的屏幕空间图像增强管线：
     - `N8AO`（基于八向邻域采样的屏幕空间环境光遮蔽）：读取深度与法线缓冲，在球底接触点、库边鼻下折角及袋口皮罩缝隙处生成真实接触软阴影；
     - `HDR Mipmap Bloom`（多级降采样泛光）：仅提取亮度高于阈值 `1.08` 的高光像素进行高斯金字塔扩散，呈现顶灯灯罩与铜箍高光的光学衍射；
     - `SMAA`（增强型亚像素形态学抗锯齿）：消除球杆细长边缘与远台球轮廓的几何锯齿；
     - `ACES Filmic`（电影工业标准色调映射）：将高动态范围线性辐射度平滑压缩至显示器 sRGB 动态范围，避免强高光过曝死白。

9. **多力度分层弹性动力学采样与镜像源房间脉冲响应 (`48kHz Multi-Velocity WAV & Image-Source Stereo IR`)**：
   - **定义**：离线脚本 `scripts/bake_hd_audio.py` 按赫兹弹性球接触时间 $t_c \propto v^{-1/5}$（撞击越重接触越短、高频泛音越丰富）预合成 29 组 `48kHz` 16-bit WAV 采样（覆盖轻/中/重/炸球四档力度与 Round-Robin 轮换采样），并按三维长方体球房六壁反射系数计算早期镜像声源到达延迟与高频空气吸收，生成立体声卷积混响脉冲响应（`ConvolverNode` IR）；运行时再叠加随全体运动球动能连续调制的低通滤波毛昵滚动摩擦声流。

10. **原生 `120Hz` 增量合并与背压门禁鼠标桥接 (`Coalesced Backpressure Mouse Bridge`)**：
    - **定义**：在 macOS 原生端 `PureCueApp.swift` 中调用 `CGAssociateMouseAndMouseCursorPosition(0)` 解除硬件鼠标位移与屏幕光标边界的绑定；`NSEvent` 高频回调（`500~1000 Hz`）仅在原生内存中执行 $O(1)$ 浮点累加 $(\Delta X_{\text{acc}}, \Delta Y_{\text{acc}})$，由 `120 Hz` 主循环定时器配合 `evalInFlight` 布尔背压锁合并下发至 WebKit 渲染进程，从架构上彻底消除跨进程异步 IPC 队列积压导致的停手漂移。
    - **相机局部正交平面映射**：`ErgonomicCameraController.getCameraHorizontalBasis` 每帧从相机世界变换矩阵第 0 列提取水平单位屏幕右向量 $\hat{\mathbf{r}} = (r_x, 0, r_z)$，并由右手叉积 $\hat{\mathbf{f}} = (0,1,0) \times \hat{\mathbf{r}} = (r_z, 0, -r_x)$ 构造水平屏幕前向量，使 `按住 M` 摆球与 `按住 V` 视角平移在任意 $360^\circ$ 旋转角及垂直俯视态下均严格对齐当前屏幕方向。

---

## 二、全景系统架构与单杆数据流跟跑

![PureCue Architecture Dataflow](./architecture-dataflow.svg)

### 单杆生命周期跟跑（从原生零按键瞄准到规则结算）
1. **ShootersPool 原生鼠标与组合键采样**：`ErgonomicCameraController` 消费 `Pointer Lock` 或 macOS `CoreGraphics` 注入的相对位移 `(Δx, Δy)`：
   - **无修饰键晃动鼠标**：经 9 轴灵敏度参数（含 `Shift` 精细微调倍率）实时更新水平方位角 $\psi$（`aimAzimuthRad`）与俯仰视角；
   - **按住 `E` + 鼠标**：更新归一化母球打点 $(u_x, u_y)$，仅在按键期间及松开后 `750 ms` 内浮现半透明打点圆盘与滑杆极限圈，同时三维球杆皮头实时平移至对应打点；
   - **按住 `B` + 鼠标**：更新用户抬杆仰角 $\theta_{\text{user}}$ 与手架距离 $L_{\text{bridge}}$，内核自动取 $\theta = \max(\theta_{\text{user}}, \theta_{\text{clearance}})$ 防止球杆穿透后方库边或障碍球；
   - **按住 `S` + 前后推拉鼠标**：进入锁线运杆态，记录后拉峰值并在鼠标向前加速穿过母球接触零点时拟合真实出杆线速度 $v_{\text{cue}}$（施加非线性指数曲线 `strokePowerGamma` 与可选训练限速锁），构造 `StrikeInput`。
2. **皮头冲击瞬态 (`t = 0`)**：`BilliardPhysicsEngine.executeStrike` 调用 `applyCueStrike`：
   - 校验偏移率 $\sqrt{a^2+b^2}/R$ 是否超出当前皮头硬度与巧克余量决定的安全阈值；若超限则触发滑杆（`miscue`）；
   - 计算刚体耦合冲量 $J = \frac{(1+e_{\text{tip}})v_{\text{cue}}}{1/M + 1/m_{\text{cue}} + (a^2+b^2)/I}$、塞偏角 $\theta_{\text{squirt}}$、三维初速度 $\mathbf{v}_0$（含跳球垂向回弹）与初始角速度 $\boldsymbol{\omega}_0 = (\mathbf{r}_{\text{impact}} \times \mathbf{J}_{\text{spin}})/I$。
3. **2000Hz 确定性子步循环 (`Δt = 0.0005 s`)**：每帧渲染周期内通过固定时间累加器执行若干次 `stepSingleSubstep`：
   - `stepBallClothDynamics`：计算接触滑移速度 $\mathbf{v}_{\text{slip}}$，执行梯形位置积分、滑滚状态切换、斯诺克顺毛漂移（`hasDirectionalNap`）与四元数旋转积分；
   - `resolveBallCollisions`：双遍松弛求解球-球弹性法向冲量与库仑切向带球冲量，写入去抖动后的 `ball_ball` 事件；
   - `resolveCushionCollisions`：对 `TableBlueprint` 中的直线库边段（`segments`）与袋角圆弧（`arcs`）求解最近表面接触点与高于球心的三维力矩反弹；
   - `stepPocketGravityAndCapture`：检测球心是否越过石板圆形袋口切孔半径 $R_{\text{fall}}$，执行唇边重力倾覆加速与袋壁约束，直至 $y \le -1.35R$ 标记为 `potted`；
   - 每 `1/120 s` 采样一帧 `ReplayFrame`，同时将新增 `PhysicsEvent[]` 送入 `BilliardAcousticSynth` 触发多力度 WAV 立体声发声，并按实时总动能调制连续毛昵滚动声。
4. **静止收敛与规则状态转移**：所有活动球进入 `stationary` 或 `potted` 后，`main.ts` 调用 `CueSportRuleEngine.evaluateCompletedShot(preBalls, postBalls, events)`，按八大项目状态机判定合法得分、彩球置点、罚分、自由球权限或局末胜负，并在人机模式下调度 `TacticalBilliardAI.planShot`。

---

## 三、逐模块文件与核心函数映射表

| 文件路径 | 核心类 / 函数 | 输入 | 核心处理与边界约束 | 输出 |
| :--- | :--- | :--- | :--- | :--- |
| `src/core/types.ts` | 全局接口定义 | — | 统一定义 SI 物理单位状态、`TableBlueprint`、`BallState`、`CueSpec`、`ShotRecord` | TypeScript 类型契约 |
| `src/core/tables.ts` | `buildTableBlueprint(discipline, tightnessDelta)` | 项目 ID、袋口松紧偏移量 (`-6mm..+10mm`) | 按 $C^1$ 相切几何公式 $c = \frac{W + 2r}{\sqrt{2}} - r$ 生成直线库段、圆弧袋角与圆形石板落袋孔；强制限制最小袋宽 $> D + 2.4\text{ mm}$ 防止死袋 | `TableBlueprint`（同时供物理与 3D 建模使用） |
| `src/core/equipment.ts` | `TIP_PHYSICS`, `CLOTH_PHYSICS`, `CUE_PRESETS`, `DEFAULT_CUE_CASE` | 器材枚举 | 维护皮头恢复系数/摩擦极限、Alciatore 实测台昵滑滚摩擦系数与四槽默认球杆盒配置 | 物理查表常量 |
| `src/physics/cueStrike.ts` | `applyCueStrike(ball, strike, cue, cloth)` | 母球状态、击球向量、球杆规格 | 计算局部球杆正交基 $(\hat{\mathbf{d}}_{\text{cue}}, \hat{\mathbf{u}}_{\text{cue}}, \hat{\mathbf{r}})$、滑杆判定、塞偏角、跳球垂向反弹与初始角动量 | 原地更新母球 $\mathbf{v}, \boldsymbol{\omega}$，返回 `StrikeResult` |
| `src/physics/clothDynamics.ts` | `stepBallClothDynamics(...)` | 单球状态、$\Delta t=0.5\text{ ms}$ | 滑行摩擦退化时间比例截断（严防零点过冲震荡）、纯滚锁定、顺毛效应与四元数姿态更新 | 更新后球位置、速度与 `phase` |
| `src/physics/collisions.ts` | `resolveBallCollisions(...)` | 全体球数组、球面摩擦系数 $\mu_{\text{ball}}$ | 双遍位置分离消除重叠 + 法向弹性冲量 + 库仑切向冲量（生成 CIT/SIT 带球与齿轮旋转） | 更新双球速度/自转并追加 `ball_ball` 事件 |
| `src/physics/cushions.ts` | `resolveCushionCollisions(...)` | 单球、球台蓝图、库边弹性倍率 | 求解线段与袋角圆弧有向距离、鼻高三维接触力臂、速度相关橡胶压缩衰减与顺逆塞切向反弹 | 更新反弹速度/自转并追加 `ball_cushion` / `ball_jaw` |
| `src/physics/pockets.ts` | `stepPocketGravityAndCapture(...)` | 单球、球台蓝图 | 石板圆孔边缘倾覆重力分解（允许唇外袋口悬停球）与皮袋圆筒外壁阻尼兜底 | 落袋过程轨迹及 `ball_potted` 事件 |
| `src/physics/engine.ts` | `BilliardPhysicsEngine` | 球台蓝图、实时帧间隔 | 管理 2000Hz 固定步长累加器、AI 同步推演 `simulateFullShotSync` 与无副作用训练预测 `predictAimTrajectory` | 实时物理事件流、120Hz 回放帧与轨迹彩带 |
| `src/rules/rackBuilder.ts` | `buildOpeningRack`, `getSnookerColorSpots` | 项目 ID、球台蓝图 | 构建八大项目标准开球球型（含 `0.04mm` 确定性微扰动；严格校验斯诺克 `Green(-Z)-Brown(0)-Yellow(+Z)` 点位） | 初始 `BallState[]` |
| `src/rules/ruleEngine.ts` | `CueSportRuleEngine.evaluateCompletedShot` | 击球前后球态与事件流 | 实现中式/美式八球、九球、斯诺克（高低点位顺延置球、Miss 复位、Free Ball、延分黑球）、俄式自由金字塔、三库开伦状态机 | `ShotOutcomeSummary` 及自动置点后的球态 |
| `src/ai/tacticalAI.ts` | `TacticalBilliardAI.planShot` | 当前球态、规则引擎、难度档位 | 几何视线剪枝 + 带球预补偿 + 至多 32 次 2000Hz 真实物理前向推演评分 + 高斯人类执行误差注入 | 最优击球决策与自由球选位 |
| `src/render/pbrAssetLoader.ts` | `loadPbrMaterialMaps`, `loadRealVenueHdri` | 4K 贴图集名称、32-bit `.hdr` 路径 | 异步加载并缓存 `Diffuse` / `NormalGL` / `ARM` 4K 各向异性纹理与 `RGBELoader` 场馆高动态光场，支持离线降级回退 | GPU 纹理句柄与 `PMREM` 环境贴图 |
| `src/render/sceneManager.ts` | `SceneManager` | 画布容器、画质档位 | 组装半精度浮点 `EffectComposer`（`N8AOPostPass` + `BloomEffect` + `SMAAEffect` + `ToneMappingEffect(ACES_FILMIC)`）与球房光场切换 | 次世代后处理渲染帧 |
| `src/render/tableBuilder.ts` | `buildTableMeshGroup` | `TableBlueprint`、台布配色 | 石板圆孔镂空、天鹅绒 `sheen` 台昵 + 库边烘焙 AO 裙边、4K 紫檀木轨、车削柱腿、铆钉铜箍、4K 真皮袋罩与三维编织落袋网兜 | `THREE.Group` 三维球台 |
| `src/render/cueRenderer.ts` | `buildDetailedCueStickMesh`, `CueRenderer` | `CueSpec`、实时打点与拉杆量 | 构建 4 层叠压皮头、蓝宝石垫片、金属先角、8 套手工镶嵌（鲍鱼贝/蝴蝶花/郁金香木/3K碳纤）、立体金属环与尾部铜铭牌 | `THREE.Group` 第一人称与展厅共享三维球杆 |
| `src/render/cueShowcaseRenderer.ts` | `CueShowcaseRenderer`, `renderCueCardIllustrationSVG` | 展厅画布、`CueSpec` | 在独立天鹅绒黄铜展台上驱动 3D 球杆 `360°` 拖拽旋转与四档部位微距特写，面板关闭即彻底释放渲染循环 | 3D 球杆装备库交互视口与 SVG 卡片缩略图 |
| `src/render/roomBuilder.ts` | `buildBilliardHallGroup` | 球房主题 ID | 构建 360° 四面闭合的 4K 红砖胡桃木俱乐部（含壁灯、边柜、画框、球杆架、邻桌）、克鲁斯堡环绕看台赛场与练球工坊 | 三维球房环境网格 |
| `src/audio/acousticSynth.ts` | `BilliardAcousticSynth` | `PhysicsEvent[]`、实时球态数组 | 解码 29 组 48kHz 多力度 WAV 采样、加载三维场馆立体声 IR 脉冲混响，并实时调制石板毛昵连续滚动摩擦声（内置程序化回退） | 立体声空间化声学输出 |
| `src/camera/ergonomicCamera.ts` | `ErgonomicCameraController` | 原生无边界鼠标位移与 `E/B/S/V/M` 组合键 | 零按键即刻旋转瞄准、9 轴独立灵敏度与发力 `Gamma` 曲线、四槽球杆盒秒切、无畸变光学变焦及出杆后自然抬头跟随 | 实时相机矩阵与 `onExecuteShot` 回调 |
| `src/ui/hudController.ts` | `HudController` | 实时帧状态与用户配置回调 | 平时保持极简零遮挡画面（仅按住 `E/B/S/H` 时上下文浮现半透明指示器）；`Esc` 呼出六分页模拟器控制台并持久化 `SensitivityConfig` | DOM 控制层 |
| `platforms/macos/PureCueApp.swift` | `LocalAssetSchemeHandler`, `PureCueWindow` | 内嵌 `Resources/web/`、`NSEvent` | `purecue://` 内存零端口离线服务（支持 `.hdr`/`.wav`）+ `CoreGraphics` 原生鼠标捕获解耦桥接，关闭窗口即彻底退出无残留进程 | 原生 `arm64` macOS 应用 (`PureCue.app`) |
