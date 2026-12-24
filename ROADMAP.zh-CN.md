# PixelPlanets 开发计划

网页已支持三颗像素星球，其中「无大气层行星」与「暮潮星」支持三维视图，由单元测试及 WebGL 2 浏览器回归持续验证。

## 已建立的基线

| 环节 | 实现 | 验证方式 |
| --- | --- | --- |
| 项目隔离 | Node 项目在 `web/`，`.gdignore` 避免 Godot 导入网页依赖 | Godot 可独立运行原项目，干净检出后可在 `web/` 运行 `npm ci` |
| 像素预设 | 旧星在构建期读取 Godot 场景与 Shader；新星通过 `web/src/presets/` 接入原生 GLSL 3 与语义化预设契约 | 缺少参数、颜色数量错误或离屏 Pass 拓扑非法时在构建/挂载前报错 |
| 多通道像素渲染 | 单一 `WebGLRenderer` 与共享平面。暮潮星将静态地形和动态云层分别写入离屏缓冲（`RGBA16F` / `RGBA8`），再以 `texelFetch` 合成 | 连续往返切换两颗星 10 次后检查 `renderer.info` 的几何体、纹理和程序计数 |
| 帧调度与循环 | 预览目标每秒 30 帧。暂停、无有效图层、静态预览及标签页隐藏时停止调度 | 浏览器测试检查静态停绘、地形缓存复用和 60 秒循环边界前后相邻帧的像素变化 |
| 缓存 | 应用、Three.js 核心和渲染器分开构建 | 修改着色器、预设或交互后 Three.js 核心分包哈希保持稳定 |
| 多星状态与历史 | `SessionManager` 按预设隔离默认快照、当前帧时间与最多 60 步撤销栈 | 切换星球不丢失各自编辑进度，撤销与重做严格限制在当前激活天体内 |
| 跨星配方 | 第 1 版经典像素、第 2 版三维与第 3 版动态像素配方按 `preset` 字段匹配目标预设，先完整校验参数步长与色位数再切换场景 | 损坏或未知天体配方不改变当前作品，跨星导入 `sunset.json` 与 `twilight-ocean.json` 均可精确还原保存帧 |
| 视觉回归 | 原版两张 Godot 参考图与原创星网页参考帧自动比对导出 PNG | 旧星透明度一致。新星透明边界一致，Alpha 误差最多 1。RGB 任一通道相差超过 1 的可见像素不超过全图 1% |
| 在线访问 | [GitHub Pages](https://chiralnetwork404.github.io/PixelPlanets/) 仅发布通过检查的 `main` 生产包 | [发布记录](https://github.com/ChiralNetwork404/PixelPlanets/actions/workflows/check-web.yml) 可核对提交与部署结果 |

### 参考图来源与复现条件

| 预设 | 参考文件 | 来源 | 边长与时刻 | 核心条件 |
| --- | --- | --- | --- | --- |
| 无大气层（默认） | [no-atmosphere.png](web/tests/no-atmosphere.png) | Godot 4.2.1 `gl_compatibility` | 100 px · 0 s | 种子 731，旋转 0°，光照 25%、25%，抖动开，原场景 5 色 |
| 无大气层（编辑） | [no-atmosphere-edited.png](web/tests/no-atmosphere-edited.png) | Godot 4.2.1 `gl_compatibility` | 100 px · 0 s | 种子 173，旋转 57°，光照 68%、34%，抖动关，[暖色配方](web/docs/sunset.json) |
| 暮潮星（经典） | [twilight-ocean.png](web/tests/twilight-ocean.png) | 网页 Three.js / WebGL 2 原生 GLSL 3 | 160 px · 0 s | 种子 731，旋转 0°，光照 28%、32%，抖动开，默认 4 层 10 色（另附非零时刻[暮潮示例配方](web/docs/twilight-ocean.json)） |
| 暮潮星（动态） | [twilight-motion.png](web/tests/twilight-motion.png) | 网页 Three.js / WebGL 2 原生 GLSL 3 | 160 px · 0 s | [第 3 版动态示例](web/docs/twilight-motion.json)，八项效果开启，时间轴起点 |
| 鲸眠星 | [whalefall.png](web/tests/whalefall.png) | 网页 WebGL 2 与动态纹理 | 208 px · 23 s | [鲸游配方](web/docs/whalefall.json)，种子 731，旋转 0°，照明 26%、29% |

仅在确认原版 Godot 基准发生变化时，才在具备图形环境的仓库根目录运行以下命令更新前两张 Godot 参考图：

```sh
godot --path . --rendering-method gl_compatibility --script res://web/tests/capture.gd
```

## 已完成里程碑 · 暮潮星（`TwilightOcean`）

1. **海岸与夜灯**　三维球面域扭曲海陆与脊状群岛无经线裂缝；港口锚定在地质基准海岸带，涨潮（升高海平面）淹没低洼地峡时对应港湾暖灯自动熄灭，退潮后原位恢复；开关聚落不影响日侧海岸。
2. **天气与大气**　利用离屏场单次偏移采样实现海陆云影与带状气旋云墙遮灯，闭合圆周相位跨越 60 秒边界无跳变；自适应球外安全包络在向光侧绘制窄青边，12 / 100 / 160 / 256 px 下透明四角均为空。
3. **编辑器与兼容性**　完成顶部预设切换、语义色位标签、10 色和谐随机配色、跨星配方自动校验切换与 GPU 资源释放回归测试。

## 已完成里程碑 · 三维模型

1. [渲染阶段](web/src/stage.ts)将准备、配置、绘制、导出和释放纳入统一生命周期。预设可提供独立的 `model` 工厂。切换、导入和跨模式撤销均先验证候选帧。
2. [三维场景](web/src/model/globe.ts)用透视相机、深度缓冲与带位移的球面网格。每次挂载拥有一张 512 × 257 的经纬图。相机、旋转角、潮位和配色变化不重算地形。无大气层行星生成球面撞击坑，暮潮星与像素模式共享海拔和港口计算。海面、云层和大气独立建模。
3. [星环着色器](web/src/model/glsl/rings.glsl)由几何深度决定前后遮挡，向光源求交计算环影与球影。气象场随闭合相位漂移，云影查询同一云层。
4. [模型导出](web/src/model/export.ts)将地形位移写入实际顶点，把各层的光照和颜色烘焙到静态纹理。使用 Three.js 自带的 GLTFExporter。GLB 不含动画与视角相关的薄大气。独立[三维示例](web/docs/twilight-model.json)可恢复编辑帧。

### 三维验收

- 按 [README](README.md) 运行单测与浏览器测试。检查 `web/test-results/model-rings.png` 和 `model-mobile.png`，用 glTF 查看器打开 `web/test-results/twilight-model.glb`，旋转到背面确认网格和贴图连续。
- 通过「视角」调节地形起伏，核对轮廓变化。改变海平面，核对水壳半径与港灯。星环倾角改变时确认前后遮挡，切换 2D / 3D 后撤销应完整恢复上一步。
- 2D 的五张基准图保持独立，三维外观由浏览器交互和几何断言验证。移动端真机性能仍需单独测量。

## 已完成里程碑 · 暮潮星 2D 动态生态

- 整球经纬图横向周期采样，纵向采到两极。默认 160 px 画面使用 512 × 257 纹理。每帧将海拔和港口位置投影到与输出同尺寸的天气缓冲，邻域采样继续按输出像素计算。
- 每个周期自转 1 至 3 圈，涨落潮两次。航线、波光、夜云放电和极光都从同一相位取样。地表、云层、聚落或大气关闭时，相关效果同步停用。
- 参考 PixelCore 的分材质色阶方法，分别限制海面、云顶、夜灯、球缘与极光的颜色变化。默认帧检查 RGB 色数和参考图，具体效果通过开关对照与整轮首尾检测验证。PixelCore 只用于开发时的图像分析。

## 已完成里程碑 · 鲸眠星（`Whalefall`）

- [冰盖](web/src/presets/glsl/whalefall-shelf.glsl)按球面三维 Voronoi 晶格和噪声生成，缓存键包含种子、分辨率、转角与冰板密度。海岸、断层、板面起伏和积雪由[合成通道](web/src/presets/glsl/whalefall-sea.glsl)按整像素邻域读出。参考 PixelCore 的分材质色阶，把叠加冰雾、波光和荧光后的颜色投影回调色板。
- [巨鲸](web/src/presets/whale.ts)按球面轨迹和脊柱截面计算每帧的鳍、躯干、荧光和喷息。动态纹理从上到下写入，R 存视线深度，GB 存法线的屏幕分量，A 区分皮肤、荧光和冰晶。合成时与可见海面比较深度，导出保留越过球缘的喷息。轨迹根据种子和时间计算，可直接跳帧。
- [预设定义](web/src/presets/whalefall.ts)声明开场时刻及可用时间点。缩放画布、切换预设和恢复上下文时，动态纹理由创建它的通道释放。时间定位只改变播放位置，重置回到鲸游帧。

## 后续可选方向

优先打磨像素模式与新星球。三维功能按明确需求另行安排。

- 在多通道离屏管线与 `celestial.glsl` 基础上继续拓展具有空间遮挡或折射特征的复杂天体（如带环与环影的气态巨行星、熔岩裂谷溢光行星、带引力透镜扭曲的黑洞或双星系统）。
- 按用户需求评估精灵序列图（Sprite Sheet）或 GIF 动图导出。
