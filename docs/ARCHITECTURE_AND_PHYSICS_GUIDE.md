# PureCue 全景架构导读与刚体物理引擎代码审阅手册

本文档面向开发者本人（邹卓恒）提供从**刚体摩擦学前置概念定义 → 系统全景数据流与单杆样本跟跑 → 核心模块文件/函数级代码映射**的完整审阅路径。所有物理量在内核中统一采用国际单位制（SI：长度 $\text{m}$、质量 $\text{kg}$、时间 $\text{s}$、角速度 $\text{rad/s}$）。

---

## 一、核心物理与图形学术语定义（零盲区前置概念）

1. **接触滑移速度 (`Contact Slip Velocity`, $\mathbf{v}_{\text{slip}}$)**：
   - **定义**：球体与台昵接触点（相对于球心位置向量 $\mathbf{r}_b = (0, -R, 0)$）相对于静止石板台面的瞬时水平速度：
     $$\mathbf{v}_{\text{slip}} = \mathbf{v}_{\text{horiz}} + \boldsymbol{\omega} \times \mathbf{r}_b = (v_x + R\omega_z,\; 0,\; v_z - R\omega_x)$$
   - **作用**：当 $|\mathbf{v}_{\text{slip}}| > \epsilon$ 时球处于**滑行态（Sliding）**，受滑动摩擦力 $\mathbf{F}_s = -\mu_s M g \frac{\mathbf{v}_{\text{slip}}}{|\mathbf{v}_{\text{slip}}|}$ 作用（产生缩杆拉回、定杆滑行与扎杆弧线）；当 $|\mathbf{v}_{\text{slip}}| \to 0$ 时球锁入**纯滚动态（Pure Rolling）**，满足运动学约束 $\omega_z = -v_x/R,\; \omega_x = v_z/R$，仅受数值小一个量级的滚动阻力 $\mu_r M g$ 减速。

2. **塞偏 (`Squirt / Cue-Ball Deflection`, $\theta_{\text{squirt}}$)**：
   - **定义**：当皮头偏离母球中心横向击打（横向打点偏移量为 $a$）施加左右横塞时，球杆前肢先角端在 $1\sim 2\text{ ms}$ 接触时间内发生横向弹性挠曲，导致母球初速度方向朝**打点相反一侧**偏离球杆瞄准中心线的夹角（打右塞向左侧偏离，打左塞向右侧偏离）。
   - **输入输出**：输入归一化横塞打点 $u_x \in [-1, 1]$ 与前肢塞偏系数 $k_{\text{shaft}}$（碳纤维低塞偏杆约 $0.28$，传统白蜡木通杆约 $0.92$），输出初速度水平修正角 $\theta_{\text{squirt}} \approx -k_{\text{shaft}} k_{\text{end}} (a/R)\cos\theta$。

3. **扎杆弧线 (`Swerve / Massé`)**：
   - **定义**：当球杆抬起仰角 $\theta > 0$ 且同时施加横塞时，冲量赋予母球的初始角速度向量 $\boldsymbol{\omega}_0$ 在水平轴 $(\omega_x, \omega_z)$ 上具有非零侧向分量，使得接触滑移速度 $\mathbf{v}_{\text{slip}}$ 与前进方向呈夹角；台昵滑动摩擦力持续提供横向加速度，使母球在锁入纯滚动前走出弯曲轨迹。

4. **碰撞摩擦带球 (`Cut-Induced Throw [CIT]` & `Spin-Induced Throw [SIT]`)**：
   - **定义**：两颗酚醛树脂球发生非对心斜向碰撞或带横塞碰撞时，接触点存在切向相对滑移速度 $\mathbf{v}_t$。接触面间的库仑切向摩擦冲量 $|\mathbf{J}_t| \le \mu_{\text{ball}} J_n$ 会使目标球实际出射方向偏离理想无摩擦球心连线方向（通常约 $0.5^\circ \sim 2.5^\circ$），同时发生自转传递（齿轮效应）。

