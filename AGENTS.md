# PixelPlanets 开发交接

更新于 2026-12-24。本文面向接手本仓库的 AI 和开发者。

**当前状态　三颗正式预设均支持像素 2D，其中「无大气层行星」与「暮潮星」还支持模型 3D。默认仍打开像素模式，原版「无大气层行星」在项目规定的误差范围内通过 Godot 参考图对照。三维版增加透视网格、环绕相机、星环、静态 GLB 与第 2 版配方。**

**开发重点为 2D 像素星球。后续仅在用户明确提出时扩展 3D 功能。**

鲸眠星（`Whalefall`）为 2D 预设。可在 `web/` 运行 `node build/offline.mjs --whalefall` 生成离线版。默认及重置定位到[第 23 秒](web/tests/whalefall.png)，[示例配方](web/docs/whalefall.json)采用第 3 版。静海、鲸游、喷息和下潜按钮只定位并暂停，不写入撤销栈。

暮潮星 2D 默认启用动态生态，关闭总开关或导入第 1 版配方可切回经典画面。单独体验可在 `web/` 运行 `node build/offline.mjs --twilight`，生成 `test-results/PixelPlanets-Twilight.html`。两份参考图分别为 [经典](web/tests/twilight-ocean.png)和[动态](web/tests/twilight-motion.png)。

## 接手时先确认什么

