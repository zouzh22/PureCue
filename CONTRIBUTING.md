# 贡献指南 (Contributing to PureCue)

欢迎为 PureCue 贡献新的台球规则变体、专项练球题库、球杆外观/物理参数、三维球房主题或跨平台宿主优化。

## 开发与校验流程

1. 克隆仓库并安装依赖：
   ```bash
   npm install
   ```
2. 启动开发服务器：
   ```bash
   npm run dev
   ```
3. 提交 Pull Request 前请确保所有物理与规则单元测试及严格 TypeScript 类型检查通过：
   ```bash
   npm test
   npm run build
   ```

## 模块扩展示例

- **新增专项训练题库**：在 `src/rules/drills.ts` 的 `PRO_DRILLS` 数组中按国际单位制（米，`Y = R` 为台面球心高度）定义球坐标与训练提示。
- **新增球杆原型**：在 `src/core/equipment.ts` 的 `CUE_PRESETS` 中配置配重、皮头直径、硬度与前肢塞偏系数（`shaftDeflectionFactor`）。
- **新增球台规格**：在 `src/core/tables.ts` 的 `RAW_SPECS` 中录入内沿尺寸、袋口宽度与袋角圆弧半径，物理碰撞器与三维网格将自动同步生成。