5. **Mathavan 库边黏弹性反弹模型 (`Mathavan Cushion Dynamics`)**：
   - **定义**：台球库边橡胶鼻尖高度 $h_{\text{nose}} \approx 0.635 \times 2R$ 高于球心赤道面（$R$）。球撞击库边时，接触点位于球心斜上方，法向恢复系数 $e_n(v_n)$ 随入射法向速度升高因橡胶深压缩而递减（大力翻袋反弹角比轻推更陡/更短），同时库边切向摩擦将母球垂直轴自转 $\omega_y$ 转化为沿库边的切向加速（顺塞 `Running Side`）或减速收角（逆塞 `Check Side`）。

6. **四元数姿态积分 (`Quaternion Orientation Integration`, $\mathbf{q} \in SO(3)$)**：
   - **定义**：用单位四元数 $\mathbf{q} = (q_x, q_y, q_z, q_w)$ 表示球体在三维空间中的无万向节死锁旋转姿态。每个物理子步按世界系角速度 $\boldsymbol{\omega}$ 执行指数映射更新 $\mathbf{q}_{t+\Delta t} = \exp(\frac{1}{2}\boldsymbol{\omega}\Delta t) \otimes \mathbf{q}_t$，驱动球面条纹、号码牌与六红点母球的精确三维翻滚。

7. **预滤波多级渐远环境贴图 (`PMREM`) 与清漆层 (`Clearcoat PBR`)**：
   - **定义**：`PMREM`（Prefiltered Mipmapped Radiance Environment Map）在场景初始化时对虚拟三维球房顶灯柔光箱进行球面卷积烘焙；配合 `MeshPhysicalMaterial` 的 `clearcoat: 1.0` 透明酚醛树脂表层反射模型，无需实时光线追踪即可在滚动台球表面呈现高帧率的赛场矩形顶灯镜面高光。

8. **物理模态声音合成 (`Modal Acoustic Synthesis`)**：
   - **定义**：不依赖外部静态录音文件，而是直接用碰撞冲量速度激励一组调谐在酚醛树脂实心球固有振动频率（约 `2.38 kHz`、`4.32 kHz`、`6.88 kHz`）的高品质因数（High-Q）带通谐振滤波器与短时接触噪声包络，由 WebAudio 实时生成随力度、皮头硬度及三维立体声方位连续变化的击球音效。

---

## 二、全景系统架构与单杆数据流跟跑

![PureCue Architecture Dataflow](./architecture-dataflow.svg)

### 单杆生命周期跟跑（从玩家瞄准到规则结算）
1. **瞄准与出杆采样**：`ErgonomicCameraController` 维护水平方位角 $\psi$（`aimAzimuthRad`）、有效抬杆角 $\theta$（自动取用户输入与后方库边/障碍球防穿模最小仰角的最大值）及打点 $(u_x, u_y)$。当玩家按住 `S` 键向前推杆穿过零点（或按下 `Enter` 触发校准档位动画），计算出杆线速度 $v_{\text{cue}}$，构造 `StrikeInput`。
2. **皮头冲击瞬态 (`t = 0`)**：`BilliardPhysicsEngine.executeStrike` 调用 `applyCueStrike`：
   - 校验偏移率 $\sqrt{a^2+b^2}/R$ 是否超出当前皮头硬度与巧克余量决定的安全阈值；若超限则触发滑杆（`miscue`）。
   - 计算刚体耦合冲量 $J = \frac{(1+e_{\text{tip}})v_{\text{cue}}}{1/M + 1/m_{\text{cue}} + (a^2+b^2)/I}$、塞偏角 $\theta_{\text{squirt}}$、三维初速度 $\mathbf{v}_0$（含跳球石板垂向回弹判定）与初始角速度 $\boldsymbol{\omega}_0 = (\mathbf{r}_{\text{impact}} \times \mathbf{J}_{\text{spin}})/I$。
