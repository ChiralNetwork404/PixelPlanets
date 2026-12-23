# 更新记录

## 2026-12-23 · Three.js 技术验证

- 从 Deep-Fold 原版 `8ec6ee3` 建立基线，保留 Godot 场景、脚本、插件及着色器。
- 新增独立的 TypeScript、Vite、Three.js 网页实验，仅运行无大气层行星。构建时沿用原场景材质、地表和陨石坑算法。
- 按素材分辨率绘制，暂停与页面隐藏时停止动画循环，支持透明 PNG 导出。
- 增加场景解析测试、Godot 参考帧、Chrome 图像对照和 GitHub Actions 检查。
