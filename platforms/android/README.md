# PureCue Android 移动版构建指南 (Capacitor 6 + 原生触控适配)

PureCue 已在核心输入控制器（`src/camera/ergonomicCamera.ts` 与 `src/ui/hudController.ts`）中内置完整的移动端触控手势支持：
- **单指左右滑动球台空白区**：平滑第一人称水平瞄准（配合右下微调或双指缩放后自动降敏）；
- **双指捏合 / 张开**：切换主视眼无畸变光学聚焦（23° 长焦远台瞄准）；
- **左下母球圆盘 (`PointerEvent`)**：单指精细拖拽调节高低杆与左右塞打点；
- **右下拟真运杆滑槽 (`PointerEvent`)**：单指向下拉杆蓄力、向上推杆出杆，亦支持 `1~7` 档力度预设一键出杆；
- **自由球与沙盒摆球**：单指直接在球台拖动台球完成放置。

## APK / AAB 打包流程

1. 安装 Capacitor 依赖并同步 `dist/` 构建产物：
   ```bash
   npm run build
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
2. 在 `android/app/src/main/AndroidManifest.xml` 的 `MainActivity` 中锁定横屏沉浸模式：
   ```xml
   android:screenOrientation="sensorLandscape"
   ```
3. 使用 Android Studio 或命令行 Gradle 构建签名安装包：
   ```bash
   cd android && ./gradlew assembleRelease
   ```