| 项目 | 当前情况 |
| --- | --- |
| 工作仓库 | [ChiralNetwork404/PixelPlanets](https://github.com/ChiralNetwork404/PixelPlanets)，默认分支 `main`，推送目标为 `origin` |
| 原版基线 | 直接 Fork 自 [Deep-Fold/PixelPlanets](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。根目录 Godot 工程保持原样未改动 |
| 两个入口 | 根目录的 [project.godot](project.godot) 用 Godot 4.2.1 打开，保留 12 种预设。网页代码和 npm 命令都在 [web/](web/) 下 |
| 已弃用的路线 | 早期参考过 Timur310 版，仓库已重新从 Deep-Fold 建立。旧 `master`、`dat.gui`、`out.js`、旧版新增行星及部署说明均不适用于当前分支 |
| 发布状态 | [GitHub Actions](.github/workflows/check-web.yml) 运行构建和测试。推送到 `main` 或在该分支手动运行时，检查通过后发布 `web/dist/` 到 [GitHub Pages](https://chiralnetwork404.github.io/PixelPlanets/) |

在仓库根目录检查分支、工作区和最近提交，保留现有未提交改动。若当前提交更新，请以实际代码和用户最新指示为准。

```sh
git status --short --branch
git log -5 --oneline
git remote -v
cd web
npm ci
npm test
npm run dev
```

建议使用 Node.js 24。浏览器需支持 WebGL 2。开发地址以 Vite 输出为准，生产包预览用 `npm run preview`。网页运行依赖只有 Three.js r188，构建使用 TypeScript 和 Vite，具体版本见 [package.json](web/package.json)。Godot 可以独立运行。

## 已经完成的操作

1. **保留原版。** 在 [`8ec6ee3`](https://github.com/Deep-Fold/PixelPlanets/commit/8ec6ee305527946ae415f4e7875587c974add273) 上开始工作。`Planets/`、`GUI/`、`addons/`、`project.godot` 和 [MIT 许可](LICENSE) 与基线一致。网页通过 `web/.gdignore` 与 Godot 编辑器隔离。
2. **跑通一颗星球与单星编辑器。** [`83c4f45`](https://github.com/ChiralNetwork404/PixelPlanets/commit/83c4f45d44960384c32ebb658fa07e51fe79f36a) 与 [`1d9cb87`](https://github.com/ChiralNetwork404/PixelPlanets/commit/1d9cb870c5072c92a6e3d0e0a7afd7dbd643b3ca) 建立 Vite + Three.js 构建测试链路，完成图层参数、旋转光照、配色、HEX 交换、60 步撤销重做、JSON 配方与两张 Godot 参考图对照。
3. **升级多通道像素渲染底层并交付原创行星「暮潮星」。**
   - 建立 [GLSL 3 天体公共库](web/src/presets/glsl/celestial.glsl)（32 位 `pcg3d` 整数哈希、$C^2$ 三维球面梯度/脊状/域扭曲噪声、闭合圆周相位 `loopOffset3`、自适应球外包络求交 `adaptiveBodyRadius`、4×4 Bayer 有序抖动、OKLab 感知色相插值 `mixOklab` 及离屏整像素邻域读取 `fetchField`）。
   - 升级 [planet.ts](web/src/planet.ts) 在单一 `WebGLRenderer` 上同时支持传统叠层（`layers`）与离屏多通道（`multipass` `WebGLRenderTarget`）管线，切换前检查着色器链接、离屏缓冲与候选首帧，成功后释放旧资源。
   - 建立 [语义化预设架构](web/src/presets/types.ts) 与按星隔离的 `SessionManager`（[state.ts](web/src/state.ts)），实现「暮潮星」（[twilight-ocean.ts](web/src/presets/twilight-ocean.ts)、[twilight-field.glsl](web/src/presets/glsl/twilight-field.glsl)、[twilight-clouds.glsl](web/src/presets/glsl/twilight-clouds.glsl)、[twilight-composite.glsl](web/src/presets/glsl/twilight-composite.glsl)）、示例配方 [twilight-ocean.json](web/docs/twilight-ocean.json) 与独立网页参考帧 [twilight-ocean.png](web/tests/twilight-ocean.png)。

4. **双星三维视图。** [三维场景](web/src/model/globe.ts)与[两颗星的材质配置](web/src/model/worlds.ts)接入正式编辑器。可导入[星环示例](web/docs/twilight-model.json)体验。离线版在 `web/` 下执行 `node build/offline.mjs`，生成到 `test-results/PixelPlanets-3D.html`。

### 从哪里读代码

| 要解决的问题 | 入口和容易忽略的约束 |
| --- | --- |
| 预设如何接入与组织 | [presets/index.ts](web/src/presets/index.ts) 注册所有预设。旧星继续通过 `virtual:planet`（[vite.config.ts](web/vite.config.ts)、[godot.ts](web/build/godot.ts)）读取 Godot 场景；新星在 `web/src/presets/` 下以 `?raw` 引入原生 GLSL 3 并组合 [celestial.glsl](web/src/presets/glsl/celestial.glsl)。纯 TS 模块（如 `compose.ts`、`types.ts`、`twilight-ocean.ts` 的 Schema）不要直接写 Vite 专用的 `?raw` 导入，以保证 `node --experimental-strip-types --test` 可直接执行单元测试 |
| 如何绘制与多通道耦合 | [planet.ts](web/src/planet.ts) 全局只创建一个 `WebGLRenderer` 和共享正交平面。顶点阶段翻转 Y（左上角为 `vUv = (0,0)`），因此合成阶段读取离屏 FBO 时须通过 `fetchField` 自动换算纵向帧缓冲行号 `limit - y`。离屏 Pass 关闭 Alpha 混合。经典模式地形缓存依赖种子、角度、分辨率和陆块尺度。动态模式缓存整球经纬图，角度只参与后续投影。动态天气通道的 R 存云密度，GB 存投影后的高度和港口潜质，A 标记球面。关闭云层时仍需投影可见地表 |
| 鲸眠星冰盖和巨鲸 | [预设](web/src/presets/whalefall.ts)缓存屏幕冰盖，种子、角度、像素和冰板密度决定缓存键。[鲸身和喷息](web/src/presets/whale.ts)动态纹理由 CPU 自上而下写入，[合成](web/src/presets/glsl/whalefall-sea.glsl)时直接按像素取样。离屏冰盖仍经 `fetchField` 翻转。切换时通过 `disposeUniforms` 释放自有纹理。 |
| 三维视图与导出 | [stage.ts](web/src/stage.ts) 定义挂载与快照契约。模型共享 WebGLRenderer，自有网格、材质与经纬纹理。[geometry.ts](web/src/model/geometry.ts) 与 [globe.vert.glsl](web/src/model/glsl/globe.vert.glsl) 使用相同高度采样和半径公式，改动后核对接缝、极点与 GLB 导出。[navigation.ts](web/src/model/navigation.ts) 处理环绕、调光和双指缩放。 |
| 谁管理多星状态与控件 | [state.ts](web/src/state.ts) 的 `createSessionManager` 为每颗星独立维护默认状态、动画周期 `cycleSeconds` 与 60 步历史栈。[controls.ts](web/src/controls.ts) 按当前激活的 `PresetSchema` 动态重建图层滑块、语义色位标签及顶部预设切换栏，切星前通过 `AbortController` 清理旧事件绑定 |
| 怎么复现与跨星校验 | [recipe.ts](web/src/recipe.ts) 的 `decodePresetRecipe` 校验第 1 版像素设置和第 2 版三维设置（含 `view`）、第 3 版像素设置（含 `motion`），先按 `preset` 定位目标预设并严格校验全部图层、参数步长和色位数，校验通过后由 [main.ts](web/src/main.ts) 验证候选帧，再切换会话与暂停播放。校验或编译失败保留原作品 |

### 暮潮星验收清单（全部已完成）

- [x] **先看静帧。** 可切换的第二个预设「暮潮星」，完成三维球面海陆、1 px 邻域拍岸浅滩、坡面浮雕、约 1/3 夜面的晨昏线与沿岸港口暖灯。涨潮（升高海平面）淹没低洼半岛时对应夜灯熄灭，退潮后原位精确恢复；关灯、调光、换种子各自只影响预期部分。
- [x] **再看运动。** 加入带状气旋云墙、单次偏移采样的海陆云影与球缘薄大气。固定视角下地形零漂移、云影与云层同步、跨越 60 秒循环边界零跳帧，`12 / 100 / 160 / 256 px` 下轮廓清晰且透明 PNG 四角均为空。
- [x] **补齐编辑功能并回归测试。** 支持 4 逻辑图层开关及显隐联动、10 个带语义标签的色位编辑、和谐随机配色、撤销隔离、暂停、PNG 及跨星配方往返（[sunset.json](web/docs/sunset.json) 与 [twilight-ocean.json](web/docs/twilight-ocean.json)）。连续往返切换两颗星 10 次，几何体、离屏纹理和着色器程序计数保持稳定。

## 如何判定回归成功

在 `web/` 目录运行 `npm test`，再执行浏览器测试（自行启动生产包临时服务，无需常驻开发服务器）：

```sh
npx playwright install chromium
npm run test:browser
```

- **当前版本已通过 35 项单元测试、TypeScript 类型检查、Vite 生产构建和三颗星的浏览器测试。**
- **旧星保护**：[默认帧](web/tests/no-atmosphere.png)与[编辑帧](web/tests/no-atmosphere-edited.png)透明通道误差为 0，RGB 通道误差 > 1 的像素远低于 1%，`sunset.json` 配方往返与 WebGL 上下文恢复均保持一致。
- **新星保护**：[暮潮星网页参考帧](web/tests/twilight-ocean.png)对照、潮位灭灯断言、60 秒边界相邻帧、4 档分辨率透明轮廓、光照过中心、静态停绘、空图拦截、编译失败回退、上下文恢复与 10 次往返切星资源计数检查。
- **动态保护**　[浏览器测试](web/tests/motion.mjs)覆盖八项独立效果、色阶、背景隔离、时间轴、潮位和自转与手动设置一致、上下文恢复及配方往返。
- **鲸眠星保护**　[浏览器测试](web/tests/whalefall.mjs)覆盖背面遮挡、喷息、六项效果、循环、配方、资源与上下文恢复。[单元测试](web/tests/whalefall.test.ts)检查开场帧、依赖、缓存、弹道边界和确定性。
- **三维保护**　[模型测试](web/tests/model.mjs) 覆盖顶点着色器故障回退、几何轮廓、海平面、地形缓存、相机与星环、双版本配方、跨模式撤销、资源计数、上下文恢复和真实 GLB 顶点与纹理检查。