3. **2000Hz 确定性子步循环 (`Δt = 0.0005 s`)**：每帧渲染周期内通过固定时间累加器执行若干次 `stepSingleSubstep`：
   - `stepBallClothDynamics`：计算接触滑移速度 $\mathbf{v}_{\text{slip}}$，执行梯形位置积分、滑滚状态切换、斯诺克顺毛漂移（`hasDirectionalNap`）与四元数旋转积分；
   - `resolveBallCollisions`：双遍松弛求解球-球弹性法向冲量与库仑切向带球冲量，写入去抖动后的 `ball_ball` 事件；
   - `resolveCushionCollisions`：对 `TableBlueprint` 中的直线库边段（`segments`）与袋角圆弧（`arcs`）求解最近表面接触点与高于球心的三维力矩反弹；
   - `stepPocketGravityAndCapture`：检测球心是否越过石板圆形袋口切孔半径 $R_{\text{fall}}$，执行唇边重力倾覆加速与袋壁约束，直至 $y \le -1.35R$ 标记为 `potted`。
   - 每 `1/120 s` 采样一帧 `ReplayFrame`，同时将当前帧新增的 `PhysicsEvent[]` 实时送入 `BilliardAcousticSynth.playEvents` 发声。
4. **静止收敛与规则状态转移**：所有活动球进入 `stationary` 或 `potted` 后，`main.ts` 调用 `CueSportRuleEngine.evaluateCompletedShot(preBalls, postBalls, events)`，根据当前项目（中式八球/斯诺克/九球/俄式/三库开伦）判定合法得分、彩球置点、罚分、自由球权限或局末胜负，并在人机模式下调度 `TacticalBilliardAI.planShot`。

---

## 三、逐模块文件与核心函数映射表

