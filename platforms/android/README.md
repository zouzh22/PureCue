# PureCue Android 移动版扩展指南 (Capacitor 6 / WebGL2)

PureCue 的 `2000Hz` 刚体物理核、八大国际台球规则引擎、实体 CAD `.glb` WebGL2 渲染管线与 63 组 48kHz 真实声学采样库均已解耦为纯离线静态资源包（`dist/`，`~44 MB`），可通过 `platforms/android/capacitor.config.ts` 直接封装为横屏离线 Android WebGL2 容器。

> **当前输入适配边界说明**：现阶段核心交互控制器（`src/camera/ergonomicCamera.ts`）针对桌面端键鼠（原生 Pointer Lock 无边界瞄准 + `S / E / B / V / M / F` 组合键）深度调校；球房大厅、设置面板、3D 球杆库旋转、回放时间轴及顶部斯诺克彩球点选已原生支持触控点击，后续扩展移动端专版时仅需在 `StudioHUDController` 外层挂载虚拟打点圆盘与触控拉杆滑槽即可复用同一套 `StrikeInput` 物理接口。

## APK / AAB 容器构建流程

1. 构建前端离线资源并安装 Capacitor Android 依赖：
   ```bash
   npm run build
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
2. 在 `android/app/src/main/AndroidManifest.xml` 的 `MainActivity` 中锁定横屏全屏模式：
   ```xml
   android:screenOrientation="sensorLandscape"
   ```
3. 使用 Android Studio 或命令行 Gradle 构建安装包：
   ```bash
   cd android && ./gradlew assembleRelease
   ```