| 文件路径 | 核心类 / 函数 | 输入 | 核心处理与边界约束 | 输出 |
| :--- | :--- | :--- | :--- | :--- |
| `src/core/types.ts` | 全局接口定义 | — | 统一定义 SI 物理单位状态、`TableBlueprint`、`BallState`、`CueSpec`、`ShotRecord` | TypeScript 类型契约 |
| `src/core/tables.ts` | `buildTableBlueprint(discipline, tightnessDelta)` | 项目 ID、袋口松紧偏移量 (`-6mm..+10mm`) | 按 $C^1$ 相切几何公式 $c = \frac{W + 2r}{\sqrt{2}} - r$ 生成直线库段、圆弧袋角与圆形石板落袋孔；强制限制最小袋宽 $> D + 2.4\text{ mm}$ 防止死袋 | `TableBlueprint`（同时供物理与 3D 建模使用） |
| `src/core/equipment.ts` | `TIP_PHYSICS`, `CLOTH_PHYSICS`, `CUE_PRESETS` | 器材枚举 | 维护皮头恢复系数/摩擦极限、台昵滑滚摩擦系数（对齐 Alciatore 实测区间）与 7 款名杆预设 | 物理查表常量 |
| `src/physics/cueStrike.ts` | `applyCueStrike(ball, strike, cue, cloth)` | 母球状态、击球向量、球杆规格 | 计算局部球杆正交基 $(\hat{\mathbf{d}}_{\text{cue}}, \hat{\mathbf{u}}_{\text{cue}}, \hat{\mathbf{r}})$、滑杆判定、塞偏角、跳球垂向反弹与初始角动量 | 原地更新母球 $\mathbf{v}, \boldsymbol{\omega}$，返回 `StrikeResult` |
| `src/physics/clothDynamics.ts` | `stepBallClothDynamics(...)` | 单球状态、$\Delta t=0.5\text{ ms}$ | 滑行摩擦退化时间比例截断（严防零点过冲震荡）、纯滚锁定、顺毛效应与四元数姿态更新 | 更新后球位置、速度与 `phase` |
| `src/physics/collisions.ts` | `resolveBallCollisions(...)` | 全体球数组、球面摩擦系数 $\mu_{\text{ball}}$ | 双遍位置分离消除重叠 + 法向弹性冲量 + 库仑切向冲量（生成 CIT/SIT 带球与齿轮旋转） | 更新双球速度/自转并追加 `ball_ball` 事件 |
| `src/physics/cushions.ts` | `resolveCushionCollisions(...)` | 单球、球台蓝图、库边弹性倍率 | 求解线段与袋角圆弧有向距离、鼻高三维接触力臂、速度相关橡胶压缩衰减与顺逆塞切向反弹 | 更新反弹速度/自转并追加 `ball_cushion` / `ball_jaw` |
| `src/physics/pockets.ts` | `stepPocketGravityAndCapture(...)` | 单球、球台蓝图 | 石板圆孔边缘倾覆重力分解（允许唇外袋口悬停球）与皮袋圆筒外壁阻尼兜底 | 落袋过程轨迹及 `ball_potted` 事件 |
| `src/physics/engine.ts` | `BilliardPhysicsEngine` | 球台蓝图、实时帧间隔 | 管理 2000Hz 固定步长累加器、AI 同步推演 `simulateFullShotSync` 与无副作用训练预测 `predictAimTrajectory` | 实时物理事件流、120Hz 回放帧与轨迹彩带 |
| `src/rules/rackBuilder.ts` | `buildOpeningRack`, `getSnookerColorSpots` | 项目 ID、球台蓝图 | 构建八大项目标准开球球型（含 `0.04mm` 确定性微扰动防止理想对称假散球；严格校验斯诺克 `Green(-Z)-Brown(0)-Yellow(+Z)` 点位） | 初始 `BallState[]` |
| `src/rules/ruleEngine.ts` | `CueSportRuleEngine.evaluateCompletedShot` | 击球前后球态与事件流 | 实现中式/美式八球、九球、斯诺克（含高低点位顺延置球、Miss 复位、Free Ball、延分黑球）、俄式自由金字塔（任意母球与自落球得分）、三库开伦状态机 | `ShotOutcomeSummary` 及自动置点后的球态 |
| `src/ai/tacticalAI.ts` | `TacticalBilliardAI.planShot` | 当前球态、规则引擎、难度档位 | 几何视线剪枝 + 带球预补偿 + 至多 32 次 2000Hz 真实物理前向推演评分（兼顾进球与母球走位中心度）+ 高斯人类执行误差注入 | 最优击球决策与自由球选位 |
| `src/render/tableBuilder.ts` | `buildTableMeshGroup` | `TableBlueprint`、台布配色 | 石板 `THREE.Shape` 真实圆孔镂空、单库段 `圆弧-直轨-圆弧` 一体焊接无折痕包布网格、三平面木纹 UV 与水平扫掠铜箍 | `THREE.Group` 三维球台 |
| `src/render/roomBuilder.ts` | `buildBilliardHallGroup`, `buildEnvironmentProbeScene` | 球房主题 ID | 构建克鲁斯堡赛场、紫荆胡桃木俱乐部（含壁灯、球杆架、邻桌）与极简工坊；标记顶灯组以便俯视模式自动隐藏 | 三维球房网格与 PMREM 光照探针场景 |
| `src/camera/ergonomicCamera.ts` | `ErgonomicCameraController` | 鼠标/键盘/触控事件 | 趴杆与站立插值、锚定弹性抬头（`V`）、双增益微调、自动防穿模最小仰角、拉杆速度拟合与出杆后自然抬头跟随 | 实时相机矩阵与 `onExecuteShot` 回调 |
| `src/replay/replaySystem.ts` | `ShotReplaySystem` | `ShotRecord`、慢放倍率 | 120Hz 帧二分查找与四元数球面线性插值（`Slerp`），驱动五机位复盘相机 | 插值球态数组 |
| `platforms/macos/PureCueApp.swift` | `LocalAssetSchemeHandler`, `AppDelegate` | 打包静态资源 `Resources/web/` | 通过 `purecue://` 自定义协议在内存中零端口加载游戏资源，提供原生全屏菜单与窗口关闭即退出的纯净生命周期 | 原生 `arm64` macOS 桌面应用 (`PureCue.app`) |
